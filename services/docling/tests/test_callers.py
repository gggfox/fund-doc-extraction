import hashlib
import json
import logging
import threading

import pytest
from fastapi.testclient import TestClient

from app.convert import Converted
from app.main import create_app
from app.settings import Caller, Settings

from .conftest import sample_doc

TOKEN_A = "a" * 40
TOKEN_B = "b" * 40


def sha(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def two_callers(**kwargs) -> Settings:
    callers = (Caller("staging", sha(TOKEN_A)), Caller("production", sha(TOKEN_B)))
    return Settings(callers=callers, **kwargs)


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def post(c: TestClient, pdf: bytes, headers: dict[str, str]):
    return c.post("/parse", files={"file": ("a.pdf", pdf, "application/pdf")}, headers=headers)


def events(caplog) -> list[dict]:
    return [json.loads(r.getMessage()) for r in caplog.records if r.name == "docling"]


def test_each_caller_token_works_and_an_unknown_token_gets_401(pdf_bytes, caplog):
    caplog.set_level(logging.INFO, logger="docling")
    with TestClient(create_app(two_callers(), converter=lambda _d: Converted(sample_doc()))) as c:
        assert post(c, pdf_bytes, bearer(TOKEN_A)).status_code == 200
        assert post(c, pdf_bytes, bearer(TOKEN_B)).status_code == 200
        assert post(c, pdf_bytes, bearer("c" * 40)).status_code == 401
    got = [(e["caller"], e["status"], e["rejected"]) for e in events(caplog)]
    assert got == [("staging", 200, None), ("production", 200, None), (None, 401, "auth")]


def test_a_token_cannot_claim_another_caller_id(pdf_bytes, caplog):
    caplog.set_level(logging.INFO, logger="docling")
    with TestClient(create_app(two_callers(), converter=lambda _d: Converted(sample_doc()))) as c:
        claimed = post(c, pdf_bytes, {**bearer(TOKEN_A), "X-Docling-Caller": "production"})
        own = post(c, pdf_bytes, {**bearer(TOKEN_A), "X-Docling-Caller": "staging"})
    assert claimed.status_code == 403
    assert own.status_code == 200
    assert [(e["caller"], e["rejected"]) for e in events(caplog)] == [
        ("staging", "caller_mismatch"),
        ("staging", None),
    ]


def test_caller_at_its_limit_gets_429_while_another_caller_gets_a_slot(pdf_bytes, caplog):
    caplog.set_level(logging.INFO, logger="docling")
    entered = threading.Event()
    release = threading.Event()

    def held(_data):
        entered.set()
        release.wait(5)
        return Converted(sample_doc())

    cfg = two_callers(max_queued=3, max_queued_per_caller=1, timeout_s=10)
    codes: dict[str, int] = {}
    with TestClient(create_app(cfg, converter=held)) as c:

        def call(name: str, token: str) -> None:
            codes[name] = post(c, pdf_bytes, bearer(token)).status_code

        first = threading.Thread(target=call, args=("staging-1", TOKEN_A))
        first.start()
        assert entered.wait(5)
        over = post(c, pdf_bytes, bearer(TOKEN_A))
        other = threading.Thread(target=call, args=("production-1", TOKEN_B))
        other.start()
        release.set()
        first.join()
        other.join()
    assert over.status_code == 429
    assert over.headers["Retry-After"] == "10"
    assert codes == {"staging-1": 200, "production-1": 200}
    rejected = [e for e in events(caplog) if e["rejected"]]
    assert rejected == [
        {
            **rejected[0],
            "caller": "staging",
            "status": 429,
            "rejected": "caller_limit",
            "queue_depth": 1,
            "caller_queue_depth": 1,
        }
    ]


def test_a_caller_limit_in_the_list_replaces_the_default(pdf_bytes):
    entered = threading.Event()
    release = threading.Event()

    def held(_data):
        entered.set()
        release.wait(5)
        return Converted(sample_doc())

    callers = (Caller("preview", sha(TOKEN_A), max_queued=1),)
    cfg = Settings(callers=callers, max_queued=3, max_queued_per_caller=3, timeout_s=10)
    codes: list[int] = []
    with TestClient(create_app(cfg, converter=held)) as c:
        first = threading.Thread(target=lambda: codes.append(post(c, pdf_bytes, bearer(TOKEN_A)).status_code))
        first.start()
        assert entered.wait(5)
        over = post(c, pdf_bytes, bearer(TOKEN_A))
        release.set()
        first.join()
    assert (over.status_code, codes) == (429, [200])


def test_no_token_reaches_the_log(pdf_bytes, caplog):
    caplog.set_level(logging.DEBUG)
    with TestClient(create_app(two_callers(), converter=lambda _d: Converted(sample_doc()))) as c:
        post(c, pdf_bytes, bearer(TOKEN_A))
        post(c, pdf_bytes, bearer("c" * 40))
    text = "\n".join(r.getMessage() for r in caplog.records)
    for secret in (TOKEN_A, "c" * 40, sha(TOKEN_A)):
        assert secret not in text


def test_settings_read_the_callers_and_keep_the_legacy_token(monkeypatch):
    monkeypatch.setenv("DOCLING_CALLERS", f"staging:{sha(TOKEN_A)}, production:{sha(TOKEN_B)}:3")
    monkeypatch.setenv("DOCLING_TOKEN", "t" * 32)
    cfg = Settings.from_env()
    assert cfg.max_queued_per_caller == 2
    assert [(c.name, c.max_queued) for c in cfg.all_callers()] == [
        ("staging", None),
        ("production", 3),
        ("legacy", 3),
    ]


def test_settings_work_with_only_the_callers(monkeypatch):
    monkeypatch.delenv("DOCLING_TOKEN", raising=False)
    monkeypatch.setenv("DOCLING_CALLERS", f"staging:{sha(TOKEN_A)}")
    assert [c.name for c in Settings.from_env().all_callers()] == ["staging"]


@pytest.mark.parametrize(
    "callers",
    [
        "staging",
        f"Staging:{sha(TOKEN_A)}",
        "staging:abc",
        f"staging:{sha(TOKEN_A)}:0",
        f"staging:{sha(TOKEN_A)},staging:{sha(TOKEN_B)}",
        f"staging:{sha(TOKEN_A)},production:{sha(TOKEN_A)}",
        f"legacy:{sha(TOKEN_A)}",
    ],
)
def test_settings_refuse_a_bad_caller_list(monkeypatch, callers):
    monkeypatch.setenv("DOCLING_TOKEN", "t" * 32)
    monkeypatch.setenv("DOCLING_CALLERS", callers)
    with pytest.raises(RuntimeError, match="DOCLING_CALLERS"):
        Settings.from_env()


@pytest.mark.parametrize("name", ["DOCLING_MAX_QUEUED", "DOCLING_MAX_QUEUED_PER_CALLER"])
def test_settings_refuse_a_limit_below_one(monkeypatch, name):
    monkeypatch.setenv("DOCLING_TOKEN", "t" * 32)
    monkeypatch.setenv(name, "0")
    with pytest.raises(RuntimeError, match=name):
        Settings.from_env()

import time
from pathlib import Path

from fastapi.testclient import TestClient

from app.convert import Converted
from app.main import create_app
from app.settings import Settings

from .conftest import TOKEN, sample_doc


def test_health_needs_no_token(client):
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok", "ready": True, "commit": "", "env": ""}


def test_health_reports_the_commit_and_the_environment():
    sha = "a" * 40
    app = create_app(
        Settings(token=TOKEN, commit=sha, app_env="staging"), converter=lambda _d: Converted(sample_doc())
    )
    with TestClient(app) as c:
        body = c.get("/health").json()
    assert body["commit"] == sha
    assert body["env"] == "staging"


def test_parse_requires_token(client, pdf_bytes):
    files = {"file": ("a.pdf", pdf_bytes, "application/pdf")}
    assert client.post("/parse", files=files).status_code == 401
    assert client.post("/parse", files=files, headers={"Authorization": "Bearer wrong"}).status_code == 401


def test_parse_pdf(client, auth, pdf_bytes):
    r = client.post("/parse", files={"file": ("a.pdf", pdf_bytes, "application/pdf")}, headers=auth)
    assert r.status_code == 200
    assert r.json()["page_count"] == 2


def test_rejects_non_pdf(client, auth):
    r = client.post("/parse", files={"file": ("a.pdf", b"hello", "application/pdf")}, headers=auth)
    assert r.status_code == 415


def test_rejects_big_file(client, auth, pdf_bytes):
    big = pdf_bytes + b"0" * 1_000_001
    r = client.post("/parse", files={"file": ("a.pdf", big, "application/pdf")}, headers=auth)
    assert r.status_code == 413


def test_rejects_too_many_pages(pdf_bytes, auth):
    cfg = Settings(token="t" * 32, max_pages=1)
    with TestClient(create_app(cfg, converter=lambda _d: Converted(sample_doc()))) as c:
        r = c.post("/parse", files={"file": ("a.pdf", pdf_bytes, "application/pdf")}, headers=auth)
    assert r.status_code == 413
    assert "Limit is 1" in r.json()["detail"]


def test_needs_exactly_one_source(client, auth, pdf_bytes):
    assert client.post("/parse", headers=auth).status_code == 400
    files = {"file": ("a.pdf", pdf_bytes, "application/pdf")}
    assert (
        client.post("/parse", files=files, data={"url": "https://x.convex.cloud/a"}, headers=auth).status_code
        == 400
    )


def test_url_host_must_be_allowed(client, auth):
    for url in ("https://evil.example.com/a.pdf", "http://x.convex.cloud/a.pdf"):
        assert client.post("/parse", data={"url": url}, headers=auth).status_code == 400


def test_timeout_returns_504(pdf_bytes, auth):
    cfg = Settings(token="t" * 32, timeout_s=0.2)
    with TestClient(create_app(cfg, converter=lambda _d: time.sleep(1))) as c:
        r = c.post("/parse", files={"file": ("a.pdf", pdf_bytes, "application/pdf")}, headers=auth)
    assert r.status_code == 504


def test_settings_need_a_token(monkeypatch):
    monkeypatch.delenv("DOCLING_TOKEN", raising=False)
    try:
        Settings.from_env()
    except RuntimeError as e:
        assert "DOCLING_TOKEN" in str(e)
    else:
        raise AssertionError("expected RuntimeError")


def test_default_limits_allow_a_103_page_lpa(monkeypatch):
    monkeypatch.setenv("DOCLING_TOKEN", "t" * 32)
    cfg = Settings.from_env()
    assert cfg.max_pages == 150
    assert cfg.max_file_bytes == 50 * 1024 * 1024


def test_one_parse_runs_at_a_time_and_extra_requests_get_503(pdf_bytes, auth):
    import threading

    state = {"now": 0, "peak": 0}
    lock = threading.Lock()

    def slow(_data):
        with lock:
            state["now"] += 1
            state["peak"] = max(state["peak"], state["now"])
        time.sleep(0.4)
        with lock:
            state["now"] -= 1
        return Converted(sample_doc())

    cfg = Settings(token="t" * 32, max_queued=2, timeout_s=10)
    codes: list[int] = []

    with TestClient(create_app(cfg, converter=slow)) as c:

        def call():
            r = c.post("/parse", files={"file": ("a.pdf", pdf_bytes, "application/pdf")}, headers=auth)
            codes.append(r.status_code)
            if r.status_code == 503:
                assert r.headers["Retry-After"] == "10"

        threads = [threading.Thread(target=call) for _ in range(4)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
    assert state["peak"] == 1
    assert 503 in codes
    assert codes.count(200) >= 2


SCANNED = Path(__file__).parent / "scanned.pdf"


def post_scanned(cfg, converter, auth):
    with TestClient(create_app(cfg, converter=converter)) as c:
        return c.post(
            "/parse", files={"file": ("s.pdf", SCANNED.read_bytes(), "application/pdf")}, headers=auth
        )


def test_scanned_page_is_flagged_with_its_ocr_confidence(auth):
    cfg = Settings(token="t" * 32)
    r = post_scanned(cfg, lambda _d: Converted(sample_doc(), {1: 0.82, 2: 0.1}), auth)
    assert r.status_code == 200
    first, second = r.json()["pages"]
    assert (first["scanned"], first["ocr_confidence"]) == (True, 0.82)
    assert (second["scanned"], second["ocr_confidence"]) == (False, None)


def test_scanned_page_without_a_score_has_a_null_confidence(auth):
    r = post_scanned(Settings(token="t" * 32), lambda _d: Converted(sample_doc()), auth)
    assert r.json()["pages"][0]["ocr_confidence"] is None


def test_rejects_more_scanned_pages_than_the_ocr_limit(auth):
    cfg = Settings(token="t" * 32, max_ocr_pages=0)
    r = post_scanned(cfg, lambda _d: Converted(sample_doc()), auth)
    assert r.status_code == 413
    assert "OCR limit is 0" in r.json()["detail"]


def test_ocr_limit_does_not_apply_when_ocr_is_off(auth):
    cfg = Settings(token="t" * 32, max_ocr_pages=0, ocr=False)
    assert post_scanned(cfg, lambda _d: Converted(sample_doc()), auth).status_code == 200

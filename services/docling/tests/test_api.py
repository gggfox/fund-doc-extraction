import time

from fastapi.testclient import TestClient

from app.main import create_app
from app.settings import Settings

from .conftest import sample_doc


def test_health_needs_no_token(client):
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok", "ready": True}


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
    with TestClient(create_app(cfg, converter=lambda _d: sample_doc())) as c:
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

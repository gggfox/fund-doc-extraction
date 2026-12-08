import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.settings import Settings

pytestmark = pytest.mark.slow


def test_fw9_with_real_docling(pdf_bytes):
    cfg = Settings(token="t" * 32, timeout_s=300)
    with TestClient(create_app(cfg)) as c:
        r = c.post(
            "/parse",
            files={"file": ("fw9.pdf", pdf_bytes, "application/pdf")},
            headers={"Authorization": "Bearer " + "t" * 32},
        )
    assert r.status_code == 200
    body = r.json()
    assert body["page_count"] >= 4
    assert "Taxpayer Identification Number" in " ".join(p["text"] for p in body["pages"])

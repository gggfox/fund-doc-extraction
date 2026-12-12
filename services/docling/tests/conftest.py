from pathlib import Path

import pytest
from docling_core.types.doc import (
    BoundingBox,
    CoordOrigin,
    DocItemLabel,
    DoclingDocument,
    ProvenanceItem,
    Size,
    TableCell,
    TableData,
)
from fastapi.testclient import TestClient

from app.convert import Converted
from app.main import create_app
from app.settings import Settings

TOKEN = "t" * 32
FIXTURE = Path(__file__).parent / "fw9.pdf"


def prov(page: int, top: float) -> ProvenanceItem:
    box = BoundingBox(l=10, t=800 - top, r=200, b=780 - top, coord_origin=CoordOrigin.BOTTOMLEFT)
    return ProvenanceItem(page_no=page, bbox=box, charspan=(0, 1))


def sample_doc() -> DoclingDocument:
    doc = DoclingDocument(name="sample")
    doc.add_page(page_no=1, size=Size(width=600, height=800))
    doc.add_page(page_no=2, size=Size(width=600, height=800))
    doc.add_heading("1.2 Fees", level=2, prov=prov(1, 20))
    doc.add_text(label=DocItemLabel.TEXT, text="Fees are paid monthly.", prov=prov(1, 60))
    cells = [
        TableCell(
            text="Name",
            start_row_offset_idx=0,
            end_row_offset_idx=1,
            start_col_offset_idx=0,
            end_col_offset_idx=1,
            column_header=True,
        ),
        TableCell(
            text="Rate",
            start_row_offset_idx=0,
            end_row_offset_idx=1,
            start_col_offset_idx=1,
            end_col_offset_idx=2,
            column_header=True,
        ),
        TableCell(
            text="Base",
            start_row_offset_idx=1,
            end_row_offset_idx=2,
            start_col_offset_idx=0,
            end_col_offset_idx=1,
        ),
        TableCell(
            text="2%",
            start_row_offset_idx=1,
            end_row_offset_idx=2,
            start_col_offset_idx=1,
            end_col_offset_idx=2,
        ),
    ]
    doc.add_table(data=TableData(num_rows=2, num_cols=2, table_cells=cells), prov=prov(2, 20))
    return doc


@pytest.fixture
def settings() -> Settings:
    return Settings(token=TOKEN, max_file_bytes=1_000_000, max_pages=10, timeout_s=2, max_queued=1)


@pytest.fixture
def client(settings: Settings):
    app = create_app(settings, converter=lambda _data: Converted(sample_doc()))
    with TestClient(app) as c:
        yield c


@pytest.fixture
def auth() -> dict[str, str]:
    return {"Authorization": f"Bearer {TOKEN}"}


@pytest.fixture
def pdf_bytes() -> bytes:
    return FIXTURE.read_bytes()

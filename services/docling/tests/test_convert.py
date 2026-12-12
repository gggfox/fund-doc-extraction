from pathlib import Path

from app.convert import needs_ocr, ocr_scores_of, scanned_pages, section_number, to_response

from .conftest import sample_doc


def test_section_numbers():
    assert section_number("1.2 Fees") == "1.2"
    assert section_number("3. Taxes") == "3"
    assert section_number("Article IV Duties") == "Article IV"
    assert section_number("Fees") is None


def test_pages_order_and_text():
    out = to_response(sample_doc())
    assert out["page_count"] == 2
    p1, p2 = out["pages"]
    assert [i["type"] for i in p1["items"]] == ["heading", "text"]
    assert p1["items"][0]["section_number"] == "1.2"
    assert p1["items"][0]["level"] == 2
    assert p1["text"].startswith("## 1.2 Fees")
    assert [i["order"] for i in p1["items"] + p2["items"]] == [1, 2, 3]


def test_bbox_is_top_left_origin():
    box = to_response(sample_doc())["pages"][0]["items"][0]["bbox"]
    assert box["t"] < box["b"]
    assert (box["l"], box["r"]) == (10, 200)


def test_table_cells_and_markdown():
    table = to_response(sample_doc())["pages"][1]["items"][0]["table"]
    assert (table["rows"], table["cols"]) == (2, 2)
    rate = next(c for c in table["cells"] if c["text"] == "Rate")
    assert (rate["row"], rate["col"], rate["header"]) == (0, 1, True)
    assert "| Base" in table["markdown"]
    assert "| Base" in to_response(sample_doc())["pages"][1]["text"]


def test_page_footer_is_kept_as_a_footer_item_and_not_in_page_text():
    from docling_core.types.doc import ContentLayer, DocItemLabel

    from .conftest import prov

    doc = sample_doc()
    doc.add_text(
        label=DocItemLabel.PAGE_FOOTER,
        text="Form LPA-A (2019) Page 1 of 9",
        prov=prov(1, 780),
        content_layer=ContentLayer.FURNITURE,
    )
    doc.add_text(
        label=DocItemLabel.PAGE_HEADER,
        text="Confidential header",
        prov=prov(1, 0),
        content_layer=ContentLayer.FURNITURE,
    )
    p1 = to_response(doc)["pages"][0]
    footers = [i for i in p1["items"] if i["type"] == "footer"]
    assert [f["text"] for f in footers] == ["Form LPA-A (2019) Page 1 of 9"]
    assert "Form LPA-A" not in p1["text"]
    assert all("Confidential header" != i["text"] for i in p1["items"])


def test_needs_ocr_is_false_for_a_pdf_with_a_text_layer():
    from app.convert import needs_ocr

    from .conftest import FIXTURE

    assert needs_ocr(FIXTURE.read_bytes()) is False


def test_needs_ocr_is_true_for_a_blank_page():
    import pypdfium2

    from app.convert import needs_ocr

    pdf = pypdfium2.PdfDocument.new()
    pdf.new_page(200, 200)
    import io

    buf = io.BytesIO()
    pdf.save(buf)
    assert needs_ocr(buf.getvalue()) is True


def test_table_cells_are_limited(monkeypatch):
    from app import convert

    monkeypatch.setattr(convert, "MAX_TABLE_CELLS", 2)
    table = to_response(sample_doc())["pages"][1]["items"][0]["table"]
    assert len(table["cells"]) == 2


def test_tables_are_limited(monkeypatch):
    from app import convert

    monkeypatch.setattr(convert, "MAX_TABLES", 0)
    items = to_response(sample_doc())["pages"][1]["items"]
    assert [i["type"] for i in items] == []


HERE = Path(__file__).parent


def test_scanned_pages_finds_pages_without_a_text_layer():
    assert scanned_pages((HERE / "scanned.pdf").read_bytes()) == [1]
    assert scanned_pages((HERE / "fw9.pdf").read_bytes()) == []
    assert needs_ocr((HERE / "scanned.pdf").read_bytes())


def test_ocr_scores_drop_nan_and_clamp():
    class Page:
        def __init__(self, score):
            self.ocr_score = score

    class Report:
        pages = {1: Page(float("nan")), 2: Page(0.9), 3: Page(1.4)}

    assert ocr_scores_of(Report()) == {2: 0.9, 3: 1.0}
    assert ocr_scores_of(object()) == {}

from app.convert import section_number, to_response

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

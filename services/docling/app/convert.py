import math
import re
from collections.abc import Callable
from dataclasses import dataclass, field
from io import BytesIO
from typing import Any

from docling_core.types.doc import (
    ContentLayer,
    DocItemLabel,
    DoclingDocument,
    SectionHeaderItem,
    TableItem,
    TextItem,
    TitleItem,
)

SECTION_NUMBER_STRICT = re.compile(
    r"^(\d+(?:\.\d+)*)[.)]?\s+\S|^(Part\s+[IVXL]+|Article\s+[IVXL\d]+|Section\s+\d+(?:\.\d+)*)\b", re.I
)

MAX_TABLES = 100
MAX_TABLE_CELLS = 5000

MIN_TEXT_CHARS = 5


@dataclass(frozen=True)
class Converted:
    doc: DoclingDocument
    ocr_scores: dict[int, float] = field(default_factory=dict)


Converter = Callable[[bytes], Converted]


def section_number(text: str) -> str | None:
    m = SECTION_NUMBER_STRICT.match(text.strip())
    if not m:
        return None
    return (m.group(1) or m.group(2)).rstrip(".)")


def scanned_pages(data: bytes, min_chars: int = MIN_TEXT_CHARS) -> list[int]:
    import pypdfium2

    pdf = pypdfium2.PdfDocument(data)
    try:
        found: list[int] = []
        for i in range(len(pdf)):
            page = pdf[i]
            try:
                if len(page.get_textpage().get_text_range().strip()) < min_chars:
                    found.append(i + 1)
            finally:
                page.close()
        return found
    finally:
        pdf.close()


def needs_ocr(data: bytes, min_chars: int = MIN_TEXT_CHARS) -> bool:
    return bool(scanned_pages(data, min_chars))


def ocr_scores_of(confidence: Any) -> dict[int, float]:
    scores: dict[int, float] = {}
    for no, page in getattr(confidence, "pages", {}).items():
        score = float(page.ocr_score)
        if not math.isnan(score):
            scores[no] = min(1.0, max(0.0, score))
    return scores


def build_converter(ocr: bool) -> Converter:
    from docling.datamodel.base_models import DocumentStream, InputFormat
    from docling.datamodel.pipeline_options import PdfPipelineOptions
    from docling.document_converter import DocumentConverter, PdfFormatOption

    cache: dict[bool, Any] = {}

    def converter_for(use_ocr: bool) -> Any:
        if use_ocr not in cache:
            options = PdfPipelineOptions()
            options.do_ocr = use_ocr
            options.do_table_structure = True
            cache[use_ocr] = DocumentConverter(
                format_options={InputFormat.PDF: PdfFormatOption(pipeline_options=options)}
            )
        return cache[use_ocr]

    def run(data: bytes) -> Converted:
        converter = converter_for(ocr and needs_ocr(data))
        result = converter.convert(DocumentStream(name="input.pdf", stream=BytesIO(data)))
        return Converted(result.document, ocr_scores_of(result.confidence))

    return run


def _bbox(prov: Any, page_height: float) -> dict[str, float]:
    box = prov.bbox.to_top_left_origin(page_height)
    return {"l": box.l, "t": box.t, "r": box.r, "b": box.b}


def _table(item: TableItem, doc: DoclingDocument) -> dict[str, Any]:
    cells = [
        {
            "row": c.start_row_offset_idx,
            "col": c.start_col_offset_idx,
            "row_span": c.end_row_offset_idx - c.start_row_offset_idx,
            "col_span": c.end_col_offset_idx - c.start_col_offset_idx,
            "text": c.text,
            "header": bool(c.column_header or c.row_header),
        }
        for c in item.data.table_cells[:MAX_TABLE_CELLS]
    ]
    return {
        "rows": item.data.num_rows,
        "cols": item.data.num_cols,
        "cells": cells,
        "markdown": item.export_to_markdown(doc=doc),
    }


def _item_kind(item: Any) -> str | None:
    if isinstance(item, TableItem):
        return "table"
    if isinstance(item, (SectionHeaderItem, TitleItem)):
        return "heading"
    if isinstance(item, TextItem):
        return "footer" if item.label == DocItemLabel.PAGE_FOOTER else "text"
    return None


def _item_text(kind: str, item: Any, level: int | None, doc: DoclingDocument) -> str:
    if kind == "table":
        return item.export_to_markdown(doc=doc)
    if kind == "heading":
        return f"{'#' * max(1, (level or 1))} {item.text}"
    return item.text


def to_response(
    doc: DoclingDocument,
    scanned: frozenset[int] = frozenset(),
    ocr_scores: dict[int, float] | None = None,
) -> dict[str, Any]:
    scores = ocr_scores or {}
    pages: dict[int, dict[str, Any]] = {
        no: {
            "page": no,
            "width": p.size.width,
            "height": p.size.height,
            "text": "",
            "items": [],
            "scanned": no in scanned,
            "ocr_confidence": scores.get(no) if no in scanned else None,
        }
        for no, p in sorted(doc.pages.items())
    }
    order = 0
    tables = 0
    layers = {ContentLayer.BODY, ContentLayer.FURNITURE}
    for item, _depth in doc.iterate_items(included_content_layers=layers):
        kind = _item_kind(item)
        if kind is None or not item.prov:
            continue
        if item.content_layer == ContentLayer.FURNITURE and kind != "footer":
            continue
        if kind == "table":
            tables += 1
            if tables > MAX_TABLES:
                continue
        prov = item.prov[0]
        page = pages.get(prov.page_no)
        if page is None:
            continue
        order += 1
        entry: dict[str, Any] = {
            "order": order,
            "type": kind,
            "text": item.text if kind != "table" else "",
            "bbox": _bbox(prov, page["height"]),
        }
        level = None
        if kind == "heading":
            level = 1 if isinstance(item, TitleItem) else item.level
            entry["level"] = level
            entry["section_number"] = section_number(item.text)
        if kind == "table":
            entry["table"] = _table(item, doc)
        page["items"].append(entry)
        if kind != "footer":
            page["text"] += _item_text(kind, item, level, doc) + "\n\n"
    out = list(pages.values())
    for p in out:
        p["text"] = p["text"].strip()
    return {"page_count": len(out), "pages": out}

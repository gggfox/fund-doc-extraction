import { CONFIG } from "../config";
import type { Issue, Page } from "./types";

export type OcrSummary = {
  scanned_pages: number;
  low_confidence_pages: number;
  min_confidence: number | null;
  mean_confidence: number | null;
  engine: "docling" | "none";
};

const scannedOf = (pages: Page[]): Page[] => pages.filter((p) => p.scanned);

function confidencesOf(scanned: Page[]): number[] {
  return scanned.flatMap((p) => (p.ocrConfidence === undefined ? [] : [p.ocrConfidence]));
}

function issueOf(p: Page, ocrAvailable: boolean): Issue | null {
  const path = `page_${p.page}`;
  if (!ocrAvailable) {
    return { path, code: "ocr_unavailable", message: `Page ${p.page} has no text layer. No OCR service is set up, so the page has no text.` };
  }
  if (p.ocrConfidence === undefined) {
    return { path, code: "ocr_confidence_missing", message: `Page ${p.page} was read with OCR. The service gave no confidence score.` };
  }
  if (p.ocrConfidence < CONFIG.thresholds.minOcrConfidence) {
    return {
      path,
      code: "low_ocr_confidence",
      message: `Page ${p.page} was read with OCR. Confidence is ${p.ocrConfidence.toFixed(2)}. The minimum is ${CONFIG.thresholds.minOcrConfidence}.`,
    };
  }
  return null;
}

export function ocrIssues(pages: Page[], ocrAvailable: boolean): Issue[] {
  const all = scannedOf(pages).flatMap((p) => issueOf(p, ocrAvailable) ?? []);
  const { maxOcrIssuePages } = CONFIG.limits;
  if (all.length <= maxOcrIssuePages) return all;
  const more = all.length - maxOcrIssuePages;
  return [...all.slice(0, maxOcrIssuePages), { path: "pages", code: "ocr_more_pages", message: `${more} more scanned pages need review.` }];
}

export function ocrSummary(pages: Page[], ocrAvailable: boolean): OcrSummary {
  const scanned = scannedOf(pages);
  const scores = confidencesOf(scanned);
  return {
    scanned_pages: scanned.length,
    low_confidence_pages: scanned.filter((p) => issueOf(p, ocrAvailable) !== null).length,
    min_confidence: scores.length > 0 ? Math.min(...scores) : null,
    mean_confidence: scores.length > 0 ? scores.reduce((a, b) => a + b, 0) / scores.length : null,
    engine: ocrAvailable ? "docling" : "none",
  };
}

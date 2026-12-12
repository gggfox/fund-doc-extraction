import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { GoldenCase } from "./evalRun";
import { GoldenCaseSchema, LabelFileSchema, splitPages, type Label, type LabelFile } from "./labels";
import type { Page } from "./types";
import { quoteSimilarity } from "./verify";
import { CONFIG } from "../config";
import { ocrIssues } from "./ocr";

const jsonFiles = (dir: string) => readdirSync(dir).filter((f) => f.endsWith(".json")).sort();

export function loadGoldenCases(dir: string): GoldenCase[] {
  return jsonFiles(dir).map((f) => {
    const c = GoldenCaseSchema.parse(JSON.parse(readFileSync(join(dir, f), "utf8")));
    const pages = c.pages ?? splitPages(readFileSync(join(dir, c.pagesFrom ?? ""), "utf8"));
    const parseIssues = ocrIssues(pages, true);
    return {
      name: c.name,
      pages,
      llm: c.llm,
      ...(parseIssues.length > 0 ? { parseIssues } : {}),
      ...(c.pdf ? { pdf: c.pdf } : {}),
      ...(c.docType ? { docType: c.docType } : {}),
      ...(c.labels ? { labels: c.labels } : {}),
      ...(c.expected ? { expected: c.expected } : {}),
      ...(c.expectedStatus ? { expectedStatus: c.expectedStatus } : {}),
      ...(c.packet ? { packet: c.packet } : {}),
      ...(c.formVariant ? { formVariant: c.formVariant } : {}),
      ...(c.footers ? { footers: c.footers } : {}),
    };
  });
}

export function loadLabelFiles(dir: string): LabelFile[] {
  return jsonFiles(dir).map((f) => LabelFileSchema.parse(JSON.parse(readFileSync(join(dir, f), "utf8"))));
}

export function checkLabelQuotes(labels: Label[], pages: Page[]): string[] {
  const problems: string[] = [];
  for (const l of labels) {
    if (l.quote === undefined || l.page === undefined) continue;
    const page = pages.find((p) => p.page === l.page);
    if (!page) problems.push(`${l.path}: page ${l.page} does not exist`);
    else if (quoteSimilarity(l.quote, page.text) < CONFIG.thresholds.minQuoteSimilarity) {
      problems.push(`${l.path}: quote is not on page ${l.page}`);
    }
  }
  return problems;
}

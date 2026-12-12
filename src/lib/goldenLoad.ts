import { existsSync, readdirSync, readFileSync } from "node:fs";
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

export type LocalSource = { labelsDir: string; pdfPath: (sample: string) => string };
export type LocalSkip = { sample: string; reason: string };
export type LocalCases = { cases: GoldenCase[]; skipped: LocalSkip[]; warnings: string[] };

export function localSources(root: string): LocalSource[] {
  const local = join(root, "fixtures", "local");
  return [
    { labelsDir: join(root, "fixtures", "labels"), pdfPath: (s) => join(local, `${s}.pdf`) },
    { labelsDir: join(local, "edgar", "labels"), pdfPath: (s) => join(local, "edgar", "pdf", `${s}.pdf`) },
  ];
}

export async function loadLocalCases(
  sources: LocalSource[],
  parse: (data: Uint8Array) => Promise<Page[]>,
  labelsFor: (sample: string, labels: Label[]) => Promise<Label[]>,
): Promise<LocalCases> {
  const out: LocalCases = { cases: [], skipped: [], warnings: [] };
  for (const source of sources.filter((s) => existsSync(s.labelsDir))) {
    for (const f of loadLabelFiles(source.labelsDir)) {
      const pdf = source.pdfPath(f.sample);
      if (!existsSync(pdf)) {
        out.skipped.push({ sample: f.sample, reason: "the PDF is missing" });
        continue;
      }
      let pages: Page[];
      try {
        pages = await parse(new Uint8Array(readFileSync(pdf)));
      } catch (e) {
        out.skipped.push({ sample: f.sample, reason: e instanceof Error ? e.message : String(e) });
        continue;
      }
      const labels = await labelsFor(f.sample, f.labels);
      out.warnings.push(...checkLabelQuotes(labels, pages).map((p) => `${f.sample} ${p}`));
      out.cases.push({
        name: f.sample,
        docType: f.docType,
        pages,
        llm: {},
        labels,
        footers: [],
        ...(f.formVariant ? { formVariant: f.formVariant } : {}),
      });
    }
  }
  return out;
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

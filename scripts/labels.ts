import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ConvexHttpClient } from "convex/browser";
import type { PaginationResult } from "convex/server";
import { CONFIG } from "../src/config";
import { exportLabelFiles, labelFileName, toCandidate, type GoldenRow } from "../src/lib/golden";
import { loadLabelFiles } from "../src/lib/goldenLoad";
import { api } from "../convex/_generated/api";
import type { Doc } from "../convex/_generated/dataModel";
import { scriptEnv } from "./env";

const dir = join(import.meta.dirname, "..", "fixtures", "labels");
const mode = process.argv[2];
const url = scriptEnv.CONVEX_URL;
if (!url) throw new Error("Set CONVEX_URL to your Convex URL.");
const client = new ConvexHttpClient(url);

function serviceToken(): string {
  const token = scriptEnv.EVAL_INGEST_TOKEN;
  if (!token) throw new Error("Set EVAL_INGEST_TOKEN to the same value as in the Convex environment.");
  return token;
}

async function importDrafts(): Promise<void> {
  const token = serviceToken();
  const files = loadLabelFiles(dir).map((f) => ({
    sample: f.sample,
    docType: f.docType,
    ...(f.note === undefined ? {} : { note: f.note }),
    labels: f.labels.map(toCandidate),
  }));
  const res = await client.mutation(api.golden.importDrafts, { token, files });
  console.log(`Imported ${res.inserted} draft labels. Skipped ${res.skipped} that exist already.`);
}

async function fetchVerified(): Promise<GoldenRow[]> {
  const token = serviceToken();
  const rows: GoldenRow[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < CONFIG.limits.maxGoldenExportPages; page++) {
    const res: PaginationResult<Doc<"goldenLabels">> = await client.query(api.golden.verifiedPage, { token, cursor });
    rows.push(...res.page);
    if (res.isDone) return rows;
    cursor = res.continueCursor;
  }
  throw new Error("Stopped at the page limit. Raise maxGoldenExportPages to export more labels.");
}

async function exportVerified(): Promise<void> {
  const files = exportLabelFiles(await fetchVerified(), loadLabelFiles(dir));
  mkdirSync(dir, { recursive: true });
  for (const f of files) {
    writeFileSync(join(dir, labelFileName(f.sample)), `${JSON.stringify(f, null, 2)}\n`);
    console.log(`Wrote ${f.sample}: ${f.labels.length} labels.`);
  }
  if (files.length === 0) console.log("No verified labels in Convex. No file changed.");
}

if (mode === "import") await importDrafts();
else if (mode === "export") await exportVerified();
else throw new Error("Use: tsx scripts/labels.ts import|export");

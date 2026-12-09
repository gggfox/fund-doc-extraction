import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { scriptEnv } from "./env";
import { parseManifest, SAMPLE_LIMITS, type Sample } from "./samplesManifest";

const run = promisify(execFile);
const root = join(import.meta.dirname, "..");
const outDir = join(root, "fixtures", "local");
const USER_AGENT = "fund-doc-extraction sample-fetch admin@example.com";

const CHROME_CANDIDATES = [
  scriptEnv.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].filter((p): p is string => Boolean(p));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function download(url: string): Promise<Buffer> {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "*/*" },
    signal: AbortSignal.timeout(SAMPLE_LIMITS.timeoutMs),
  });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > SAMPLE_LIMITS.maxBytes) throw new Error(`file is ${declared} bytes, over the limit`);
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of res.body) {
    total += chunk.length;
    if (total > SAMPLE_LIMITS.maxBytes) throw new Error("file is over the size limit");
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

async function htmlToPdf(htmlPath: string, pdfPath: string, chrome: string): Promise<void> {
  const profile = mkdtempSync(join(tmpdir(), "sample-fetch-"));
  try {
    await run(
      chrome,
      [
        "--headless=new",
        `--user-data-dir=${profile}`,
        `--print-to-pdf=${pdfPath}`,
        "--no-pdf-header-footer",
        pathToFileURL(htmlPath).href,
      ],
      { timeout: SAMPLE_LIMITS.chromeTimeoutMs },
    );
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
}

async function fetchSample(s: Sample, chrome: string | undefined): Promise<string> {
  const isPdf = new URL(s.url).pathname.endsWith(".pdf");
  const pdfPath = join(outDir, `${s.name}.pdf`);
  const htmlPath = join(outDir, `${s.name}.html`);
  if (existsSync(pdfPath) || (!isPdf && existsSync(htmlPath))) return "skipped (exists)";
  const body = await download(s.url);
  if (isPdf) {
    await writeFile(pdfPath, body);
    return "saved pdf";
  }
  await writeFile(htmlPath, body);
  if (!chrome) return "saved html (Chrome not found)";
  await htmlToPdf(htmlPath, pdfPath, chrome);
  rmSync(htmlPath);
  return "saved pdf";
}

async function main(): Promise<void> {
  const manifest = parseManifest(JSON.parse(readFileSync(join(root, "fixtures", "samples.manifest.json"), "utf8")));
  const chrome = CHROME_CANDIDATES.find((p) => existsSync(p));
  await mkdir(outDir, { recursive: true });
  let failed = 0;
  for (const [i, s] of manifest.samples.entries()) {
    if (i > 0) await sleep(SAMPLE_LIMITS.delayMs);
    try {
      console.log(`${s.name}: ${await fetchSample(s, chrome)}`);
    } catch (e) {
      failed++;
      console.error(`${s.name}: failed (${e instanceof Error ? e.message : String(e)})`);
    }
  }
  process.exit(failed > 0 ? 1 : 0);
}

await main();

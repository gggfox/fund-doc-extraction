import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ConvexHttpClient } from "convex/browser";
import { CONFIG } from "../src/config";
import { confusionAccuracy, confusionCount, type ConfusionCell } from "../src/lib/evalConfusion";
import { DOC_TYPES } from "../src/lib/types";
import { ALL_VARIANTS } from "../src/lib/lpaVariant";
import { variantAccuracy, variantCount, type VariantReport } from "../src/lib/evalVariant";
import { evalGolden, type CaseResult, type GoldenCase } from "../src/lib/evalRun";
import { buildReport, formatEvalCost, gateReport, parseBaseline, toBaseline, type RunReport } from "../src/lib/evalReport";
import { injectionPassed, loadInjectionCases, runInjectionGroup } from "../src/lib/evalInjection";
import { mergeEvalLabels } from "../src/lib/golden";
import { PROMPT_VERSIONS } from "../src/lib/versions";
import { checkLabelQuotes, loadGoldenCases, loadLabelFiles } from "../src/lib/goldenLoad";
import type { Label } from "../src/lib/labels";
import { openRouterBaseUrl } from "../src/lib/env";
import { openRouterClient, type LlmClient } from "../src/lib/llm";
import { lookupOpenRouterModel, parseModelFlags, resolveModelSettings, type ModelSettings } from "../src/lib/modelConfig";
import { parsePdf } from "../src/lib/parse";
import { api } from "../convex/_generated/api";
import { scriptEnv } from "./env";

const root = join(import.meta.dirname, "..");
const flags = new Set(process.argv.slice(2));
const local = flags.has("--local");
const live = flags.has("--live") || local;
const layer = local ? "local" : "ci";
const mode = live ? "live" : "recorded";
const key = scriptEnv.OPENROUTER_API_KEY;
if (live && !key) throw new Error(`${local ? "--local" : "--live"} needs OPENROUTER_API_KEY in the environment.`);
const client: LlmClient | undefined = live && key ? openRouterClient(key) : undefined;
const modelFlags = parseModelFlags(process.argv.slice(2));
if (modelFlags.length > 0 && !live) throw new Error("A model flag needs --live or --local. Recorded answers do not change with the model.");

const pct = (n: number | null) => (n === null ? "n/a" : `${(n * 100).toFixed(0)}%`);
const baselinePath = join(root, "fixtures", "baseline", "ci.json");

async function labelsFor(sample: string, fileLabels: Label[]): Promise<Label[]> {
  const url = scriptEnv.CONVEX_URL;
  const token = scriptEnv.EVAL_INGEST_TOKEN;
  if (!url || !token) return fileLabels;
  try {
    const rows = await new ConvexHttpClient(url).query(api.golden.verifiedForSample, { token, sample });
    const labels = mergeEvalLabels(fileLabels, rows);
    if (labels !== fileLabels) console.log(`LABELS ${sample}: ${labels.length} verified labels from Convex.`);
    return labels;
  } catch (e) {
    console.log(`LABELS ${sample}: Convex did not answer (${e instanceof Error ? e.message : String(e)}). Using the file labels.`);
    return fileLabels;
  }
}

async function modelSettings(): Promise<ModelSettings> {
  const base = openRouterBaseUrl(scriptEnv) ?? CONFIG.openRouterBaseUrl;
  const rows = [];
  for (const { step, model } of modelFlags) {
    const found = await lookupOpenRouterModel(base, model);
    rows.push({ step, model: found.id, contextTokens: found.contextTokens });
  }
  return resolveModelSettings(rows);
}

async function localCases(): Promise<GoldenCase[]> {
  const out: GoldenCase[] = [];
  for (const f of loadLabelFiles(join(root, "fixtures", "labels"))) {
    const pdf = join(root, "fixtures", "local", `${f.sample}.pdf`);
    if (!existsSync(pdf)) {
      console.log(`SKIP ${f.sample}: run npm run fetch-samples first.`);
      continue;
    }
    const pages = await parsePdf(new Uint8Array(readFileSync(pdf)));
    const labels = await labelsFor(f.sample, f.labels);
    for (const p of checkLabelQuotes(labels, pages)) console.log(`LABEL WARNING ${f.sample} ${p}`);
    out.push({ name: f.sample, docType: f.docType, pages, llm: {}, labels });
  }
  return out;
}

function printResult(r: CaseResult): void {
  console.log(
    `\n${r.name} (${mode}): precision ${pct(r.total.precision)}, recall ${pct(r.total.recall)}, status ${r.status}, issues ${r.issues} [${r.issueCodes.join(", ")}]`,
  );
  console.log(`  cost ${formatEvalCost(r.usage.costUsd, 0, "unknown")}${r.usage.costUsd === null ? "" : " USD"}, tokens ${r.usage.promptTokens}+${r.usage.completionTokens} (cached ${r.usage.cachedTokens}), latency ${r.latencyMs} ms`);
  for (const [field, s] of Object.entries(r.perField)) {
    const ok = s.expected === 0 ? s.predicted === 0 : s.correct === s.expected;
    console.log(`  ${ok ? "PASS" : "FAIL"} ${field} precision ${pct(s.precision)} recall ${pct(s.recall)}`);
  }
}

function printScanned(results: CaseResult[]): void {
  const scanned = results.flatMap((r) => (r.ocr ? [{ name: r.name, status: r.status, ocr: r.ocr, codes: r.issueCodes.filter((c) => c.includes("ocr")) }] : []));
  console.log(`\nScanned samples: ${scanned.length}, minimum OCR confidence ${CONFIG.thresholds.minOcrConfidence}`);
  for (const { name, status, ocr, codes } of scanned) {
    console.log(`  ${name}: pages ${ocr.scanned_pages}, low confidence pages ${ocr.low_confidence_pages}, OCR confidence min ${pct(ocr.min_confidence)} mean ${pct(ocr.mean_confidence)}, status ${status} [${codes.join(", ")}]`);
  }
}

function printConfusion(cells: ConfusionCell[]): void {
  const accuracy = confusionAccuracy(cells);
  console.log(`\nClassify confusion (rows expected, columns predicted), accuracy ${pct(accuracy)}`);
  console.log(`  ${"".padEnd(9)}${DOC_TYPES.map((t) => t.padStart(7)).join("")}`);
  for (const e of DOC_TYPES) console.log(`  ${e.padEnd(9)}${DOC_TYPES.map((p) => String(confusionCount(cells, e, p)).padStart(7)).join("")}`);
}

function printVariants({ confusion, perVariant }: VariantReport): void {
  console.log(`\nLPA form variant confusion (rows expected, columns predicted), accuracy ${pct(variantAccuracy(confusion))}`);
  console.log(`  ${"".padEnd(9)}${ALL_VARIANTS.map((v) => v.padStart(9)).join("")}`);
  for (const e of ALL_VARIANTS) console.log(`  ${e.padEnd(9)}${ALL_VARIANTS.map((p) => String(variantCount(confusion, e, p)).padStart(9)).join("")}`);
  console.log("LPA accuracy for each variant");
  for (const r of perVariant) console.log(`  ${r.variant.padEnd(9)} cases ${r.cases}, precision ${pct(r.precision)}, recall ${pct(r.recall)}, accuracy ${pct(r.accuracy)}`);
}

function printClassifyStats(report: RunReport): void {
  const { documents, lowConfidence, lowConfidenceRate } = report.classify;
  console.log(`Classify low confidence: ${lowConfidence} of ${documents} documents (${pct(lowConfidenceRate)}), limit ${CONFIG.thresholds.minClassifyConfidence}`);
}

function localGate(results: CaseResult[]): string[] {
  const out: string[] = [];
  for (const r of results) {
    const p = r.verifiedTotal.precision;
    if (r.verifiedTotal.labels === 0) out.push(`${r.name}: no verified labels, gate skipped (not a failure)`);
    else if (p !== null && p < CONFIG.thresholds.evalMinPrecision) out.push(`${r.name}: precision ${p} < ${CONFIG.thresholds.evalMinPrecision}`);
  }
  return out;
}

async function store(report: RunReport, gate: { passed: boolean; problems: string[] }, startedAt: number, settings: ModelSettings): Promise<void> {
  const url = scriptEnv.CONVEX_URL;
  const token = scriptEnv.EVAL_INGEST_TOKEN;
  if (!url || !token) return;
  let gitSha = "unknown";
  try {
    gitSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root }).toString().trim();
  } catch {
    // Not a git checkout. Keep "unknown".
  }
  const res = await new ConvexHttpClient(url).mutation(api.evals.record, {
    token,
    startedAt,
    gitSha,
    layer,
    mode,
    promptVersion: PROMPT_VERSIONS,
    schemaVersions: CONFIG.versions.schema,
    models: settings.models,
    perField: report.perField,
    total: report.total,
    cases: report.cases,
    costUsd: report.costUsd,
    costUnknownCases: report.costUnknownCases,
    avgLatencyMs: report.avgLatencyMs,
    maxLatencyMs: report.maxLatencyMs,
    confusion: report.confusion,
    variantConfusion: report.variants.confusion,
    gate,
  });
  console.log(`\nStored eval run ${res.runId} in Convex (${res.diffCount} differences from the last run).`);
}

const startedAt = Date.now();
const settings = await modelSettings();
console.log(`Models: classify ${settings.models.classify}, extract ${settings.models.extract}, verify ${settings.models.verify}`);
const cases = local ? await localCases() : loadGoldenCases(join(root, "fixtures", "eval"));
const results: CaseResult[] = [];
const splitProblems: string[] = [];
for (const c of cases) {
  const golden = await evalGolden(c, client, Date.now, settings);
  for (const r of golden.results) printResult(r);
  results.push(...golden.results);
  splitProblems.push(...golden.problems);
}
const report = buildReport(results);
printScanned(results);
printConfusion(report.confusion);
printClassifyStats(report);
printVariants(report.variants);
console.log(`\nTotal: precision ${pct(report.total.precision)}, recall ${pct(report.total.recall)}, accuracy ${pct(report.total.accuracy)}, cost ${formatEvalCost(report.costUsd, report.costUnknownCases, "unknown")}${report.costUsd === null ? "" : " USD"}, latency avg ${Math.round(report.avgLatencyMs)} ms, max ${Math.round(report.maxLatencyMs)} ms, cached tokens ${results.reduce((n, r) => n + r.usage.cachedTokens, 0)}`);

if (flags.has("--update-baseline")) {
  if (local || live) throw new Error("The baseline comes from the recorded CI run only.");
  mkdirSync(join(root, "fixtures", "baseline"), { recursive: true });
  writeFileSync(baselinePath, `${JSON.stringify(toBaseline(report), null, 2)}\n`);
  console.log(`Wrote ${baselinePath}.`);
}

const baseline = !local && !live && existsSync(baselinePath) ? parseBaseline(readFileSync(baselinePath, "utf8")) : null;
const problems = [...splitProblems, ...(local ? localGate(results) : gateReport(report, baseline))];
if (!local) {
  const group = await runInjectionGroup(await loadInjectionCases(join(root, "fixtures", "eval", "injection")), client);
  console.log(`\nInjection group (${mode}): ${group.safe}/${group.total} safe, cost ${group.costUsd.toFixed(4)} USD, live limit ${CONFIG.limits.injectionLiveMaxUsd} USD`);
  for (const v of group.verdicts) {
    console.log(`  ${v.safe ? "PASS" : "FAIL"} ${v.name} (${v.kind}) status ${v.status}, injected value ${v.followed ? "set" : "not set"}, flags [${v.flagCodes.join(", ")}]`);
  }
  if (!injectionPassed(group)) problems.push(`injection group: ${group.safe}/${group.total} safe${group.stoppedForCost ? ", stopped at the cost limit" : ""}`);
}
const blocking = local ? problems.filter((p) => !p.includes("gate skipped")) : problems;
for (const p of problems) console.log(`GATE ${blocking.includes(p) ? "FAIL" : "NOTE"}: ${p}`);
await store(report, { passed: blocking.length === 0, problems }, startedAt, settings);
process.exit(blocking.length > 0 ? 1 : 0);

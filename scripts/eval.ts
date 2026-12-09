import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { CONFIG } from "../src/config";
import { gate } from "../src/lib/evalMetrics";
import { evalCase, type GoldenCase } from "../src/lib/evalRun";
import { openRouterClient } from "../src/lib/llm";
import { scriptEnv } from "./env";

const dir = join(import.meta.dirname, "..", "fixtures", "eval");
const live = process.argv.includes("--live");
const key = scriptEnv.OPENROUTER_API_KEY;
if (live && !key) throw new Error("--live needs OPENROUTER_API_KEY in the environment.");

const cases = readdirSync(dir)
  .filter((f) => f.endsWith(".json"))
  .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as GoldenCase);

const pct = (n: number | null) => (n === null ? "n/a" : `${(n * 100).toFixed(0)}%`);
const min = { precision: CONFIG.thresholds.evalMinPrecision, recall: CONFIG.thresholds.evalMinRecall };
let failed = false;
for (const c of cases) {
  const r = await evalCase(c, live && key ? openRouterClient(key) : undefined);
  console.log(`\n${r.name} (${live ? "live" : "recorded"}): precision ${pct(r.total.precision)}, recall ${pct(r.total.recall)}, status ${r.status}, issues ${r.issues}`);
  for (const [field, s] of Object.entries(r.perField)) {
    console.log(`  ${s.correct === s.expected ? "PASS" : "FAIL"} ${field} precision ${pct(s.precision)} recall ${pct(s.recall)}`);
  }
  const problems = gate(r.total, min);
  for (const p of problems) console.log(`  GATE FAIL: ${p}`);
  if (problems.length > 0) failed = true;
}
process.exit(failed ? 1 : 0);

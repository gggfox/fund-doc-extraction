import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { evalCase, type GoldenCase } from "../src/lib/evalRun";
import { openRouterClient } from "../src/lib/llm";

const MIN_ACCURACY = 1;
const dir = join(import.meta.dirname, "..", "fixtures", "eval");
const live = process.argv.includes("--live");
const key = process.env.OPENROUTER_API_KEY;
if (live && !key) throw new Error("--live needs OPENROUTER_API_KEY in the environment.");

const cases = readdirSync(dir)
  .filter((f) => f.endsWith(".json"))
  .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as GoldenCase);

let failed = false;
for (const c of cases) {
  const r = await evalCase(c, live ? openRouterClient(key!) : undefined);
  console.log(`\n${r.name} (${live ? "live" : "recorded"}): accuracy ${(r.accuracy * 100).toFixed(0)}%, status ${r.status}, issues ${r.issues}`);
  for (const [field, ok] of Object.entries(r.perField)) console.log(`  ${ok ? "PASS" : "FAIL"} ${field}`);
  if (r.accuracy < MIN_ACCURACY) failed = true;
}
process.exit(failed ? 1 : 0);

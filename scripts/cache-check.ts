import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { CONFIG } from "../src/config";
import { extractRequest } from "../src/lib/extract";
import { cachedShare } from "../src/lib/costRollup";
import { openRouterClient, type LlmUsage } from "../src/lib/llm";
import { scriptEnv } from "./env";

const { cacheCheckMaxUsd, cacheCheckMaxCalls } = CONFIG.limits;
const file = join(process.cwd(), "fixtures", "eval", "synthetic-lpa.md");
const context = readFileSync(file, "utf8");
const def = { schema: z.object({ fundName: z.string().nullable() }), instructions: "Give the fund name from the document." };
const key = scriptEnv.OPENROUTER_API_KEY;
if (!key) throw new Error("cache-check needs OPENROUTER_API_KEY in the environment.");
const client = openRouterClient(key);

const usages: LlmUsage[] = [];
let spent = 0;
for (let run = 1; run <= cacheCheckMaxCalls; run++) {
  if (spent >= cacheCheckMaxUsd) throw new Error(`Cost limit of ${cacheCheckMaxUsd} USD reached. Stop.`);
  const r = await client.completeJson(extractRequest(context, def, "cache_check"));
  usages.push(r.usage);
  spent += r.usage.costUsd ?? 0;
  console.log(`run ${run}: prompt ${r.usage.promptTokens}, cached ${r.usage.cachedTokens}, cost ${r.usage.costUsd} USD`);
}
const [first, second] = usages;
if (!first || !second) throw new Error("Missing usage.");
const share = cachedShare(second);
const saved = (first.costUsd ?? 0) - (second.costUsd ?? 0);
console.log(`cache hit rate on run 2: ${share === null ? "unknown" : `${(share * 100).toFixed(1)}%`}, cost saved ${saved.toFixed(6)} USD, total ${spent.toFixed(6)} of ${cacheCheckMaxUsd} USD limit`);
if (second.cachedTokens <= 0) {
  console.error("FAIL: run 2 has no cached tokens. Check the provider cache rules and the minimum prompt size.");
  process.exit(1);
}

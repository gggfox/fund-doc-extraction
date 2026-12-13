import { pathToFileURL } from "node:url";
import { z } from "zod";
import { CONFIG } from "../src/config";
import { MODEL_STEPS } from "../src/lib/modelConfig";

const ListSchema = z.object({ data: z.array(z.object({ id: z.string() })).max(CONFIG.limits.maxOpenRouterModels) });

export function configuredModelIds(): string[] {
  return [...new Set(MODEL_STEPS.flatMap((step) => [CONFIG.models[step], ...CONFIG.modelFallbacks[step]]))];
}

export function unlistedIds(payload: unknown, ids: readonly string[]): string[] {
  const listed = new Set(ListSchema.parse(payload).data.map((m) => m.id));
  return ids.filter((id) => !listed.has(id));
}

async function main(): Promise<number> {
  const res = await fetch(`${CONFIG.openRouterBaseUrl}/models`, { signal: AbortSignal.timeout(CONFIG.limits.llmTimeoutMs) });
  if (!res.ok) {
    console.error(`OpenRouter model list failed with HTTP ${res.status}.`);
    return 2;
  }
  const ids = configuredModelIds();
  const missing = unlistedIds(await res.json(), ids);
  if (missing.length > 0) {
    console.error(`OpenRouter does not list these configured models: ${missing.join(", ")}`);
    return 1;
  }
  console.log(`All ${ids.length} configured models are listed on OpenRouter.`);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  process.exitCode = await main();
}

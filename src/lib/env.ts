import { z } from "zod";
import { CONFIG } from "../config";

const EnvSchema = z.object({
  OPENROUTER_API_KEY: z.string().min(1).optional(),
  OPENROUTER_BASE_URL: z.url({ protocol: /^https?$/ }).optional(),
  DOCLING_URL: z.url({ protocol: /^https?$/ }).optional(),
  DOCLING_TOKEN: z.string().min(16).optional(),
  CONVEX_URL: z.url().optional(),
  CONVEX_CLOUD_URL: z.url().optional(),
  CONVEX_SITE_URL: z.url().optional(),
  EVAL_INGEST_TOKEN: z.string().min(16).optional(),
  MALWARE_SCANNER_URL: z.url({ protocol: /^https?$/ }).optional(),
  MALWARE_SCANNER_API_KEY: z.string().min(16).optional(),
  MALWARE_SCAN: z.enum(["on", "off"]).default("on"),
  POSTHOG_API_KEY: z.string().min(1).optional(),
  POSTHOG_HOST: z.url({ protocol: /^https$/ }).default("https://us.i.posthog.com"),
  ENVIRONMENT: z.string().default("development"),
  COMMIT_HASH: z.string().default("unknown"),
  CHROME_PATH: z.string().min(1).optional(),
});

export const ENV_KEYS: readonly string[] = Object.keys(EnvSchema.shape);

export type Env = z.infer<typeof EnvSchema>;

export function readEnv(source: Record<string, string | undefined>): Env {
  const clean = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== undefined && v !== ""));
  const parsed = EnvSchema.safeParse(clean);
  if (!parsed.success) {
    const names = [...new Set(parsed.error.issues.map((i) => String(i.path[0])))];
    throw new Error(`Invalid environment variables: ${names.join(", ")}.`);
  }
  if (parsed.data.OPENROUTER_BASE_URL && parsed.data.ENVIRONMENT === "production") {
    throw new Error("Invalid environment variables: OPENROUTER_BASE_URL. It must not be set when ENVIRONMENT is production.");
  }
  if (parsed.data.MALWARE_SCANNER_URL?.startsWith("http:") && parsed.data.ENVIRONMENT !== "e2e") {
    throw new Error("Invalid environment variables: MALWARE_SCANNER_URL. It must use https unless ENVIRONMENT is e2e.");
  }
  return parsed.data;
}

export function openRouterBaseUrl(env: Env): string | undefined {
  return env.OPENROUTER_BASE_URL?.replace(/\/+$/, "");
}

export function requireOpenRouterKey(env: Env): string {
  if (!env.OPENROUTER_API_KEY) throw new Error("OPENROUTER_API_KEY is not set in the Convex environment.");
  return env.OPENROUTER_API_KEY;
}

export function doclingConfig(env: Env): { url: string; token: string } | null {
  if (!env.DOCLING_URL) return null;
  if (!env.DOCLING_TOKEN) throw new Error("DOCLING_TOKEN is not set in the Convex environment.");
  return { url: env.DOCLING_URL.replace(/\/+$/, ""), token: env.DOCLING_TOKEN };
}

export type ScanSettings = { url: string; apiKey: string } | "off";

export function scanSettings(env: Env): ScanSettings {
  if (env.MALWARE_SCAN === "off") {
    if (env.ENVIRONMENT === "production") throw new Error("MALWARE_SCAN=off is not allowed in production.");
    return "off";
  }
  if (!env.MALWARE_SCANNER_API_KEY) throw new Error("MALWARE_SCANNER_API_KEY is not set in the Convex environment.");
  return { url: env.MALWARE_SCANNER_URL ?? CONFIG.scan.defaultUrl, apiKey: env.MALWARE_SCANNER_API_KEY };
}

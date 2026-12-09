import { z } from "zod";

const list = z
  .string()
  .default("")
  .transform((v) => v.split(",").map((s) => s.trim()).filter((s) => s !== ""));

const Schema = z.object({
  E2E_PORT: z.coerce.number().int().min(1).max(65535).default(3107),
  E2E_STUB_PORT: z.coerce.number().int().min(1).max(65535).default(4010),
  E2E_BASE_URL: z.string().optional(),
  E2E_CONVEX_URL: z.string().optional(),
  E2E_EVAL_TOKEN: z.string().default("e2e-eval-ingest-token"),
  E2E_TARGET_KIND: z.enum(["local", "preview"]).default("local"),
  E2E_PRODUCTION_URLS: list,
  CI: z.string().optional(),
});

export type E2EEnv = z.infer<typeof Schema>;

export function readE2EEnv(source: Record<string, string | undefined> = process.env): E2EEnv {
  const clean = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== undefined && v !== ""));
  return Schema.parse(clean);
}

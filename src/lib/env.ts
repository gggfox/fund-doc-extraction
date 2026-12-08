import { z } from "zod";

const EnvSchema = z.object({
  OPENROUTER_API_KEY: z.string().min(1).optional(),
  POSTHOG_API_KEY: z.string().min(1).optional(),
  POSTHOG_HOST: z.url({ protocol: /^https$/ }).default("https://us.i.posthog.com"),
  ENVIRONMENT: z.string().default("development"),
  COMMIT_HASH: z.string().default("unknown"),
});

export type Env = z.infer<typeof EnvSchema>;

export function readEnv(source: Record<string, string | undefined>): Env {
  const clean = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== undefined && v !== ""));
  const parsed = EnvSchema.safeParse(clean);
  if (!parsed.success) {
    const names = [...new Set(parsed.error.issues.map((i) => String(i.path[0])))];
    throw new Error(`Invalid environment variables: ${names.join(", ")}.`);
  }
  return parsed.data;
}

export function requireOpenRouterKey(env: Env): string {
  if (!env.OPENROUTER_API_KEY) throw new Error("OPENROUTER_API_KEY is not set in the Convex environment.");
  return env.OPENROUTER_API_KEY;
}

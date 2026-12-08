import { z } from "zod";

export const SAMPLE_LIMITS = {
  maxFiles: 10,
  maxBytes: 15 * 1024 * 1024,
  timeoutMs: 30_000,
  delayMs: 1_000,
  chromeTimeoutMs: 120_000,
} as const;

export const ALLOWED_HOSTS = ["www.sec.gov", "www.irs.gov"] as const;

export const DOC_TYPES = ["lpa", "amended_lpa", "management_agreement", "form"] as const;

const sampleSchema = z.object({
  name: z.string().regex(/^[a-z0-9][a-z0-9_-]*$/, "name must be lowercase letters, digits, - or _"),
  url: z.url().refine((u) => {
    const parsed = new URL(u);
    return parsed.protocol === "https:" && (ALLOWED_HOSTS as readonly string[]).includes(parsed.hostname);
  }, `url must use https and one of: ${ALLOWED_HOSTS.join(", ")}`),
  docType: z.enum(DOC_TYPES),
  notes: z.string().max(300),
});

export const manifestSchema = z
  .object({ samples: z.array(sampleSchema).min(1).max(SAMPLE_LIMITS.maxFiles) })
  .refine((m) => new Set(m.samples.map((s) => s.name)).size === m.samples.length, {
    message: "sample names must be unique",
    path: ["samples"],
  });

export type SampleManifest = z.infer<typeof manifestSchema>;
export type Sample = SampleManifest["samples"][number];

export function parseManifest(raw: unknown): SampleManifest {
  return manifestSchema.parse(raw);
}

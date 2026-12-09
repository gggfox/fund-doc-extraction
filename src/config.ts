export const CONFIG = {
  openRouterBaseUrl: "https://openrouter.ai/api/v1",
  models: {
    classify: "openai/gpt-4o-mini",
    extract: "openai/gpt-4o",
  },
  limits: {
    maxModelIdChars: 100,
    maxOpenRouterModels: 5_000,
    maxFileBytes: 20 * 1024 * 1024,
    maxPages: 150,
    maxPageChars: 20_000,
    charsPerToken: 3.5,
    promptOverheadTokens: 8_000,
    retrievalFrontChars: 6_000,
    retrievalMaxSections: 200,
    maxGuardsPerStep: 40,
    maxStepRows: 50,
    activeJobs: 20,
    maxEvalFields: 200,
    maxEvalCases: 100,
    maxEvalDiffs: 200,
    maxEvalProblems: 50,
    listEvalRuns: 30,
    classifyPages: 2,
    classifyChars: 6_000,
    maxOutputTokens: 4_000,
    llmTimeoutMs: 60_000,
    llmHttpRetries: 2,
    llmRetryBaseMs: 1_000,
    doclingTimeoutMs: 570_000,
    doclingHttpRetries: 1,
    doclingRetryBaseMs: 2_000,
    extractValidationRetries: 1,
    maxTokensPerDoc: 200_000,
    maxCostUsdPerDoc: 1,
    workflowParallelism: 5,
    maxEvidenceRows: 500,
    maxEvalCasesPerDoc: 200,
    eventTimeoutMs: 3_000,
    eventErrorChars: 500,
    listJobs: 50,
    fuzzyMaxQuoteChars: 500,
    fuzzyMaxWindows: 2_000,
    scanTimeoutMs: 130_000,
  },
  pricesUsdPerMillionTokens: new Map<string, { input: number; output: number }>([
    ["openai/gpt-4o-mini", { input: 0.15, output: 0.6 }],
    ["openai/gpt-4o", { input: 2.5, output: 10 }],
  ]),
  contextTokens: new Map<string, number>([
    ["openai/gpt-4o-mini", 128_000],
    ["openai/gpt-4o", 128_000],
  ]),
  versions: {
    prompt: "2026-12-09.1",
    schema: { w9: 1, lpa: 1 },
  },
  scan: {
    defaultUrl: "https://scan.gggfox.com",
    allowedTypes: ["application/pdf", "image/png", "image/jpeg"],
  },
  retries: {
    scan: { maxAttempts: 5, initialBackoffMs: 5_000, base: 2 },
    parse: { maxAttempts: 2, initialBackoffMs: 1_000, base: 2 },
    classify: { maxAttempts: 3, initialBackoffMs: 2_000, base: 2 },
    evidence: { maxAttempts: 2, initialBackoffMs: 500, base: 2 },
    extract: { maxAttempts: 3, initialBackoffMs: 2_000, base: 2 },
    verify: { maxAttempts: 2, initialBackoffMs: 500, base: 2 },
  },
  thresholds: {
    minClassifyConfidence: 0.7,
    minFieldConfidence: 0.6,
    minQuoteSimilarity: 0.9,
    evalMinPrecision: 1,
    evalMinRecall: 0.8,
  },
  rules: {
    maxFeePct: 5,
    maxCarryPct: 50,
    maxHurdlePct: 25,
  },
} as const;

export type Config = typeof CONFIG;

export function schemaVersionOf(docType: string): number {
  return Object.entries(CONFIG.versions.schema).find(([key]) => key === docType)?.[1] ?? 0;
}

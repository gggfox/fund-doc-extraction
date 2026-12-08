export const CONFIG = {
  openRouterBaseUrl: "https://openrouter.ai/api/v1",
  models: {
    classify: "openai/gpt-4o-mini",
    extract: "openai/gpt-4o",
  },
  limits: {
    maxFileBytes: 20 * 1024 * 1024,
    maxPages: 100,
    maxPageChars: 20_000,
    maxPromptChars: 120_000,
    classifyPages: 2,
    classifyChars: 6_000,
    maxOutputTokens: 4_000,
    llmTimeoutMs: 60_000,
    llmHttpRetries: 2,
    llmRetryBaseMs: 1_000,
    extractValidationRetries: 1,
    maxTokensPerDoc: 200_000,
    maxCostUsdPerDoc: 1,
    workflowParallelism: 5,
    maxEvidenceRows: 500,
    maxEvalCasesPerDoc: 200,
    listJobs: 50,
    fuzzyMaxQuoteChars: 500,
    fuzzyMaxWindows: 2_000,
  },
  versions: {
    prompt: "2026-12-08.1",
    schema: { w9: 1, lpa: 0 },
  },
  retries: {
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
} as const;

export type Config = typeof CONFIG;

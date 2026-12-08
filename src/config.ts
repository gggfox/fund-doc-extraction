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
    jobMaxAttempts: 3,
    jobRetryBaseMs: 5_000,
    listJobs: 50,
    fuzzyMaxQuoteChars: 500,
    fuzzyMaxWindows: 2_000,
  },
  thresholds: {
    minClassifyConfidence: 0.7,
    minFieldConfidence: 0.6,
    minQuoteSimilarity: 0.9,
  },
} as const;

export type Config = typeof CONFIG;

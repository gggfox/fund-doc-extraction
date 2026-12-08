import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.{ts,tsx}"],
    coverage: {
      provider: "v8",
      include: ["src/lib/**/*.ts"],
      exclude: ["src/lib/schemas/**"],
      thresholds: { statements: 91, branches: 80, functions: 94, lines: 93 },
    },
  },
});

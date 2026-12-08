import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const eslint = new ESLint({ cwd: process.cwd() });

async function rules(code: string, filePath: string): Promise<string[]> {
  const [res] = await eslint.lintText(code, { filePath });
  return (res?.messages ?? []).map((m) => m.ruleId ?? "parse-error");
}

describe("lint canaries", { timeout: 30_000 }, () => {
  it("rejects a Convex import in the pure core", async () => {
    const found = await rules('import { v } from "convex/values";\nexport const x = v;\n', "src/lib/review.ts");
    expect(found).toContain("no-restricted-imports");
  });

  it("rejects a server module import in a route", async () => {
    const found = await rules('import { openRouterClient } from "../lib/llm";\nexport const x = openRouterClient;\n', "src/routes/review.tsx");
    expect(found).toContain("no-restricted-imports");
  });

  it("rejects a server module import in the UI", async () => {
    const found = await rules('import { openRouterClient } from "../lib/llm";\nexport const x = openRouterClient;\n', "src/ui/Badge.tsx");
    expect(found).toContain("no-restricted-imports");
  });

  it("rejects a floating promise", async () => {
    const found = await rules("export async function f() {}\nexport function g() {\n  f();\n}\n", "src/lib/review.ts");
    expect(found).toContain("@typescript-eslint/no-floating-promises");
  });

  it("rejects console.log in the core", async () => {
    const found = await rules('export const f = () => console.log("x");\n', "src/lib/review.ts");
    expect(found).toContain("no-console");
  });
});

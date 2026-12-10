import { describe, expect, it } from "vitest";
import { readE2EEnv } from "../e2e/env";
import { cleanW9, golden, reviewW9 } from "../e2e/fixtures";
import { resolveTarget } from "../e2e/target";
import { recordedClient } from "../src/lib/evalRun";
import { parsePdf } from "../src/lib/parse";
import { runPipeline } from "../src/lib/pipeline";
import { readEnv } from "../src/lib/env";

const env = (o: Record<string, string>) => readE2EEnv(o);

describe("e2e target guard", () => {
  it("accepts a loopback target", () => {
    expect(resolveTarget(env({})).kind).toBe("local");
  });
  it("refuses a production host", () => {
    const e = env({ E2E_TARGET_KIND: "preview", E2E_CONVEX_URL: "https://prod-1.convex.cloud", E2E_PRODUCTION_URLS: "prod-1.convex.cloud" });
    expect(() => resolveTarget(e)).toThrow("production");
  });
  it("refuses a production host given as a URL, in the app address", () => {
    const e = env({ E2E_BASE_URL: "https://app.example.com", E2E_PRODUCTION_URLS: "https://app.example.com/" });
    expect(() => resolveTarget(e)).toThrow("production");
  });
  it("refuses a remote URL for the local target", () => {
    expect(() => resolveTarget(env({ E2E_BASE_URL: "https://x.example.com" }))).toThrow("loopback");
  });
  it("needs a deny list for a preview target", () => {
    expect(() => resolveTarget(env({ E2E_TARGET_KIND: "preview", E2E_CONVEX_URL: "https://p.convex.cloud" }))).toThrow("E2E_PRODUCTION_URLS");
  });
  it("accepts a preview target that is not in the deny list", () => {
    const e = env({ E2E_TARGET_KIND: "preview", E2E_CONVEX_URL: "https://p.convex.cloud", E2E_PRODUCTION_URLS: "prod.convex.cloud" });
    expect(resolveTarget(e).convexUrl).toBe("https://p.convex.cloud");
  });
});

describe("e2e fixtures", () => {
  it("the synthetic clean W-9 completes the pipeline", async () => {
    const pages = await parsePdf(new Uint8Array(cleanW9()));
    const r = await runPipeline(pages, recordedClient(golden));
    expect(r.status).toBe("complete");
  });
  it("the review W-9 goes to review", async () => {
    const pages = await parsePdf(new Uint8Array(reviewW9()));
    const r = await runPipeline(pages, recordedClient(golden));
    expect(r.status).toBe("needs_review");
  });
  it("each PDF is unique", () => {
    expect(cleanW9().equals(cleanW9())).toBe(false);
  });
});

describe("OPENROUTER_BASE_URL", () => {
  it("is refused when ENVIRONMENT is production", () => {
    expect(() => readEnv({ OPENROUTER_BASE_URL: "http://127.0.0.1:4010/api/v1", ENVIRONMENT: "production" })).toThrow("OPENROUTER_BASE_URL");
  });
  it("is allowed in other environments", () => {
    expect(readEnv({ OPENROUTER_BASE_URL: "http://127.0.0.1:4010/api/v1", ENVIRONMENT: "e2e" }).OPENROUTER_BASE_URL).toBeDefined();
  });
});

describe("e2e scan stub", () => {
  it("marks only the EICAR file as infected", async () => {
    const { startStub } = await import("../e2e/stub/openrouter");
    const { EICAR } = await import("../e2e/eicar");
    const { eicarPdf } = await import("../e2e/fixtures");
    const server = await startStub(0);
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    const post = async (body: Buffer) => {
      const res = await fetch(`http://127.0.0.1:${port}/v1/scan`, { method: "POST", body: new Blob([new Uint8Array(body)]) });
      return res.json();
    };
    expect(await post(eicarPdf())).toMatchObject({ result: "infected" });
    expect(await post(cleanW9())).toMatchObject({ result: "clean" });
    expect(EICAR).toContain("EICAR-STANDARD-ANTIVIRUS-TEST-FILE");
    server.close();
  });
});

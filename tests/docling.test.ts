import { describe, expect, it, vi } from "vitest";
import { parseWithDocling } from "../src/lib/docling";
import { doclingConfig, readEnv } from "../src/lib/env";

const cfg = { url: "https://docling.example.test", token: "t".repeat(32) };
const bytes = new Uint8Array([37, 80, 68, 70]);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const good = { page_count: 2, pages: [{ page: 1, text: "## 1 Intro\n\nHello", items: [] }, { page: 2, text: "| a |", items: [] }] };

describe("parseWithDocling", () => {
  it("maps the response to pages and sends the bearer token", async () => {
    const fetchFn = vi.fn().mockResolvedValue(json(good));
    const pages = await parseWithDocling(bytes, cfg, fetchFn);
    expect(pages).toEqual([{ page: 1, text: "## 1 Intro\n\nHello" }, { page: 2, text: "| a |" }]);
    const [url, init] = fetchFn.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://docling.example.test/parse");
    expect((init.headers as Record<string, string>)["Authorization"]).toBe(`Bearer ${cfg.token}`);
    expect(init.body).toBeInstanceOf(FormData);
  });

  it("retries once on a 503 and then succeeds", async () => {
    vi.useFakeTimers();
    const fetchFn = vi.fn().mockResolvedValueOnce(json({}, 503)).mockResolvedValueOnce(json(good));
    const run = parseWithDocling(bytes, cfg, fetchFn);
    await vi.runAllTimersAsync();
    expect(await run).toHaveLength(2);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it("does not retry a 401", async () => {
    const fetchFn = vi.fn().mockResolvedValue(json({}, 401));
    await expect(parseWithDocling(bytes, cfg, fetchFn as unknown as typeof fetch)).rejects.toThrow("HTTP 401");
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("stops after the retry limit on network errors", async () => {
    vi.useFakeTimers();
    const fetchFn = vi.fn().mockRejectedValue(new TypeError("fetch failed"));
    const run = parseWithDocling(bytes, cfg, fetchFn);
    const check = expect(run).rejects.toThrow("Docling request failed: TypeError");
    await vi.runAllTimersAsync();
    await check;
    expect(fetchFn).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it("rejects a malformed body", async () => {
    const fetchFn = vi.fn().mockResolvedValue(json({ nope: true }));
    await expect(parseWithDocling(bytes, cfg, fetchFn as unknown as typeof fetch)).rejects.toThrow("unexpected response");
  });
});

describe("doclingConfig", () => {
  it("is null when DOCLING_URL is not set", () => {
    expect(doclingConfig(readEnv({}))).toBeNull();
  });
  it("needs a token when the URL is set", () => {
    expect(() => doclingConfig(readEnv({ DOCLING_URL: "https://d.example.test" }))).toThrow("DOCLING_TOKEN");
  });
  it("trims trailing slashes", () => {
    const c = doclingConfig(readEnv({ DOCLING_URL: "https://d.example.test/", DOCLING_TOKEN: "x".repeat(20) }));
    expect(c?.url).toBe("https://d.example.test");
  });
});

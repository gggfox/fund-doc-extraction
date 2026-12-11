import { describe, expect, it, vi } from "vitest";
import { parseWithDocling } from "../src/lib/docling";
import { doclingConfig, readEnv } from "../src/lib/env";
import { CONFIG } from "../src/config";
import { cleanLayout } from "../src/lib/layout";

const cfg = { url: "https://docling.example.test", token: "t".repeat(32) };
const bytes = new Uint8Array([37, 80, 68, 70]);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const good = { page_count: 2, pages: [{ page: 1, text: "## 1 Intro\n\nHello", items: [] }, { page: 2, text: "| a |", items: [] }] };

describe("parseWithDocling", () => {
  it("maps the response to pages and sends the bearer token", async () => {
    const fetchFn = vi.fn().mockResolvedValue(json(good));
    const { pages } = await parseWithDocling(bytes, cfg, fetchFn);
    expect(pages).toEqual([{ page: 1, text: "## 1 Intro\n\nHello" }, { page: 2, text: "| a |" }]);
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(url).toBe("https://docling.example.test/parse");
    expect(init.headers["Authorization"]).toBe(`Bearer ${cfg.token}`);
    expect(init.body).toBeInstanceOf(FormData);
  });

  it("retries once on a 503 and then succeeds", async () => {
    vi.useFakeTimers();
    const fetchFn = vi.fn().mockResolvedValueOnce(json({}, 503)).mockResolvedValueOnce(json(good));
    const run = parseWithDocling(bytes, cfg, fetchFn);
    await vi.runAllTimersAsync();
    expect((await run).pages).toHaveLength(2);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it("does not retry a 401", async () => {
    const fetchFn = vi.fn().mockResolvedValue(json({}, 401));
    await expect(parseWithDocling(bytes, cfg, fetchFn)).rejects.toThrow("HTTP 401");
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
    await expect(parseWithDocling(bytes, cfg, fetchFn)).rejects.toThrow("unexpected response");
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

describe("parseWithDocling footers", () => {
  const bbox = { l: 10, t: 780, r: 200, b: 795 };
  const footerItem = (text: string) => ({ type: "footer", text, bbox });
  const respond = (pages: unknown[]) => vi.fn().mockResolvedValue(json({ page_count: pages.length, pages }));

  it("keeps the page footer out of the page text and the blocks", async () => {
    const page = { page: 1, text: "Body", width: 600, height: 800, items: [{ type: "text", text: "Body", bbox }, footerItem("Form LPA-A Page 1")] };
    const doc = await parseWithDocling(bytes, cfg, respond([page]));
    expect(doc.footers).toEqual([{ page: 1, text: "Form LPA-A Page 1" }]);
    expect(doc.pages[0]?.text).toBe("Body");
    expect(doc.blocks.map((b) => b.text)).toEqual(["Body"]);
  });

  it("limits the footers for each page and their length", async () => {
    const many = Array.from({ length: CONFIG.limits.maxFootersPerPage + 3 }, (_, i) => footerItem(`f${i}`));
    const long = footerItem("y".repeat(CONFIG.limits.maxFooterChars + 50));
    const doc = await parseWithDocling(bytes, cfg, respond([{ page: 1, text: "", items: [long, ...many] }]));
    expect(doc.footers).toHaveLength(CONFIG.limits.maxFootersPerPage);
    expect(doc.footers?.[0]?.text).toHaveLength(CONFIG.limits.maxFooterChars);
  });

  it("returns an empty list when the page has no footer", async () => {
    const doc = await parseWithDocling(bytes, cfg, respond([{ page: 1, text: "Body", items: [] }]));
    expect(doc.footers).toEqual([]);
  });

  it("survives the layout clean-up", async () => {
    const doc = await parseWithDocling(bytes, cfg, respond([{ page: 1, text: "Body", items: [footerItem("Form LPA-A")] }]));
    expect(cleanLayout(doc).footers).toEqual([{ page: 1, text: "Form LPA-A" }]);
  });
});

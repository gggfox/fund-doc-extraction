import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONFIG } from "../src/config";
import { nextDocStatus } from "../src/lib/docStatus";
import { readEnv, scanSettings } from "../src/lib/env";
import { decideScan, scanFile, type ScanOutcome } from "../src/lib/scan";

const EICAR = ["X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR", "STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"].join("-");
const OPTIONS = { baseUrl: "https://scan.example.test", apiKey: "k".repeat(32) };

const json = (body: unknown, init?: ResponseInit) =>
  new Response(JSON.stringify(body), { headers: { "content-type": "application/json" }, ...init });

function fakeScanner(): typeof fetch {
  return async (_url, init) => {
    const text = await new Response(init?.body).text();
    const sha256 = "a".repeat(64);
    if (text.includes(EICAR)) {
      return json({ result: "infected", signature: "Eicar-Signature", sha256, detectedType: "unknown" });
    }
    const detectedType = text.startsWith("%PDF") ? "application/pdf" : "unknown";
    return json({ result: "clean", signature: null, sha256, detectedType });
  };
}

const scan = (blob: Blob, fetchImpl: typeof fetch = fakeScanner()) => scanFile(blob, { ...OPTIONS, fetchImpl });

describe("scanFile", () => {
  it("passes a clean W-9 PDF", async () => {
    const pdf = new Blob([readFileSync("fixtures/fw9.pdf")]);
    expect((await scan(pdf)).status).toBe("clean");
  });

  it("rejects the EICAR test string and quarantines", async () => {
    const out = await scan(new Blob([EICAR]));
    expect(out).toMatchObject({ status: "rejected", reason: "infected", signature: "Eicar-Signature" });
    const decision = decideScan(out);
    expect(decision.event).toBe("QUARANTINE");
    expect(nextDocStatus("scanning", { type: decision.event })).toBe("quarantined");
  });

  it("rejects a type that is not on the allow-list", async () => {
    const out = await scan(new Blob(["hello"]));
    expect(out).toMatchObject({ status: "rejected", reason: "type_not_allowed" });
  });

  it("rejects a file over the size limit before the call", async () => {
    let called = false;
    const spy: typeof fetch = async () => {
      called = true;
      return json({});
    };
    const out = await scanFile(new Blob(["12345"]), { ...OPTIONS, maxBytes: 4, fetchImpl: spy });
    expect(out).toEqual({ status: "rejected", reason: "file_too_large" });
    expect(called).toBe(false);
  });

  it("rejects when the service answers 413", async () => {
    const out = await scan(new Blob(["x"]), async () => json({ error: "file_too_large" }, { status: 413 }));
    expect(out).toEqual({ status: "rejected", reason: "file_too_large" });
  });

  it.each<[string, typeof fetch, string]>([
    ["scanner down", async () => json({ error: "scanner_unavailable" }, { status: 503, headers: { "retry-after": "30" } }), "scanner_unavailable"],
    ["bad key", async () => json({ error: "unauthorized" }, { status: 401 }), "unauthorized"],
    ["bad body", async () => json({ nope: true }), "bad_response"],
    [
      "network error",
      async () => {
        throw new TypeError("fetch failed");
      },
      "network_error",
    ],
  ])("holds on %s and never passes", async (_n, impl, reason) => {
    const out = await scan(new Blob(["%PDF"]), impl);
    expect(out).toMatchObject({ status: "hold", reason });
    expect(decideScan(out).event).toBe("SCAN_HOLD");
  });

  it("sends the key as a bearer token and the raw bytes", async () => {
    let seen: Headers | undefined;
    await scan(new Blob(["%PDF"]), async (_u, init) => {
      seen = new Headers(init?.headers);
      return json({ result: "clean", signature: null, sha256: "a", detectedType: "application/pdf" });
    });
    expect(seen?.get("authorization")).toBe(`Bearer ${OPTIONS.apiKey}`);
    expect(seen?.get("content-type")).toBe("application/octet-stream");
  });
});

describe("decideScan", () => {
  it("covers each outcome", () => {
    const outcomes: ScanOutcome[] = [
      { status: "clean", sha256: "a", detectedType: "application/pdf" },
      { status: "hold", reason: "x", retryAfterSeconds: null },
      { status: "rejected", reason: "file_too_large" },
    ];
    expect(outcomes.map((o) => decideScan(o).event)).toEqual(["SCAN_CLEAN", "SCAN_HOLD", "QUARANTINE"]);
  });
});

describe("scan limits and settings", () => {
  it("sets a finite retry limit for the scan", () => {
    expect(CONFIG.retries.scan.maxAttempts).toBeGreaterThan(1);
    expect(CONFIG.retries.scan.maxAttempts).toBeLessThan(10);
  });

  it("needs an API key when the scan is on", () => {
    expect(() => scanSettings(readEnv({}))).toThrow("MALWARE_SCANNER_API_KEY");
  });

  it("uses the shared scanner URL by default", () => {
    const env = readEnv({ MALWARE_SCANNER_API_KEY: "k".repeat(32) });
    expect(scanSettings(env)).toEqual({ url: CONFIG.scan.defaultUrl, apiKey: "k".repeat(32) });
  });

  it("allows the scan off outside production only", () => {
    expect(scanSettings(readEnv({ MALWARE_SCAN: "off" }))).toBe("off");
    expect(() => scanSettings(readEnv({ MALWARE_SCAN: "off", ENVIRONMENT: "production" }))).toThrow("production");
  });

  it("accepts an http scanner URL only when ENVIRONMENT is e2e", () => {
    const base = { MALWARE_SCANNER_API_KEY: "k".repeat(32), MALWARE_SCANNER_URL: "http://127.0.0.1:4010" };
    expect(scanSettings(readEnv({ ...base, ENVIRONMENT: "e2e" }))).toEqual({ url: base.MALWARE_SCANNER_URL, apiKey: base.MALWARE_SCANNER_API_KEY });
    expect(() => readEnv({ ...base, ENVIRONMENT: "production" })).toThrow("MALWARE_SCANNER_URL");
    expect(() => readEnv(base)).toThrow("MALWARE_SCANNER_URL");
  });
});

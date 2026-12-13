import { afterEach, describe, expect, it } from "vitest";
import { COPY, EN } from "../src/ui/copy";
import { formatClock, formatConfidence, formatNumber, formatPercent, formatTime, formatUsd } from "../src/ui/format";
import { ES } from "../src/ui/i18n/es";
import { detectLocale, getLocale, INTL_TAG, isLocale, setLocale } from "../src/ui/i18n/locale";

type Leaf = { kind: "string"; text: string } | { kind: "function"; arity: number };

function leaves(node: unknown, path: string, out: Map<string, Leaf>): void {
  if (typeof node === "string") out.set(path, { kind: "string", text: node });
  else if (typeof node === "function") out.set(path, { kind: "function", arity: node.length });
  else if (typeof node === "object" && node !== null) {
    for (const [key, value] of Object.entries(node)) leaves(value, path === "" ? key : `${path}.${key}`, out);
  }
}

function collect(node: unknown): Map<string, Leaf> {
  const out = new Map<string, Leaf>();
  leaves(node, "", out);
  return out;
}

describe("catalog parity", () => {
  const en = collect(EN);
  const es = collect(ES);

  it("has the same keys in en and es", () => {
    expect([...es.keys()].sort()).toEqual([...en.keys()].sort());
  });

  it("has the same kind of value and function arity for each key", () => {
    for (const [path, leaf] of en) {
      const other = es.get(path);
      expect(other?.kind, path).toBe(leaf.kind);
      if (leaf.kind === "function" && other?.kind === "function") expect(other.arity, path).toBe(leaf.arity);
    }
  });

  it("has no empty Spanish text", () => {
    for (const [path, leaf] of es) if (leaf.kind === "string") expect(leaf.text.trim(), path).not.toBe("");
  });

  it("keeps the numbers in the Spanish functions", () => {
    expect(ES.cost.tileScope(30, 12)).toMatch(/12.*30/);
    expect(ES.cost.empty(30)).toContain("30");
    expect(ES.cost.limit(500)).toContain("500");
  });
});

describe("active locale", () => {
  afterEach(() => setLocale("en"));

  it("resolves COPY through the active locale", () => {
    setLocale("en");
    expect(COPY.nav.documents).toBe(EN.nav.documents);
    expect(COPY.cost.limit(5)).toBe(EN.cost.limit(5));
    setLocale("es");
    expect(COPY.nav.documents).toBe(ES.nav.documents);
    expect(COPY.cost.limit(5)).toBe(ES.cost.limit(5));
    expect(Object.keys(COPY.status)).toEqual(Object.keys(EN.status));
  });

  it("keeps a captured sub-object live", () => {
    const status = COPY.status;
    setLocale("es");
    expect(status.approved).toBe(ES.status.approved);
    setLocale("en");
    expect(status.approved).toBe(EN.status.approved);
  });

  it("detects the locale from the stored choice, then from the browser language", () => {
    expect(detectLocale("es", ["en-US"])).toBe("es");
    expect(detectLocale("en", ["es-MX"])).toBe("en");
    expect(detectLocale(null, ["es-MX", "en"])).toBe("es");
    expect(detectLocale(null, ["ES"])).toBe("es");
    expect(detectLocale(null, ["fr-FR"])).toBe("en");
    expect(detectLocale("de", [])).toBe("en");
    expect(isLocale("es")).toBe(true);
    expect(isLocale("de")).toBe(false);
  });

  it("starts in English", () => {
    expect(getLocale()).toBe("en");
  });
});

describe("formatters", () => {
  const at = Date.UTC(2026, 11, 13, 15, 4, 5);

  it("formats a percent by locale", () => {
    expect(formatConfidence(0.856, "en")).toBe("86%");
    expect(formatConfidence(0.856, "es")).toBe("86%");
    expect(formatConfidence(0.856, "es")).toBe(new Intl.NumberFormat(INTL_TAG.es, { style: "percent" }).format(0.856));
  });

  it("formats a percent with one decimal and a fallback", () => {
    expect(formatPercent(0.1234, "n/a", "en")).toBe("12.3%");
    expect(formatPercent(0.5, "n/a", "es")).toBe(new Intl.NumberFormat(INTL_TAG.es, { style: "percent", maximumFractionDigits: 1 }).format(0.5));
    expect(formatPercent(null, "n/a", "en")).toBe("n/a");
  });

  it("formats a cost in US dollars with 4 decimals", () => {
    expect(formatUsd(0.02, "en")).toBe("$0.0200");
    expect(formatUsd(1234.5, "es")).toContain("1,234.5000");
  });

  it("formats a number with the group separator of the locale", () => {
    expect(formatNumber(1234567, "en")).toBe("1,234,567");
    expect(formatNumber(1234567, "es")).toBe("1,234,567");
    expect(formatNumber(1234.5, "en")).toBe("1,234.5");
  });

  it("formats a date and a clock in the language of the locale", () => {
    expect(formatTime(at, "en")).toMatch(/Dec/);
    expect(formatTime(at, "es")).toMatch(/dic/i);
    expect(formatClock(at, "en")).toMatch(/AM|PM/);
    expect(formatClock(at, "es")).not.toMatch(/AM|PM/);
  });

  it("uses the active locale when no locale is passed", () => {
    setLocale("es");
    expect(formatTime(at)).toBe(formatTime(at, "es"));
    setLocale("en");
    expect(formatTime(at)).toBe(formatTime(at, "en"));
  });
});

describe("issue codes", () => {
  it("shows the catalog text for a known code and the server text for an unknown one", async () => {
    const { issueText } = await import("../src/ui/review/issueText");
    setLocale("es");
    expect(issueText({ path: "signed", code: "rule_unsigned", message: "Form is not signed." })).toBe("El formulario no está firmado.");
    expect(issueText({ path: "x", code: "rule_out_of_range", message: "Value 9 is outside 0 to 5." })).toBe("Value 9 is outside 0 to 5.");
    setLocale("en");
  });
});

import { describe, expect, it } from "vitest";
import { evidenceTarget } from "../src/lib/evidenceTarget";
import { boxRect, findQuote, hasText, quoteRects, type PageFrame, type TextRun } from "../src/lib/pdfText";

const line = (str: string, hasEOL = true) => ({ str, hasEOL });
const picked = (runs: { str: string; hasEOL: boolean }[], quote: string) => findQuote(runs, quote).map((s) => runs[s.run]?.str.slice(s.from, s.to));

describe("findQuote", () => {
  it("ignores case and white space", () => {
    expect(picked([line("Name:  Acme   Corp Inc.")], "acme corp inc.")).toEqual(["Acme   Corp Inc."]);
  });

  it("joins runs and lines", () => {
    expect(picked([line("The carry is ", false), line("twenty"), line("percent of profits")], "is twenty percent")).toEqual(["is", "twenty", "percent"]);
  });

  it("matches a table quote with pipes", () => {
    expect(picked([line("Class A", false), line(" ", false), line("2.0%")], "| Class A | 2.0% |")).toEqual(["Class A", "2.0%"]);
  });

  it("matches ligatures, curly quotes and long dashes", () => {
    expect(picked([line("the \u201Cof\uFB01ce\u201D \u2013 main")], 'the "office" - main')).toEqual(["the \u201Cof\uFB01ce\u201D \u2013 main"]);
  });

  it("prefers a whole word over a part of a number", () => {
    const [span] = findQuote([line("120% and 20% of profits")], "20%");
    expect(span).toEqual({ run: 0, from: 9, to: 12 });
  });

  it("uses a part of a word when no whole word matches", () => {
    expect(picked([line("USD120")], "120")).toEqual(["120"]);
  });

  it("treats regex characters as text", () => {
    expect(picked([line("cost (a+b) total")], "(a+b)")).toEqual(["(a+b)"]);
  });

  it("finds nothing for a missing or an empty quote", () => {
    expect(findQuote([line("abc")], "xyz")).toEqual([]);
    expect(findQuote([line("abc")], "  | ")).toEqual([]);
    expect(findQuote([], "abc")).toEqual([]);
  });
});

describe("hasText", () => {
  it("is false for a scanned page", () => {
    expect(hasText([])).toBe(false);
    expect(hasText([line(" ")])).toBe(false);
    expect(hasText([line("a")])).toBe(true);
  });
});

const frame: PageFrame = { width: 200, height: 100, transform: [1, 0, 0, -1, 0, 100] };
const byLength = (run: TextRun, end: number) => end / run.str.length;
const run = (str: string, x: number, y: number): TextRun => ({ str, hasEOL: true, width: str.length * 5, transform: [10, 0, 0, 10, x, y], ascent: 0.8, descent: -0.2 });

describe("quoteRects", () => {
  it("returns the page share of the matched characters", () => {
    const [rect, ...rest] = quoteRects([run("ab cd", 20, 50)], "cd", frame, byLength);
    expect(rest).toEqual([]);
    expect(rect?.l).toBeCloseTo((20 + 15) / 200);
    expect(rect?.r).toBeCloseTo((20 + 25) / 200);
    expect(rect?.t).toBeCloseTo((50 - 8) / 100);
    expect(rect?.b).toBeCloseTo((50 + 2) / 100);
  });

  it("returns one box for each line", () => {
    const runs = [run("one", 10, 80), run("two", 40, 80), run("three", 10, 60)];
    expect(quoteRects(runs, "one two three", frame, byLength)).toHaveLength(2);
  });

  it("follows the text direction on a turned page", () => {
    const turned: PageFrame = { width: 100, height: 200, transform: [0, 1, 1, 0, 0, 0] };
    const [rect] = quoteRects([run("abcd", 20, 50)], "abcd", turned, byLength);
    expect(rect?.t).toBeCloseTo(20 / 200);
    expect(rect?.b).toBeCloseTo(40 / 200);
    expect(rect?.l).toBeCloseTo(0.48);
    expect(rect?.r).toBeCloseTo(0.58);
  });
});

describe("boxRect", () => {
  it("changes points to page shares and stays on the page", () => {
    expect(boxRect({ l: 20, t: 10, r: 100, b: 150 }, frame)).toEqual({ l: 0.1, t: 0.1, r: 0.5, b: 1 });
  });
});

describe("evidenceTarget", () => {
  const evidence = { quote: "20%", page: 2 };
  const box = { page: 1, l: 1, t: 2, r: 3, b: 4 };

  it("uses the box and its page when a box exists", () => {
    expect(evidenceTarget(evidence, box, 3)).toEqual({ kind: "box", page: 1, box });
  });

  it("falls back to the quote on the evidence page", () => {
    expect(evidenceTarget(evidence, null, 3)).toEqual({ kind: "quote", page: 2, quote: "20%" });
  });

  it("does not move for a field without evidence", () => {
    expect(evidenceTarget(null, box, 3)).toEqual({ kind: "none" });
  });

  it("reports a page that the file does not have", () => {
    expect(evidenceTarget(evidence, null, 1)).toEqual({ kind: "missing_page", page: 2 });
  });
});

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const STYLES = join(process.cwd(), "src/ui/styles");
const css = readFileSync(join(STYLES, "tokens.css"), "utf8");
const design = readFileSync(join(process.cwd(), "DESIGN.md"), "utf8");

type Tokens = Record<string, string>;

function block(selector: string): Tokens {
  const start = css.indexOf(`${selector} {`);
  const end = css.indexOf("\n}", start);
  const body = css.slice(start, end);
  return Object.fromEntries([...body.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6});/g)].map((m) => [m[1] ?? "", (m[2] ?? "").toLowerCase()]));
}

const dark = block(":root");
const light = { ...dark, ...block('html[data-mode="light"]') };

const channel = (hex: string, i: number) => parseInt(hex.slice(i, i + 2), 16);
const lin = (v: number) => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const lum = (hex: string) => 0.2126 * lin(channel(hex, 1)) + 0.7152 * lin(channel(hex, 3)) + 0.0722 * lin(channel(hex, 5));
const ratio = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
};
const mix = (a: string, b: string, p: number) =>
  "#" + [1, 3, 5].map((i) => Math.round(channel(a, i) * p + channel(b, i) * (1 - p)).toString(16).padStart(2, "0")).join("");

type Pair = { why: string; fg: string; bg: string; min: number };

function pairs(t: Tokens, isDark: boolean): Pair[] {
  const get = (k: string) => t[k] ?? "#000000";
  const out: Pair[] = [];
  for (const bg of ["bg", "surface", "surface-2"]) {
    for (const fg of ["text", "muted", "accent", "ok", "review", "bad"]) out.push({ why: `${fg} on ${bg}`, fg: get(fg), bg: get(bg), min: 4.5 });
    for (const fg of ["line-strong", "focus"]) out.push({ why: `${fg} on ${bg}`, fg: get(fg), bg: get(bg), min: 3 });
  }
  const tint = mix(get("accent"), get("surface-2"), isDark ? 0.15 : 0.08);
  const diag = mix(get("accent"), get("surface-2"), isDark ? 0.2 : 0.1);
  const miss = mix(get("bad"), get("surface-2"), 0.2);
  const done = mix(get("ok"), get("surface"), 0.12);
  const human = mix(get("review"), get("surface"), 0.16);
  const failed = mix(get("bad"), get("surface"), 0.1);
  out.push(
    { why: "accent ink on accent", fg: get("accent-ink"), bg: get("accent"), min: 4.5 },
    { why: "quote on highlight", fg: get("hi-ink"), bg: get("hi"), min: 4.5 },
    { why: "beam on bg", fg: get("beam"), bg: get("bg"), min: 3 },
    { why: "edge on bg", fg: get("edge"), bg: get("bg"), min: 3 },
    { why: "edge on surface-2", fg: get("edge"), bg: get("surface-2"), min: 3 },
    { why: "edge done on surface-2", fg: get("edge-done"), bg: get("surface-2"), min: 3 },
    { why: "review stroke on bg", fg: get("review"), bg: get("bg"), min: 3 },
    { why: "orb on surface", fg: get("orb"), bg: get("surface"), min: 3 },
    { why: "pdf text", fg: get("paper-ink"), bg: get("paper"), min: 4.5 },
    { why: "pdf label", fg: get("paper-muted"), bg: get("paper"), min: 4.5 },
    { why: "check mark on done badge", fg: get("bg"), bg: get("ok"), min: 4.5 },
    { why: "text on selected row", fg: get("text"), bg: tint, min: 4.5 },
    { why: "muted on selected row", fg: get("muted"), bg: tint, min: 4.5 },
    { why: "accent on selected row", fg: get("accent"), bg: tint, min: 4.5 },
    { why: "text on hit cell", fg: get("text"), bg: diag, min: 4.5 },
    { why: "text on miss cell", fg: get("text"), bg: miss, min: 4.5 },
    { why: "text on done step", fg: get("text"), bg: done, min: 4.5 },
    { why: "done text on done step", fg: get("ok"), bg: done, min: 4.5 },
    { why: "text on human step", fg: get("text"), bg: human, min: 4.5 },
    { why: "review text on human step", fg: get("review"), bg: human, min: 4.5 },
    { why: "bad text on failed step", fg: get("bad"), bg: failed, min: 4.5 },
    { why: "text on failed step", fg: get("text"), bg: failed, min: 4.5 },
  );
  return out;
}

describe("design tokens", () => {
  for (const [name, tokens, isDark] of [["dark", dark, true], ["light", light, false]] as const) {
    it(`holds the contrast limits in ${name} mode`, () => {
      const failing = pairs(tokens, isDark)
        .map((p) => ({ ...p, r: ratio(p.fg, p.bg) }))
        .filter((p) => p.r < p.min)
        .map((p) => `${p.why}: ${p.r.toFixed(2)} < ${p.min}`);
      expect(failing).toEqual([]);
    });
  }

  it("mirrors every token in DESIGN.md", () => {
    const rows = new Map(
      [...design.matchAll(/^\| `--([a-z0-9-]+)` \| `(#[0-9a-fA-F]{6})` \| `(#[0-9a-fA-F]{6})` \|$/gm)].map((m) => [m[1] ?? "", [(m[2] ?? "").toLowerCase(), (m[3] ?? "").toLowerCase()]]),
    );
    expect([...rows.keys()].sort()).toEqual(Object.keys(dark).sort());
    for (const [key, value] of Object.entries(dark)) {
      expect(rows.get(key), key).toEqual([value, light[key]]);
    }
  });

  it("sizes text in rem and not below 11 px", () => {
    const files = readdirSync(STYLES).filter((f) => f.endsWith(".css"));
    const bad: string[] = [];
    for (const file of files) {
      const text = readFileSync(join(STYLES, file), "utf8");
      for (const m of text.matchAll(/font(?:-size)?:\s*([^;}]*)/g)) {
        const value = m[1] ?? "";
        const size = value.match(/(?:^|\s)(\d*\.?\d+)(px|rem|em)(?:\/|\s|$)/);
        if (!size) continue;
        const px = size[2] === "px" ? Number(size[1]) : Number(size[1]) * 16;
        if (size[2] === "px" || px < 11) bad.push(`${file}: ${value.trim()}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

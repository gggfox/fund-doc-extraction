import { describe, expect, it } from "vitest";
import { countComments, growth, lowered, readBaseline, scan } from "../scripts/comment-ratchet";

describe("comment ratchet", () => {
  it("counts plain comments and skips tool directives", () => {
    const source = "// plain\nconst a = 1; /* block */\n// eslint-disable-next-line no-console\n// @ts-expect-error x\nconst b = 2;\n";
    expect(countComments("a.ts", source)).toBe(2);
  });

  it("counts comments in a tsx file", () => {
    expect(countComments("a.tsx", "export const A = () => <div>{/* note */}</div>;\n")).toBe(1);
  });

  it("reports growth over the baseline only", () => {
    expect(growth({ "a.ts": 3, "b.ts": 1 }, { "a.ts": 2, "b.ts": 1 })).toEqual([{ file: "a.ts", count: 3, allowed: 2 }]);
  });

  it("lowers the baseline and drops files without comments", () => {
    expect(lowered({ "a.ts": 1 }, { "a.ts": 3, "b.ts": 2 })).toEqual({ "a.ts": 1 });
  });

  it("finds no file over the committed baseline", () => {
    expect(growth(scan(), readBaseline())).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { runsCostText } from "../src/ui/RunsPage";

const run = (costUsd: number | null) => ({ usage: { costUsd } });

describe("runs cost tile", () => {
  it("shows unknown when no run has a known cost", () => {
    expect(runsCostText([run(null), run(null)])).toBe("unknown");
  });

  it("sums known costs and counts unknown runs", () => {
    expect(runsCostText([run(0.25), run(null), run(0.5)])).toBe("$0.7500+ (1 unknown)");
  });

  it("keeps a real zero cost as $0.0000", () => {
    expect(runsCostText([run(0)])).toBe("$0.0000");
  });

  it("shows a plain total when all costs are known", () => {
    expect(runsCostText([run(0.1), run(0.2)])).toBe("$0.3000");
  });
});

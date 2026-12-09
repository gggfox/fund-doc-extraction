import { afterEach, describe, expect, it, vi } from "vitest";
import { convexEnv } from "../convex/env";

function enumerationFreeEnv(values: Record<string, string>): NodeJS.ProcessEnv {
  return new Proxy<NodeJS.ProcessEnv>(
    {},
    {
      get: (_target, key) => (typeof key === "string" ? values[key] : undefined),
      ownKeys: () => [],
    },
  );
}

describe("convexEnv", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reads each key by name when process.env cannot be enumerated", () => {
    vi.stubGlobal("process", { env: enumerationFreeEnv({ EVAL_INGEST_TOKEN: "token-0123456789abcdef" }) });
    expect(Object.entries(process.env)).toEqual([]);
    expect(convexEnv().EVAL_INGEST_TOKEN).toBe("token-0123456789abcdef");
  });
});

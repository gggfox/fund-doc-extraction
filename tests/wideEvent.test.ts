import { describe, expect, it } from "vitest";
import { readEnv } from "../src/lib/env";
import { instrument, posthogSink, type WideEvent } from "../src/lib/wideEvent";

const env = readEnv({});
const base = { event: "pipeline_step" as const, requestId: "r1", env };

function collector() {
  const events: WideEvent[] = [];
  return { events, sink: async (e: WideEvent) => void events.push(e) };
}

describe("instrument", () => {
  it("emits one success event with enriched fields", async () => {
    const { events, sink } = collector();
    let t = 1_000;
    const out = await instrument({ ...base, nowMs: () => (t += 50) }, { step: "parse" }, sink, async (enrich) => {
      enrich({ doc: { page_count: 3 } });
      return 7;
    });
    expect(out).toBe(7);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      kind: "job",
      step: "parse",
      outcome: "success",
      duration_ms: 50,
      doc: { page_count: 3 },
      service: "fund-doc-extraction",
    });
    expect(events[0]!["error"]).toBeUndefined();
  });

  it("emits one error event and rethrows", async () => {
    const { events, sink } = collector();
    await expect(
      instrument(base, { step: "extract" }, sink, async () => {
        throw new Error("x".repeat(900));
      }),
    ).rejects.toThrow();
    expect(events).toHaveLength(1);
    const e = events[0]!;
    expect(e.outcome).toBe("error");
    expect((e["error"] as { message: string; type: string }).message).toHaveLength(500);
    expect((e["error"] as { type: string }).type).toBe("Error");
  });

  it("does not fail the step when the sink fails", async () => {
    const out = await instrument(base, {}, async () => Promise.reject(new Error("down")), async () => 1);
    expect(out).toBe(1);
  });
});

describe("posthogSink", () => {
  const event = { timestamp: "t", kind: "job", event: "document_run", request_id: "r", job: { id: "j1" } } as unknown as WideEvent;

  it("logs to the console when no key is set", async () => {
    const lines: string[] = [];
    await posthogSink(readEnv({}), async () => {
      throw new Error("no network");
    }, (l) => lines.push(l))(event);
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!)).toMatchObject({ event: "document_run" });
  });

  it("posts to PostHog when the key is set and never logs the key", async () => {
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    const lines: string[] = [];
    const fake = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(init.body as string) });
      return new Response("", { status: 200 });
    }) as unknown as typeof fetch;
    const e = readEnv({ POSTHOG_API_KEY: "phc_secret", POSTHOG_HOST: "https://eu.i.posthog.com" });
    await posthogSink(e, fake, (l) => lines.push(l))(event);
    expect(calls[0]!.url).toBe("https://eu.i.posthog.com/capture/");
    expect(calls[0]!.body["distinct_id"]).toBe("j1");
    expect(lines).toEqual([]);
  });

  it("logs a send failure without the key", async () => {
    const lines: string[] = [];
    const fake = (async () => new Response("", { status: 500 })) as unknown as typeof fetch;
    await posthogSink(readEnv({ POSTHOG_API_KEY: "phc_secret" }), fake, (l) => lines.push(l))(event);
    expect(lines.join("")).toContain("500");
    expect(lines.join("")).not.toContain("phc_secret");
  });
});

describe("readEnv", () => {
  it("applies defaults and rejects a non-https host without echoing values", () => {
    expect(readEnv({}).POSTHOG_HOST).toBe("https://us.i.posthog.com");
    expect(() => readEnv({ POSTHOG_HOST: "http://evil.test", POSTHOG_API_KEY: "phc_secret" })).toThrow(
      /POSTHOG_HOST/,
    );
    try {
      readEnv({ POSTHOG_HOST: "http://evil.test", POSTHOG_API_KEY: "phc_secret" });
    } catch (e) {
      expect(String(e)).not.toContain("phc_secret");
    }
  });
});

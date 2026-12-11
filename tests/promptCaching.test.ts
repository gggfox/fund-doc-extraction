import { describe, expect, it } from "vitest";
import { z } from "zod";
import { extractRequest } from "../src/lib/extract";
import { openRouterClient } from "../src/lib/llm";
import { bodyJson, fakeFetch } from "./support";

const def = { schema: z.object({ a: z.string() }), instructions: "Extract a." };
const context = "Page one text. ".repeat(400);

const PartSchema = z.object({ type: z.string(), text: z.string(), cache_control: z.object({ type: z.string() }).optional() });
const BodySchema = z.object({
  messages: z.array(z.object({ role: z.string(), content: z.union([z.string(), z.array(PartSchema)]) })),
});
type Body = z.infer<typeof BodySchema>;

function fakeOpenRouter() {
  const seen = new Set<string>();
  const bodies: Body[] = [];
  const fetchFn = fakeFetch(async (_url, init) => {
    const body = BodySchema.parse(bodyJson(init));
    bodies.push(body);
    const content = body.messages[1]?.content;
    const parts = Array.isArray(content) ? content : [];
    const marked = parts.find((p) => p.cache_control)?.text ?? "";
    const hit = marked !== "" && seen.has(marked);
    if (marked) seen.add(marked);
    const usage = hit
      ? { prompt_tokens: 6000, completion_tokens: 100, cost: 0.004, prompt_tokens_details: { cached_tokens: 5800 } }
      : { prompt_tokens: 6000, completion_tokens: 100, cost: 0.016, prompt_tokens_details: { cached_tokens: 0 } };
    return new Response(JSON.stringify({ choices: [{ message: { content: "{}" } }], usage }), { status: 200 });
  });
  return { fetchFn, bodies };
}

describe("prompt caching request", () => {
  it("marks the document part and keeps the instructions after it", async () => {
    const { fetchFn, bodies } = fakeOpenRouter();
    await openRouterClient("k", fetchFn).completeJson(extractRequest(context, def, "x"));
    const content = bodies[0]?.messages[1]?.content;
    expect(Array.isArray(content)).toBe(true);
    if (!Array.isArray(content)) return;
    expect(content[0]?.cache_control).toEqual({ type: "ephemeral" });
    expect(content[0]?.text).toContain(context);
    expect(content[1]?.cache_control).toBeUndefined();
    expect(content[1]?.text).toContain("Extract a.");
  });

  it("sends a plain string when the request has no cacheable part", async () => {
    const { fetchFn, bodies } = fakeOpenRouter();
    await openRouterClient("k", fetchFn).completeJson({
      model: "m", system: "s", user: "u", schemaName: "n", jsonSchema: {},
    });
    expect(bodies[0]?.messages[1]?.content).toBe("u");
  });

  it("shows cached tokens above 0 and a lower cost on run 2 of the same document", async () => {
    const { fetchFn } = fakeOpenRouter();
    const client = openRouterClient("k", fetchFn);
    const first = await client.completeJson(extractRequest(context, def, "x"));
    const second = await client.completeJson(extractRequest(context, def, "x"));
    expect(first.usage.cachedTokens).toBe(0);
    expect(second.usage.cachedTokens).toBeGreaterThan(0);
    expect(second.usage.costUsd).toBeLessThan(first.usage.costUsd ?? 0);
  });

  it("builds the same cacheable part for the same document", () => {
    expect(extractRequest(context, def, "x").cacheable).toBe(extractRequest(context, def, "y").cacheable);
    expect(extractRequest(context, def, "x").user.startsWith(extractRequest(context, def, "x").cacheable)).toBe(true);
  });
});

import { loadGoldenCases } from "../src/lib/goldenLoad";
import type { GoldenCase } from "../src/lib/evalRun";

export function w9Golden(): GoldenCase {
  const found = loadGoldenCases("fixtures/eval").find((c) => c.name === "w9-filled-synthetic");
  if (!found) throw new Error("Golden case w9-filled-synthetic is missing.");
  return found;
}

export function fakeFetch(handler: (url: string, init: RequestInit) => Promise<Response>): typeof fetch {
  return (input, init) => handler(input instanceof Request ? input.url : String(input), init ?? {});
}

export function bodyJson(init: RequestInit): unknown {
  if (typeof init.body !== "string") throw new Error("Request body is not a string.");
  return JSON.parse(init.body);
}

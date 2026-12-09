import type { E2EEnv } from "./env";

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

export type Target = { baseUrl: string; convexUrl: string | null; kind: E2EEnv["E2E_TARGET_KIND"] };

function parse(name: string, value: string): URL {
  try {
    return new URL(value);
  } catch {
    throw new Error(`${name} is not a URL: "${value}".`);
  }
}

function isLoopback(url: URL): boolean {
  return LOOPBACK.has(url.hostname) || url.hostname.endsWith(".localhost");
}

function productionHosts(env: E2EEnv): Set<string> {
  return new Set(env.E2E_PRODUCTION_URLS.map((u) => (u.includes("://") ? new URL(u).hostname : u).toLowerCase()));
}

export function resolveTarget(env: E2EEnv): Target {
  const baseUrl = env.E2E_BASE_URL ?? `http://localhost:${env.E2E_PORT}`;
  const convexUrl = env.E2E_CONVEX_URL ?? null;
  const urls = [parse("E2E_BASE_URL", baseUrl), ...(convexUrl ? [parse("E2E_CONVEX_URL", convexUrl)] : [])];
  const denied = productionHosts(env);
  for (const url of urls) {
    if (denied.has(url.hostname.toLowerCase())) {
      throw new Error(`Refusing to run e2e tests against a production host: ${url.hostname}.`);
    }
  }
  if (env.E2E_TARGET_KIND === "local") {
    const remote = urls.find((u) => !isLoopback(u));
    if (remote) throw new Error(`The local target needs a loopback URL. Got ${remote.origin}. Set E2E_TARGET_KIND=preview for a preview deployment.`);
    return { baseUrl, convexUrl, kind: "local" };
  }
  if (!convexUrl) throw new Error("The preview target needs E2E_CONVEX_URL.");
  if (denied.size === 0) throw new Error("The preview target needs E2E_PRODUCTION_URLS, so the guard can refuse production.");
  if (parse("E2E_CONVEX_URL", convexUrl).protocol !== "https:") throw new Error("E2E_CONVEX_URL of a preview deployment must use https.");
  return { baseUrl, convexUrl, kind: "preview" };
}

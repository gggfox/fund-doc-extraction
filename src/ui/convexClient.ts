import { ConvexReactClient } from "convex/react";

let client: ConvexReactClient | undefined;

export function getConvexClient(): ConvexReactClient {
  if (client) return client;
  const url: unknown = import.meta.env["VITE_CONVEX_URL"];
  if (typeof url !== "string" || !url) throw new Error("VITE_CONVEX_URL is not set. Run `npm run dev:backend` first.");
  client = new ConvexReactClient(url);
  return client;
}

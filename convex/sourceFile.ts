import { v } from "convex/values";
import { DENIAL_MESSAGES } from "../src/lib/access";
import { sourceFileUrl, sourceViewable } from "../src/lib/sourceFile";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { env, type ActionCtx } from "./_generated/server";
import { convexEnv } from "./env";
import { memberQuery } from "./lib/guard";

type SourceFile = { storageId: Id<"_storage">; url: string };

export const locate = memberQuery({
  args: { jobId: v.string() },
  handler: async (ctx, { jobId }): Promise<SourceFile | null> => {
    const id = ctx.db.normalizeId("jobs", jobId);
    const job = id ? await ctx.db.get(id) : null;
    if (!job || !sourceViewable(job)) return null;
    const siteUrl = convexEnv().CONVEX_SITE_URL;
    if (!siteUrl) throw new Error("CONVEX_SITE_URL is not set.");
    return { storageId: job.storageId, url: sourceFileUrl(siteUrl, job._id) };
  },
});

function corsHeaders(): Record<string, string> {
  return { "Access-Control-Allow-Origin": env.SITE_URL ?? "http://localhost:5173", Vary: "Origin" };
}

function refuse(status: 401 | 403 | 404, message: string): Response {
  return new Response(message, { status, headers: { ...corsHeaders(), "Cache-Control": "no-store" } });
}

function denialOf(error: unknown): Response | null {
  const message = error instanceof Error ? error.message : "";
  if (message.includes(DENIAL_MESSAGES.signed_out)) return refuse(401, DENIAL_MESSAGES.signed_out);
  const denial = Object.values(DENIAL_MESSAGES).find((m) => message.includes(m));
  return denial === undefined ? null : refuse(403, denial);
}

export async function serveSourceFile(ctx: ActionCtx, request: Request): Promise<Response> {
  let file: SourceFile | null;
  try {
    file = await ctx.runQuery(api.sourceFile.locate, { jobId: new URL(request.url).searchParams.get("job") ?? "" });
  } catch (error) {
    const denied = denialOf(error);
    if (denied) return denied;
    throw error;
  }
  const blob = file ? await ctx.storage.get(file.storageId) : null;
  if (!blob) return refuse(404, "Document not found.");
  return new Response(blob, {
    headers: {
      ...corsHeaders(),
      "Content-Type": "application/pdf",
      "Content-Disposition": "attachment",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export function sourceFilePreflight(): Response {
  return new Response(null, {
    status: 204,
    headers: { ...corsHeaders(), "Access-Control-Allow-Methods": "GET", "Access-Control-Allow-Headers": "Authorization", "Access-Control-Max-Age": "600" },
  });
}

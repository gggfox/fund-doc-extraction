"use node";
import { v } from "convex/values";
import { openRouterClient } from "../src/lib/llm";
import { parsePdf } from "../src/lib/parse";
import { runPipeline } from "../src/lib/pipeline";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";

export const run = internalAction({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, { jobId }) => {
    const job = await ctx.runMutation(internal.jobs.start, { jobId });
    if (!job) return;
    try {
      const apiKey = process.env.OPENROUTER_API_KEY;
      if (!apiKey) throw new Error("OPENROUTER_API_KEY is not set in the Convex environment.");
      const blob = await ctx.storage.get(job.storageId);
      if (!blob) throw new Error("Stored file is missing.");
      const pages = await parsePdf(new Uint8Array(await blob.arrayBuffer()));
      const result = await runPipeline(pages, openRouterClient(apiKey));
      await ctx.runMutation(internal.jobs.finish, {
        jobId,
        status: result.status,
        docType: result.docType,
        classification: result.classification,
        fields: result.fields,
        issues: result.issues,
        pageCount: pages.length,
      });
    } catch (e) {
      await ctx.runMutation(internal.jobs.fail, {
        jobId,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  },
});


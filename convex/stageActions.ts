"use node";
import { v } from "convex/values";
import { openRouterClient } from "../src/lib/llm";
import { parsePdf } from "../src/lib/parse";
import { buildEvidence } from "../src/lib/stages/evidence";
import { classifyStage, extractStage, verifyStage } from "../src/lib/stages/logic";
import type { ClassifyOut, EvidenceOut, ExtractOut, ParseOut, VerifyOut } from "../src/lib/stages/types";
import type { DocType } from "../src/lib/types";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";

const ZERO = { promptTokens: 0, completionTokens: 0, costUsd: 0 };

function llmClient() {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error("OPENROUTER_API_KEY is not set in the Convex environment.");
  return openRouterClient(apiKey);
}

export const parse = internalAction({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, { jobId }): Promise<ParseOut> => {
    const job = await ctx.runQuery(internal.stages.getJob, { jobId });
    if (!job) throw new Error("Job not found.");
    const blob = await ctx.storage.get(job.storageId);
    if (!blob) throw new Error("Stored file is missing.");
    const pages = await parsePdf(new Uint8Array(await blob.arrayBuffer()));
    await ctx.runMutation(internal.stages.savePages, { jobId, pages });
    return { pageCount: pages.length };
  },
});

export const classify = internalAction({
  args: { jobId: v.id("jobs") },
  handler: async (ctx, { jobId }): Promise<ClassifyOut> => {
    const job = await ctx.runQuery(internal.stages.getJob, { jobId });
    const pages = await ctx.runQuery(internal.stages.getPages, { jobId });
    const out = await classifyStage(pages, llmClient(), job?.usage ?? ZERO);
    if (out.ok) await ctx.runMutation(internal.stages.addUsage, { jobId, usage: out.usage, stage: "classify" });
    return out;
  },
});

export const evidence = internalAction({
  args: { jobId: v.id("jobs"), docType: v.string() },
  handler: async (ctx, { jobId, docType }): Promise<EvidenceOut> => {
    const pages = await ctx.runQuery(internal.stages.getPages, { jobId });
    const e = await buildEvidence(pages, docType as DocType);
    await ctx.runMutation(internal.stages.setStage, { jobId, stage: "evidence" });
    return { text: e.text, strategy: e.strategy, issues: e.issues };
  },
});

export const extract = internalAction({
  args: { jobId: v.id("jobs"), docType: v.string(), context: v.string() },
  handler: async (ctx, { jobId, docType, context }): Promise<ExtractOut> => {
    const job = await ctx.runQuery(internal.stages.getJob, { jobId });
    const out = await extractStage(context, docType as Exclude<DocType, "other">, llmClient(), job?.usage ?? ZERO);
    if (out.ok) await ctx.runMutation(internal.stages.addUsage, { jobId, usage: out.usage, stage: "extract" });
    return out;
  },
});

export const verify = internalAction({
  args: { jobId: v.id("jobs"), docType: v.string(), doc: v.any() },
  handler: async (ctx, { jobId, docType, doc }): Promise<VerifyOut> => {
    const pages = await ctx.runQuery(internal.stages.getPages, { jobId });
    await ctx.runMutation(internal.stages.setStage, { jobId, stage: "verify" });
    return verifyStage(docType as Exclude<DocType, "other">, doc, pages);
  },
});

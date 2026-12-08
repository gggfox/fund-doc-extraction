import { v } from "convex/values";
import { readEnv } from "../src/lib/env";
import { posthogSink, type WideEvent } from "../src/lib/wideEvent";
import { internalAction } from "./_generated/server";

export const emit = internalAction({
  args: { event: v.any() },
  handler: async (_ctx, { event }): Promise<void> => {
    await posthogSink(readEnv(process.env))(event as WideEvent);
  },
});

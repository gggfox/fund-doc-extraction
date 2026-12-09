import { v } from "convex/values";
import { posthogSink, WideEventSchema } from "../src/lib/wideEvent";
import { internalAction } from "./_generated/server";
import { convexEnv } from "./env";

export const emit = internalAction({
  args: { event: v.any() },
  handler: async (_ctx, { event }): Promise<void> => {
    await posthogSink(convexEnv())(WideEventSchema.parse(event));
  },
});

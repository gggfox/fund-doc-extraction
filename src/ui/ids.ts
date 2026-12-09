import type { Id } from "../../convex/_generated/dataModel";

export const isStorageId = (value: unknown): value is Id<"_storage"> => typeof value === "string" && value.length > 0;
export const isJobId = (value: unknown): value is Id<"jobs"> => typeof value === "string" && value.length > 0;

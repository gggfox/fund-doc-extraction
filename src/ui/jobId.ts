import type { Id } from "../../convex/_generated/dataModel";

export function isJobId(s: string): s is Id<"jobs"> {
  return /^[0-9a-z]{10,}$/.test(s);
}

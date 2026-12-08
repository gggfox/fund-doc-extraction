import type { Issue, ReviewStatus } from "./types";

export function reviewStatus(issues: Issue[]): ReviewStatus {
  return issues.length > 0 ? "needs_review" : "complete";
}

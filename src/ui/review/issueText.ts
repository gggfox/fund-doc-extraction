import type { Issue } from "../../lib/types";
import { COPY } from "../copy";

export function issueText(issue: Issue): string {
  const known: Record<string, string> = COPY.issueCodes;
  return known[issue.code] ?? issue.message;
}

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { approvalStats } from "../src/lib/approvalStats";
import { ApprovalView } from "../src/ui/ApprovalPanel";

describe("ApprovalView", () => {
  it("shows the auto-approved rate and the rate for each issue code", () => {
    const stats = approvalStats([
      { docType: "w9", status: "complete", day: "2026-12-10", issueCodes: [] },
      { docType: "w9", status: "needs_review", day: "2026-12-10", issueCodes: ["model_disagreement"] },
    ]);
    const html = renderToStaticMarkup(<ApprovalView stats={{ ...stats, truncated: false }} />);
    expect(html).toContain("50%");
    expect(html).toContain("model_disagreement");
    expect(html).toContain("2026-12-10");
    expect(html).toContain("w9");
  });
});

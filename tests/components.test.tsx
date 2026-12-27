import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Badge } from "../src/ui/Badge";
import { FieldsTable } from "../src/ui/FieldsTable";
import { COPY } from "../src/ui/copy";
import { evidenceText } from "../src/ui/viewer/evidenceText";

const fields = {
  name: { value: "Acme", status: "found", evidence: { quote: "Acme Inc", page: 1 }, confidence: 0.92 },
  tin: { value: null, status: "ambiguous", evidence: null, confidence: 0.3 },
};

describe("components", () => {
  it("renders a readable badge label", () => {
    expect(renderToStaticMarkup(<Badge value="needs_review" />)).toContain("Needs review");
  });

  it("labels every document status", () => {
    for (const [value, label] of [["uploaded", "Uploaded"], ["approved", "Approved"], ["rejected", "Rejected"], ["verifying", "Verifying"], ["split", "Split"], ["running", "Running"]] as const) {
      expect(renderToStaticMarkup(<Badge value={value} />)).toContain(label);
    }
  });

  it("renders field rows with status, confidence and a button per field", () => {
    const html = renderToStaticMarkup(
      <FieldsTable fields={fields} issues={[{ path: "tin", code: "ambiguous", message: "m" }]} selected="name" onSelect={() => {}} />,
    );
    expect(html).toContain("92%");
    expect(html).toContain("Ambiguous");
    expect(html).toContain('aria-pressed="true"');
    expect(html.match(/<button/g)).toHaveLength(2);
    expect(html).toContain("Fail");
  });

  it("shows the quote and its page next to the selected field", () => {
    const html = renderToStaticMarkup(<FieldsTable fields={fields} issues={[]} selected="name" onSelect={() => {}} />);
    expect(html).toContain("<q>Acme Inc</q>");
    expect(html).toContain("Page 1");
    expect(renderToStaticMarkup(<FieldsTable fields={fields} issues={[]} selected="tin" onSelect={() => {}} />)).toContain(COPY.review.noEvidence);
  });

  it("explains why no highlight is possible", () => {
    expect(evidenceText({ kind: "none" })).toBe(COPY.viewer.noEvidence);
    expect(evidenceText({ kind: "no_text", page: 3 })).toMatch(/Page 3 is a scan without text/);
    expect(evidenceText({ kind: "not_found", page: 2 })).toMatch(/not found in the text of page 2/);
    expect(evidenceText({ kind: "missing_page", page: 9 })).toMatch(/no page 9/);
    expect(evidenceText({ kind: "shown", page: 1, rects: [] })).toMatch(/highlighted on page 1/);
  });
});

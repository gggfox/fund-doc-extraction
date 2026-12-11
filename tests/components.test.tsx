import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Badge } from "../src/ui/Badge";
import { FieldsTable } from "../src/ui/FieldsTable";
import { PageView } from "../src/ui/PageView";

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

  it("highlights the quote in the page text", () => {
    const html = renderToStaticMarkup(<PageView page={2} text="Legal name: Acme Inc, Texas" quote="acme inc" />);
    expect(html).toContain(">Acme Inc</mark>");
    expect(html).toContain("Page 2");
  });

  it("tells the reader when the quote is missing", () => {
    expect(renderToStaticMarkup(<PageView page={1} text="abc" quote="zzz" />)).toContain("not found in this page text");
  });
});

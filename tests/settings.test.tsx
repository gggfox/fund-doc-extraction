import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ChangeLog, EditForm, ModelsTable, ReviewTable } from "../src/ui/SettingsPage";

const rows = [
  { step: "classify", model: "typesafe/jev-router", contextTokens: 1_000_000, isDefault: false },
  { step: "extract", model: "openai/gpt-4o", contextTokens: null, isDefault: true },
  { step: "verify", model: "google/gemini-2.5-flash", contextTokens: 1_000_000, isDefault: true },
] as const;

describe("settings page", () => {
  it("shows the model, the context limit and the source of each step", () => {
    const html = renderToStaticMarkup(<ModelsTable rows={[...rows]} />);
    expect(html).toContain("typesafe/jev-router");
    expect(html).toContain("1,000,000 tokens");
    expect(html).toContain("Saved setting");
    expect(html).toContain("Unknown");
    expect(html).toContain("Default");
    expect(html).toContain("Verify (second opinion)");
  });

  it("shows one input for each step in the edit form, and a review button that starts disabled", () => {
    const html = renderToStaticMarkup(<EditForm rows={[...rows]} onSave={async () => undefined} />);
    expect(html.match(/<input/g)).toHaveLength(3);
    expect(html).toContain('value="google/gemini-2.5-flash"');
    expect(html).toMatch(/<button type="submit" disabled="">Review changes<\/button>/);
  });

  it("shows the old model, the new model and the price in the confirm table", () => {
    const html = renderToStaticMarkup(
      <ReviewTable
        review={{
          changes: [
            { step: "extract", from: "openai/gpt-4o", to: "openai/gpt-4o-mini", price: { input: 0.15, output: 0.6 } },
            { step: "verify", from: "google/gemini-2.5-flash", to: "vendor/new", price: null },
          ],
          errors: {},
        }}
      />,
    );
    expect(html).toContain("openai/gpt-4o-mini");
    expect(html).toContain("$0.15 in / $0.6 out");
    expect(html).toContain("Price unknown");
  });

  it("shows the change log with who and when, or an empty note", () => {
    const html = renderToStaticMarkup(
      <ChangeLog rows={[{ id: "1", step: "verify", oldModel: "a/b", newModel: "c/d", changedByName: "Ada", changedAt: 0 }]} />,
    );
    expect(html).toContain("Ada");
    expect(html).toContain("c/d");
    expect(renderToStaticMarkup(<ChangeLog rows={[]} />)).toContain("No change yet.");
  });
});

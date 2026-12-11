import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ModelsTable } from "../src/ui/SettingsPage";

describe("settings page", () => {
  it("shows the model, the context limit and the source of each step", () => {
    const html = renderToStaticMarkup(
      <ModelsTable
        rows={[
          { step: "classify", model: "typesafe/jev-router", contextTokens: 1_000_000, isDefault: false },
          { step: "extract", model: "openai/gpt-4o", contextTokens: null, isDefault: true },
        ]}
      />,
    );
    expect(html).toContain("typesafe/jev-router");
    expect(html).toContain("1,000,000 tokens");
    expect(html).toContain("Saved setting");
    expect(html).toContain("Unknown");
    expect(html).toContain("Default");
  });
});

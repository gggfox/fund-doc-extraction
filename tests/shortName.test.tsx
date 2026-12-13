import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SHORT_NAME_MAX, shortName } from "../src/lib/shortName";
import { ShortName } from "../src/ui/kit/ShortName";
import { nextTabIndex, TabbedPanel } from "../src/ui/kit/TabbedPanel";

const LONG = "sec.gov_Archives_edgar_data_1057051_000089914015000046_main-document-final.pdf";

describe("shortName", () => {
  it("keeps a short name unchanged", () => {
    expect(shortName("w9.pdf")).toBe("w9.pdf");
    expect(shortName("a".repeat(SHORT_NAME_MAX))).toBe("a".repeat(SHORT_NAME_MAX));
  });

  it("cuts a long name in the middle and keeps the start and the extension", () => {
    const short = shortName(LONG);
    expect(Array.from(short)).toHaveLength(SHORT_NAME_MAX);
    expect(short).toContain("…");
    expect(short.startsWith("sec.gov_Archives")).toBe(true);
    expect(short.endsWith(".pdf")).toBe(true);
    expect(short.endsWith("final.pdf")).toBe(true);
  });

  it("cuts a long name without an extension", () => {
    const short = shortName("x".repeat(80));
    expect(Array.from(short)).toHaveLength(SHORT_NAME_MAX);
    expect(short).toContain("…");
  });

  it("does not split a character outside the basic plane", () => {
    const short = shortName("😀".repeat(60) + ".pdf");
    expect(short).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/);
  });
});

describe("ShortName", () => {
  it("renders a short name as plain text", () => {
    expect(renderToStaticMarkup(<ShortName name="w9.pdf" />)).toBe("w9.pdf");
  });

  it("gives the full name as tooltip and as accessible text, and hides the short text", () => {
    const html = renderToStaticMarkup(<ShortName name={LONG} />);
    expect(html).toContain(`title="${LONG}"`);
    expect(html).toContain(`<span class="sname-full">${LONG}</span>`);
    expect(html).toMatch(/class="sname-short" aria-hidden="true">[^<]*…[^<]*\.pdf</);
  });
});

describe("TabbedPanel", () => {
  const tabs = [
    { id: "a", label: "Documents", content: <p>one</p> },
    { id: "b", label: "Upload", content: <p>two</p> },
  ];

  it("selects the first tab and hides the other panel", () => {
    const html = renderToStaticMarkup(<TabbedPanel label="Documents" tabs={tabs} />);
    expect(html.match(/role="tab"/g)).toHaveLength(2);
    expect(html).toMatch(/role="tab"[^>]*aria-selected="true"[^>]*tabindex="0"[^>]*>Documents</);
    expect(html).toMatch(/role="tab"[^>]*aria-selected="false"[^>]*tabindex="-1"[^>]*>Upload</);
    expect(html.match(/role="tabpanel"[^>]*hidden/g)).toHaveLength(1);
  });

  it("moves with the arrow, Home and End keys and wraps", () => {
    expect(nextTabIndex("ArrowRight", 0, 2)).toBe(1);
    expect(nextTabIndex("ArrowRight", 1, 2)).toBe(0);
    expect(nextTabIndex("ArrowLeft", 0, 2)).toBe(1);
    expect(nextTabIndex("Home", 1, 2)).toBe(0);
    expect(nextTabIndex("End", 0, 2)).toBe(1);
    expect(nextTabIndex("a", 0, 2)).toBeNull();
  });
});

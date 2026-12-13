import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { statusTone } from "../src/lib/statusTone";
import { Icon } from "../src/ui/kit/Icons";
import { Orb } from "../src/ui/kit/Orb";
import { Panel, tabWidthFor } from "../src/ui/kit/Panel";
import { Pill, StatusPill } from "../src/ui/kit/Pill";
import { Shape, shapeClass } from "../src/ui/kit/Shape";
import { Tile } from "../src/ui/kit/Tile";
import { nodeLabel } from "../src/ui/pipeline/StepNode";

describe("Shape", () => {
  it("builds the class list for each kind", () => {
    expect(shapeClass("tab")).toBe("shape s-tab");
    expect(shapeClass("cut4", true, "node")).toBe("shape s-cut4 focusable node");
  });

  it("never writes a clip-path on the element", () => {
    const html = renderToStaticMarkup(<Shape kind="mix" tabWidth={200}>x</Shape>);
    expect(html).not.toContain("clip-path");
    expect(html).toContain("--tw:200px");
    expect(html).toContain('class="shape s-mix"');
  });

  it("renders the requested tag and keeps aria attributes", () => {
    const html = renderToStaticMarkup(<Shape as="section" kind="cut" aria-label="Box">x</Shape>);
    expect(html.startsWith("<section")).toBe(true);
    expect(html).toContain('aria-label="Box"');
  });
});

describe("Panel", () => {
  it("names the section by its tab title", () => {
    const html = renderToStaticMarkup(<Panel title="Upload">body</Panel>);
    expect(html).toMatch(/<section[^>]*aria-labelledby="([^"]+)"/);
    expect(html).toContain("s-tab");
    expect(html).toContain("<h2");
    expect(html).toContain("Upload");
    expect(html).toContain("body");
  });
  it("widens the tab for long titles", () => {
    expect(tabWidthFor("A much longer panel title")).toBeGreaterThan(tabWidthFor("Run"));
    expect(tabWidthFor("x")).toBeGreaterThanOrEqual(168);
  });
});

describe("Tile, Pill and Orb", () => {
  it("renders a tile with a spotlight layer hidden from the reader", () => {
    const html = renderToStaticMarkup(<Tile hero label="Running" value={3} unit="%" />);
    expect(html).toContain("hero-k");
    expect(html).toContain('class="spot" aria-hidden="true"');
    expect(html).toContain("<small>%</small>");
  });
  it("shows state with an icon and a word", () => {
    const html = renderToStaticMarkup(<StatusPill status="needs_review" label="Needs review" />);
    expect(html).toContain("pill review");
    expect(html).toContain("<svg");
    expect(html).toContain("Needs review");
    expect(renderToStaticMarkup(<Pill tone="ok" icon="check">Done</Pill>)).toContain("pill ok");
  });
  it("hides decorative icons", () => {
    expect(renderToStaticMarkup(<Icon name="check" />)).toContain('aria-hidden="true"');
  });
  it("labels the orb canvas", () => {
    const html = renderToStaticMarkup(<Orb label="Step is running" />);
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Step is running"');
  });
  it("maps statuses to tones", () => {
    expect(statusTone("quarantined")).toEqual({ tone: "bad", icon: "lock" });
    expect(statusTone("scan_hold").tone).toBe("review");
    expect(statusTone("parsing").tone).toBe("run");
    expect(statusTone("approved").tone).toBe("ok");
    expect(statusTone("uploaded").tone).toBe("idle");
  });
});

describe("nodeLabel", () => {
  it("lists status, retries, flagged fields and guards", () => {
    const label = nodeLabel({
      step: "review",
      index: 7,
      human: true,
      status: "waiting",
      attempts: 2,
      retries: 1,
      startedAt: null,
      finishedAt: null,
      durationMs: null,
      costUsd: null,
      model: null,
      error: null,
      badges: [{ label: "evidence fail", ok: false }],
      humanCount: 3,
    });
    expect(label).toBe("8. Review, Needs a person, Retry x1, 3 flagged, evidence fail");
  });
});

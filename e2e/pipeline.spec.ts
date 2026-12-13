import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./auth";
import { COPY } from "../src/ui/copy";
import { cleanW9 } from "./fixtures";
import { pressUntilOn } from "./press";

const WIDTHS = [1440, 1024, 768, 390] as const;
const PATHS = ["/", "/pipeline", "/review", "/runs", "/queue", "/compare"] as const;
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function uploadClean(page: Page): Promise<string> {
  const name = `w9-pipeline-${Date.now()}.pdf`;
  await page.goto("/pipeline");
  await page.getByLabel(COPY.upload.label).setInputFiles({ name, mimeType: "application/pdf", buffer: cleanW9() });
  return name;
}

test("the pipeline page shows every step of an uploaded document", async ({ page }) => {
  const name = await uploadClean(page);
  const job = page.getByRole("button", { name });
  await expect(job).toBeVisible();
  await job.click();
  await expect(job).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("region", { name: COPY.pipeline.graphRegion })).toBeVisible();
  const steps = page.getByRole("list", { name: COPY.pipeline.stepList }).getByRole("listitem");
  await expect(steps).toHaveCount(10);
  await expect(steps.filter({ hasText: COPY.steps.scan }).filter({ hasText: COPY.nodeStatus.done })).toHaveCount(1);
});

test("keyboard focus thickens the stroke of a shaped control", async ({ page }) => {
  const name = await uploadClean(page);
  const job = page.getByRole("button", { name });
  await expect(job).toBeVisible();
  await page.keyboard.press("Tab");
  await job.focus();
  const width = await job.evaluate((el) => getComputedStyle(el).getPropertyValue("--bw").trim());
  expect(width).toBe("3px");
  const clip = await job.evaluate((el) => getComputedStyle(el).clipPath);
  expect(clip).toBe("none");
});

test("the upload shows the scan state of the new file", async ({ page }) => {
  await uploadClean(page);
  await expect(page.getByRole("status").filter({ has: page.getByText(COPY.status.approved) })).toBeVisible();
});

test("the display toggles keep their state", async ({ page }) => {
  await page.goto("/pipeline", { waitUntil: "networkidle" });
  const light = page.getByRole("button", { name: COPY.shell.lightMode });
  await pressUntilOn(light);
  await expect(page.locator("html")).toHaveAttribute("data-mode", "light");
  const pause = page.getByRole("button", { name: COPY.shell.pauseMotion });
  await pressUntilOn(pause);
  await expect(page.locator("html")).toHaveAttribute("data-motion", "off");
});

for (const width of WIDTHS) {
  test(`no page scrolls sideways at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const path of PATHS) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const sizes = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth }));
      expect(sizes.scroll, path).toBe(sizes.inner);
    }
  });
}

for (const mode of ["dark", "light"] as const) {
  test(`the pipeline page has no WCAG 2.2 AA violation in ${mode} mode on a phone`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await uploadClean(page);
    if (mode === "light") await pressUntilOn(page.getByRole("button", { name: COPY.shell.lightMode }));
    await expect(page.getByRole("region", { name: COPY.pipeline.graphRegion })).toBeVisible();
    await expect(page.getByRole("list", { name: COPY.pipeline.stepList }).getByRole("listitem")).toHaveCount(10);
    const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
  });
}

for (const width of WIDTHS) {
  test(`the tiles above the pipeline have one height in each row at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/pipeline");
    const tiles = page.locator(".tiles.pipeline-tiles > .tile");
    await expect(tiles).toHaveCount(5);
    const boxes = await tiles.evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((r) => ({ top: Math.round(r.top), height: Math.round(r.height) })));
    const rows = new Map<number, Set<number>>();
    for (const b of boxes) rows.set(b.top, (rows.get(b.top) ?? new Set<number>()).add(b.height));
    for (const heights of rows.values()) expect(heights.size).toBe(1);
  });
}

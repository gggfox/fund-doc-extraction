import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./auth";
import { CONFIG } from "../src/config";
import { COPY } from "../src/ui/copy";

const C = COPY.cost;
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function openCosts(page: Page) {
  await page.goto("/");
  await page.getByRole("navigation", { name: COPY.nav.label }).getByRole("link", { name: COPY.nav.costs }).click();
  await expect(page.getByRole("heading", { level: 1, name: COPY.headings.costs })).toBeVisible();
  await expect(page.getByRole("status")).toHaveCount(0);
}

test("the cost page shows three tables or the empty state", async ({ page }) => {
  await openCosts(page);
  const empty = page.getByText(C.empty(CONFIG.limits.costRollupDays));
  if (await empty.isVisible()) return;
  for (const spec of [C.byDay, C.byDocType, C.byModel]) {
    await expect(page.getByRole("table", { name: spec.title })).toBeVisible();
  }
  await expect(page.getByText(C.tiles.unknown)).toBeVisible();
});

for (const width of [1440, 375] as const) {
  test(`the cost page has no WCAG 2.2 AA violation and no sideways scroll at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openCosts(page);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
  });
}

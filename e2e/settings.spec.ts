import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { CONFIG } from "../src/config";
import { COPY } from "../src/ui/copy";

const S = COPY.settings;
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

test("the settings page shows the model of each step", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByRole("heading", { level: 1, name: COPY.headings.settings })).toBeVisible();
  const table = page.getByRole("table", { name: S.caption });
  await expect(table.getByRole("row", { name: new RegExp(S.steps.classify) })).toBeVisible();
  await expect(table.getByRole("row", { name: new RegExp(S.steps.extract) })).toBeVisible();
  await expect(table.getByText(CONFIG.models.extract, { exact: true })).toBeVisible();
});

for (const width of [1440, 375] as const) {
  test(`the settings page has no WCAG 2.2 AA violation and no sideways scroll at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/settings");
    await expect(page.getByRole("table", { name: S.caption })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
  });
}

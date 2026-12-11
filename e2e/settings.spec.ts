import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./auth";
import { CONFIG } from "../src/config";
import { COPY } from "../src/ui/copy";

const S = COPY.settings;
const MODELS = ["typesafe/jev-router", "openai/gpt-4o-mini"] as const;
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

test("the settings page shows the model of each step", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByRole("heading", { level: 1, name: COPY.headings.settings })).toBeVisible();
  const table = page.getByRole("table", { name: S.caption });
  await expect(table.getByRole("row", { name: new RegExp(S.steps.classify) })).toBeVisible();
  await expect(table.getByRole("row", { name: new RegExp(S.steps.extract) })).toBeVisible();
  await expect(table.getByText(CONFIG.models.extract, { exact: true })).toBeVisible();
});

test("an admin changes the verify model after a confirm step and the change is logged", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByRole("table", { name: S.caption })).toBeVisible();
  await expect(page.getByRole("button", { name: S.review })).toBeDisabled();
  const input = page.getByLabel(`${S.modelFor} ${S.steps.verify.toLowerCase()}`);
  const NEW_MODEL = (await input.inputValue()) === MODELS[0] ? MODELS[1] : MODELS[0];
  await input.fill("no-vendor");
  await expect(page.getByRole("button", { name: S.review })).toBeDisabled();
  await page.getByLabel(`${S.modelFor} ${S.steps.verify.toLowerCase()}`).fill(NEW_MODEL);
  await page.getByRole("button", { name: S.review }).click();
  await expect(page.getByRole("heading", { name: S.confirmTitle })).toBeVisible();
  await page.getByRole("button", { name: S.confirm }).click();
  await expect(page.getByRole("status").filter({ hasText: S.savedOk })).toBeVisible();
  const log = page.getByRole("table", { name: S.logCaption });
  await expect(log.getByText(NEW_MODEL, { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("table", { name: S.caption }).getByRole("row", { name: S.steps.verify })).toContainText(NEW_MODEL);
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

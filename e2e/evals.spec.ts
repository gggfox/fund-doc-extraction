import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { COPY } from "../src/ui/copy";
import { OTHER_MODELS, seedEvalRun, WRONG_FIELD } from "./seedEval";

const WIDTHS = [1440, 768, 375] as const;
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const C = COPY.evals.confusion;

test.beforeAll(seedEvalRun);

test("the evals page shows the last run with precision first", async ({ page }) => {
  await page.goto("/evals");
  await expect(page.getByRole("heading", { level: 1, name: COPY.headings.evals })).toBeVisible();
  await expect(page.getByText(COPY.evals.tiles.precision)).toBeVisible();
  const fields = page.getByRole("table", { name: COPY.evals.fields.caption });
  await expect(fields.getByRole("row").nth(1)).toContainText(WRONG_FIELD);
  await expect(fields.getByText(`1 ${COPY.evals.fields.wrongUnit}`)).toBeVisible();
});

test("the confusion matrix is a table with a word in each cell", async ({ page }) => {
  await page.goto("/evals");
  const matrix = page.getByRole("table", { name: C.caption });
  await expect(matrix).toBeVisible();
  const lpaRow = matrix.getByRole("row", { name: new RegExp(`${C.expected}: ${C.types.lpa}`) });
  await expect(lpaRow.getByRole("cell").nth(1)).toContainText(C.correct);
  await expect(lpaRow.getByRole("cell").nth(2)).toContainText(C.wrong);
  await expect(matrix.getByRole("columnheader")).toHaveCount(4);
});

test("the models panel compares the latest run of each model set", async ({ page }) => {
  await page.goto("/evals");
  const models = page.getByRole("table", { name: COPY.evals.models.caption });
  await expect(models.getByRole("row", { name: new RegExp(OTHER_MODELS.classify) })).toBeVisible();
  await expect(page.getByText(COPY.evals.models.single)).toHaveCount(0);
});

for (const width of WIDTHS) {
  test(`the evals page has no WCAG 2.2 AA violation and no sideways scroll at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/evals");
    await expect(page.getByRole("table", { name: C.caption })).toBeVisible();
    await expect(page.getByRole("status")).toHaveCount(0);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
  });
}

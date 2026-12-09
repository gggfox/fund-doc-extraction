import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { COPY } from "../src/ui/copy";
import { cleanW9 } from "./fixtures";

const PAGES = [
  { path: "/", heading: COPY.headings.documents },
  { path: "/review", heading: COPY.headings.review },
  { path: "/runs", heading: COPY.headings.runs },
  { path: "/queue", heading: COPY.headings.queue },
] as const;

for (const { path, heading } of PAGES) {
  test(`${path} has no WCAG 2 A or AA violation`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    await expect(page.getByRole("status")).toHaveCount(0);
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
  });
}

test("a document page with extracted fields has no WCAG 2 A or AA violation", async ({ page }) => {
  const name = `w9-a11y-${Date.now()}.pdf`;
  await page.goto("/");
  await page.getByLabel(COPY.upload.label).setInputFiles({ name, mimeType: "application/pdf", buffer: cleanW9() });
  const row = page.getByRole("row").filter({ has: page.getByRole("link", { name }) });
  await expect(row.getByText(COPY.status.approved)).toBeVisible();
  await row.getByRole("link", { name }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(page.getByRole("table").first()).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
});

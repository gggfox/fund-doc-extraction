import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./auth";
import { TEST_USER_NAME } from "../src/lib/access";
import { COPY } from "../src/ui/copy";
import { reviewW9 } from "./fixtures";

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const REVIEWER = "E2E Reviewer";

async function openReview(page: Page) {
  const name = `w9-golden-${Date.now()}.pdf`;
  await page.goto("/");
  await page.getByLabel(COPY.upload.label).setInputFiles({ name, mimeType: "application/pdf", buffer: reviewW9() });
  await expect(page.getByRole("row").filter({ has: page.getByRole("link", { name }) }).getByText(COPY.status.needs_review)).toBeVisible();
  await page.getByRole("navigation", { name: COPY.nav.label }).getByRole("link", { name: COPY.nav.review }).click();
  await page.getByRole("list", { name: COPY.pipeline.jobs }).getByRole("button", { name }).click();
  const fields = page.getByRole("list", { name: COPY.review.fieldList });
  await expect(fields).toBeVisible();
  const found = fields.getByRole("button").filter({ hasText: COPY.status.found });
  await found.first().click();
  await expect(page.locator("mark")).toBeVisible();
  return { name, fields };
}

test("a field shows its evidence on the page with a beam, and the arrow keys move between fields", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const { fields } = await openReview(page);
  await expect(page.locator("svg.beam")).toBeVisible();
  const rows = fields.getByRole("button");
  const pressed = fields.getByRole("button", { pressed: true });
  await expect(pressed).toHaveCount(1);
  const before = await pressed.innerText();
  await pressed.focus();
  await page.keyboard.press("ArrowDown");
  await expect(pressed).toHaveCount(1);
  expect(await pressed.innerText()).not.toBe(before);
  await expect(rows.first()).toBeVisible();
});

for (const width of [1440, 390]) {
  test(`the fields heading stays below the sticky nav at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await openReview(page);
    const heading = page.getByRole("heading", { name: COPY.review.fields, exact: true });
    await heading.evaluate((el) => el.scrollIntoView());
    await page.waitForTimeout(300);
    const nav = await page.locator("header").first().boundingBox();
    const box = await heading.boundingBox();
    expect(nav).not.toBeNull();
    expect(box).not.toBeNull();
    expect(box?.y ?? 0).toBeGreaterThanOrEqual((nav?.y ?? 0) + (nav?.height ?? 0));
  });
}

test("a reviewer adds a field to the golden set and verifies it", async ({ page }) => {
  await openReview(page);
  await page.getByLabel(COPY.review.checked).check();
  await page.getByLabel(COPY.golden.reviewer).first().fill(REVIEWER);
  await page.getByRole("button", { name: new RegExp(COPY.golden.add) }).click();
  await expect(page.getByRole("status").filter({ hasText: COPY.golden.added })).toBeVisible();
  const labels = page.getByRole("list", { name: COPY.golden.labels });
  await expect(labels.getByText(COPY.golden.draft, { exact: true })).toBeVisible();
  await labels.getByRole("button", { name: COPY.golden.verify }).click();
  await expect(labels.getByText(new RegExp(`${COPY.golden.verifiedBy} ${TEST_USER_NAME}`))).toBeVisible();
  await expect(labels.getByRole("button", { name: COPY.golden.unverify })).toBeVisible();
});

test("the golden bar needs a checked field", async ({ page }) => {
  await openReview(page);
  await expect(page.getByRole("button", { name: new RegExp(COPY.golden.add) })).toBeDisabled();
});

for (const [mode, width] of [["dark", 1440], ["light", 1440], ["dark", 390], ["light", 390]] as const) {
  test(`the review screen has no WCAG 2.2 AA violation in ${mode} mode at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openReview(page);
    if (mode === "light") await page.getByRole("button", { name: COPY.shell.lightMode }).click();
    await page.getByLabel(COPY.review.checked).check();
    await page.waitForFunction(() => document.getAnimations().length === 0);
    const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
    const sizes = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth }));
    expect(sizes.scroll).toBe(sizes.inner);
  });
}

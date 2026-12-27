import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./auth";
import { COPY } from "../src/ui/copy";
import { LONG_PAGES, longW9, reviewW9 } from "./fixtures";

const NEAR_PAGES = 5;
const EDGE = 1;

async function openDocument(page: Page) {
  const name = `w9-long-${Date.now()}.pdf`;
  await page.goto("/");
  await page.getByLabel(COPY.upload.label).setInputFiles({ name, mimeType: "application/pdf", buffer: longW9() });
  const row = page.getByRole("row").filter({ has: page.getByRole("link", { name }) });
  await expect(row.getByText(COPY.status.approved)).toBeVisible();
  await row.getByRole("link", { name }).click();
  const viewer = page.getByRole("region", { name: COPY.viewer.region });
  const goTo = page.getByLabel(COPY.viewer.goTo);
  await expect(goTo).toBeVisible();
  await expect(viewer.locator("canvas").first()).toBeVisible();
  const fields = page.getByRole("region", { name: COPY.detail.tableHelp });
  return { viewer, goTo, fields };
}

for (const width of [1440, 390]) {
  test(`a field goes to its evidence in the source document at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const { viewer, goTo, fields } = await openDocument(page);
    await goTo.fill(String(LONG_PAGES));
    await goTo.press("Enter");
    await expect(goTo).toHaveValue(String(LONG_PAGES));
    await expect(viewer.getByText(`Appendix ${LONG_PAGES}`)).toBeVisible();
    expect(await viewer.locator("canvas").count()).toBeLessThanOrEqual(NEAR_PAGES);

    await fields.getByRole("row").filter({ hasText: COPY.status.found }).first().getByRole("button").click();
    const mark = viewer.locator("mark").first();
    await expect(mark).toBeInViewport();
    await expect(goTo).toHaveValue("1");
    await expect(page.getByRole("status").filter({ hasText: COPY.viewer.shown(1) })).toBeVisible();

    const quote = (await fields.locator("q").innerText()).trim();
    const line = viewer.getByText(quote.split("\n")[0] ?? quote).first();
    const [m, l] = [await mark.boundingBox(), await line.boundingBox()];
    if (!m || !l) throw new Error("The highlight or the text has no box.");
    expect(m.y).toBeLessThanOrEqual(l.y + l.height / 2);
    expect(m.y + m.height).toBeGreaterThanOrEqual(l.y + l.height / 2);
    expect(m.x + EDGE).toBeGreaterThanOrEqual(l.x - EDGE);
    const sizes = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth }));
    expect(sizes.scroll).toBe(sizes.inner);
  });
}

test("a field without evidence shows a message and does not move the document", async ({ page }) => {
  const { viewer, goTo, fields } = await openDocument(page);
  await goTo.fill("5");
  await goTo.press("Enter");
  await expect(goTo).toHaveValue("5");
  await fields.getByRole("row").filter({ hasText: COPY.status.not_found }).first().getByRole("button").click();
  await expect(page.getByRole("status").filter({ hasText: COPY.viewer.noEvidence })).toBeVisible();
  await expect(goTo).toHaveValue("5");
  await expect(viewer.locator("mark")).toHaveCount(0);
});

test("the viewer works with the keyboard only", async ({ page }) => {
  const { viewer, goTo } = await openDocument(page);
  const next = page.getByRole("button", { name: COPY.viewer.next });
  await next.focus();
  await page.keyboard.press("Enter");
  await expect(goTo).toHaveValue("2");
  const sheet = viewer.getByRole("group", { name: COPY.viewer.pageOf(2, LONG_PAGES) });
  const before = await sheet.boundingBox();
  await page.getByRole("button", { name: COPY.viewer.zoomIn, exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await sheet.boundingBox())?.width).toBeCloseTo((before?.width ?? 0) * 1.25, 0);
  await expect(goTo).toHaveValue("2");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await sheet.boundingBox())?.width).toBeCloseTo(before?.width ?? 0, 0);
  await page.keyboard.press("Tab");
  await expect(viewer).toBeFocused();
  await page.keyboard.press("End");
  await expect(goTo).toHaveValue(String(LONG_PAGES));
});

test("the document page with a highlight has no WCAG 2.2 AA violation", async ({ page }) => {
  const { viewer, fields } = await openDocument(page);
  await fields.getByRole("row").filter({ hasText: COPY.status.found }).first().getByRole("button").click();
  await expect(viewer.locator("mark").first()).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
});

test("the review queue says that a quote is not in the document", async ({ page }) => {
  const name = `w9-quote-${Date.now()}.pdf`;
  await page.goto("/");
  await page.getByLabel(COPY.upload.label).setInputFiles({ name, mimeType: "application/pdf", buffer: reviewW9() });
  await expect(page.getByRole("row").filter({ has: page.getByRole("link", { name }) }).getByText(COPY.status.needs_review)).toBeVisible();
  await page.getByRole("navigation", { name: COPY.nav.label }).getByRole("link", { name: COPY.nav.review }).click();
  await page.getByRole("list", { name: COPY.pipeline.jobs }).getByRole("button", { name }).click();
  await expect(page.getByRole("status").filter({ hasText: COPY.viewer.notFound(1) })).toBeVisible();
  await expect(page.getByRole("region", { name: COPY.viewer.region }).locator("mark")).toHaveCount(0);
});

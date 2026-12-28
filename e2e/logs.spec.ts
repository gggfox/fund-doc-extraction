import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./auth";
import { COPY } from "../src/ui/copy";
import { cleanW9 } from "./fixtures";

const L = COPY.logs;
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function uploadClean(page: Page): Promise<string> {
  const name = `w9-logs-${Date.now()}.pdf`;
  await page.goto("/pipeline");
  await page.getByLabel(COPY.upload.label).setInputFiles({ name, mimeType: "application/pdf", buffer: cleanW9() });
  await page.getByRole("button", { name }).click();
  await expect(page.getByRole("list", { name: COPY.pipeline.stepList }).getByRole("listitem").filter({ hasText: COPY.steps.scan }).filter({ hasText: COPY.nodeStatus.done })).toHaveCount(1);
  return name;
}

test("a pipeline step opens its logs with the keyboard and with a click", async ({ page }) => {
  await uploadClean(page);
  const node = page.getByRole("button", { name: new RegExp(`${L.open}: .*${COPY.steps.scan}`) });
  await node.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: L.title(COPY.steps.scan) });
  await expect(dialog.getByText(L.attempts)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(node).toBeFocused();
  await node.click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: L.close }).click();
  await expect(dialog).toBeHidden();
});

for (const width of [1440, 390] as const) {
  test(`the logs page opens a row and has no violation or sideways scroll at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const name = await uploadClean(page);
    await page.getByRole("link", { name: COPY.nav.logs }).click();
    await expect(page.getByRole("heading", { level: 1, name: COPY.headings.logs })).toBeVisible();
    await page.getByRole("combobox", { name: L.stepFilter }).selectOption("scan");
    const row = page.getByRole("button", { name: new RegExp(`${L.open}: ${COPY.steps.scan}, ${name}`) });
    await row.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: L.title(COPY.steps.scan) });
    await expect(dialog.getByText(L.attempts)).toBeVisible();
    const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
    await page.keyboard.press("Escape");
    const sizes = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth }));
    expect(sizes.scroll).toBe(sizes.inner);
  });
}

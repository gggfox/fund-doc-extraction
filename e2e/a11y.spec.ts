import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./auth";
import { COPY } from "../src/ui/copy";
import { cleanW9 } from "./fixtures";

const PAGES = [
  { path: "/", heading: COPY.headings.documents },
  { path: "/review", heading: COPY.headings.review },
  { path: "/runs", heading: COPY.headings.runs },
  { path: "/queue", heading: COPY.headings.queue },
] as const;

const WIDTHS = [1440, 1024, 768, 390] as const;

for (const { path, heading } of PAGES) for (const width of WIDTHS) {
  test(`${path} has no WCAG 2 A or AA violation at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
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

test("the Documents and Upload tabs work with the keyboard", async ({ page }) => {
  await page.goto("/");
  const documents = page.getByRole("tab", { name: COPY.docs.tabDocuments });
  const upload = page.getByRole("tab", { name: COPY.upload.panel });
  await expect(documents).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tabpanel", { name: COPY.upload.panel })).toBeHidden();
  await documents.focus();
  await page.keyboard.press("ArrowRight");
  await expect(upload).toBeFocused();
  await expect(upload).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tabpanel", { name: COPY.upload.panel })).toBeVisible();
  await page.keyboard.press("Home");
  await expect(documents).toHaveAttribute("aria-selected", "true");
});

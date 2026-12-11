import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./auth";
import { COPY } from "../src/ui/copy";
import { cleanW9 } from "./fixtures";
import { pressUntilOn } from "./press";

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function uploadApproved(page: Page): Promise<string> {
  const name = `w9-runs-${Date.now()}.pdf`;
  await page.goto("/");
  await page.getByLabel(COPY.upload.label).setInputFiles({ name, mimeType: "application/pdf", buffer: cleanW9() });
  const row = page.getByRole("row").filter({ has: page.getByRole("link", { name }) });
  await expect(row.getByText(COPY.status.approved)).toBeVisible();
  return name;
}

test("the runs page lists a run and filters by status", async ({ page }) => {
  const name = await uploadApproved(page);
  await page.getByRole("navigation", { name: COPY.nav.label }).getByRole("link", { name: COPY.nav.runs }).click();
  await expect(page.getByRole("heading", { level: 1, name: COPY.headings.runs })).toBeVisible();
  const table = page.getByRole("table", { name: COPY.runs.panel });
  await expect(table.getByRole("link", { name })).toBeVisible();
  await pressUntilOn(page.getByRole("button", { name: COPY.status.needs_review }));
  await expect(table.getByRole("link", { name })).toHaveCount(0);
  await pressUntilOn(page.getByRole("button", { name: COPY.runs.all }));
  await expect(table.getByRole("link", { name })).toBeVisible();
});

test("the document page shows the run history", async ({ page }) => {
  const name = await uploadApproved(page);
  await page.getByRole("link", { name }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  const history = page.getByRole("list", { name: COPY.history.panel });
  await expect(history.getByRole("listitem")).toHaveCount(1);
  await expect(history.getByText(COPY.history.only)).toBeVisible();
  await expect(page.getByRole("link", { name: COPY.detail.pipeline })).toBeVisible();
});

test("the compare page explains a missing or wrong pair", async ({ page }) => {
  await page.goto("/compare");
  await expect(page.getByText(COPY.compare.missing)).toBeVisible();
  await page.goto("/compare?a=aaaaaaaaaaaaaaaa&b=bbbbbbbbbbbbbbbb");
  await expect(page.getByRole("alert")).toHaveText(COPY.compare.errors.not_found);
});

test("the queue page shows counts and the failed list", async ({ page }) => {
  await uploadApproved(page);
  await page.getByRole("navigation", { name: COPY.nav.label }).getByRole("link", { name: COPY.nav.queue }).click();
  await expect(page.getByRole("heading", { level: 1, name: COPY.headings.queue })).toBeVisible();
  await expect(page.getByText(COPY.queue.tiles.waiting, { exact: true })).toBeVisible();
  await expect(page.getByText(COPY.queue.tiles.finished, { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: COPY.queue.failed })).toBeVisible();
});

for (const [path, heading] of [["/runs", COPY.headings.runs], ["/queue", COPY.headings.queue]] as const) {
  for (const mode of ["dark", "light"] as const) {
    test(`${path} has no WCAG 2.2 AA violation in ${mode} mode on a phone`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await uploadApproved(page);
      await page.goto(path);
      if (mode === "light") await pressUntilOn(page.getByRole("button", { name: COPY.shell.lightMode }));
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
      await expect(page.getByRole("status")).toHaveCount(0);
      const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
    });
  }
}

test("the document page has no WCAG 2.2 AA violation with the run history", async ({ page }) => {
  const name = await uploadApproved(page);
  await page.getByRole("link", { name }).click();
  await expect(page.getByRole("list", { name: COPY.history.panel })).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
});

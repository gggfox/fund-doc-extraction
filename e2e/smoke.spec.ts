import type { Page } from "@playwright/test";
import { expect, test } from "./auth";
import { COPY } from "../src/ui/copy";
import { cleanW9, reviewW9 } from "./fixtures";

const CHROME = "main";

async function upload(page: Page, name: string, pdf: Buffer) {
  await page.goto("/");
  await page.getByLabel(COPY.upload.label).setInputFiles({ name, mimeType: "application/pdf", buffer: pdf });
  return page.getByRole("row").filter({ has: page.getByRole("link", { name }) });
}

test("the app loads and shows the main pages", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: COPY.headings.documents })).toBeVisible();
  const nav = page.getByRole("navigation", { name: COPY.nav.label });
  await nav.getByRole("link", { name: COPY.nav.review }).click();
  await expect(page.getByRole("heading", { level: 1, name: COPY.headings.review })).toBeVisible();
  await nav.getByRole("link", { name: COPY.nav.runs }).click();
  await expect(page.getByRole("heading", { level: 1, name: COPY.headings.runs })).toBeVisible();
});

test("a clean W-9 reaches the approved state", async ({ page }) => {
  const name = `w9-clean-${Date.now()}.pdf`;
  const row = await upload(page, name, cleanW9());
  await expect(row).toBeVisible();
  await expect(row.getByText(COPY.status.approved)).toBeVisible();
  await row.getByRole("link", { name }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(page.locator(CHROME).getByText(COPY.status.approved).first()).toBeVisible();
});

test("a W-9 with a wrong quote goes to review and a person approves it", async ({ page }) => {
  const name = `w9-review-${Date.now()}.pdf`;
  const row = await upload(page, name, reviewW9());
  await expect(row.getByText(COPY.status.needs_review)).toBeVisible();

  await page.getByRole("navigation", { name: COPY.nav.label }).getByRole("link", { name: COPY.nav.review }).click();
  const job = page.getByRole("list", { name: COPY.pipeline.jobs }).getByRole("button", { name });
  await job.click();
  await page.getByRole("button", { name: COPY.review.approve }).click();
  await expect(job).toBeHidden();

  await page.getByRole("navigation", { name: COPY.nav.label }).getByRole("link", { name: COPY.nav.documents }).click();
  await expect(page.getByRole("row").filter({ has: page.getByRole("link", { name }) }).getByText(COPY.status.approved)).toBeVisible();
});

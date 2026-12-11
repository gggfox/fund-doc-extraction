import { expect, test } from "@playwright/test";
import { COPY } from "../src/ui/copy";

test("a visitor who is not signed in sees only the sign-in page", async ({ page }) => {
  await page.goto("/runs");
  await expect(page.getByRole("heading", { level: 1, name: COPY.auth.title })).toBeVisible();
  await expect(page.getByRole("button", { name: COPY.auth.github })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: COPY.headings.runs })).toHaveCount(0);
});

test("the test user signs in and signs out", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: COPY.auth.testUser }).click();
  await expect(page.getByRole("heading", { level: 1, name: COPY.headings.documents })).toBeVisible();
  await page.getByRole("button", { name: COPY.auth.signOut }).click();
  await expect(page.getByRole("heading", { level: 1, name: COPY.auth.title })).toBeVisible();
});

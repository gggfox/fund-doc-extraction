import { expect, test } from "./auth";
import { COPY, EN } from "../src/ui/copy";
import { ES } from "../src/ui/i18n/es";
import { LOCALE_NAME } from "../src/ui/i18n/locale";

test("the language switch changes the page language and keeps the choice after reload", async ({ page }) => {
  await page.goto("/queue");
  await expect(page.getByRole("heading", { level: 1, name: EN.headings.queue })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");

  await page.getByRole("button", { name: LOCALE_NAME.es }).click();
  await expect(page.getByRole("heading", { level: 1, name: ES.headings.queue })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await expect(page.getByRole("button", { name: ES.auth.signOut })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: ES.headings.queue })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "es");

  await page.getByRole("button", { name: LOCALE_NAME.en }).click();
  await expect(page.getByRole("heading", { level: 1, name: COPY.headings.queue })).toBeVisible();
});

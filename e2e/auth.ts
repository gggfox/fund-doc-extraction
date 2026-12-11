import { expect, test as base, type Page } from "@playwright/test";
import { COPY } from "../src/ui/copy";

export async function signInAsTestUser(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: COPY.auth.testUser }).click();
  await expect(page.getByRole("heading", { level: 1, name: COPY.headings.documents })).toBeVisible();
}

export const test = base.extend<{ signedIn: undefined }>({
  signedIn: [
    async ({ page }, use) => {
      await signInAsTestUser(page);
      await use(undefined);
    },
    { auto: true },
  ],
});

export { expect };

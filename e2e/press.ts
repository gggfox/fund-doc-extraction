import { expect, type Locator } from "@playwright/test";

export async function pressUntilOn(button: Locator): Promise<void> {
  await expect(async () => {
    if ((await button.getAttribute("aria-pressed")) !== "true") await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true", { timeout: 1000 });
  }).toPass({ timeout: 15000 });
}

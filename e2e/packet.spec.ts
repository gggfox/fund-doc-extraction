import { expect, test } from "@playwright/test";
import { COPY } from "../src/ui/copy";
import { PACKET_PAGES, packetW9 } from "./fixtures";

test("the parent page of a packet shows its status and its child documents", async ({ page }) => {
  const name = `packet-${Date.now()}.pdf`;
  await page.goto("/");
  await page.getByLabel(COPY.upload.label).setInputFiles({ name, mimeType: "application/pdf", buffer: packetW9() });
  const parent = page.getByRole("row").filter({ has: page.getByRole("link", { name, exact: true }) });
  await expect(parent.getByText(COPY.status.split)).toBeVisible();
  await parent.getByRole("link", { name, exact: true }).click();
  const packet = page.getByRole("region", { name: COPY.detail.packetChildren });
  await expect(packet.getByRole("row")).toHaveCount(PACKET_PAGES.length + 1);
  for (const [i, pages] of PACKET_PAGES.entries()) {
    await expect(packet.getByRole("row").nth(i + 1).getByRole("cell").first()).toHaveText(pages);
  }
  await expect(page.getByText(COPY.detail.packetStatus)).toBeVisible();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.screenshot({ path: `e2e/.results/packet-${width}.png`, fullPage: true });
  }
});

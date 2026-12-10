import { expect, test } from "@playwright/test";
import { COPY } from "../src/ui/copy";
import { eicarPdf } from "./fixtures";

test("an EICAR file is quarantined and shown as quarantined", async ({ page }) => {
  const name = `eicar-${Date.now()}.pdf`;
  await page.goto("/");
  await page.getByLabel(COPY.upload.label).setInputFiles({ name, mimeType: "application/pdf", buffer: eicarPdf() });
  const row = page.getByRole("row").filter({ has: page.getByRole("link", { name }) });
  await expect(row.getByText(COPY.status.quarantined)).toBeVisible();
  await expect(row.getByText(COPY.status.approved)).toHaveCount(0);
});

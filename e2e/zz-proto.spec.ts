import { expect, test } from "./auth";
import { COPY } from "../src/ui/copy";
import { golden, NAME_LINE } from "./fixtures";
import { buildPagesPdf } from "./pdf";

const lines = (golden.pages[0]?.text ?? "").split("\n").map((l) => (l === NAME_LINE ? "1 Name of entity/individual: Zed Q. Placeholder-Person" : l));
const more = ["Instructions continued.", "Form W-9 (Rev. March 2024) page 2 of the instructions.", "Give Form W-9 to the requester. Do not send it to the IRS."];

for (const [v, w] of [["a", 1440], ["b", 1440], ["c", 1440], ["a", 390], ["b", 390], ["c", 390]] as const) {
  test(`proto ${v} ${w}`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: 1000 });
    const name = `w9-golden-${Date.now()}.pdf`;
    await page.goto("/");
    await page.getByLabel(COPY.upload.label).setInputFiles({ name, mimeType: "application/pdf", buffer: buildPagesPdf([lines, more, [...more, "Page three."]]) });
    await expect(page.getByRole("row").filter({ has: page.getByRole("link", { name }) }).getByText(COPY.status.needs_review)).toBeVisible();
    await page.goto(`/review?v=${v}`);
    await page.getByRole("list", { name: COPY.pipeline.jobs }).getByRole("button", { name }).click();
    const fields = page.getByRole("list", { name: COPY.review.fieldList });
    await fields.getByRole("button").filter({ hasText: COPY.status.found }).first().click();
    await page.waitForTimeout(3000);
    await page.locator("section.split").screenshot({ path: `/tmp/s155/proto-${v}-${w}.png` });
  });
}

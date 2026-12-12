import type { Page } from "@playwright/test";

/** Choose an action from the PDF preview header's PDF preview options menu. */
export async function chooseSavedPdfAction(
  page: Page,
  action: "Download saved PDF" | "Publish saved PDF",
) {
  await page
    .getByRole("region", { name: "Resume PDF output" })
    .getByRole("button", { name: "PDF preview options" })
    .click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

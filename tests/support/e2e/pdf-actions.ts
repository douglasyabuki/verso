import type { Page } from "@playwright/test";

/** Choose an action from the PDF preview header's Saved PDF actions menu. */
export async function chooseSavedPdfAction(
  page: Page,
  action: "Download saved PDF" | "Publish saved PDF",
) {
  await page
    .getByRole("region", { name: "Resume PDF output" })
    .getByRole("button", { name: "Saved PDF actions" })
    .click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

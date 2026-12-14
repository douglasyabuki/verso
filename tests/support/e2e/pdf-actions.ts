import type { Page } from "@playwright/test";

import { installPdfInspector } from "@/tests/support/e2e/career-harness";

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

/** Capture the actual PDF blobs sent to the preview, including draft output. */
export function capturePreviewPdfs(page: Page) {
  return page.addInitScript(() => {
    const previewPdfs: Blob[] = [];
    Object.assign(window, { previewPdfs });
    const createObjectURL = URL.createObjectURL;
    URL.createObjectURL = (object) => {
      if (object instanceof Blob && object.type === "application/pdf")
        previewPdfs.push(object);
      return createObjectURL(object);
    };
  });
}

/** Inspect the latest PDF blob after the preview has rendered the expected version. */
export async function inspectLatestPreview(page: Page) {
  await installPdfInspector(page);
  return page.evaluate(() => {
    const { previewPdfs } = window as typeof window & { previewPdfs?: Blob[] };
    const latest = previewPdfs?.at(-1);
    if (!latest) throw new Error("The viewer did not receive a PDF.");
    return window.careerPdf.inspectPdf(latest);
  });
}

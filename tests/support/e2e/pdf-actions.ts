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

/** Inspect the latest PDF blob, optionally matching text unique to one comparison pane. */
export async function inspectLatestPreview(page: Page, text?: string) {
  await installPdfInspector(page);
  return page.evaluate(async (text) => {
    const { previewPdfs } = window as typeof window & { previewPdfs?: Blob[] };
    for (const pdf of previewPdfs?.toReversed() ?? []) {
      const result = await window.careerPdf.inspectPdf(pdf);
      if (!text || result.pages.some((page) => page.text.includes(text)))
        return result;
    }
    throw new Error(
      `The viewer did not receive a matching PDF (${text ?? "any PDF"}).`,
    );
  }, text);
}

/** Compare rendered text and link geometry across independently opened PDFs. */
export function pdfLinkLayout({
  pages,
}: Awaited<ReturnType<typeof window.careerPdf.inspectPdf>>) {
  return pages.map(({ text, urls, positions, links, linkRects }) => ({
    text,
    urls,
    positions,
    links,
    linkRects,
  }));
}

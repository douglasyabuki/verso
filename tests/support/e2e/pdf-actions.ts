import type { Locator, Page } from "@playwright/test";

import { installPdfInspector } from "@/tests/support/e2e/career-harness";

/** Choose an action from the PDF preview header's PDF preview options menu. */
export async function chooseSavedPdfAction(
  page: Page,
  action: "Download saved PDF",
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

/** Share a version from its row in Overview and return the public URL path.
 * @param page Page showing the resume's Overview.
 * @param row Version row.
 * @returns {Promise<string>} The `/pdf/v/<token>` path shown after sharing.
 * @example const url = await shareVersion(page, rows.first())
 */
export async function shareVersion(page: Page, row: Locator): Promise<string> {
  await row.getByRole("button", { name: /^Actions for version/ }).click();
  await page.getByRole("menuitem", { name: "Share PDF", exact: true }).click();
  const review = page.getByRole("dialog", { name: "Share this version" });
  await review.getByRole("button", { name: "Share PDF", exact: true }).click();
  const shared = page.getByRole("dialog", { name: "Public link" });
  const link = shared.getByRole("link", { name: /\/pdf\/v\// });
  await link.waitFor({ timeout: 30_000 });
  const href = (await link.getAttribute("href"))!;
  await shared.getByRole("button", { name: "Done" }).click();
  return href;
}

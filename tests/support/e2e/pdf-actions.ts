import { readFile } from "node:fs/promises";

import type { Locator, Page } from "@playwright/test";

import { installPdfInspector } from "@/tests/support/e2e/career-harness";
import type { ResumeReviewExport } from "@/types-and-constants/resume-review";

/** Open review from the active resume's page-header actions. */
export async function openAiReview(page: Page) {
  await page.locator("button[data-resume-actions]").click();
  await page
    .getByRole("menuitem", { name: "Review with AI", exact: true })
    .click();
  return page.getByRole("dialog", {
    name: "Review a resume with AI",
    exact: true,
  });
}

/** Move to a step of the open review. */
export async function openReviewStep(
  dialog: Locator,
  name:
    | "Set up the review"
    | "Give it to your AI"
    | "Add the proposal"
    | "Review and stage",
) {
  await dialog
    .getByRole("navigation", { name: "Review steps" })
    .getByRole("button", { name })
    .click();
}

/** Open the import step from the active resume's page-header actions. */
export async function openProposalImport(page: Page) {
  await page.locator("button[data-resume-actions]").click();
  await page
    .getByRole("menuitem", { name: "Import review proposals", exact: true })
    .click();
  return page.getByRole("dialog", {
    name: "Review a resume with AI",
    exact: true,
  });
}

/** Read an actual browser download from the review dialog. */
export async function downloadReviewFile(
  page: Page,
  dialog: Locator,
  name: string,
) {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    dialog.getByRole("button", { name, exact: true }).click(),
  ]);
  return {
    name: download.suggestedFilename(),
    bytes: await readFile((await download.path())!),
  };
}

/** Decode the versioned review JSON from a real download. */
export async function downloadReviewJson(
  page: Page,
  dialog: Locator,
  name = "Download JSON",
) {
  const file = await downloadReviewFile(page, dialog, name);
  return {
    name: file.name,
    json: JSON.parse(file.bytes.toString("utf8")) as ResumeReviewExport,
  };
}

/** Choose a download from the PDF preview header's PDF preview options menu. */
export async function chooseSavedPdfAction(
  page: Page,
  action: "Download saved PDF" | "Download draft PDF",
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

/** Inspect every captured PDF blob. The saved PDF can finish preparing after the draft, so the newest blob is not always the draft. */
export async function inspectPreviews(page: Page) {
  await installPdfInspector(page);
  return page.evaluate(() => {
    const { previewPdfs } = window as typeof window & { previewPdfs?: Blob[] };
    return Promise.all(
      (previewPdfs ?? []).map((pdf) => window.careerPdf.inspectPdf(pdf)),
    );
  });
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

/** Create a version from the open Versions view.
 * @param page Page showing the resume's Versions view.
 * @param options Title replacing the suggested one, and the longest wait for the capture.
 * @returns Completion after the dialog closes and a toast confirms the stored version.
 * @example await createVersion(page, { title: "Sent to Acme" })
 */
export async function createVersion(
  page: Page,
  { title, timeout = 90_000 }: { title?: string; timeout?: number } = {},
) {
  await page
    .getByRole("button", { name: "Create version" })
    .click({ timeout: 20_000 });
  const dialog = page.getByRole("dialog", { name: "Create version" });
  if (title)
    await dialog.getByRole("textbox", { name: "Version title" }).fill(title);
  await dialog.getByRole("button", { name: "Create version" }).click();
  // Only success closes the dialog. An earlier toast may still be showing.
  await dialog.waitFor({ state: "hidden", timeout });
  await page.getByText("Private version created").first().waitFor();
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

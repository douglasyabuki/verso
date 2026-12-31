import type { PDFDocumentProxy } from "pdfjs-dist";

import { encodeIndexedPng } from "@/lib/output/indexed-png";
import {
  AGENT_REVIEW_LIMITS,
  type ReviewImage,
} from "@/types-and-constants/agent-review";

/** Attempts for one image, sharpest first; the first that fits the limit is used. */
const WHOLE = [
  { width: 1000, colors: 16 },
  { width: 1000, colors: 8 },
  { width: 850, colors: 8 },
  { width: 850, colors: 4 },
  { width: 700, colors: 4 },
] as const;
const HALF = [
  { width: 1400, colors: 16 },
  { width: 1400, colors: 8 },
  { width: 1200, colors: 8 },
  { width: 1000, colors: 8 },
  { width: 1000, colors: 4 },
] as const;

/** Part of a page's height each view shows; halves overlap so no line is cut. */
const VIEWS = {
  page: { from: 0, to: 1, attempts: WHOLE },
  top: { from: 0, to: 0.52, attempts: HALF },
  bottom: { from: 0.48, to: 1, attempts: HALF },
} as const;

/** One image with what it shows. */
export type RenderedImage = ReviewImage & { bytes: Uint8Array<ArrayBuffer> };

/** Compiled layout test to show beside the saved pages. */
export type PreviewPdf = {
  testId: string;
  /** Pages the test measured. */
  pages: number;
  bytes: Uint8Array;
  /** Six-digit colors its styles use. */
  colors: readonly string[];
};

/** Failure the customer can act on. */
export class PageImageError extends Error {}

/** Open one PDF for the time a task needs it.
 * @param bytes Compiled PDF, copied before PDF.js transfers it to its worker.
 * @param work Task that draws pages.
 * @returns The task's result.
 * @example await withPdf(bytes, (pdf) => drawView(pdf, 1, "page", colors, signal))
 */
async function withPdf<T>(
  bytes: Uint8Array,
  work: (pdf: PDFDocumentProxy) => Promise<T>,
): Promise<T> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/compiler/pdf.worker.mjs";
  const task = pdfjs.getDocument({
    data: bytes.slice(),
    isEvalSupported: false,
  });
  try {
    return await work(await task.promise);
  } finally {
    await task.destroy();
  }
}

/** Draw one view of a page as a small PNG.
 * @param pdf Open PDF.
 * @param number Page, starting at 1.
 * @param view Whole page or one half.
 * @param colors Six-digit colors to keep exact.
 * @param signal Stops drawing.
 * @returns {Promise<Uint8Array<ArrayBuffer> | null>} PNG within the size limit, or null when none fits.
 * @example await drawView(pdf, 1, "top", ["#4D0000"], signal)
 */
async function drawView(
  pdf: PDFDocumentProxy,
  number: number,
  view: keyof typeof VIEWS,
  colors: readonly string[],
  signal: AbortSignal,
): Promise<Uint8Array<ArrayBuffer> | null> {
  const page = await pdf.getPage(number);
  const { from, to, attempts } = VIEWS[view];
  let drawn: ImageData | undefined;
  for (const { width, colors: size } of attempts) {
    signal.throwIfAborted();
    if (drawn?.width !== width) {
      const scale = width / page.getViewport({ scale: 1 }).width;
      const { height } = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = Math.round(height * (to - from));
      const context = canvas.getContext("2d", { willReadFrequently: true })!;
      await page.render({
        canvas,
        canvasContext: context,
        viewport: page.getViewport({
          scale,
          offsetY: -Math.round(height * from),
        }),
        background: "#ffffff",
      }).promise;
      drawn = context.getImageData(0, 0, canvas.width, canvas.height);
    }
    const encoded = encodeIndexedPng(
      drawn.data,
      drawn.width,
      drawn.height,
      colors,
      size,
    );
    if (encoded.byteLength <= AGENT_REVIEW_LIMITS.pageBytes) return encoded;
  }
  return null;
}

/** Drop optional images, last first, until the package fits.
 * @param images Saved pages, then previews.
 * @param limit Bytes available for all images.
 * @returns {RenderedImage[]} Every whole page, with the previews and then the closer views that still fit. A tested layout keeps all its pages or none.
 * @example fitImages(images, AGENT_REVIEW_LIMITS.packageBytes - reviewBytes)
 */
export function fitImages(
  images: readonly RenderedImage[],
  limit: number,
): RenderedImage[] {
  let kept = [...images];
  const tooLarge = () =>
    kept.reduce((sum, { bytes }) => sum + bytes.byteLength, 0) > limit;
  while (tooLarge()) {
    const last = kept.at(-1);
    if (last?.kind !== "preview") break;
    kept = kept.filter(
      (image) => image.kind !== "preview" || image.testId !== last.testId,
    );
  }
  return tooLarge() ? kept.filter(({ kind }) => kind === "page") : kept;
}

/** Draw a compiled resume and some tested layouts as small color PNGs for an AI app.
 * @param bytes Compiled PDF of the saved resume.
 * @param colors Six-digit colors the resume's styles use.
 * @param limit Bytes available for all images.
 * @param signal Stops drawing when the review closes or changes.
 * @param previews Compiles the tested layouts to show, in order of preference. Used only for short resumes.
 * @returns {Promise<RenderedImage[]>} Each page whole, with closer halves in short resumes, then the tested layouts. Throws `PageImageError` when there are too many pages or one page cannot fit the limit.
 * @example const images = await renderReviewImages(output.bytes, colors, limit, signal)
 */
export async function renderReviewImages(
  bytes: Uint8Array,
  colors: readonly string[],
  limit: number,
  signal: AbortSignal,
  previews?: () => AsyncIterable<PreviewPdf>,
): Promise<RenderedImage[]> {
  const images: RenderedImage[] = [];
  const count = await withPdf(bytes, async (pdf) => {
    const { numPages } = pdf;
    if (numPages > AGENT_REVIEW_LIMITS.pages)
      throw new PageImageError(
        `Only resumes of up to ${AGENT_REVIEW_LIMITS.pages} pages can be sent. Download the files and attach them to your AI.`,
      );
    const views =
      numPages <= AGENT_REVIEW_LIMITS.detailedPages
        ? (["page", "top", "bottom"] as const)
        : (["page"] as const);
    for (let page = 1; page <= numPages; page++)
      for (const kind of views) {
        const drawn = await drawView(pdf, page, kind, colors, signal);
        if (drawn) images.push({ kind, page, bytes: drawn });
        else if (kind === "page")
          throw new PageImageError(
            `Page ${page} has too much detail to send. Download the files and attach them to your AI.`,
          );
      }
    return numPages;
  });
  if (!previews || count > AGENT_REVIEW_LIMITS.detailedPages)
    return fitImages(images, limit);
  let left: number = AGENT_REVIEW_LIMITS.previewImages;
  for await (const { testId, pages, bytes, colors } of previews()) {
    // A layout that cannot be shown completely is left out.
    const drawn = await withPdf(bytes, async (pdf) => {
      const result: RenderedImage[] = [];
      if (pdf.numPages !== pages || pages > left) return [];
      for (let page = 1; page <= pdf.numPages; page++) {
        const image = await drawView(pdf, page, "page", colors, signal);
        if (!image) return [];
        result.push({ kind: "preview", page, testId, bytes: image });
      }
      return result;
    });
    images.push(...drawn);
    left -= drawn.length;
  }
  return fitImages(images, limit);
}

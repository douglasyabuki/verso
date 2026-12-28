import { encodeGrayPng } from "@/lib/output/gray-png";
import { AGENT_REVIEW_LIMITS } from "@/types-and-constants/agent-review";

/** Attempts for one page, sharpest first; the first that fits the limit is used. */
const ATTEMPTS = [
  { width: 1000, shades: 8 },
  { width: 1000, shades: 4 },
  { width: 850, shades: 4 },
  { width: 700, shades: 4 },
] as const;

/** Failure the customer can act on. */
export class PageImageError extends Error {}

/** Draw every page of a compiled PDF as a small grayscale PNG for an AI app.
 * @param bytes Compiled PDF, copied before PDF.js transfers it to its worker.
 * @param signal Stops drawing when the review closes or changes.
 * @returns {Promise<Uint8Array<ArrayBuffer>[]>} One PNG per page in order. Throws `PageImageError` when there are too many pages or one page cannot fit the limit.
 * @example const pages = await renderPageImages(output.bytes, signal)
 */
export async function renderPageImages(
  bytes: Uint8Array,
  signal: AbortSignal,
): Promise<Uint8Array<ArrayBuffer>[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/compiler/pdf.worker.mjs";
  const task = pdfjs.getDocument({
    data: bytes.slice(),
    isEvalSupported: false,
  });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > AGENT_REVIEW_LIMITS.pages)
      throw new PageImageError(
        `Only resumes of up to ${AGENT_REVIEW_LIMITS.pages} pages can be sent. Download the files and attach them to your AI.`,
      );
    const images: Uint8Array<ArrayBuffer>[] = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      let image: Uint8Array<ArrayBuffer> | undefined;
      let drawn: ImageData | undefined;
      for (const { width, shades } of ATTEMPTS) {
        signal.throwIfAborted();
        if (drawn?.width !== width) {
          const scale = width / page.getViewport({ scale: 1 }).width;
          const viewport = page.getViewport({ scale });
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = Math.round(viewport.height);
          const context = canvas.getContext("2d", {
            willReadFrequently: true,
          })!;
          await page.render({
            canvas,
            canvasContext: context,
            viewport,
            background: "#ffffff",
          }).promise;
          drawn = context.getImageData(0, 0, canvas.width, canvas.height);
        }
        const encoded = encodeGrayPng(
          drawn.data,
          drawn.width,
          drawn.height,
          shades,
        );
        if (encoded.byteLength <= AGENT_REVIEW_LIMITS.pageBytes) {
          image = encoded;
          break;
        }
      }
      page.cleanup();
      if (!image)
        throw new PageImageError(
          `Page ${number} has too much detail to send. Download the files and attach them to your AI.`,
        );
      images.push(image);
    }
    return images;
  } finally {
    await task.destroy();
  }
}

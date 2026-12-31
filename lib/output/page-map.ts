import type { PDFWorker } from "pdfjs-dist";

import type { CareerResume } from "@/types-and-constants/career";
import type { PageMap, SectionPlace } from "@/types-and-constants/resume-review";

const POINTS_PER_MM = 72 / 25.4;
/** The renderer places a bookmark this far above its heading's baseline. */
const BOOKMARK_LIFT = 14;

/** Text positions of one PDF page, in points from its bottom edge. */
export type PageText = {
  height: number;
  baselines: number[];
  /** Baselines of text that reaches past a side margin. */
  outside?: number[];
};

export type PageMargins = Pick<
  CareerResume["layout"],
  "marginBottom" | "marginLeft" | "marginRight"
>;

/** Count printed lines; text on the same line can differ slightly in height. */
const lineCount = (baselines: readonly number[]) =>
  baselines
    .toSorted((left, right) => left - right)
    .filter((y, index, all) => index === 0 || y - all[index - 1] > 2).length;

/** One section bookmark, with a zero-based page index. */
export type PageBookmark = { title: string; page: number; y: number };

/** Turn text and bookmark positions into section places and unused page space.
 * @param pages Text baselines by page.
 * @param bookmarks Section bookmarks in printed order, including Summary.
 * @param sections Printed sections in order, with their heading in any casing.
 * @param marginBottomMm Bottom margin; text below it is the page number.
 * @returns {PageMap} Whole millimeters. `sections` is empty when a heading has no matching bookmark.
 * @example mapPages(pages, bookmarks, [{ sectionId: "work", heading: "EXPERIENCE" }], 25.4)
 */
export function mapPages(
  pages: readonly PageText[],
  bookmarks: readonly PageBookmark[],
  sections: readonly { sectionId: string; heading: string }[],
  marginBottomMm: number,
): PageMap {
  const bottom = marginBottomMm * POINTS_PER_MM;
  const mm = (points: number) => Math.max(0, Math.round(points / POINTS_PER_MM));
  // Descenders and rounding can put the last body line slightly below the margin.
  const body = pages.map(({ height, baselines }) => ({
    height,
    baselines: baselines
      .filter((y) => y > bottom - 3)
      .sort((left, right) => right - left),
  }));
  const spaceLeftMm = body.map(({ height, baselines }) =>
    mm((baselines.at(-1) ?? height) - bottom),
  );
  const measured = {
    spaceLeftMm,
    linesOutsideMargins: pages.reduce(
      (sum, { outside = [] }) => sum + lineCount(outside),
      0,
    ),
  };
  // A tested change can print the headings in another casing.
  const same = (title: string, heading: string) =>
    title.toUpperCase() === heading.toUpperCase();
  const places: SectionPlace[] = [];
  let at = 0;
  for (const { sectionId, heading } of sections) {
    while (at < bookmarks.length && !same(bookmarks[at].title, heading)) at++;
    const start = bookmarks[at];
    if (!start || !body[start.page]) return { ...measured, sections: [] };
    const next = bookmarks[++at];
    let end = { page: start.page, y: start.y - BOOKMARK_LIFT };
    let lines = 0;
    for (let page = start.page; page < body.length; page++) {
      if (next && page > next.page) break;
      const own = body[page].baselines.filter(
        (y) =>
          (page > start.page || y <= start.y) &&
          (!next || page < next.page || y > next.y),
      );
      lines += lineCount(own);
      const last = own.at(-1);
      if (last !== undefined) end = { page, y: last };
    }
    places.push({
      sectionId,
      startPage: start.page + 1,
      startMm: mm(body[start.page].height - start.y),
      endPage: end.page + 1,
      endMm: mm(body[end.page].height - end.y),
      lines,
    });
  }
  return { ...measured, sections: places };
}

/** List the sections that continue on another page.
 * @param map Measured layout.
 * @returns {string[]} Section IDs in printed order.
 * @example splitSections(map) // ["education"]
 */
export function splitSections({ sections }: PageMap): string[] {
  return sections.flatMap(({ sectionId, startPage, endPage }) =>
    endPage > startPage ? [sectionId] : [],
  );
}

/** Start one PDF.js worker for several measurements, because starting it takes longer than reading a resume.
 * @returns {Promise<PDFWorker>} Worker to pass to `readPageMap` and destroy afterwards.
 * @example const worker = await pageMapWorker()
 */
export async function pageMapWorker(): Promise<PDFWorker> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/compiler/pdf.worker.mjs";
  const worker = new pdfjs.PDFWorker();
  // Destroying a worker that is still starting rejects this unused promise.
  worker.promise.catch(() => {});
  return worker;
}

/** Measure where each section prints in a compiled PDF.
 * @param bytes Compiled PDF, copied before PDF.js transfers it to its worker.
 * @param sections Printed sections in order, with their heading in any casing.
 * @param margins Margins the PDF was rendered with.
 * @param worker Shared worker, which stays running. Omit it to start one for this PDF.
 * @returns {Promise<PageMap>} Measured layout; throws when the PDF cannot be read.
 * @example const map = await readPageMap(output.bytes, sections, resume.layout)
 */
export async function readPageMap(
  bytes: Uint8Array,
  sections: readonly { sectionId: string; heading: string }[],
  margins: PageMargins,
  worker?: PDFWorker,
): Promise<PageMap> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/compiler/pdf.worker.mjs";
  const task = pdfjs.getDocument({
    data: bytes.slice(),
    isEvalSupported: false,
    worker,
  });
  try {
    const pdf = await task.promise;
    const pages = await Promise.all(
      Array.from({ length: pdf.numPages }, async (_, index) => {
        const page = await pdf.getPage(index + 1);
        const { items } = await page.getTextContent();
        const { width, height } = page.getViewport({ scale: 1 });
        // Side bearings and rounding can put a glyph slightly past the margin.
        const left = margins.marginLeft * POINTS_PER_MM - 2;
        const right = width - margins.marginRight * POINTS_PER_MM + 2;
        const printed = items.flatMap((item) =>
          "str" in item && item.str.trim()
            ? [
                {
                  x: Number(item.transform[4]),
                  y: Number(item.transform[5]),
                  width: item.width,
                },
              ]
            : [],
        );
        return {
          height,
          baselines: printed.map(({ y }) => y),
          outside: printed.flatMap(({ x, y, width }) =>
            x < left || x + width > right ? [y] : [],
          ),
        };
      }),
    );
    const outline = (await pdf.getOutline()) ?? [];
    const bookmarks = await Promise.all(
      outline.map(async ({ title, dest }) => {
        const [page, , , y] = Array.isArray(dest) ? dest : [];
        return {
          title,
          page: page ? await pdf.getPageIndex(page) : -1,
          y: Number(y),
        };
      }),
    );
    return mapPages(pages, bookmarks, sections, margins.marginBottom);
  } finally {
    await task.destroy();
  }
}

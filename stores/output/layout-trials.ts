import type { PDFWorker } from "pdfjs-dist";

import { planLayoutTests } from "@/lib/career/layout-tests";
import { pageMapWorker, readPageMap, splitSections } from "@/lib/output/page-map";
import type { CareerController } from "@/stores/career/controller";
import type { CareerHead } from "@/stores/career/persistence";
import type { LivePreview } from "@/stores/output/live-preview";
import type { CareerResume } from "@/types-and-constants/career";
import {
  LAYOUT_TEST_LIMITS,
  type LayoutTestResult,
  type ReviewLayout,
  type ReviewLayoutTests,
  type ReviewSection,
} from "@/types-and-constants/resume-review";

type TrialSource = {
  preview: LivePreview;
  owner: CareerController;
  head: CareerHead;
  /** Printed sections in order, with headings as printed. */
  content: readonly ReviewSection[];
  signal: AbortSignal;
};

/** Match printed headings to section IDs.
 * @param content Printed sections in order.
 * @returns Section IDs and headings for `readPageMap`.
 * @example printedSections(review.content)
 */
const printedSections = (content: readonly ReviewSection[]) =>
  content.map(({ sectionId, heading }) => ({
    sectionId,
    heading: heading.printed,
  }));

/** Render one layout of a saved resume without saving or displaying it.
 * @param source Preview, saved content, and cancellation.
 * @param resume Saved resume that receives the layout.
 * @param layout Complete layout to render.
 * @param worker Shared PDF.js worker for a series of measurements.
 * @returns Function that measures the finished PDF; rejects when the layout cannot be rendered.
 * @example const measure = await renderLayout(source, resume, layout)
 */
async function renderLayout(
  { preview, owner, head, content, signal }: TrialSource,
  resume: CareerResume,
  layout: CareerResume["layout"],
  worker?: PDFWorker,
) {
  const bytes = await preview.requestTrial(
    owner,
    head,
    { ...resume, layout },
    signal,
  );
  return () =>
    readPageMap(bytes, printedSections(content), layout.marginBottom, worker);
}

/** Render and measure one layout of a saved resume, without saving or displaying it.
 * @param source Preview, saved content, and cancellation.
 * @param resume Saved resume that receives the layout.
 * @param layout Complete layout to measure.
 * @returns {Promise<PageMap>} Page map; rejects when the layout cannot be rendered or read.
 * @example const map = await measureLayout(source, resume, layout)
 */
export async function measureLayout(
  source: TrialSource,
  resume: CareerResume,
  layout: CareerResume["layout"],
) {
  return (await renderLayout(source, resume, layout))();
}

/** Render the planned layout changes one at a time until they finish or time runs out.
 * @param source Preview, saved content, and cancellation.
 * @param resume Reviewed resume.
 * @param layout Exported layout of the review.
 * @param bytes PDF of the unchanged resume.
 * @param onProgress Receives finished and planned test counts.
 * @returns {Promise<ReviewLayoutTests | null>} Results of the finished tests, or null when the unchanged PDF cannot be measured or the review is canceled.
 * @example const results = await runLayoutTests(source, resume, base.layout, output.bytes, show)
 */
export async function runLayoutTests(
  source: TrialSource,
  resume: CareerResume,
  layout: ReviewLayout,
  bytes: Uint8Array,
  onProgress: (done: number, total: number) => void,
): Promise<ReviewLayoutTests | null> {
  const timeout = AbortSignal.timeout(LAYOUT_TEST_LIMITS.timeoutMs);
  const signal = AbortSignal.any([source.signal, timeout]);
  const stopped = new Promise<null>((resolve) => {
    signal.addEventListener("abort", () => resolve(null), { once: true });
  });
  const worker = await pageMapWorker();
  try {
    const current = await Promise.race([
      readPageMap(
        bytes,
        printedSections(source.content),
        resume.layout.marginBottom,
        worker,
      ).catch(() => null),
      stopped,
    ]);
    if (!current) return null;
    const planned = planLayoutTests(
      source.head.document,
      resume,
      layout,
      source.content,
      splitSections(current),
    );
    const results = new Map<number, LayoutTestResult>();
    const reads: Promise<void>[] = [];
    let done = 0;
    const settle = () => onProgress(++done, planned.length);
    onProgress(done, planned.length);
    for (const [index, { changes, layout: tested }] of planned.entries()) {
      if (signal.aborted) break;
      // One layout that cannot be rendered does not stop the others.
      const measure = await Promise.race([
        renderLayout({ ...source, signal }, resume, tested, worker).catch(
          () => null,
        ),
        stopped,
      ]);
      if (!measure) {
        settle();
        continue;
      }
      // Read this PDF while the next layout renders.
      reads.push(
        measure()
          .then((map) => {
            if (!signal.aborted)
              results.set(index, {
                changes,
                pages: map.spaceLeftMm.length,
                lastPageSpaceMm: map.spaceLeftMm.at(-1)!,
                splitSectionIds: splitSections(map),
              });
          })
          .catch(() => {})
          .then(settle),
      );
    }
    await Promise.race([Promise.all(reads), stopped]);
    if (source.signal.aborted) return null;
    const tests = planned.flatMap((_, index) => results.get(index) ?? []);
    return { current, tests, untested: planned.length - tests.length };
  } finally {
    worker.destroy();
  }
}

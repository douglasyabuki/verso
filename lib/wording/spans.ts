import type { RichSpan } from "@/lib/career/wording";

/**
 * Normalize editable wording without losing text or formatting.
 * @param spans Structured wording, including legacy empty or adjacent equivalent spans.
 * @returns {RichSpan[]} Fresh spans, merged and split at the schema's 20,000 UTF-16-unit limit; empty wording has one plain span.
 * @example normalizeSpans([{ text: "Hello", emphasis: false, href: "" }]);
 */
export function normalizeSpans(spans: readonly RichSpan[]): RichSpan[] {
  const runs: RichSpan[] = [];
  for (const span of spans) {
    if (!span.text) continue;
    const last = runs.at(-1);
    if (
      last &&
      last.emphasis === span.emphasis &&
      last.href === span.href &&
      last.bold === span.bold
    ) {
      last.text += span.text;
    } else {
      const { text, emphasis, href, bold } = span;
      runs.push({ text, emphasis, href, ...(bold && { bold }) });
    }
  }

  const result: RichSpan[] = [];
  for (const run of runs) {
    for (let start = 0; start < run.text.length;) {
      let end = Math.min(start + 20_000, run.text.length);
      if (
        end < run.text.length &&
        /[\uD800-\uDBFF]/.test(run.text[end - 1]) &&
        /[\uDC00-\uDFFF]/.test(run.text[end])
      ) {
        end--;
      }
      result.push({ ...run, text: run.text.slice(start, end) });
      start = end;
    }
  }
  return result.length ? result : [{ text: "", emphasis: false, href: "" }];
}

/**
 * Compare wording independently of empty spans and equivalent segmentation.
 * @param left Existing wording.
 * @param right Proposed wording.
 * @returns {boolean} Whether both represent the same text, formatting, and destinations.
 * @example equivalentSpans(previous, next);
 */
export function equivalentSpans(
  left: readonly RichSpan[],
  right: readonly RichSpan[],
): boolean {
  return (
    JSON.stringify(normalizeSpans(left)) ===
    JSON.stringify(normalizeSpans(right))
  );
}

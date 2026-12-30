import { arrangementChoices } from "@/lib/career/entry-layout";
import { applyLayoutChange } from "@/lib/career/layout-proposal";
import { resumeLayoutSchema } from "@/lib/career/model";
import type {
  CareerDocument,
  CareerResume,
} from "@/types-and-constants/career";
import {
  LAYOUT_TEST_LIMITS,
  type LayoutTestChange,
  type ReviewLayout,
  type ReviewLine,
  type ReviewSection,
} from "@/types-and-constants/resume-review";

/** Smallest values that still look like a professional resume. */
const FLOORS = {
  margin: 15,
  fontSize: 9.5,
  lineHeight: 1.1,
  sectionGap: 2,
  entryGap: 3,
} as const;

/** The template's automatic entry spacing, as a multiple of the text size. */
const AUTO_ENTRY_GAP = 0.7;

export type LayoutTest = {
  changes: LayoutTestChange[];
  /** Complete layout to render. */
  layout: CareerResume["layout"];
};

/** Round a control value to its smallest increment.
 * @param value Computed value.
 * @returns {number} Value with at most two decimals.
 * @example rounded(1.1500000001) // 1.15
 */
const rounded = (value: number) => Math.round(value * 100) / 100;

/** Join neighboring lines that each fill only one side.
 * @param lines Lines a section prints now.
 * @returns {ReviewLine[][]} One rearranged copy per pair that fits on a single line.
 * @example joinedLines([{ start: ["title"] }, { end: ["issued"] }]) // [[{ start: ["title"], end: ["issued"] }]]
 */
export function joinedLines(lines: readonly ReviewLine[]): ReviewLine[][] {
  return lines.slice(1).flatMap((line, index) => {
    const previous = lines[index];
    if ("block" in line || "block" in previous) return [];
    if (line.centered || previous.centered) return [];
    const [left, right] = [previous, line].map(({ start, end }) =>
      start?.length && end?.length ? "both" : start?.length ? "start" : "end",
    );
    if (left === "both" || right === "both" || left === right) return [];
    const joined = {
      start: previous.start ?? line.start,
      end: previous.end ?? line.end,
    };
    return [[...lines.slice(0, index), joined, ...lines.slice(index + 2)]];
  });
}

/** Plan the layout changes worth rendering for one review, most useful first.
 * @param document Reviewed workspace.
 * @param resume Reviewed resume.
 * @param layout Exported layout values and section lines.
 * @param content Reviewed sections in printed order.
 * @param split IDs of the sections that now continue on another page.
 * @returns {LayoutTest[]} At most `LAYOUT_TEST_LIMITS.tests` valid layouts that differ from the current one.
 * @example planLayoutTests(document, resume, review.layout, review.content, ["education"])
 */
export function planLayoutTests(
  document: CareerDocument,
  resume: CareerResume,
  layout: ReviewLayout,
  content: readonly Pick<ReviewSection, "sectionId" | "kind" | "entries">[],
  split: readonly string[],
): LayoutTest[] {
  const planned: LayoutTestChange[][] = [];
  const add = (...changes: (LayoutTestChange | null)[]) => {
    const made = changes.filter((change) => change !== null);
    if (made.length) planned.push(made);
  };
  const smaller = (
    settingKey: "fontSize" | "lineHeight" | "sectionGap" | "entryGap",
    current: number,
    value: number,
  ): LayoutTestChange | null => {
    const next = rounded(Math.max(FLOORS[settingKey], value));
    return next < current ? { settingKey, value: next } : null;
  };
  const margins = (
    keys: readonly (
      "marginTop" | "marginBottom" | "marginLeft" | "marginRight"
    )[],
    half: boolean,
  ) =>
    keys.map((settingKey): LayoutTestChange | null => {
      const current = layout[settingKey];
      const value = half
        ? Math.ceil((current + FLOORS.margin) / 2)
        : FLOORS.margin;
      return value < current ? { settingKey, value } : null;
    });
  const sides = ["marginLeft", "marginRight"] as const;
  const all = ["marginTop", "marginBottom", ...sides] as const;
  add(...margins(["marginBottom"], true));
  add(...margins(["marginTop"], true));
  add(...margins(sides, true));
  add(...margins(all, true));

  const { fontSize, lineHeight, sectionGap } = layout;
  const entryGap =
    typeof layout.entryGap === "number"
      ? layout.entryGap
      : AUTO_ENTRY_GAP * fontSize;
  const spacing = [
    smaller("lineHeight", lineHeight, lineHeight - 0.05),
    smaller("entryGap", entryGap, Math.round(entryGap * 0.6)),
    smaller("sectionGap", sectionGap, sectionGap * 0.6),
  ];
  for (const change of spacing) add(change);
  add(...spacing);

  for (const sectionId of split)
    add({ settingKey: "pageBreaks", sectionId, value: "section" });

  // Stronger changes come later, so a slow device still tests each kind once.
  add(...margins(["marginBottom"], false));
  add(...margins(["marginTop"], false));
  add(...margins(sides, false));
  add(...margins(all, false));
  add(smaller("fontSize", fontSize, fontSize - 0.5));

  // Alternate between sections, so one with many choices cannot use up the list.
  const arrangements = content
    .filter(({ entries }) => entries.length)
    .map(({ sectionId, kind }) => {
      const current = layout.arrangements.find(
        (item) => item.sectionId === sectionId,
      )!;
      // A named arrangement would replace the styles of hand-arranged lines.
      const values: LayoutTestChange["value"][] = [
        ...joinedLines(current.lines),
        ...(current.value === "custom"
          ? []
          : Object.keys(arrangementChoices(kind)).reverse()),
      ];
      return values.map((value): LayoutTestChange => ({
        settingKey: "arrangements",
        sectionId,
        value,
      }));
    });
  for (let index = 0; arrangements.some((list) => list[index]); index++)
    for (const list of arrangements) add(list[index] ?? null);

  const seen = new Set([JSON.stringify(resume.layout)]);
  const tests: LayoutTest[] = [];
  for (const changes of planned) {
    if (tests.length === LAYOUT_TEST_LIMITS.tests) break;
    const next = changes.reduce<CareerResume["layout"] | null>(
      (value, { settingKey: key, ...change }) =>
        value && applyLayoutChange(value, document, { key, ...change }),
      resume.layout,
    );
    if (!next || !resumeLayoutSchema.safeParse(next).success) continue;
    const id = JSON.stringify(next);
    if (seen.has(id)) continue;
    seen.add(id);
    tests.push({ changes, layout: next });
  }
  return tests;
}

import { arrangementChoices } from "@/lib/career/entry-layout";
import { contrastAgainstWhite } from "@/lib/career/layout-display";
import { applyLayoutChange, INHERIT } from "@/lib/career/layout-proposal";
import { resumeLayoutSchema } from "@/lib/career/model";
import { effectiveResume, requiredHeadingIds } from "@/lib/career/resumes";
import {
  reviewStyles,
  styleChanges,
  styleContent,
} from "@/lib/career/review-styles";
import type { HexColor } from "@/lib/output/colors";
import type {
  CareerDocument,
  CareerResume,
} from "@/types-and-constants/career";
import {
  LAYOUT_TEST_CATEGORIES,
  LAYOUT_TEST_LIMITS,
  type LayoutTestCategory,
  type LayoutTestChange,
  type LayoutTestResult,
  type ReviewLayout,
  type ReviewLayoutTests,
  type ReviewLine,
  type ReviewPageGoal,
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

/** Largest values the tests try when they add space or emphasis. */
const CEILINGS = {
  fontSize: 11,
  lineHeight: 1.3,
  sectionGap: 8,
  entryGap: 14,
  nameSize: 28,
  sectionSize: 15,
  entryTitleSize: 13,
} as const;

/** Lowest contrast against white that still reads as normal text. */
const READABLE_CONTRAST = 4.5;

export type LayoutTest = Pick<
  LayoutTestResult,
  "id" | "category" | "changes" | "lowestContrast"
> & {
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

/** Categories worth seeing first, because measurements say least about them. */
const PREVIEW_ORDER: readonly LayoutTestCategory[] = [
  "arrangements",
  "hierarchy",
  "dates",
  "links",
  "spacing",
  "headings",
  "header",
  "sections",
  "typography",
  "pages",
  "combined",
];

/** Choose the tested layouts worth showing as images.
 * @param results Finished tests with the unchanged layout.
 * @param goal Page goal of the review.
 * @param limit Most layouts to choose.
 * @returns {string[]} Test IDs of different categories, without layouts that add pages, cross a margin, or are hard to read. When the resume misses its page goal, the smallest change that meets it comes first.
 * @example previewTests(review.layoutTests, { kind: "max", pages: 1 }, 3)
 */
export function previewTests(
  { current, tests }: ReviewLayoutTests,
  goal: ReviewPageGoal,
  limit: number,
): string[] {
  const pages = current.spaceLeftMm.length;
  const target = goal.kind === "max" ? goal.pages : pages;
  const usable = tests.filter(
    (test) =>
      test.pages <= Math.max(pages, target) &&
      test.linesOutsideMargins <= (current.linesOutsideMargins ?? 0) &&
      (test.lowestContrast ?? 21) >= READABLE_CONTRAST,
  );
  const fitting =
    pages > target
      ? usable
          .filter((test) => test.pages <= target)
          .sort((left, right) => left.changes.length - right.changes.length)
          .slice(0, 1)
      : [];
  const chosen = new Map(fitting.map((test) => [test.category, test.id]));
  for (const category of PREVIEW_ORDER) {
    const best = usable
      .filter((test) => test.category === category)
      .sort(
        (left, right) =>
          left.pages - right.pages ||
          left.splitSectionIds.length - right.splitSectionIds.length,
      )[0];
    if (best && !chosen.has(category)) chosen.set(category, best.id);
  }
  return [...chosen.values()].slice(0, limit);
}

/** Plan the layout changes worth rendering for one review. Every part of the
 * design gets a test before any part gets a second one, and custom styles are
 * changed only where a test names them.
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
  const planned = new Map<LayoutTestCategory, LayoutTestChange[][]>(
    LAYOUT_TEST_CATEGORIES.map((category) => [category, []]),
  );
  const add = (
    category: LayoutTestCategory,
    ...changes: (LayoutTestChange | null)[]
  ) => {
    const made = changes.filter((change) => change !== null);
    if (made.length && made.length <= LAYOUT_TEST_LIMITS.changes)
      planned.get(category)!.push(made);
  };
  const effective = effectiveResume(document, resume);
  const printed = styleContent(
    document,
    effective,
    new Set(requiredHeadingIds(document, effective)),
  );
  const { elements } = reviewStyles(resume.layout, printed);
  const element = (id: string) => elements.find((item) => item.id === id);

  type Spacing = "fontSize" | "lineHeight" | "sectionGap" | "entryGap";
  const smaller = (
    settingKey: Spacing,
    current: number,
    value: number,
  ): LayoutTestChange | null => {
    const next = rounded(Math.max(FLOORS[settingKey], value));
    return next < current ? { settingKey, value: next } : null;
  };
  const larger = (
    settingKey: keyof typeof CEILINGS,
    current: number,
    value: number,
  ): LayoutTestChange | null => {
    const next = rounded(Math.min(CEILINGS[settingKey], value));
    return next > current ? { settingKey, value: next } : null;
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

  const { fontSize, lineHeight, sectionGap } = layout;
  add("typography", smaller("fontSize", fontSize, fontSize - 0.5));
  add("typography", larger("fontSize", fontSize, fontSize + 0.5));
  add("typography", {
    settingKey: "font",
    value: layout.font === "source-sans" ? "inter" : "source-sans",
  });

  const entryGap =
    typeof layout.entryGap === "number"
      ? layout.entryGap
      : AUTO_ENTRY_GAP * fontSize;
  const tighter = [
    smaller("lineHeight", lineHeight, lineHeight - 0.05),
    smaller("entryGap", entryGap, Math.round(entryGap * 0.6)),
    smaller("sectionGap", sectionGap, sectionGap * 0.6),
  ];
  add("spacing", ...tighter);
  add(
    "spacing",
    larger("lineHeight", lineHeight, lineHeight + 0.05),
    larger("entryGap", entryGap, Math.round(entryGap * 1.4)),
    larger("sectionGap", sectionGap, sectionGap * 1.4),
  );
  for (const change of tighter) add("spacing", change);

  const sides = ["marginLeft", "marginRight"] as const;
  const all = ["marginTop", "marginBottom", ...sides] as const;
  add("pages", ...margins(all, true));
  for (const sectionId of split)
    add("pages", { settingKey: "pageBreaks", sectionId, value: "section" });
  add("pages", ...margins(sides, true));
  add("pages", ...margins(["marginTop", "marginBottom"], true));
  add("pages", ...margins(all, false));

  /** Give one field its own color or weight in every section where it has none. */
  const fieldTest = (
    fieldKey: string,
    settingKey: "fieldColor" | "fieldWeight",
    value: string,
  ) =>
    printed.sections
      .flatMap(({ id: sectionId, entries }): LayoutTestChange[] => {
        const field = element(`field/${sectionId}/${fieldKey}`);
        const property =
          field?.[settingKey === "fieldColor" ? "color" : "weight"];
        return entries.length && property && property.source !== "section"
          ? [{ settingKey, sectionId, fieldKey, value }]
          : [];
      })
      .slice(0, LAYOUT_TEST_LIMITS.changes);
  add("dates", ...fieldTest("dateRange", "fieldColor", "dark-gray"));
  // Dates in a pale color of their own are tested where they are set.
  for (const {
    settingKey,
    sectionId,
    entryId,
    fieldKey,
  } of layout.fieldOverrides) {
    const field = element(
      ["field", sectionId, entryId, fieldKey].filter(Boolean).join("/"),
    );
    if (
      settingKey === "fieldColor" &&
      (field?.color?.contrast ?? 21) < READABLE_CONTRAST
    )
      add(fieldKey === "dateRange" ? "dates" : "sections", {
        settingKey,
        sectionId,
        ...(entryId && { entryId }),
        fieldKey,
        value: INHERIT,
      });
  }
  add("dates", ...fieldTest("dateRange", "fieldWeight", "semibold"));

  add("links", {
    settingKey: "linkColor",
    value:
      layout.linkColor === "template-default"
        ? "dark-navy"
        : "template-default",
  });
  const linked = printed.sections.filter(({ entries }) =>
    entries.some(({ links }) => links),
  );
  const toggleLinks = (
    settingKey: "linkIcons" | "linkArrangement",
    off: string,
    on: string,
  ) =>
    linked
      .map(({ id: sectionId }): LayoutTestChange | null =>
        layout.links.find((item) => item.sectionId === sectionId)?.[
          settingKey
        ] === off
          ? { settingKey, sectionId, value: on }
          : null,
      )
      .slice(0, LAYOUT_TEST_LIMITS.changes);
  add("links", ...toggleLinks("linkArrangement", "stacked", "side-by-side"));
  add("links", ...toggleLinks("linkIcons", "off", "on"));

  const titleSize =
    typeof layout.entryTitleSize === "number"
      ? layout.entryTitleSize
      : fontSize;
  add("hierarchy", larger("entryTitleSize", titleSize, titleSize + 1));
  add("hierarchy", {
    settingKey: "entryTitleWeight",
    value: layout.entryTitleWeight === "bold" ? "semibold" : "bold",
  });
  add("hierarchy", {
    settingKey: "secondaryColor",
    value: layout.secondaryColor === "dark-gray" ? "black" : "dark-gray",
  });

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
    for (const list of arrangements) add("arrangements", list[index] ?? null);

  const headingSize = Number(element("headings")?.size?.value ?? 12);
  add("headings", larger("sectionSize", headingSize, headingSize + 1));
  add("headings", {
    settingKey: "sectionCasing",
    value: layout.sectionCasing === "uppercase" ? "original" : "uppercase",
  });
  add("headings", {
    settingKey: "sectionDivider",
    value: layout.sectionDivider === "on" ? "off" : "on",
  });

  const nameSize = Number(element("name")?.size?.value ?? 20);
  add("header", larger("nameSize", nameSize, nameSize + 3));
  add("header", {
    settingKey: "headerAlignment",
    value: layout.headerAlignment === "center" ? "left" : "center",
  });
  add("header", {
    settingKey: "contactSeparator",
    value: layout.contactSeparator === "space" ? "dot" : "space",
  });

  for (const field of ["location", "technologies"])
    add("sections", ...fieldTest(field, "fieldColor", "dark-gray"));

  add("combined", ...tighter, ...margins(all, true));
  add(
    "combined",
    smaller("fontSize", fontSize, fontSize - 0.5),
    ...margins(all, true),
  );

  const seen = new Set([JSON.stringify(resume.layout)]);
  const tests: LayoutTest[] = [];
  // Every category gets one test before any gets a second, so a slow device
  // still covers the whole design.
  const rounds = Math.max(...[...planned.values()].map(({ length }) => length));
  for (let round = 0; round < rounds; round++)
    for (const [category, list] of planned) {
      const changes = list[round];
      if (!changes || tests.length === LAYOUT_TEST_LIMITS.tests) continue;
      const next = changes.reduce<CareerResume["layout"] | null>(
        (value, { settingKey: key, ...change }) =>
          value && applyLayoutChange(value, document, { key, ...change }),
        resume.layout,
      );
      if (!next || !resumeLayoutSchema.safeParse(next).success) continue;
      const id = JSON.stringify(next);
      if (seen.has(id)) continue;
      seen.add(id);
      const contrasts = styleChanges(resume.layout, next, printed).flatMap(
        ({ property, after }) =>
          property === "color" ? [contrastAgainstWhite(after as HexColor)] : [],
      );
      tests.push({
        id: `${category}-${round + 1}`,
        category,
        changes,
        layout: next,
        ...(contrasts.length > 0 && {
          lowestContrast: Number(Math.min(...contrasts).toFixed(1)),
        }),
      });
    }
  return tests;
}

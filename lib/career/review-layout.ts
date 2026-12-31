import {
  arrangementChoices,
  effectiveEntryRule,
  type EntryLayoutsDraft,
  ruleFieldStyles,
  ruleLines,
  scopeFieldColor,
  scopeFieldWeight,
  sectionArrangement,
  sectionKeep,
  sectionLinks,
} from "@/lib/career/entry-layout";
import {
  globalLayoutValue,
  reviewGlobalKeys,
} from "@/lib/career/review-template";
import {
  BUILTIN_FIELDS,
  type CareerResume,
} from "@/types-and-constants/career";
import type {
  ReviewLayout,
  ReviewSection,
} from "@/types-and-constants/resume-review";

/** List the color and weight overrides one section stores.
 * @param layouts Resume-local entry layouts.
 * @param section Reviewed section.
 * @returns {ReviewLayout["fieldOverrides"]} Section overrides, then those of its included entries.
 * @example fieldOverrides(layout.entryLayouts, section)
 */
function fieldOverrides(
  layouts: EntryLayoutsDraft | undefined,
  { sectionId, kind, entries }: ReviewSection,
): ReviewLayout["fieldOverrides"] {
  const keys = [
    ...new Set(
      BUILTIN_FIELDS[kind].map((key) =>
        key === "start" || key === "end" ? "dateRange" : key,
      ),
    ),
  ];
  return [
    { sectionId },
    ...entries.map(({ entryId }) => ({ sectionId, entryId })),
  ].flatMap((scope) =>
    keys.flatMap((fieldKey) =>
      (
        [
          ["fieldColor", scopeFieldColor(layouts, scope, fieldKey)],
          ["fieldWeight", scopeFieldWeight(layouts, scope, fieldKey)],
        ] as const
      ).flatMap(([settingKey, value]) =>
        value === undefined ? [] : [{ settingKey, ...scope, fieldKey, value }],
      ),
    ),
  );
}

/** Project every value a review can change.
 * @param layout Saved resume layout.
 * @param sections Reviewed sections in resume order.
 * @returns {ReviewLayout} Resume-wide settings, then the settings of reviewed sections and their entries.
 * @example reviewLayout(resume.layout, review.content)
 */
export function reviewLayout(
  layout: CareerResume["layout"],
  sections: readonly ReviewSection[],
): ReviewLayout {
  const layouts = layout.entryLayouts;
  const separate = new Set(layouts?.entries.map(({ entryId }) => entryId));
  return {
    ...(Object.fromEntries(
      reviewGlobalKeys.map((key) => [key, globalLayoutValue(layout, key)]),
    ) as Pick<ReviewLayout, (typeof reviewGlobalKeys)[number]>),
    pageBreaks: sections.map(({ sectionId, label }) => ({
      sectionId,
      label,
      value: sectionKeep(layouts, sectionId) ?? "automatic",
    })),
    arrangements: sections.map(({ sectionId, kind, label, entries }) => {
      const rule = effectiveEntryRule(layouts, sectionId);
      return {
        sectionId,
        label,
        value: sectionArrangement(layouts, sectionId, kind),
        choices: arrangementChoices(kind),
        lines: ruleLines(rule, kind),
        fieldStyles: ruleFieldStyles(rule, kind),
        separateEntryIds: entries.flatMap(({ entryId }) =>
          separate.has(entryId) ? [entryId] : [],
        ),
      };
    }),
    entryArrangements: sections.flatMap(({ sectionId, kind, entries }) =>
      entries.flatMap(({ entryId }) => {
        if (!separate.has(entryId)) return [];
        const rule = effectiveEntryRule(layouts, sectionId, entryId);
        return [
          {
            sectionId,
            entryId,
            lines: ruleLines(rule, kind),
            fieldStyles: ruleFieldStyles(rule, kind),
          },
        ];
      }),
    ),
    fieldOverrides: sections.flatMap((section) =>
      fieldOverrides(layouts, section),
    ),
    links: sections.map(({ sectionId }) => ({
      sectionId,
      ...(sectionLinks(layouts, sectionId) as Omit<
        ReviewLayout["links"][number],
        "sectionId"
      >),
    })),
  };
}

import type { OriginalReview } from "@/lib/career/content-review";
import {
  type EntryKeep,
  entryLayoutsDraftSchema,
  sectionKeep,
  setSectionKeep,
} from "@/lib/career/entry-layout";
import { previewResumeScope, resumeLayoutSchema } from "@/lib/career/model";
import { reviewLayoutReference } from "@/lib/career/review-layout";
import type { ProposalEdit, ProposalRow } from "@/lib/career/review-proposal";
import type {
  CareerDocument,
  CareerDraft,
  CareerResume,
} from "@/types-and-constants/career";
import { dateAppearanceDefaults } from "@/types-and-constants/layout";
import type {
  ReviewLayout,
  ReviewLayoutControl,
} from "@/types-and-constants/resume-review";

/** One verified setting change. */
export type LayoutChange = {
  key: keyof ReviewLayout;
  /** Section owning a page-break setting. */
  sectionId?: string;
  value: string | number;
};

/** Key one exported layout value by its control and optional section.
 * @param key Setting key from the Layout reference.
 * @param sectionId Section for a per-section setting.
 * @returns {string} Lookup key within one layout.
 * @example layoutKey("pageBreaks", "projects") // "pageBreaks/projects"
 */
export function layoutKey(key: string, sectionId?: string): string {
  return sectionId === undefined ? key : `${key}/${sectionId}`;
}

/** Read one control with the export's value projection, including from an unfinished draft.
 * @param values Saved layout or raw draft values.
 * @param key Setting key from the Layout reference.
 * @param sectionId Section for page breaks.
 * @returns {unknown} The stored value, `automatic` or the default date format for an absent setting, or undefined when a draft cannot be read.
 * @example layoutValue(resume.layout, "pageBreaks", "projects") // "automatic"
 */
function layoutValue(
  values: unknown,
  key: keyof ReviewLayout,
  sectionId = "",
): unknown {
  if (!values || typeof values !== "object") return undefined;
  const layout = values as Record<string, unknown>;
  if (key === "pageBreaks") {
    const parsed = entryLayoutsDraftSchema
      .optional()
      .safeParse(layout.entryLayouts);
    return parsed.success
      ? (sectionKeep(parsed.data, sectionId) ?? "automatic")
      : undefined;
  }
  return key === "dateFormat"
    ? (layout.dateFormat ?? dateAppearanceDefaults.dateFormat)
    : layout[key];
}

/** Describe a control's value as the Layout editor names it.
 * @param control Reference entry for the setting.
 * @param value Exported, saved, draft, or proposed value.
 * @returns {string} Choice label, Auto, or the number with its unit; unfinished draft text is shown as typed.
 * @example layoutText(marginControl, 20) // "20 mm"
 */
function layoutText(control: ReviewLayoutControl, value: unknown): string {
  if (value === undefined || value === "") return "Blank";
  if ("choices" in control)
    return Object.hasOwn(control.choices, String(value))
      ? control.choices[String(value)]
      : String(value);
  if (control.auto && value === control.auto.value) return control.auto.label;
  return `${String(value)} ${control.unit}`;
}

/** Validate a proposed value with the Layout editor's schema.
 * @param control Reference entry for the setting.
 * @param value Proposed value.
 * @returns {string | null} An explanation of the accepted values, or null when the value is valid.
 * @example layoutValueIssue(marginControl, 60) // "Use a number from 10 to 35 mm."
 */
function layoutValueIssue(
  control: ReviewLayoutControl,
  value: ProposalEdit["after"],
): string | null {
  const valid =
    control.key === "pageBreaks"
      ? "choices" in control &&
        typeof value === "string" &&
        Object.hasOwn(control.choices, value)
      : resumeLayoutSchema.shape[control.key].safeParse(value).success;
  if (valid) return null;
  if ("choices" in control)
    return `Use one of these values: ${Object.keys(control.choices).join(", ")}.`;
  return `Use a number from ${control.min} to ${control.max} ${control.unit}${control.auto ? `, or ${control.auto.value} for ${control.auto.label}` : ""}.`;
}

/** Verify Layout edits against the export, then compare them with the latest saved layout.
 * @param edits Parsed `setLayout` edits with their stable proposal indexes.
 * @param original Matching original review, or null while it is unavailable.
 * @param document Current saved workspace.
 * @param resume Current saved resume.
 * @param draft Active Layout draft with its starting values, if edited.
 * @returns {ProposalRow[]} One classified row per edit; only verified, current changes to controls without a local edit are eligible.
 * @example layoutProposalRows([{ index: 0, edit }], original, document, resume)
 */
export function layoutProposalRows(
  edits: { index: number; edit: ProposalEdit }[],
  original: OriginalReview | null,
  document: CareerDocument,
  resume: CareerResume,
  draft?: Pick<CareerDraft, "values" | "baseline">,
): ProposalRow[] {
  return edits.map(({ index, edit }): ProposalRow => {
    const { target, before, after } = edit;
    const { settingKey, sectionId, unit, ...otherIds } = target;
    const result = (
      status: ProposalRow["status"],
      message?: string,
      extra: Partial<ProposalRow> = {},
    ): ProposalRow => ({
      index,
      edit,
      location: edit.location || edit.area,
      status,
      ...(message && { message }),
      ...extra,
    });
    if (edit.manual)
      return result(
        "manual",
        "The review file marked this recommendation for manual application.",
      );
    if (!settingKey)
      return result("malformed", "A Layout setting key is required.");
    const control = reviewLayoutReference.find(({ key }) => key === settingKey);
    if (!control)
      return result(
        "manual",
        "This control is not in the Layout reference. Review this recommendation in Layout.",
      );
    const { key, group, label } = control;
    const perSection = "scope" in control && control.scope === "section";
    const section = document.sections.find(({ id }) => id === sectionId);
    const place = {
      location: [
        "Layout",
        group,
        perSection && (section?.name || section?.kind),
        label,
      ]
        .filter(Boolean)
        .join(" › "),
    };
    if (before === null)
      return result(
        "manual",
        "The original value is unknown. Review this recommendation in Layout.",
        place,
      );
    if (!original)
      return result(
        "manual",
        "Add the matching Original review JSON to stage this suggestion.",
        place,
      );
    if (Object.values(otherIds).some((value) => value !== undefined))
      return result(
        "malformed",
        "Identify a Layout control by its setting key, and by its section for page breaks.",
        place,
      );
    if (perSection !== (sectionId !== undefined))
      return result(
        "malformed",
        perSection
          ? "Page breaks need a section ID."
          : "This control applies to the whole resume. Leave the section ID out.",
        place,
      );
    const controlUnit = "unit" in control ? control.unit : undefined;
    if (unit && unit !== controlUnit)
      return result(
        "malformed",
        controlUnit
          ? `${label} uses ${controlUnit}.`
          : `${label} does not use a unit.`,
        place,
      );
    const issue = layoutValueIssue(control, after);
    if (issue) return result("malformed", issue, place);
    const evidence = original.layout.get(layoutKey(key, sectionId));
    if (evidence === undefined)
      return result(
        "manual",
        perSection
          ? "The original review does not include this section’s page-break value."
          : "The original review does not include this control’s value.",
        place,
      );
    const quote = {
      original: layoutText(control, evidence),
      proposed: layoutText(control, after),
    };
    if (before !== evidence)
      return result(
        "mismatch",
        `The original review lists this value as ${quote.original}.`,
        { ...place, selection: quote },
      );
    if (perSection && !section)
      return result("stale", "This section was deleted.", {
        ...place,
        selection: quote,
      });
    const saved = layoutValue(resume.layout, key, sectionId);
    const local = draft && {
      baseline: layoutValue(draft.baseline, key, sectionId),
      value: layoutValue(draft.values, key, sectionId),
    };
    const values: Partial<ProposalRow> = {
      ...place,
      layout: {
        key,
        ...(sectionId !== undefined && { sectionId }),
        value: after as string | number,
      },
      selection: {
        ...quote,
        saved: layoutText(control, saved),
        ...(local &&
          local.value !== saved && { draft: layoutText(control, local.value) }),
      },
    };
    if (saved === after)
      return result("applied", "This setting is already saved.", values);
    if (saved !== evidence)
      return result("stale", "The saved setting changed.", values);
    if (local && local.baseline !== local.value)
      return result(
        "local",
        "This control has a local Layout edit. Review it in the editor.",
        values,
      );
    return result(
      "eligible",
      key === "targetPages"
        ? "The page warning threshold changes warnings only. The PDF stays the same."
        : perSection &&
            !resume.selection.some(
              (item) => item.sectionId === sectionId && !item.hidden,
            )
          ? "This section is not in the resume, so the PDF stays the same until you include it."
          : undefined,
      values,
    );
  });
}

/** Patch only the selected controls into the most recent Layout values.
 * @param values Live draft or saved layout.
 * @param reviewed Selected rows as displayed when staging started; the caller has rechecked them.
 * @param document Latest saved workspace.
 * @param resume Latest saved resume.
 * @returns The complete updated layout, or null when a control repeats or the merged layout is invalid.
 * @example buildLayoutPatch(draft.values, rows, document, resume)
 */
export function buildLayoutPatch(
  values: unknown,
  reviewed: readonly ProposalRow[],
  document: CareerDocument,
  resume: CareerResume,
): CareerResume["layout"] | null {
  const parsed = resumeLayoutSchema.safeParse(values);
  if (!parsed.success || !reviewed.length) return null;
  let next = parsed.data;
  const edited = new Set<string>();
  for (const { layout } of reviewed) {
    if (!layout) return null;
    const { key, sectionId, value } = layout;
    const id = layoutKey(key, sectionId);
    if (edited.has(id)) return null;
    edited.add(id);
    if (sectionId === undefined) next = { ...next, [key]: value };
    else {
      const { entryLayouts, ...rest } = next;
      const changed = setSectionKeep(
        entryLayouts,
        sectionId,
        value === "automatic" ? undefined : (value as EntryKeep),
      );
      next = { ...rest, ...(changed && { entryLayouts: changed }) };
    }
  }
  try {
    previewResumeScope(document, resume, "resume-layout", next);
  } catch {
    return null;
  }
  return next;
}

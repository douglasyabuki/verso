import { sameScope } from "@/lib/career/commit";
import type { OriginalReview } from "@/lib/career/content-review";
import {
  arrangeLines,
  arrangementChoices,
  effectiveEntryRule,
  type EntryKeep,
  entryLayoutsDraftSchema,
  sectionArrangement,
  sectionKeep,
  sectionLines,
  setSectionArrangement,
  setSectionKeep,
  setSectionLines,
} from "@/lib/career/entry-layout";
import { careerFieldLabel } from "@/lib/career/labels";
import { previewResumeScope, resumeLayoutSchema } from "@/lib/career/model";
import { reviewLayoutReference } from "@/lib/career/review-layout";
import type { ProposalEdit, ProposalRow } from "@/lib/career/review-proposal";
import type {
  CareerDocument,
  CareerDraft,
  CareerResume,
  CareerSection,
} from "@/types-and-constants/career";
import { dateAppearanceDefaults } from "@/types-and-constants/layout";
import type {
  ReviewLayout,
  ReviewLayoutControl,
  ReviewLine,
} from "@/types-and-constants/resume-review";

/** One verified setting change. */
export type LayoutChange = {
  key: keyof ReviewLayout;
  /** Section owning a page-break or arrangement setting. */
  sectionId?: string;
  /** Lines rearrange a section by hand. */
  value: string | number | ReviewLine[];
};

const blockLabels: Readonly<Record<string, string>> = {
  details: "Details",
  evidence: "Attached tests and certificates",
  links: "Links",
};

/** Recognize a value that rearranges a section's lines.
 * @param value Proposed or tested value.
 * @returns {boolean} True for a list of line or block objects.
 * @example isLines([{ start: ["title"] }]) // true
 */
export function isLines(value: unknown): value is ReviewLine[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((item) => item !== null && typeof item === "object")
  );
}

/** Write arranged lines the way they print, one per row.
 * @param lines Lines and blocks in printed order.
 * @returns {string} Editor field labels, with an arrow before fields on the opposite side.
 * @example linesText([{ start: ["title"], end: ["issued"] }]) // "Title → Issue date"
 */
export function linesText(lines: readonly ReviewLine[]): string {
  const labels = (keys: readonly string[] = []) =>
    keys
      .map((key) => (key === "dateRange" ? "Dates" : careerFieldLabel(key)))
      .join(" · ");
  return lines
    .map((line) =>
      "block" in line
        ? (blockLabels[line.block] ?? line.block)
        : [
            labels(line.start),
            line.end?.length && `→ ${labels(line.end)}`,
            line.centered && "(centered)",
          ]
            .filter(Boolean)
            .join(" "),
    )
    .join("\n");
}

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
 * @param section Section for page breaks and arrangements.
 * @returns {unknown} The stored value, `automatic` or the default date format for an absent setting, or undefined when a draft cannot be read.
 * @example layoutValue(resume.layout, "pageBreaks", projects) // "automatic"
 */
function layoutValue(
  values: unknown,
  key: keyof ReviewLayout,
  section?: Pick<CareerSection, "id" | "kind">,
): unknown {
  if (!values || typeof values !== "object") return undefined;
  const layout = values as Record<string, unknown>;
  if (key === "pageBreaks" || key === "arrangements") {
    const parsed = entryLayoutsDraftSchema
      .optional()
      .safeParse(layout.entryLayouts);
    if (!parsed.success || !section) return undefined;
    return key === "arrangements"
      ? sectionArrangement(parsed.data, section.id, section.kind)
      : (sectionKeep(parsed.data, section.id) ?? "automatic");
  }
  return key === "dateFormat"
    ? (layout.dateFormat ?? dateAppearanceDefaults.dateFormat)
    : layout[key];
}

/** List a control's choices with their labels.
 * @param control Reference entry for the setting.
 * @param kind Section kind, for choices that depend on it.
 * @returns {Readonly<Record<string, string>> | undefined} Labels by value, or undefined for a number control or an unavailable section.
 * @example controlChoices(paperControl) // { a4: "A4", letter: "US Letter" }
 */
function controlChoices(
  control: ReviewLayoutControl,
  kind?: CareerSection["kind"],
): Readonly<Record<string, string>> | undefined {
  if ("choices" in control) return control.choices;
  return "choicesBySection" in control && kind
    ? arrangementChoices(kind)
    : undefined;
}

/** Describe a control's value as the Layout editor names it.
 * @param control Reference entry for the setting.
 * @param value Exported, saved, draft, or proposed value.
 * @param kind Section kind, for choices that depend on it.
 * @returns {string} Choice label, Auto, or the number with its unit; unfinished draft text is shown as typed.
 * @example layoutText(marginControl, 20) // "20 mm"
 */
function layoutText(
  control: ReviewLayoutControl,
  value: unknown,
  kind?: CareerSection["kind"],
): string {
  if (value === undefined || value === "") return "Blank";
  if (!("unit" in control)) {
    const choices = controlChoices(control, kind) ?? {};
    return Object.hasOwn(choices, String(value))
      ? choices[String(value)]
      : value === "custom"
        ? "Custom"
        : String(value);
  }
  if (control.auto && value === control.auto.value) return control.auto.label;
  return `${String(value)} ${control.unit}`;
}

/** Validate a proposed value with the Layout editor's schema.
 * @param control Reference entry for the setting.
 * @param value Proposed value.
 * @param kind Section kind, for choices that depend on it.
 * @returns {string | null} An explanation of the accepted values, or null when the value is valid.
 * @example layoutValueIssue(marginControl, 60) // "Use a number from 10 to 35 mm."
 */
function layoutValueIssue(
  control: ReviewLayoutControl,
  value: ProposalEdit["after"],
  kind?: CareerSection["kind"],
): string | null {
  if (!("unit" in control)) {
    const choices = controlChoices(control, kind);
    // A deleted section has no choices to check; the caller reports it as stale.
    return !choices ||
      (typeof value === "string" && Object.hasOwn(choices, value))
      ? null
      : `Use one of these values: ${Object.keys(choices).join(", ")}.`;
  }
  if (
    control.key !== "pageBreaks" &&
    control.key !== "arrangements" &&
    resumeLayoutSchema.shape[control.key].safeParse(value).success
  )
    return null;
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
        "Identify a Layout control by its setting key, and by its section for page breaks and arrangements.",
        place,
      );
    if (perSection !== (sectionId !== undefined))
      return result(
        "malformed",
        perSection
          ? key === "arrangements"
            ? "An arrangement needs a section ID."
            : "Page breaks need a section ID."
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
    /** Say when a section change prints nothing or skips some entries. */
    const sectionNote = () => {
      if (!perSection) return undefined;
      const printed = resume.selection.find(
        (item) => item.sectionId === sectionId && !item.hidden,
      );
      if (!printed)
        return "This section is not in the resume, so the PDF stays the same until you include it.";
      return key === "arrangements" &&
        resume.layout.entryLayouts?.entries.some(
          (item) =>
            item.sectionId === sectionId &&
            printed.entryIds.includes(item.entryId),
        )
        ? "Entries arranged separately keep their own arrangement."
        : undefined;
    };
    /** Classify lines moved by the agent against the exported and saved lines. */
    const rearranged = (lines: ReviewLine[]): ProposalRow => {
      const exported = original.lines.get(sectionId!);
      if (!exported)
        return result(
          "manual",
          "The original review does not list this section’s lines.",
          place,
        );
      const quote = {
        original: linesText(exported),
        proposed: linesText(lines),
      };
      const evidence = original.layout.get(layoutKey(key, sectionId));
      if (before !== evidence && !sameScope(before, exported))
        return result(
          "mismatch",
          "The value before this change does not match the original review.",
          { ...place, selection: quote },
        );
      if (!section)
        return result("stale", "This section was deleted.", {
          ...place,
          selection: quote,
        });
      const read = (values: unknown) => {
        const parsed = entryLayoutsDraftSchema
          .optional()
          .safeParse(
            (values as { entryLayouts?: unknown } | null)?.entryLayouts,
          );
        return parsed.success
          ? sectionLines(parsed.data, section.id, section.kind)
          : undefined;
      };
      const saved = read(resume.layout)!;
      const values: Partial<ProposalRow> = {
        ...place,
        layout: { key, sectionId, value: lines },
        selection: { ...quote, saved: linesText(saved) },
      };
      if (sameScope(saved, lines))
        return result("applied", "These lines are already saved.", values);
      if (!sameScope(saved, exported))
        return result("stale", "The saved arrangement changed.", values);
      const rule = arrangeLines(
        effectiveEntryRule(resume.layout.entryLayouts, section.id),
        section.kind,
        lines,
      );
      if (typeof rule === "string") return result("malformed", rule, values);
      const local = draft && {
        baseline: read(draft.baseline),
        value: read(draft.values),
      };
      if (local && !sameScope(local.baseline, local.value))
        return result(
          "local",
          "This section has a local arrangement edit. Review it in the editor.",
          {
            ...values,
            selection: {
              ...values.selection!,
              draft: local.value ? linesText(local.value) : "Unfinished",
            },
          },
        );
      return result("eligible", sectionNote(), values);
    };
    if (isLines(after) && key === "arrangements") return rearranged(after);
    const issue = layoutValueIssue(control, after, section?.kind);
    if (issue) return result("malformed", issue, place);
    const evidence = original.layout.get(layoutKey(key, sectionId));
    if (evidence === undefined)
      return result(
        "manual",
        perSection
          ? `The original review does not include this section’s ${key === "arrangements" ? "arrangement" : "page-break value"}.`
          : "The original review does not include this control’s value.",
        place,
      );
    const quote = {
      original: layoutText(control, evidence, section?.kind),
      proposed: layoutText(control, after, section?.kind),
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
    if (evidence === "custom" && key === "arrangements")
      return result(
        "manual",
        "This section is arranged by hand, and a named arrangement would replace its text styles. Choose one in Layout if you want that.",
        { ...place, selection: quote },
      );
    const saved = layoutValue(resume.layout, key, section);
    const local = draft && {
      baseline: layoutValue(draft.baseline, key, section),
      value: layoutValue(draft.values, key, section),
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
        saved: layoutText(control, saved, section?.kind),
        ...(local &&
          local.value !== saved && {
            draft: layoutText(control, local.value, section?.kind),
          }),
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
        : sectionNote(),
      values,
    );
  });
}

/** Set one control in a layout without validating the result.
 * @param layout Complete resume layout.
 * @param document Workspace that owns the sections.
 * @param change Setting, optional section, and new value.
 * @returns {CareerResume["layout"] | null} An independent next layout, or null when the section is missing or its lines cannot be used.
 * @example applyLayoutChange(resume.layout, document, { key: "marginTop", value: 15 })
 */
export function applyLayoutChange(
  layout: CareerResume["layout"],
  document: Pick<CareerDocument, "sections">,
  { key, sectionId, value }: LayoutChange,
): CareerResume["layout"] | null {
  if (sectionId === undefined) return { ...layout, [key]: value };
  const { entryLayouts, ...rest } = layout;
  const section = document.sections.find(({ id }) => id === sectionId);
  if (!section) return null;
  const changed =
    key !== "arrangements"
      ? setSectionKeep(
          entryLayouts,
          sectionId,
          value === "automatic" ? undefined : (value as EntryKeep),
        )
      : isLines(value)
        ? setSectionLines(entryLayouts, sectionId, section.kind, value)
        : setSectionArrangement(
            entryLayouts,
            sectionId,
            section.kind,
            String(value),
          );
  if (changed === null) return null;
  return { ...rest, ...(changed && { entryLayouts: changed }) };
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
    const { key, sectionId } = layout;
    const id = layoutKey(key, sectionId);
    if (edited.has(id)) return null;
    edited.add(id);
    const changed = applyLayoutChange(next, document, layout);
    if (!changed) return null;
    next = changed;
  }
  try {
    previewResumeScope(document, resume, "resume-layout", next);
  } catch {
    return null;
  }
  return next;
}

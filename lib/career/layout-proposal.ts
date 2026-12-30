import { sameScope } from "@/lib/career/commit";
import type { OriginalReview } from "@/lib/career/content-review";
import {
  arrangeLines,
  arrangementChoices,
  effectiveEntryRule,
  entryFieldKeys,
  type EntryKeep,
  type EntryLayoutsDraft,
  entryLayoutsDraftSchema,
  type FieldColor,
  linkGapSchema,
  ruleFieldStyles,
  ruleLines,
  scopeFieldColor,
  scopeFieldWeight,
  sectionArrangement,
  sectionKeep,
  sectionLinks,
  setEntryLines,
  setFieldColor,
  setFieldStyle,
  setFieldWeight,
  setLinkAppearance,
  setSectionArrangement,
  setSectionKeep,
  setSectionLines,
} from "@/lib/career/entry-layout";
import { careerFieldLabel } from "@/lib/career/labels";
import { explicitColorDisplay } from "@/lib/career/layout-display";
import { previewResumeScope, resumeLayoutSchema } from "@/lib/career/model";
import { effectiveResume, requiredHeadingIds } from "@/lib/career/resumes";
import type {
  LayoutConfirmation,
  LayoutConsequences,
  ProposalConfirmations,
  ProposalEdit,
  ProposalRow,
} from "@/lib/career/review-proposal";
import {
  type ElementIdentity,
  fieldLook,
  reviewStyles,
  styleChanges,
  type StyleContent,
  styleContent,
} from "@/lib/career/review-styles";
import {
  controlActive,
  globalLayoutValue,
  isGlobalKey,
  reviewLayoutReference,
} from "@/lib/career/review-template";
import { isHexColor } from "@/lib/output/colors";
import type {
  CareerDocument,
  CareerDraft,
  CareerResume,
  CareerSection,
} from "@/types-and-constants/career";
import type { FontWeight } from "@/types-and-constants/output";
import type {
  ReviewFieldStyle,
  ReviewLayoutControl,
  ReviewLayoutKey,
  ReviewLine,
  ReviewScope,
} from "@/types-and-constants/resume-review";

type Layout = CareerResume["layout"];

/** Quoted value of a color or weight that has no override, and the value that removes one. */
export const INHERIT = "inherit";

/** Setting a change addresses, from the whole resume down to one field. */
export type LayoutTarget = {
  key: ReviewLayoutKey;
  sectionId?: string;
  entryId?: string;
  fieldKey?: string;
};

/** One verified setting change. */
export type LayoutChange = LayoutTarget & {
  /** Lines rearrange a section or entry by hand; `inherit` removes an override. */
  value: string | number | ReviewLine[];
};

/** Operations a Layout edit can use. */
export const LAYOUT_OPERATIONS = [
  "setLayout",
  "addOverride",
  "changeOverride",
  "removeOverride",
  "replaceArrangement",
] as const;
type LayoutOperation = (typeof LAYOUT_OPERATIONS)[number];

const blockLabels: Readonly<Record<string, string>> = {
  details: "Details",
  evidence: "Attached tests and certificates",
  links: "Links",
};
const fieldLabel = (key: string) =>
  key === "dateRange" ? "Dates" : careerFieldLabel(key);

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
    keys.map(fieldLabel).join(" · ");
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

/** Key one layout value by its control and the narrowest record it applies to.
 * @param key Setting key from the Layout reference.
 * @param sectionId Section for a setting below the whole resume.
 * @param entryId Entry with a value of its own.
 * @param fieldKey Field for a field setting.
 * @returns {string} Lookup key within one layout.
 * @example layoutKey("fieldColor", "projects", undefined, "url") // "fieldColor/projects/field/url"
 */
export function layoutKey(
  key: string,
  sectionId?: string,
  entryId?: string,
  fieldKey?: string,
): string {
  return [
    key,
    sectionId,
    entryId !== undefined && `entry/${entryId}`,
    fieldKey !== undefined && `field/${fieldKey}`,
  ]
    .filter((part) => part !== undefined && part !== false)
    .join("/");
}

const targetKey = ({ key, sectionId, entryId, fieldKey }: LayoutTarget) =>
  layoutKey(key, sectionId, entryId, fieldKey);

/** Whether two changes cannot be staged together.
 * @param left Verified change.
 * @param right Another verified change.
 * @returns {boolean} True when both set the same value, or when a named arrangement would replace what the other one rearranges or restyles.
 * @example layoutConflict(compactChange, fieldStyleChange)
 */
export function layoutConflict(left: LayoutChange, right: LayoutChange) {
  if (targetKey(left) === targetKey(right)) return true;
  const named = ({ key, value }: LayoutChange) =>
    key === "arrangements" && !isLines(value);
  const restyles = ({ key, entryId }: LayoutChange) =>
    key === "fieldStyle" && !entryId;
  return (
    left.sectionId === right.sectionId &&
    ((named(left) && restyles(right)) || (named(right) && restyles(left)))
  );
}

type SectionIdentity = Pick<CareerSection, "id" | "kind">;

/** Read the entry layouts of saved or unfinished values. */
function storedLayouts(
  values: unknown,
): { layouts: EntryLayoutsDraft | undefined } | undefined {
  if (!values || typeof values !== "object") return undefined;
  const parsed = entryLayoutsDraftSchema
    .optional()
    .safeParse((values as { entryLayouts?: unknown }).entryLayouts);
  return parsed.success ? { layouts: parsed.data } : undefined;
}

const arrangedSeparately = (
  layouts: EntryLayoutsDraft | undefined,
  entryId: string,
) => layouts?.entries.some((item) => item.entryId === entryId) ?? false;

/** Read one control with the export's value projection, including from an unfinished draft.
 * @param values Saved layout or raw draft values.
 * @param target Setting to read.
 * @param section Section for a setting below the whole resume.
 * @returns {unknown} The stored value, the value an absent setting stands for, or undefined when a draft cannot be read.
 * @example layoutValue(resume.layout, { key: "pageBreaks", sectionId: "projects" }, projects) // "automatic"
 */
function layoutValue(
  values: unknown,
  { key, entryId, fieldKey }: LayoutTarget,
  section?: SectionIdentity,
): unknown {
  if (isGlobalKey(key))
    return values && typeof values === "object"
      ? globalLayoutValue(values, key)
      : undefined;
  const stored = storedLayouts(values);
  if (!stored || !section) return undefined;
  const { layouts } = stored;
  const { id: sectionId, kind } = section;
  const scope = { sectionId, ...(entryId !== undefined && { entryId }) };
  switch (key) {
    case "pageBreaks":
      return sectionKeep(layouts, sectionId) ?? "automatic";
    case "arrangements":
      return entryId === undefined
        ? sectionArrangement(layouts, sectionId, kind)
        : undefined;
    case "fieldStyle":
      return entryId !== undefined && !arrangedSeparately(layouts, entryId)
        ? undefined
        : ruleFieldStyles(
            effectiveEntryRule(layouts, sectionId, entryId),
            kind,
          )[fieldKey!];
    case "fieldColor":
      return scopeFieldColor(layouts, scope, fieldKey!) ?? INHERIT;
    case "fieldWeight":
      return scopeFieldWeight(layouts, scope, fieldKey!) ?? INHERIT;
    default:
      return sectionLinks(layouts, sectionId)[key];
  }
}

/** List a control's choices with their labels.
 * @param control Reference entry for the setting.
 * @param kind Section kind, for choices that depend on it.
 * @returns {Readonly<Record<string, string>> | undefined} Labels by value, or undefined for a number or color control or an unavailable section.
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

/** Name a color with its hex value.
 * @param value Preset or hex color.
 * @returns {string} Label and hex, without repeating a plain hex.
 * @example colorText("black") // "Black #000000"
 */
function colorText(value: unknown): string {
  const { label, hex } = explicitColorDisplay(value);
  return hex && label !== hex ? `${label} ${hex}` : label;
}

/** Describe a control's value as the Layout editor names it.
 * @param control Reference entry for the setting.
 * @param value Exported, saved, draft, or proposed value.
 * @param kind Section kind, for choices that depend on it.
 * @returns {string} Choice label, color, Auto, or the number with its unit; unfinished draft text is shown as typed.
 * @example layoutText(marginControl, 20) // "20 mm"
 */
function layoutText(
  control: ReviewLayoutControl,
  value: unknown,
  kind?: CareerSection["kind"],
): string {
  if (value === undefined || value === "") return "Blank";
  if (value === INHERIT && control.override) return "Follows its style";
  if ("auto" in control && control.auto && value === control.auto.value)
    return control.auto.label;
  if ("colors" in control) return colorText(value);
  if ("unit" in control) return `${String(value)} ${control.unit}`;
  const choices = controlChoices(control, kind) ?? {};
  return Object.hasOwn(choices, String(value))
    ? choices[String(value)]
    : value === "custom"
      ? "Custom"
      : String(value);
}

/** Validate a proposed value with the Layout editor's rules.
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
  const auto = "auto" in control ? control.auto : undefined;
  if (auto && value === auto.value) return null;
  const otherwise = auto ? `, or ${auto.value} for ${auto.label}` : "";
  if ("colors" in control)
    return isHexColor(value) ||
      (typeof value === "string" && Object.hasOwn(control.colors, value))
      ? null
      : `Use a color such as #1E3A5F, or one of these values: ${Object.keys(control.colors).join(", ")}${otherwise}.`;
  if (!("unit" in control)) {
    const choices = controlChoices(control, kind);
    // A deleted section has no choices to check; the caller reports it as stale.
    return !choices ||
      (typeof value === "string" && Object.hasOwn(choices, value))
      ? null
      : `Use one of these values: ${Object.keys(choices).join(", ")}.`;
  }
  const valid = isGlobalKey(control.key)
    ? resumeLayoutSchema.shape[control.key].safeParse(value).success
    : linkGapSchema.safeParse(value).success;
  return valid
    ? null
    : `Use a number from ${control.min} to ${control.max} ${control.unit}${otherwise}.`;
}

/** Whether a tested value is one its control accepts.
 * @param settingKey Changed setting.
 * @param value Tested value; lines are checked by their own schema.
 * @param kind Section kind, for choices that depend on it.
 * @returns {boolean} True for a value a proposal could use.
 * @example acceptedLayoutValue("marginTop", 15)
 */
export function acceptedLayoutValue(
  settingKey: ReviewLayoutKey,
  value: LayoutChange["value"],
  kind?: CareerSection["kind"],
): boolean {
  const control = reviewLayoutReference.find(({ key }) => key === settingKey)!;
  if (settingKey === "arrangements" && isLines(value)) return true;
  if (control.override && value === INHERIT) return true;
  return layoutValueIssue(control, value, kind) === null;
}

/** Compare two values of one control; colors match by what they print. */
const sameValue = (left: unknown, right: unknown) =>
  left === right ||
  (isHexColor(left) || isHexColor(right)
    ? explicitColorDisplay(left).hex !== undefined &&
      explicitColorDisplay(left).hex === explicitColorDisplay(right).hex
    : sameScope(left, right));

/** Find the layout test that rendered a change.
 * @param change Verified change.
 * @param tests Tests listed by the original review.
 * @param testId Test the agent named; it wins when it contains the change.
 * @returns The test's page count and how many other changes it made, or undefined when no test contains exactly this value.
 * @example changeTest(change, original.tests, "dates-1") // { id: "dates-1", pages: 2, others: 0 }
 */
export function changeTest(
  change: LayoutChange,
  tests: OriginalReview["tests"],
  testId?: string,
): ProposalRow["tested"] {
  const key = targetKey(change);
  const found = tests
    .filter(({ changes }) =>
      changes.some(
        ({ settingKey, sectionId, entryId, fieldKey, value }) =>
          layoutKey(settingKey, sectionId, entryId, fieldKey) === key &&
          sameValue(value, change.value),
      ),
    )
    .sort((left, right) => left.changes.length - right.changes.length);
  const test = found.find(({ id }) => id === testId) ?? found[0];
  return (
    test && {
      id: test.id,
      pages: test.pages,
      others: test.changes.length - 1,
    }
  );
}

/** Check that an operation suits its control before comparing any value.
 * @param operation Operation of the edit.
 * @param control Reference entry for the setting.
 * @param after Proposed value.
 * @param scope Scope the target names.
 * @returns {string | null} What to use instead, or null.
 * @example operationIssue("setLayout", fieldColorControl, "black", "section")
 */
function operationIssue(
  operation: LayoutOperation,
  control: ReviewLayoutControl,
  after: ProposalEdit["after"],
  scope: ReviewScope,
): string | null {
  const overrides =
    operation === "addOverride" ||
    operation === "changeOverride" ||
    operation === "removeOverride";
  if (control.override && !overrides)
    return `${control.label} is an override. Use addOverride, changeOverride, or removeOverride.`;
  if (!control.override && overrides)
    return `${control.label} is not an override. Use setLayout.`;
  if (control.override && after === INHERIT && operation !== "removeOverride")
    return "Use removeOverride to restore the inherited value.";
  if (
    operation === "replaceArrangement" &&
    (control.key !== "arrangements" || scope !== "section" || isLines(after))
  )
    return "Use replaceArrangement only to give a section a named arrangement.";
  if (control.key === "arrangements" && scope === "entry" && !isLines(after))
    return "An entry with its own arrangement takes a list of lines.";
  return null;
}

const elementNames: Record<ElementIdentity["element"], string> = {
  name: "Name",
  contacts: "Contacts",
  icons: "Contact icons",
  headings: "Section headings",
  dividers: "Section dividers",
  summary: "Summary",
  field: "Field",
  details: "Details",
  evidence: "Attached tests and certificates",
  links: "Links",
  "page-numbers": "Page numbers",
};

/** Name records for people, falling back to their kind. */
function recordNames(document: Pick<CareerDocument, "sections">) {
  const section = (id: string) => {
    const found = document.sections.find((item) => item.id === id);
    return found?.name || found?.kind || id;
  };
  const entry = (sectionId: string, id: string) =>
    document.sections
      .find((item) => item.id === sectionId)
      ?.entries.find((item) => item.id === id)?.name || "Untitled entry";
  return {
    section,
    entry,
    element: ({ element, sectionId, entryId, fieldKey }: ElementIdentity) =>
      [
        sectionId && section(sectionId),
        sectionId && entryId && entry(sectionId, entryId),
        fieldKey
          ? fieldLabel(fieldKey)
          : element === "icons" && sectionId
            ? "Link icons"
            : elementNames[element],
      ]
        .filter(Boolean)
        .join(" › "),
  };
}

/** Work out what a change prints differently and what keeps its own style.
 * @param before Saved layout.
 * @param after Layout with the change.
 * @param change Verified change.
 * @param content Printed sections and fields.
 * @param document Workspace that names the records.
 * @returns {LayoutConsequences} Scope, changed values, and elements the change leaves alone.
 * @example layoutConsequences(resume.layout, next, change, content, document)
 */
function layoutConsequences(
  before: Layout,
  after: Layout,
  { key, sectionId, entryId, fieldKey }: LayoutChange,
  content: StyleContent,
  document: Pick<CareerDocument, "sections">,
): LayoutConsequences {
  const names = recordNames(document);
  const changed = styleChanges(before, after, content);
  const grouped = new Map<string, LayoutConsequences["changes"][number]>();
  for (const { element, property, before, after } of changed) {
    const id = JSON.stringify([property, before, after]);
    const label = names.element(element);
    const group = grouped.get(id);
    if (group) group.elements.push(label);
    else grouped.set(id, { property, before, after, elements: [label] });
  }
  const { elements, reach } = reviewStyles(before, content);
  const touched = new Set(changed.map(({ element }) => element.id));
  let keeps: string[] = [];
  if (sectionId === undefined) {
    const kept = new Set(
      reach.find(({ settingKey }) => settingKey === key)?.keeps,
    );
    keeps = elements
      .filter(({ id }) => kept.has(id) && !touched.has(id))
      .map(names.element);
  } else if (entryId === undefined) {
    const separate = (id?: string) =>
      id !== undefined && arrangedSeparately(before.entryLayouts, id);
    keeps =
      key === "arrangements"
        ? (content.sections.find(({ id }) => id === sectionId)?.entries ?? [])
            .filter(({ id }) => separate(id))
            .map(
              ({ id }) =>
                `${names.section(sectionId)} › ${names.entry(sectionId, id)}`,
            )
        : elements
            .filter(
              (item) =>
                item.sectionId === sectionId &&
                item.fieldKey === fieldKey &&
                fieldKey !== undefined &&
                !touched.has(item.id) &&
                (key === "fieldColor"
                  ? item.color?.source === "entry"
                  : key === "fieldWeight"
                    ? item.weight?.source === "entry"
                    : separate(item.entryId)),
            )
            .map(names.element);
  }
  return {
    scope:
      sectionId === undefined
        ? "Whole resume"
        : entryId === undefined
          ? `All of ${names.section(sectionId)}`
          : `Only ${names.section(sectionId)} › ${names.entry(sectionId, entryId)}`,
    changes: [...grouped.values()],
    keeps,
  };
}

/** Verify Layout edits against the export, then compare them with the latest saved layout.
 * @param edits Parsed Layout edits with their stable proposal indexes.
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
  if (!edits.length) return [];
  const names = recordNames(document);
  const effective = effectiveResume(document, resume);
  const content = styleContent(
    document,
    effective,
    new Set(requiredHeadingIds(document, effective)),
  );
  return edits.map(({ index, edit }): ProposalRow => {
    const { target, before, after } = edit;
    const { settingKey, sectionId, entryId, fieldKey, unit, ...otherIds } =
      target;
    const operation = edit.operation as LayoutOperation;
    let place: Partial<ProposalRow> = {};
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
      ...place,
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
    const { key, group, label, scopes } = control;
    const section = document.sections.find(({ id }) => id === sectionId);
    const entry = section?.entries.find(({ id }) => id === entryId);
    const narrow = !scopes.includes("resume");
    place = {
      location: [
        "Layout",
        group,
        narrow && section && names.section(section.id),
        narrow && section && entry && names.entry(section.id, entry.id),
        control.perField && fieldKey && fieldLabel(fieldKey),
        label,
      ]
        .filter(Boolean)
        .join(" › "),
    };
    if (before === null)
      return result(
        "manual",
        "The original value is unknown. Review this recommendation in Layout.",
      );
    if (!original)
      return result(
        "manual",
        "Add the matching Original review JSON to stage this suggestion.",
      );
    if (Object.values(otherIds).some((value) => value !== undefined))
      return result(
        "malformed",
        "Identify a Layout control by its setting key, and by its section, entry, and field key where it needs them.",
      );
    const scope: ReviewScope =
      entryId !== undefined
        ? "entry"
        : sectionId !== undefined
          ? "section"
          : "resume";
    if (
      !scopes.includes(scope) ||
      (entryId !== undefined && sectionId === undefined)
    )
      return result(
        "malformed",
        !narrow
          ? "This control applies to the whole resume. Leave the section ID out."
          : sectionId === undefined
            ? `${label} ${label.endsWith("s") ? "need" : "needs"} a section ID.`
            : `${label} ${label.endsWith("s") ? "apply" : "applies"} to a whole section. Leave the entry ID out.`,
      );
    if (Boolean(control.perField) !== (fieldKey !== undefined))
      return result(
        "malformed",
        control.perField
          ? `${label} needs a field key, such as dateRange.`
          : `${label} does not take a field key.`,
      );
    const controlUnit = "unit" in control ? control.unit : undefined;
    if (unit && unit !== controlUnit)
      return result(
        "malformed",
        controlUnit
          ? `${label} uses ${controlUnit}.`
          : `${label} does not use a unit.`,
      );
    const misused = operationIssue(operation, control, after, scope);
    if (misused) return result("malformed", misused);
    if (section && fieldKey !== undefined) {
      if (!entryFieldKeys(section.kind).includes(fieldKey))
        return result(
          "malformed",
          `Use a field key this section has: ${entryFieldKeys(section.kind).join(", ")}.`,
        );
      if (key === "fieldColor" && fieldKey === "url")
        return result(
          "malformed",
          "Website fields use linkColor. A field color can’t apply to them.",
        );
    }
    const address: LayoutTarget = {
      key,
      ...(sectionId !== undefined && { sectionId }),
      ...(entryId !== undefined && { entryId }),
      ...(fieldKey !== undefined && { fieldKey }),
    };
    /** Accept a verified change with what it affects and any confirmation it needs. */
    const accept = (
      values: Partial<ProposalRow>,
      replaces?: string,
    ): ProposalRow => {
      const change = values.layout!;
      const next = applyLayoutChange(resume.layout, document, change);
      if (!next)
        return result("malformed", "This change does not fit.", values);
      const consequences: LayoutConsequences = {
        ...layoutConsequences(resume.layout, next, change, content, document),
        ...(replaces && { replaces }),
      };
      const printed =
        !section ||
        content.sections.some(
          ({ id, entries }) =>
            id === section.id &&
            (entryId === undefined || entries.some(({ id }) => id === entryId)),
        );
      const note = !printed
        ? `This ${entryId === undefined ? "section" : "entry"} is not in the resume, so the PDF stays the same until you include it.`
        : key === "targetPages"
          ? "The page warning threshold changes warnings only. The PDF stays the same."
          : key === "arrangements" && consequences.keeps.length
            ? "Entries arranged separately keep their own arrangement."
            : control.when && !controlActive(key, resume.layout, sectionId)
              ? `This has no effect unless ${control.when}.`
              : undefined;
      const tested = changeTest(change, original.tests, edit.testId);
      return result("eligible", note, {
        ...values,
        consequences,
        ...(tested && { tested }),
        ...(replaces && {
          confirmation: { layout: consequences } satisfies LayoutConfirmation,
        }),
      });
    };
    /** Report a record that no longer exists. */
    const deleted = (quote: ProposalRow["selection"]) =>
      narrow && !section
        ? result("stale", "This section was deleted.", { selection: quote })
        : entryId !== undefined && !entry
          ? result("stale", "This entry was deleted.", { selection: quote })
          : null;
    /** Classify lines moved by the agent against the exported and saved lines. */
    const rearranged = (lines: ReviewLine[]): ProposalRow => {
      const exported = original.lines.get(
        layoutKey("arrangements", sectionId, entryId),
      );
      if (!exported)
        return result(
          "manual",
          entryId === undefined
            ? "The original review does not list this section’s lines."
            : "The original review does not list an arrangement of its own for this entry.",
        );
      const quote = {
        original: linesText(exported),
        proposed: linesText(lines),
      };
      const evidence =
        entryId === undefined
          ? original.layout.get(targetKey(address))
          : "custom";
      if (before !== evidence && !sameScope(before, exported))
        return result(
          "mismatch",
          "The value before this change does not match the original review.",
          { selection: quote },
        );
      const gone = deleted(quote);
      if (gone || !section) return gone!;
      const read = (values: unknown) => {
        const stored = storedLayouts(values);
        return stored &&
          (entryId === undefined || arrangedSeparately(stored.layouts, entryId))
          ? ruleLines(
              effectiveEntryRule(stored.layouts, section.id, entryId),
              section.kind,
            )
          : undefined;
      };
      const saved = read(resume.layout);
      const values: Partial<ProposalRow> = {
        layout: { ...address, value: lines },
        selection: {
          ...quote,
          saved: saved ? linesText(saved) : "Follows the section",
        },
      };
      if (sameScope(saved, lines))
        return result("applied", "These lines are already saved.", values);
      if (!sameScope(saved, exported))
        return result("stale", "The saved arrangement changed.", values);
      const rule = arrangeLines(
        effectiveEntryRule(resume.layout.entryLayouts, section.id, entryId),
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
      return accept(values);
    };
    if (key === "arrangements" && isLines(after)) return rearranged(after);

    const removing = operation === "removeOverride";
    if (!removing) {
      const issue = layoutValueIssue(control, after, section?.kind);
      if (issue) return result("malformed", issue);
    }
    const evidence =
      original.layout.get(targetKey(address)) ??
      // Newer exports list every override, so a missing one was inherited.
      (control.override &&
      original.overrides &&
      original.layout.has(layoutKey("pageBreaks", sectionId))
        ? INHERIT
        : undefined);
    if (evidence === undefined)
      return result(
        "manual",
        !narrow
          ? "The original review does not include this control’s value."
          : key === "fieldStyle"
            ? "The original review does not include a style for this field."
            : `The original review does not include this section’s ${key === "arrangements" ? "arrangement" : key === "pageBreaks" ? "page-break value" : "value for this setting"}.`,
      );
    /** What the field prints when it has no override at this scope. */
    const inherited = (() => {
      if (!control.override || !section) return undefined;
      const bare =
        evidence === INHERIT
          ? resume.layout
          : applyLayoutChange(resume.layout, document, {
              ...address,
              value: INHERIT,
            });
      if (!bare) return undefined;
      const look = fieldLook(bare, section, fieldKey!, entryId);
      return look[key === "fieldColor" ? "color" : "weight"];
    })();
    const text = (value: unknown) =>
      value === INHERIT && inherited !== undefined
        ? `Follows its style, ${key === "fieldColor" ? colorText(inherited) : layoutText(control, inherited)}`
        : layoutText(control, value, section?.kind);
    const next = removing ? INHERIT : (after as string | number);
    const quote = { original: text(evidence), proposed: text(next) };
    if (
      control.override &&
      (evidence === INHERIT) !== (operation === "addOverride")
    )
      return result(
        "mismatch",
        evidence === INHERIT
          ? "The original review lists no override here. Use addOverride to create one."
          : `The original review lists an override here, ${quote.original}. Use changeOverride or removeOverride.`,
        { selection: quote },
      );
    if (
      !sameValue(before, evidence) &&
      !(evidence === INHERIT && sameValue(before, inherited))
    )
      return result(
        "mismatch",
        `The original review lists this value as ${quote.original}.`,
        { selection: quote },
      );
    const gone = deleted(quote);
    if (gone) return gone;
    if (removing && after !== INHERIT && !sameValue(after, inherited))
      return result(
        "malformed",
        `Without this override, the field follows its style, ${String(inherited)}. Use inherit in after.`,
        { selection: quote },
      );
    if (evidence === "custom" && key === "contactRows")
      return result(
        "manual",
        "The contact rows are arranged by hand. Choose a number of contacts per row in Layout if you want to replace them.",
        { selection: quote },
      );
    if (key === "arrangements") {
      const custom = evidence === "custom";
      if (custom && operation !== "replaceArrangement")
        return result(
          "manual",
          "This section is arranged by hand, and a named arrangement would replace its text styles. Choose one in Layout if you want that.",
          { selection: quote },
        );
      if (!custom && operation === "replaceArrangement")
        return result(
          "mismatch",
          "This section is not arranged by hand. Use setLayout.",
          { selection: quote },
        );
    }
    const saved = layoutValue(resume.layout, address, section);
    const local = draft && {
      baseline: layoutValue(draft.baseline, address, section),
      value: layoutValue(draft.values, address, section),
    };
    const values: Partial<ProposalRow> = {
      layout: {
        ...address,
        value: isHexColor(next) ? next.toUpperCase() : next,
      },
      selection: {
        ...quote,
        saved: text(saved),
        ...(local &&
          !sameValue(local.value, saved) && { draft: text(local.value) }),
      },
    };
    if (sameValue(saved, next))
      return result("applied", "This setting is already saved.", values);
    if (!sameValue(saved, evidence))
      return result("stale", "The saved setting changed.", values);
    if (local && !sameValue(local.baseline, local.value))
      return result(
        "local",
        "This control has a local Layout edit. Review it in the editor.",
        values,
      );
    const where = () =>
      [
        names.section(section!.id),
        entry && names.entry(section!.id, entry.id),
        fieldKey && fieldLabel(fieldKey),
      ]
        .filter(Boolean)
        .join(" › ");
    return accept(
      values,
      removing
        ? `Removes your ${label.toLowerCase()} for ${where()}, ${quote.original}. It then follows its style, ${key === "fieldColor" ? colorText(inherited) : layoutText(control, inherited)}.`
        : operation === "changeOverride"
          ? `Replaces your ${label.toLowerCase()} for ${where()}, ${quote.original}, with ${quote.proposed}.`
          : operation === "replaceArrangement"
            ? `Replaces your custom arrangement of ${where()}, including its lines and field styles, with ${quote.proposed}. Field colors and weights stay.`
            : undefined,
    );
  });
}

/** Set one control in a layout without validating the result.
 * @param layout Complete resume layout.
 * @param document Workspace that owns the sections.
 * @param change Setting, the record it applies to, and the new value.
 * @returns {CareerResume["layout"] | null} An independent next layout, or null when a record is missing or the value cannot be used. Everything outside the target is unchanged.
 * @example applyLayoutChange(resume.layout, document, { key: "marginTop", value: 15 })
 */
export function applyLayoutChange(
  layout: Layout,
  document: Pick<CareerDocument, "sections">,
  { key, sectionId, entryId, fieldKey, value }: LayoutChange,
): Layout | null {
  if (isGlobalKey(key)) return { ...layout, [key]: value };
  const { entryLayouts, ...rest } = layout;
  const section = document.sections.find(({ id }) => id === sectionId);
  if (!section || sectionId === undefined) return null;
  const { kind } = section;
  const scope = { sectionId, ...(entryId !== undefined && { entryId }) };
  if (
    entryId !== undefined &&
    (!section.entries.some(({ id }) => id === entryId) ||
      ((key === "arrangements" || key === "fieldStyle") &&
        !arrangedSeparately(entryLayouts, entryId)))
  )
    return null;
  const own = value === INHERIT ? undefined : value;
  const changed = (() => {
    switch (key) {
      case "pageBreaks":
        return setSectionKeep(
          entryLayouts,
          sectionId,
          value === "automatic" ? undefined : (value as EntryKeep),
        );
      case "arrangements":
        return !isLines(value)
          ? setSectionArrangement(entryLayouts, sectionId, kind, String(value))
          : entryId === undefined
            ? setSectionLines(entryLayouts, sectionId, kind, value)
            : setEntryLines(entryLayouts, { sectionId, entryId }, kind, value);
      case "fieldStyle":
        return setFieldStyle(
          entryLayouts,
          scope,
          kind,
          fieldKey!,
          value as ReviewFieldStyle,
        );
      case "fieldColor":
        return setFieldColor(
          entryLayouts,
          scope,
          fieldKey!,
          own as FieldColor | undefined,
        );
      case "fieldWeight":
        return setFieldWeight(
          entryLayouts,
          scope,
          fieldKey!,
          own as FontWeight | undefined,
        );
      case "linkIcons":
        return setLinkAppearance(entryLayouts, sectionId, {
          icons: value === "on" ? "on" : undefined,
        });
      case "linkArrangement":
        return setLinkAppearance(entryLayouts, sectionId, {
          arrangement: value === "side-by-side" ? value : undefined,
        });
      case "linkGap":
        return setLinkAppearance(entryLayouts, sectionId, {
          gapPt: typeof value === "number" ? value : undefined,
        });
    }
  })();
  if (changed === null) return null;
  return { ...rest, ...(changed && { entryLayouts: changed }) };
}

/** Patch only the selected controls into the most recent Layout values.
 * @param values Live draft or saved layout.
 * @param reviewed Selected rows as displayed when staging started; the caller has rechecked them.
 * @param document Latest saved workspace.
 * @param resume Latest saved resume.
 * @param confirmations Accepted changes to custom styles, indexed by suggestion.
 * @returns The complete updated layout, or null when changes conflict, a custom style would change without confirmation, or the merged layout is invalid.
 * @example buildLayoutPatch(draft.values, rows, document, resume, confirmed)
 */
export function buildLayoutPatch(
  values: unknown,
  reviewed: readonly ProposalRow[],
  document: CareerDocument,
  resume: CareerResume,
  confirmations: ProposalConfirmations = {},
): Layout | null {
  const parsed = resumeLayoutSchema.safeParse(values);
  if (!parsed.success || !reviewed.length) return null;
  let next = parsed.data;
  const edited: LayoutChange[] = [];
  for (const { index, layout, confirmation } of reviewed) {
    if (
      !layout ||
      edited.some((other) => layoutConflict(other, layout)) ||
      (confirmation && !sameScope(confirmation, confirmations[index]))
    )
      return null;
    edited.push(layout);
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

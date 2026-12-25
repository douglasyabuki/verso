import { diffArrays } from "diff";

import { sameScope } from "@/lib/career/commit";
import { careerFieldLabel } from "@/lib/career/labels";
import { layoutScopeComparison } from "@/lib/career/layout";
import { pdfFilenameText } from "@/lib/career/pdf-filename";
import { CAREER_TERMS, sectionFieldLabel } from "@/lib/career/terminology";
import { richTextSchema, wordingSpans } from "@/lib/career/wording";
import type { CareerDraft, CareerSection } from "@/types-and-constants/career";
import {
  CURRENT_ROLE_LABEL,
  CURRENT_ROLE_WORDING,
  CURRENTLY_WORKING_LABEL,
  EVIDENCE_DETAIL_KEYS,
  EVIDENCE_DETAIL_LABELS,
} from "@/types-and-constants/career";
import {
  CONTACT_ALIGNMENT_LABEL,
  CONTACT_COLOR_LABEL,
  CONTACT_ITEM_GAP_LABEL,
  CREDENTIAL_CAPTIONS_LABEL,
  DATE_FORMAT_LABEL,
  LINK_GAP_LABEL,
  NAME_ALIGNMENT_LABEL,
  PAGE_BREAK_LABELS,
  PAGE_BREAKS_LABEL,
  PHONE_WHATSAPP_LABEL,
  SHOW_DATE_DAY_LABEL,
} from "@/types-and-constants/layout";
import { templateSettingLabels } from "@/types-and-constants/output";

type ChangeKind = "Changed" | "Cleared" | "Added" | "Removed" | "Reordered";

export type DraftChange = {
  label: string;
  kind: ChangeKind;
  before: string;
  after: string;
};

type Labels = {
  sectionKind?: CareerSection["kind"];
  language: string;
  reference?: (id: string) => string | undefined;
  evidenceOwner?: (id: string) => string | undefined;
};

const fieldNames: Record<string, string> = {
  ...templateSettingLabels,
  achievementIds: "Achievements",
  appendVersionCaptureDate: "Add capture date to version downloads",
  contactAlignment: CONTACT_ALIGNMENT_LABEL,
  contactColor: CONTACT_COLOR_LABEL,
  contactItemGap: CONTACT_ITEM_GAP_LABEL,
  contactLocation: "City & country",
  contactRowGap: "Contact row spacing",
  contactRowSizes: "Custom row sizes",
  contactRows: "Contacts per row",
  colors: "Field colors",
  defaultColors: "Default field colors",
  defaultWeights: "Default field weights",
  defaultKeep: `Default ${PAGE_BREAKS_LABEL.toLowerCase()}`,
  entryColors: "Entry field colors",
  entryWeights: "Entry field weights",
  entryIds: "Entries",
  entryLayouts: "Entry arrangements",
  entryRule: "Entry arrangement",
  entryRules: "Reusable entry arrangements",
  evidence: "Tests and certificates",
  evidenceIds: "Tests and certificates",
  fieldKey: "Field",
  fieldIds: "Fields",
  heading: "Section heading",
  headerAlignment: NAME_ALIGNMENT_LABEL,
  hiddenEntryIds: "Hidden entries",
  icon: "Icon",
  keep: PAGE_BREAKS_LABEL,
  label: "Link label",
  languageItemsExplicit: "Explicit language details and links",
  linkIds: "Links",
  ongoing: CURRENTLY_WORKING_LABEL,
  pdfFilename: "PDF filename",
  phoneWhatsApp: PHONE_WHATSAPP_LABEL,
  credentialDateCaptions: CREDENTIAL_CAPTIONS_LABEL,
  dateFormat: DATE_FORMAT_LABEL,
  showDateDay: SHOW_DATE_DAY_LABEL,
  profileSelection: "Contact details",
  rule: "Arrangement",
  separator: "Separator",
  centered: "Centered line",
  sectionId: "Section",
  selection: "Sections",
  summaryIncluded: "Include summary",
  weights: "Field weights",
};

const metadata = new Set([
  "id",
  "type",
  "key",
  "template",
  "defaults",
  "draftId",
  "draftVersion",
  "workspaceId",
  "baselineRevision",
  "generation",
  "operationId",
  "fingerprint",
  "updatedAt",
  "hiddenEvidenceDetails",
]);

const references = new Set([
  "entryIds",
  "achievementIds",
  "fieldIds",
  "linkIds",
  "evidenceIds",
  "hiddenEntryIds",
  "profileSelection",
]);

const ordered = new Set([
  "sections",
  "entries",
  "entryIds",
  "achievements",
  "achievementIds",
  "selection",
  "links",
]);

/** Read a traversable record from scope values, which can include incomplete imported input.
 * @param value A draft or baseline node.
 * @returns A record for non-array objects, otherwise undefined.
 * @example asRecord({ fullName: "Ana" })?.fullName
 */
function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** Collect attachment omissions across a selection scope or a scope containing a selection.
 * @param value Unknown baseline or draft values.
 * @returns {Map<string, Record<string, unknown>>} Omitted details keyed by attachment ID.
 * @example evidenceOmissions({ selection: [] }).size // 0
 */
function evidenceOmissions(value: unknown) {
  const selection = Array.isArray(value) ? value : asRecord(value)?.selection;
  const omissions = new Map<string, Record<string, unknown>>();
  if (Array.isArray(selection))
    for (const section of selection)
      for (const [id, hidden] of Object.entries(
        asRecord(asRecord(section)?.hiddenEvidenceDetails) ?? {},
      )) {
        const details = asRecord(hidden);
        if (details) omissions.set(id, details);
      }
  return omissions;
}

/** Render editable values as text, preserving supported rich text marks in the comparison.
 * @param value A scalar or rich text value.
 * @returns Display text, or an empty string for absent and empty values.
 * @example valueText(true) // "Yes"
 */
function valueText(value: unknown): string {
  if (typeof value === "string" || typeof value === "number")
    return String(value);
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (!Array.isArray(value) || value.length === 0) return "";
  const rich = richTextSchema.safeParse(value);
  return rich.success
    ? wordingSpans(rich.data)
        .map(
          ({ text, bold, emphasis, href }) =>
            `${bold ? "Bold: " : ""}${emphasis ? "Italic: " : ""}${text}${href ? ` [${href}]` : ""}`,
        )
        .join("")
    : value.map(valueText).filter(Boolean).join(", ");
}

/** Align records by identity, or recognize an array of references to editor items.
 * @param items A before or after collection.
 * @param byReference True when string items are identities.
 * @returns A map in editor order, or null when the collection has no stable unique identities.
 * @example itemsById([{ id: "a" }], false)?.has("a")
 */
function itemsById(
  items: unknown[],
  byReference: boolean,
): Map<string, unknown> | null {
  const result = new Map<string, unknown>();
  for (const item of items) {
    const record = asRecord(item);
    const id = byReference
      ? item
      : (record?.id ?? record?.entryId ?? record?.sectionId ?? record?.tag);
    if (typeof id !== "string" || result.has(id)) return null;
    result.set(id, item);
  }
  return result;
}

/** Compare a recovery draft with its own recorded starting values.
 * @param draft Reviewed draft scope, baseline, and values.
 * @param labels Editor vocabulary and references to display names.
 * @returns Only edits, with before/after values and collection moves in editor order.
 * @example draftChanges(draft, { language: "en-US" })
 */
export function draftChanges(
  draft: Pick<CareerDraft, "scope" | "baseline" | "values">,
  labels: Labels,
): DraftChange[] {
  const changes: DraftChange[] = [];
  const [scope] = draft.scope.split("/");
  const fieldLabel = (key: string) =>
    sectionFieldLabel(key, labels.sectionKind);
  const detail = labels.sectionKind
    ? CAREER_TERMS[labels.sectionKind].detail
    : "Achievement";
  const append = (parent: string, child: string) =>
    parent ? `${parent} · ${child}` : child;
  const add = (
    label: string,
    kind: ChangeKind,
    before: string,
    after: string,
  ) =>
    changes.push({
      label,
      kind,
      before: before || "Empty",
      after: after || "Empty",
    });

  const itemLabel = (
    key: string,
    id: string,
    item: unknown,
    index: number,
  ): string => {
    const record = asRecord(item);
    if (typeof record?.key === "string") return fieldLabel(record.key);
    if (typeof record?.tag === "string") return record.tag;
    if (key === "evidence" && typeof record?.entryId === "string")
      return labels.reference?.(record.entryId) ?? "Test or certificate";
    return (
      valueText(record?.name) ||
      valueText(asRecord(record?.wording)?.[labels.language]) ||
      valueText(asRecord(record?.label)?.[labels.language] ?? record?.label) ||
      valueText(record?.url) ||
      labels.reference?.(id) ||
      (key === "achievements"
        ? `${detail} ${index + 1}`
        : key === "links"
          ? `Link ${index + 1}`
          : `Item ${index + 1}`)
    );
  };

  const walk = (
    before: unknown,
    after: unknown,
    key: string,
    label: string,
  ) => {
    if (sameScope(before, after)) return;
    const a = asRecord(before);
    const b = asRecord(after);
    if (key === "pdfFilename") {
      const from = pdfFilenameText(before);
      const to = pdfFilenameText(after);
      if (from !== to) add(label, "Changed", from, to);
      return;
    }
    if (key === "linkAppearance" || key === "defaultLinkAppearance") {
      const prefix = key === "defaultLinkAppearance" ? "Default " : "";
      if (a?.icons !== b?.icons)
        add(
          append(label, `${prefix}Link icons`),
          "Changed",
          a?.icons ? "On" : "Off",
          b?.icons ? "On" : "Off",
        );
      if (a?.arrangement !== b?.arrangement)
        add(
          append(label, `${prefix}Link arrangement`),
          "Changed",
          a?.arrangement ? "Side by side" : "Stacked",
          b?.arrangement ? "Side by side" : "Stacked",
        );
      // Unfinished text is shown as typed so the review matches the field.
      const gap = (value: unknown) =>
        value === undefined ? "Auto" : String(value);
      if (a?.gapPt !== b?.gapPt)
        add(
          append(label, `${prefix}${LINK_GAP_LABEL}`),
          "Changed",
          gap(a?.gapPt),
          gap(b?.gapPt),
        );
      return;
    }
    if ((a || b) && (before == null || a) && (after == null || b)) {
      const localized = ["wording", "heading", "label"].includes(key);
      const overrides = key === "overrides";
      const field = typeof (b ?? a)?.key === "string";
      for (const property of new Set([
        ...Object.keys(a ?? {}),
        ...Object.keys(b ?? {}),
      ])) {
        if (!overrides && metadata.has(property)) continue;
        // An unarchived new record has no archive edit to review.
        if (!a && property === "archived" && b?.[property] === false) continue;
        const name = overrides
          ? property === CURRENT_ROLE_WORDING
            ? CURRENT_ROLE_LABEL
            : (labels.reference?.(property) ?? "Unavailable wording")
          : localized
            ? property === labels.language
              ? ""
              : property
            : field && ["fact", "wording"].includes(property)
              ? ""
              : property === "name"
                ? scope === "section" || scope === "new-section"
                  ? "Section internal name"
                  : ["resume", "resume-details"].includes(scope)
                    ? "Resume name"
                    : scope === "preset"
                      ? "Name"
                      : "Internal name"
                : (fieldNames[property] ?? careerFieldLabel(property));
        walk(
          a?.[property],
          b?.[property],
          property,
          name &&
            property !== "linkAppearance" &&
            property !== "defaultLinkAppearance"
            ? append(label, name)
            : label,
        );
      }
      return;
    }
    if (Array.isArray(before) || Array.isArray(after)) {
      const left = Array.isArray(before) ? before : [];
      const right = Array.isArray(after) ? after : [];
      const byReference =
        references.has(key) ||
        (key === scope && ["sections", "entries"].includes(scope));
      const from = itemsById(left, byReference);
      const to = itemsById(right, byReference);
      if (
        from &&
        to &&
        (before == null || Array.isArray(before)) &&
        (after == null || Array.isArray(after))
      ) {
        const oldIds = [...from.keys()];
        const newIds = [...to.keys()];
        for (const [index, id] of oldIds.entries()) {
          const item = from.get(id);
          const name = itemLabel(key, id, item, index);
          if (!to.has(id)) {
            const field = asRecord(item);
            if (typeof field?.key === "string") {
              const text =
                valueText(asRecord(field.wording)?.[labels.language]) ||
                valueText(field.fact);
              add(name, "Removed", text, "Removed");
            } else if (key === "entryWeights")
              walk(field?.weights, undefined, "weights", append(label, name));
            else add(label, "Removed", name, "Removed");
          } else if (!byReference) {
            walk(
              item,
              to.get(id),
              key,
              key === "fields" ? name : append(label, name),
            );
          }
        }
        for (const [index, id] of newIds.entries()) {
          if (from.has(id)) continue;
          const item = to.get(id);
          const name = itemLabel(key, id, item, index);
          if (key === "entryWeights")
            walk(
              undefined,
              asRecord(item)?.weights,
              "weights",
              append(label, name),
            );
          else if (typeof asRecord(item)?.key === "string")
            walk(undefined, item, key, name);
          else add(label, "Added", "Not present", name);
        }
        if (ordered.has(key)) {
          const oldOrder = oldIds.filter((id) => to.has(id));
          const newOrder = newIds.filter((id) => from.has(id));
          if (!sameScope(oldOrder, newOrder)) {
            const parts = diffArrays(oldOrder, newOrder, {
              maxEditLength: 128,
            });
            const moved = parts?.flatMap((part) =>
              part.added ? part.value : [],
            );
            const position = (
              ids: string[],
              items: Map<string, unknown>,
              id: string,
            ) => {
              const index = ids.indexOf(id);
              return `${itemLabel(key, id, items.get(id), index)} (position ${index + 1})`;
            };
            if (moved?.length) {
              for (const id of moved)
                add(
                  label,
                  "Reordered",
                  position(oldIds, from, id),
                  position(newIds, to, id),
                );
            } else add(label, "Reordered", "Original order", "Order changed");
          }
        }
        return;
      }
    }
    if (key === "ongoing" || key === "appendVersionCaptureDate") {
      // Absence means No, so an explicit default is not a change.
      if ((before === true) === (after === true)) return;
      add(
        label,
        "Changed",
        before === true ? "Yes" : "No",
        after === true ? "Yes" : "No",
      );
      return;
    }
    if (key === "keep" || key === "defaultKeep") {
      // Absence is Automatic, so clearing the choice reads as a change.
      const choice = (value: unknown) =>
        value === "entries" || value === "section"
          ? PAGE_BREAK_LABELS[value]
          : value == null
            ? PAGE_BREAK_LABELS.automatic
            : valueText(value);
      if (choice(before) !== choice(after))
        add(label, "Changed", choice(before), choice(after));
      return;
    }
    const oldText = valueText(before);
    const newText = valueText(after);
    if (oldText === newText) return;
    add(
      label || "Value",
      !newText ? "Cleared" : before == null ? "Added" : "Changed",
      oldText,
      newText || "Cleared",
    );
  };

  const key =
    scope === "summary"
      ? "wording"
      : scope === "resume-wording"
        ? "overrides"
        : scope;
  const before =
    scope === "summary"
      ? asRecord(draft.baseline)?.wording
      : layoutScopeComparison(draft.scope, draft.baseline);
  const after =
    scope === "summary"
      ? asRecord(draft.values)?.wording
      : layoutScopeComparison(draft.scope, draft.values);
  const label =
    scope === "entries"
      ? "Entry order"
      : scope === "sections"
        ? "Section order"
        : scope === "summary"
          ? "Summary"
          : scope === "selection"
            ? "Sections"
            : "";
  walk(before, after, key, label);
  if (scope === "summary")
    walk(
      asRecord(draft.baseline)?.heading ?? {},
      asRecord(draft.values)?.heading ?? {},
      "heading",
      "Summary heading",
    );
  const oldDetails = evidenceOmissions(before);
  const newDetails = evidenceOmissions(after);
  for (const id of new Set([...oldDetails.keys(), ...newDetails.keys()])) {
    const owner = labels.evidenceOwner?.(id) ?? "Language entry";
    const attachment = labels.reference?.(id) ?? "Test or certificate";
    for (const key of EVIDENCE_DETAIL_KEYS) {
      const wasHidden = oldDetails.get(id)?.[key] === true;
      const isHidden = newDetails.get(id)?.[key] === true;
      if (wasHidden !== isHidden)
        add(
          append(append(owner, attachment), EVIDENCE_DETAIL_LABELS[key]),
          "Changed",
          wasHidden ? "Excluded" : "Included",
          isHidden ? "Excluded" : "Included",
        );
    }
  }
  return changes;
}

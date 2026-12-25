import { archiveBarrier } from "@/lib/career/commit";
import type { OriginalReview } from "@/lib/career/content-review";
import { fieldSchema, linkSchema, readScope } from "@/lib/career/model";
import type { ProposalEdit, ProposalRow } from "@/lib/career/review-proposal";
import { CAREER_TERMS, sectionFieldLabel } from "@/lib/career/terminology";
import {
  type RichText,
  richTextSchema,
  sameWording,
  wordingText,
} from "@/lib/career/wording";
import type {
  CareerDocument,
  CareerDraft,
  CareerField,
  CareerSection,
} from "@/types-and-constants/career";
import {
  CURRENT_ROLE_WORDING,
  CURRENTLY_WORKING_LABEL,
  SUMMARY_HEADING,
} from "@/types-and-constants/career";

/** Exported property a Career details edit replaces. */
export type CareerProperty = "shared" | "fact" | "url";

/** One shared record with the Career details scope that saves it. */
export type CareerRecord = {
  id: string;
  /** Existing Save scope, which is also its editor destination. */
  scope: string;
  /** Owners and record name, without the area. */
  path: string[];
  sectionId?: string;
  entryId?: string;
  kind?: CareerSection["kind"];
  list?: "fields" | "achievements" | "links";
  /** Stored property holding localized wording, when the record has any. */
  localized?: "wording" | "heading" | "label";
  rich?: boolean;
  field?: CareerField;
};

export type CareerChange = {
  scope: string;
  /** Readable editor name for the scope. */
  editor: string;
  id: string;
  property: CareerProperty;
  original: RichText;
  saved: RichText;
  draft?: RichText;
  proposed: RichText;
};

/** Index every shared record whose facts or wording a proposal can name.
 * @param document Saved workspace or an in-memory projection of a draft.
 * @returns {Map<string, CareerRecord>} Records by stable ID, with the summary heading under its fixed key.
 * @example careerRecords(document).get("northwind_title")?.scope // "entry/northwind"
 */
export function careerRecords(
  document: CareerDocument,
): Map<string, CareerRecord> {
  const records = new Map<string, CareerRecord>();
  const add = (record: CareerRecord) => records.set(record.id, record);
  const addDetails = (
    owner: Pick<CareerRecord, "scope" | "sectionId" | "entryId" | "kind">,
    path: string[],
    { fields, links }: Pick<CareerDocument["profile"], "fields" | "links">,
  ) => {
    for (const field of fields)
      add({
        ...owner,
        id: field.id,
        path: [...path, sectionFieldLabel(field.key, owner.kind)],
        list: "fields",
        field,
        ...(field.type === "text" && { localized: "wording" }),
      });
    for (const [index, link] of links.entries())
      add({
        ...owner,
        id: link.id,
        path: [...path, link.name?.trim() || `Link ${index + 1}`],
        list: "links",
        localized: "label",
      });
  };
  addDetails({ scope: "profile" }, ["Profile"], document.profile);
  add({
    id: SUMMARY_HEADING,
    scope: "summary",
    path: ["Summary", "Heading"],
    localized: "heading",
  });
  add({
    id: document.summary.id,
    scope: "summary",
    path: ["Summary"],
    localized: "wording",
    rich: true,
  });
  for (const section of document.sections) {
    const { id: sectionId, kind } = section;
    const title = section.name || kind;
    add({
      id: sectionId,
      scope: `section/${sectionId}`,
      path: [title, "Section heading"],
      sectionId,
      kind,
      localized: "heading",
    });
    for (const entry of section.entries) {
      const owner = {
        scope: `entry/${entry.id}`,
        sectionId,
        entryId: entry.id,
        kind,
      };
      const path = [title, entry.name || "Untitled entry"];
      addDetails(owner, path, entry);
      for (const [index, item] of entry.achievements.entries())
        add({
          ...owner,
          id: item.id,
          path: [
            ...path,
            item.name?.trim() || `${CAREER_TERMS[kind].detail} ${index + 1}`,
          ],
          list: "achievements",
          localized: "wording",
          rich: true,
        });
    }
  }
  return records;
}

type Values = Record<string, unknown>;

/** Narrow an untrusted draft node to an object.
 * @param value Any draft value.
 * @returns {Values | undefined} The same object, or undefined for arrays and scalars.
 * @example asValues({ id: "a" })?.id
 */
function asValues(value: unknown): Values | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Values)
    : undefined;
}

/** Read one property from saved or draft scope values without assuming a valid draft.
 * @param values Values of the record's Save scope.
 * @param record Record to read.
 * @param property Exported property name.
 * @param language Language of the localized wording.
 * @returns {RichText | undefined} The stored value, blank for wording absent in this language, or undefined when the draft no longer holds a readable record.
 * @example careerValue(readScope(document, record.scope), record, "url", "en-US")
 */
export function careerValue(
  values: unknown,
  { id, list, localized }: CareerRecord,
  property: CareerProperty,
  language: string,
): RichText | undefined {
  const owner = asValues(values);
  const items = list && owner?.[list];
  const record = list
    ? Array.isArray(items)
      ? items.map(asValues).find((item) => item?.id === id)
      : undefined
    : owner;
  if (!record) return undefined;
  if (property !== "shared") {
    const value = record[property];
    return typeof value === "string" ? value : undefined;
  }
  const wording = localized && record[localized];
  // The summary heading is optional, and wording can be absent in a language.
  const value =
    localized && wording === undefined
      ? ""
      : asValues(wording) && (asValues(wording)![language] ?? "");
  return richTextSchema.safeParse(value).data;
}

/** Replace one property in scope values, leaving every other value as it is.
 * @param values Live draft or saved scope values.
 * @param record Record to change.
 * @param property Exported property name.
 * @param language Language of the localized wording.
 * @param value Verified replacement.
 * @returns {unknown} Updated scope values.
 * @example setCareerValue(draft.values, record, "url", "en-US", "https://example.org")
 */
function setCareerValue(
  values: unknown,
  { id, list, localized }: CareerRecord,
  property: CareerProperty,
  language: string,
  value: RichText,
): unknown {
  const change = (record: Values): Values =>
    property === "shared" && localized
      ? {
          ...record,
          [localized]: { ...asValues(record[localized]), [language]: value },
        }
      : { ...record, [property]: value };
  const owner = values as Values;
  return list
    ? {
        ...owner,
        [list]: (owner[list] as Values[]).map((item) =>
          item.id === id ? change(item) : item,
        ),
      }
    : change(owner);
}

/** Validate a replacement with the rules its Career details field uses.
 * @param record Record to change.
 * @param property Exported property name.
 * @param value Proposed value.
 * @returns {string | null} The first validation message, or null when the value is valid.
 * @example valueIssue(startDate, "fact", "2023-13")
 */
function valueIssue(
  { field, rich }: CareerRecord,
  property: CareerProperty,
  value: RichText,
): string | null {
  if (property === "shared")
    return !rich && typeof value !== "string"
      ? "Inline formatting is supported only in summaries and achievement/detail prose."
      : null;
  const result =
    property === "url"
      ? linkSchema.shape.url.safeParse(value)
      : fieldSchema.safeParse({ ...field, fact: value });
  return result.success ? null : result.error.issues[0].message;
}

/** Verify Career details edits against the export, then compare them with the latest saved records.
 * @param edits Parsed `replace` edits with their stable proposal indexes.
 * @param original Matching original review, or null while it is unavailable.
 * @param document Current saved workspace.
 * @param language Exact language of the reviewed resume.
 * @param draft Active edited draft of any scope; it applies only to records it saves.
 * @returns {ProposalRow[]} One classified row per edit; only verified, current, editable properties without a local edit are eligible.
 * @example careerProposalRows([{ index: 0, edit }], original, document, "en-US")
 */
export function careerProposalRows(
  edits: { index: number; edit: ProposalEdit }[],
  original: OriginalReview | null,
  document: CareerDocument,
  language: string,
  draft?: Pick<CareerDraft, "scope" | "values" | "baseline">,
): ProposalRow[] {
  if (!edits.length) return [];
  const records = careerRecords(document);
  return edits.map(({ index, edit }): ProposalRow => {
    const { target } = edit;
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
    if (edit.before === null)
      return result(
        "manual",
        "The original value is unknown. Review this recommendation in Career details.",
      );
    if (!original)
      return result(
        "manual",
        "Add the matching Original review JSON to stage this suggestion.",
      );
    // A section on its own names its heading.
    const id =
      target.fieldId ??
      (target.entryId === undefined ? target.sectionId : undefined);
    if (!id || target.settingKey || target.unit)
      return result(
        "malformed",
        "Use a field ID, or a section ID for its heading.",
      );
    if (id === CURRENT_ROLE_WORDING)
      return result(
        "manual",
        "This label belongs to one resume. Edit it in Wording.",
      );
    const details = original.details.get(id);
    if (!details)
      return result(
        "manual",
        "The original review does not include this record.",
      );
    if (
      (target.sectionId !== undefined &&
        target.sectionId !== details.sectionId) ||
      (target.entryId !== undefined && target.entryId !== details.entryId)
    )
      return result(
        "mismatch",
        "The original review lists this record under a different section or entry.",
      );
    const record = records.get(id);
    const isLink = record?.list === "links" || details.url !== undefined;
    if (isLink && !target.property)
      return result(
        "manual",
        "Set the target property to shared for the link label or url for its destination.",
      );
    const property =
      target.property ?? (details.fact === undefined ? "shared" : "fact");
    const evidence =
      property === "shared" || property === "fact" || property === "url"
        ? details[property]
        : undefined;
    if (evidence === undefined)
      return result(
        "manual",
        "The original review does not include this property.",
      );
    const place = record && {
      location: [
        "Career details",
        ...record.path,
        isLink && (property === "url" ? "Destination" : "Label"),
      ]
        .filter(Boolean)
        .join(" › "),
    };
    const before = richTextSchema.safeParse(edit.before);
    const after = richTextSchema.safeParse(edit.after);
    if (!before.success || !after.success)
      return result(
        "malformed",
        "Use valid text or rich wording for both values.",
        place,
      );
    if (!sameWording(before.data, evidence))
      return typeof before.data === "string" &&
        before.data === wordingText(evidence)
        ? result(
            "manual",
            "The original formatting or inline links could not be verified from the plain quote.",
            place,
          )
        : result(
            "mismatch",
            "The original value differs from the original review.",
            place,
          );
    if (!record || record.sectionId !== details.sectionId)
      return result("stale", "This record was deleted.");
    const saved = careerValue(
      readScope(document, record.scope),
      record,
      property as CareerProperty,
      language,
    );
    if (
      saved === undefined ||
      record.entryId !== details.entryId ||
      (property === "fact") !== (record.list === "fields" && !record.localized)
    )
      return result(
        "stale",
        "This record changed and no longer has this property.",
        place,
      );
    const invalid = valueIssue(record, property as CareerProperty, after.data);
    if (invalid) return result("malformed", invalid, place);
    const open = draft?.scope === record.scope ? draft : undefined;
    const [local, baseline] = [open?.values, open?.baseline].map(
      (values) =>
        open &&
        careerValue(values, record, property as CareerProperty, language),
    );
    const values = {
      ...place,
      career: {
        scope: record.scope,
        editor:
          record.list || record.scope === "summary"
            ? record.path.slice(0, record.entryId ? 2 : 1).join(" › ")
            : record.path.join(" › "),
        id,
        property: property as CareerProperty,
        original: evidence,
        saved,
        ...(local !== undefined &&
          !sameWording(local, saved) && { draft: local }),
        proposed: after.data,
      },
    };
    const barrier = archiveBarrier(document, record.scope);
    if (barrier)
      return result(
        "manual",
        `This ${barrier.kind} is archived. Restore it in Career details to stage this suggestion.`,
        values,
      );
    if (sameWording(saved, after.data))
      return result("applied", "This value is already saved.", values);
    if (!sameWording(saved, evidence))
      return result("stale", "The saved value changed.", values);
    const entry = document.sections
      .flatMap(({ entries }) => entries)
      .find((item) => item.id === record.entryId);
    if (
      record.field?.key === "end" &&
      (open ? asValues(open.values)?.ongoing : entry?.ongoing)
    )
      return result(
        "manual",
        `Uncheck ${CURRENTLY_WORKING_LABEL} in Career details to edit the end date.`,
        values,
      );
    if (
      open &&
      (local === undefined ||
        baseline === undefined ||
        !sameWording(local, baseline))
    )
      return result(
        "local",
        "This value has a local Career details edit. Review it in the editor.",
        values,
      );
    return result("eligible", undefined, values);
  });
}

/** Merge selected edits for one Save scope into its live draft.
 * @param values Live draft or saved scope values.
 * @param reviewed Selected eligible rows.
 * @param document Latest saved workspace.
 * @param language Exact language of the reviewed resume.
 * @returns {unknown} Updated scope values, or null when rows are empty, span scopes, or repeat a property.
 * @example mergeCareerEdits(draft.values, rows, document, "en-US")
 */
export function mergeCareerEdits(
  values: unknown,
  reviewed: readonly ProposalRow[],
  document: CareerDocument,
  language: string,
): unknown {
  const records = careerRecords(document);
  const scope = reviewed[0]?.career?.scope;
  const edited = new Set<string>();
  let next = values;
  for (const { career, status } of reviewed) {
    const record = career && records.get(career.id);
    const key = career && `${career.id}/${career.property}`;
    if (
      !record ||
      !key ||
      status !== "eligible" ||
      career.scope !== scope ||
      edited.has(key)
    )
      return null;
    edited.add(key);
    next = setCareerValue(
      next,
      record,
      career.property,
      language,
      career.proposed,
    );
  }
  return scope ? next : null;
}

import { z } from "zod";

import {
  contentChoices,
  contentListKey,
  contentLists,
  contentNodes,
} from "@/lib/career/content-selection";
import { layoutKey } from "@/lib/career/layout-proposal";
import {
  careerIdSchema,
  careerLanguageSchema,
  wordingOverrideKeySchema,
} from "@/lib/career/model";
import type { ReviewProposal } from "@/lib/career/review-proposal";
import {
  type RichText,
  richTextSchema,
  sameWording,
} from "@/lib/career/wording";
import type {
  CareerDocument,
  CareerResume,
} from "@/types-and-constants/career";
import { EVIDENCE_DETAIL_KEYS } from "@/types-and-constants/career";
import type {
  ReviewLine,
  ReviewSelection,
  ReviewSelectionState,
} from "@/types-and-constants/resume-review";
import {
  FOCUSED_REVIEW_PREFIX,
  REVIEW_AREAS,
  REVIEW_SELECTION_LISTS,
} from "@/types-and-constants/resume-review";

export const ORIGINAL_REVIEW_BYTES = 16 * 1024 * 1024;

const targetSchema = z.strictObject({
  sectionId: careerIdSchema.optional(),
  entryId: careerIdSchema.optional(),
  fieldId: careerIdSchema.optional(),
  property: z.enum(EVIDENCE_DETAIL_KEYS).optional(),
});
const listSchema = z.enum(REVIEW_SELECTION_LISTS);
/** Selection evidence of one export; both import and link uploads validate it. */
export const reviewSelectionSchema = z.object({
  states: z.array(
    z.strictObject({
      target: targetSchema,
      list: listSchema.optional(),
      selected: z.boolean(),
      retained: z.boolean().optional(),
    }),
  ),
  orders: z.array(
    z.strictObject({
      list: listSchema,
      sectionId: careerIdSchema.optional(),
      entryId: careerIdSchema.optional(),
      ids: z.array(careerIdSchema),
    }),
  ),
});
// Older exports can omit any of these properties; an omission stays manual.
const recordSchema = z.object({
  id: wordingOverrideKeySchema,
  shared: richTextSchema.optional(),
  fact: z.string().optional(),
  url: z.string().optional(),
});
const recordsSchema = z.array(recordSchema).optional();
const ownerSchema = z.object({
  sectionId: careerIdSchema,
  entryId: careerIdSchema,
  fields: recordsSchema,
  achievements: recordsSchema,
  links: recordsSchema,
});
const additionalSchema = ownerSchema.extend({
  evidence: z.array(ownerSchema).optional(),
});
const lineKeys = z.array(z.string().min(1).max(80)).max(30);
/** One arranged line or block, by field key. */
export const reviewLineSchema: z.ZodType<ReviewLine> = z.union([
  z.strictObject({ block: z.string().min(1).max(80) }),
  z
    .strictObject({
      start: lineKeys.optional(),
      end: lineKeys.optional(),
      centered: z.literal(true).optional(),
    })
    .refine(({ start, end }) => Boolean(start?.length || end?.length)),
]);
// Other export content is not needed as evidence and is ignored.
const originalSchema = z.object({
  format: z.literal("verso.resume-review"),
  schemaVersion: z.literal(1),
  resume: z.object({
    id: careerIdSchema,
    language: careerLanguageSchema,
    revision: z.int().nonnegative(),
  }),
  review: z.object({
    id: careerIdSchema,
    selectionContextId: careerIdSchema,
    // Reviews from before areas could be chosen omit them.
    areas: z.array(z.enum(REVIEW_AREAS)).min(1).optional(),
  }),
  selection: reviewSelectionSchema,
  profile: z.object({ fields: recordsSchema, links: recordsSchema }).optional(),
  summary: z
    .object({
      heading: recordSchema.optional(),
      wording: recordSchema.optional(),
    })
    .optional(),
  content: z
    .array(
      z.object({
        sectionId: careerIdSchema,
        heading: recordSchema.optional(),
        entries: z.array(additionalSchema.omit({ sectionId: true })).optional(),
      }),
    )
    .optional(),
  additionalCareerDetails: z.array(additionalSchema).optional(),
  layout: z
    .looseObject({
      pageBreaks: z
        .array(z.object({ sectionId: careerIdSchema, value: z.string() }))
        .optional(),
      arrangements: z
        .array(
          z.object({
            sectionId: careerIdSchema,
            value: z.string(),
            // Reviews from before lines could be rearranged omit them.
            lines: z.array(reviewLineSchema).optional(),
            fieldStyles: z.record(z.string(), z.string()).optional(),
          }),
        )
        .optional(),
      entryArrangements: z
        .array(
          z.object({
            sectionId: careerIdSchema,
            entryId: careerIdSchema,
            lines: z.array(reviewLineSchema),
            fieldStyles: z.record(z.string(), z.string()),
          }),
        )
        .optional(),
      fieldOverrides: z
        .array(
          z.object({
            settingKey: z.enum(["fieldColor", "fieldWeight"]),
            sectionId: careerIdSchema,
            entryId: careerIdSchema.optional(),
            fieldKey: z.string(),
            value: z.string(),
          }),
        )
        .optional(),
      links: z
        .array(
          z.object({
            sectionId: careerIdSchema,
            linkIcons: z.string(),
            linkArrangement: z.string(),
            linkGap: z.union([z.string(), z.number()]),
          }),
        )
        .optional(),
    })
    .optional(),
  layoutReference: z.array(z.object({ key: z.string() })).optional(),
  // Results only label suggestions, so unreadable ones never block a review.
  layoutTests: z
    .object({
      tests: z.array(
        z.object({
          id: z.string(),
          changes: z.array(
            z.object({
              settingKey: z.string(),
              sectionId: z.string().optional(),
              entryId: z.string().optional(),
              fieldKey: z.string().optional(),
              value: z.union([
                z.string(),
                z.number(),
                z.array(reviewLineSchema),
              ]),
            }),
          ),
          pages: z.int().positive(),
        }),
      ),
    })
    .optional()
    .catch(undefined),
});

/** Exported shared values of one Career details record; absent properties were omitted. */
export type OriginalDetails = {
  sectionId?: string;
  entryId?: string;
  shared?: RichText;
  fact?: string;
  url?: string;
};

export type OriginalReview = Pick<
  z.infer<typeof originalSchema>,
  "resume" | "review"
> & {
  states: Map<string, ReviewSelectionState>;
  orders: Map<string, string[]>;
  /** Exported values of the Layout reference controls, by `layoutKey`. */
  layout: Map<string, unknown>;
  /** Whether the export lists every color and weight override. */
  overrides: boolean;
  /** Exported lines of each section, and of entries arranged separately, by `layoutKey`. */
  lines: Map<string, ReviewLine[]>;
  /** Layout changes Verso rendered for this review. */
  tests: NonNullable<z.infer<typeof originalSchema>["layoutTests"]>["tests"];
  /** Shared facts, wording, and link destinations by record ID. */
  details: Map<string, OriginalDetails>;
};

/** Read the complete selection evidence for one saved resume.
 * @param document Immutable committed career content.
 * @param resume Saved resume being reviewed.
 * @returns {ReviewSelection} Every record state and list order, before sharing choices are applied.
 * @example reviewSelection(head.document, resume)
 */
export function reviewSelection(
  document: CareerDocument,
  resume: CareerResume,
): ReviewSelection {
  const nodes = contentNodes(document, resume);
  const choices = contentChoices(document, resume, nodes);
  const states = [...nodes.values()].flatMap((node): ReviewSelectionState[] => {
    const { id, list } = node;
    const target: ReviewSelectionState["target"] =
      list?.list === "sections"
        ? { sectionId: id }
        : list?.list === "entries"
          ? { sectionId: list.sectionId, entryId: id }
          : {
              ...(list?.sectionId && { sectionId: list.sectionId }),
              ...(list?.entryId && { entryId: list.entryId }),
              fieldId: id,
            };
    const selected = choices.included(id);
    const nested = Boolean(list?.sectionId);
    return [
      {
        target,
        ...(list && { list: list.list }),
        selected,
        ...(!selected && nested && { retained: choices.own(id) }),
      },
      ...(list?.list === "attachments"
        ? EVIDENCE_DETAIL_KEYS.map((property): ReviewSelectionState => {
            const shown = choices.included(id, property);
            return {
              target: { ...target, property },
              selected: shown,
              ...(!shown && { retained: choices.own(id, property) }),
            };
          })
        : []),
    ];
  });
  return {
    states,
    orders: contentLists(document).map((list) => ({
      ...list,
      ids: choices.order(list),
    })),
  };
}

/** Identify the record a proposal target names.
 * @param target Exported or proposed target IDs.
 * @returns {string} The most specific ID, or an empty string when none is present.
 * @example targetId({ sectionId: "projects", entryId: "release_dashboard" })
 */
export function targetId(target: {
  sectionId?: string;
  entryId?: string;
  fieldId?: string;
}): string {
  return target.fieldId ?? target.entryId ?? target.sectionId ?? "";
}

/** Keep only selection evidence covered by the user's sharing choices.
 * @param selection Complete evidence for the reviewed resume.
 * @param disclosed Record IDs present elsewhere in the export.
 * @param profileIncluded Whether the user shares profile and contact information.
 * @returns {ReviewSelection} Disclosed states and lists whose every selected ID is disclosed.
 * @example shareSelection(base.selection, disclosedIds, false)
 */
export function shareSelection(
  selection: ReviewSelection,
  disclosed: ReadonlySet<string>,
  profileIncluded: boolean,
): ReviewSelection {
  return {
    states: selection.states.filter(({ target }) =>
      disclosed.has(targetId(target)),
    ),
    orders: selection.orders.filter(
      ({ list, sectionId, entryId, ids }) =>
        (list === "contacts"
          ? profileIncluded
          : list === "sections" || disclosed.has(entryId ?? sectionId ?? "")) &&
        ids.every((id) => disclosed.has(id)),
    ),
  };
}

/** Index the shared values an export discloses.
 * @param review Parsed export content.
 * @returns {Map<string, OriginalDetails> | null} Values by record ID, or null when the export lists one record with different values or owners.
 * @example originalDetails(parsed.data)?.get("northwind_title")?.shared
 */
function originalDetails(
  review: z.infer<typeof originalSchema>,
): Map<string, OriginalDetails> | null {
  const details = new Map<string, OriginalDetails>();
  let consistent = true;
  const add = (
    records: (z.infer<typeof recordSchema> | undefined)[] | undefined,
    owner: Pick<OriginalDetails, "sectionId" | "entryId"> = {},
  ) => {
    for (const record of records ?? []) {
      if (!record) continue;
      const { id, shared, fact, url } = record;
      const previous = details.get(id);
      // The current-role label repeats under every current role.
      if (id.startsWith("@") && previous) continue;
      const wording = previous?.shared;
      if (
        previous &&
        (previous.sectionId !== owner.sectionId ||
          previous.entryId !== owner.entryId ||
          previous.fact !== fact ||
          previous.url !== url ||
          (wording === undefined || shared === undefined
            ? wording !== shared
            : !sameWording(wording, shared)))
      )
        consistent = false;
      details.set(id, {
        ...owner,
        ...(shared !== undefined && { shared }),
        ...(fact !== undefined && { fact }),
        ...(url !== undefined && { url }),
      });
    }
  };
  const addEntry = ({
    sectionId,
    entryId,
    fields,
    achievements,
    links,
    evidence,
  }: z.infer<typeof additionalSchema>) => {
    for (const records of [fields, achievements, links])
      add(records, { sectionId, entryId });
    for (const item of evidence ?? [])
      for (const records of [item.fields, item.links])
        add(records, { sectionId: item.sectionId, entryId: item.entryId });
  };
  add(review.profile?.fields);
  add(review.profile?.links);
  add([review.summary?.heading, review.summary?.wording]);
  for (const { sectionId, heading, entries } of review.content ?? []) {
    add([heading], { sectionId });
    for (const entry of entries ?? []) addEntry({ ...entry, sectionId });
  }
  review.additionalCareerDetails?.forEach(addEntry);
  return consistent ? details : null;
}

/** Index the exported values of the controls in the export's Layout reference.
 * @param review Parsed export content.
 * @returns {Map<string, unknown>} Values by `layoutKey`.
 * @example originalLayout(parsed.data).get("marginTop")
 */
function originalLayout({
  layout,
  layoutReference,
}: z.infer<typeof originalSchema>): Map<string, unknown> {
  const values = new Map<string, unknown>();
  for (const { key } of layoutReference ?? [])
    if (key === "pageBreaks" || key === "arrangements")
      for (const { sectionId, value } of layout?.[key] ?? [])
        values.set(layoutKey(key, sectionId), value);
    else if (key === "fieldStyle") {
      for (const { sectionId, entryId, fieldStyles } of [
        ...(layout?.arrangements ?? []).map((item) => ({
          ...item,
          entryId: undefined,
        })),
        ...(layout?.entryArrangements ?? []),
      ])
        for (const [field, style] of Object.entries(fieldStyles ?? {}))
          values.set(layoutKey(key, sectionId, entryId, field), style);
    } else if (key === "fieldColor" || key === "fieldWeight") {
      for (const {
        settingKey,
        sectionId,
        entryId,
        fieldKey,
        value,
      } of layout?.fieldOverrides ?? [])
        if (settingKey === key)
          values.set(layoutKey(key, sectionId, entryId, fieldKey), value);
    } else if (
      key === "linkIcons" ||
      key === "linkArrangement" ||
      key === "linkGap"
    )
      for (const { sectionId, [key]: value } of layout?.links ?? [])
        values.set(layoutKey(key, sectionId), value);
    else if (layout && Object.hasOwn(layout, key)) values.set(key, layout[key]);
  return values;
}

/** Read the original export selected on this device after enforcing its byte limit.
 * @param file File chosen by the user.
 * @returns The selection, Layout, and Career details evidence, or a user-facing error.
 * @example await readOriginalReview(file)
 */
export async function readOriginalReview(
  file: Pick<File, "size" | "text">,
): Promise<OriginalReview | string> {
  if (file.size > ORIGINAL_REVIEW_BYTES)
    return "Choose an original review of 16 MiB or less.";
  try {
    return parseOriginalReview(await file.text());
  } catch {
    return "The original review could not be read.";
  }
}

/** Parse the identity and selection evidence from a Verso review export.
 * @param json Local file text.
 * @returns Indexed evidence, or an error for another format or an export without selection evidence.
 * @example parseOriginalReview(fileText)
 */
export function parseOriginalReview(json: string): OriginalReview | string {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return "Choose a valid JSON file for the original review.";
  }
  const parsed = originalSchema.safeParse(value);
  if (!parsed.success)
    return "Choose the original review JSON downloaded from Review a resume with AI. Older exports do not include the selection details needed for Content & order.";
  const { resume, review, selection } = parsed.data;
  const states = new Map(
    selection.states.map((state) => [stateKey(state.target), state]),
  );
  const orders = new Map(
    selection.orders.map((order) => [contentListKey(order), order.ids]),
  );
  if (
    states.size !== selection.states.length ||
    orders.size !== selection.orders.length ||
    selection.orders.some(({ ids }) => new Set(ids).size !== ids.length)
  )
    return "The original review contains duplicate selection details.";
  const details = originalDetails(parsed.data);
  if (!details)
    return "The original review lists different values for the same record.";
  return {
    resume,
    review,
    states,
    orders,
    layout: originalLayout(parsed.data),
    overrides: parsed.data.layout?.fieldOverrides !== undefined,
    lines: new Map([
      ...(parsed.data.layout?.arrangements ?? []).flatMap(
        ({ sectionId, lines }) =>
          lines ? [[layoutKey("arrangements", sectionId), lines] as const] : [],
      ),
      ...(parsed.data.layout?.entryArrangements ?? []).map(
        ({ sectionId, entryId, lines }) =>
          [layoutKey("arrangements", sectionId, entryId), lines] as const,
      ),
    ]),
    tests: parsed.data.layoutTests?.tests ?? [],
    details,
  };
}

/** Key a selection state by its record and optional attachment detail.
 * @param target Exported or proposed target IDs.
 * @returns {string} Lookup key within one export.
 * @example stateKey({ fieldId: "toefl_attachment", property: "score" })
 */
export function stateKey(
  target: Parameters<typeof targetId>[0] & { property?: string },
): string {
  return `${targetId(target)}/${target.property ?? ""}`;
}

/** Whether a proposal answers a review that records its areas. Either sign is
 * enough, because an agent can write the earlier version out of habit.
 * @param proposal Parsed proposal envelope.
 * @returns {boolean} True when staging needs the original review; false for proposals from before areas could be chosen.
 * @example isFocusedProposal({ schemaVersion: 2, reviewId: "v2-1f0c9a77" }) // true
 */
export function isFocusedProposal({
  schemaVersion,
  reviewId,
}: Pick<ReviewProposal, "schemaVersion" | "reviewId">): boolean {
  return schemaVersion === 2 || reviewId.startsWith(FOCUSED_REVIEW_PREFIX);
}

/** Check that a proposal was written from one exact export.
 * @param proposal Parsed proposal envelope.
 * @param original Evidence from the original review JSON.
 * @returns {string | null} The first identity mismatch, or null when the files belong together.
 * @example originalReviewMismatch(proposal, original)
 */
export function originalReviewMismatch(
  proposal: Omit<ReviewProposal, "edits">,
  original: OriginalReview,
): string | null {
  const { resume, review } = original;
  const mismatch =
    proposal.resumeId !== resume.id
      ? "resume ID"
      : proposal.language !== resume.language
        ? "language tag"
        : proposal.baseRevision !== resume.revision
          ? "saved revision"
          : proposal.reviewId !== review.id
            ? "review ID"
            : proposal.selectionContextId !== review.selectionContextId
              ? "selection context ID"
              : null;
  if (!mismatch && isFocusedProposal(proposal) && !review.areas)
    return "The original review does not say which areas it covers. Choose the review JSON you gave your AI.";
  return (
    mismatch &&
    `The original review and proposal have a different ${mismatch}. Choose the files from the same review.`
  );
}

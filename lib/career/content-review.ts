import { z } from "zod";

import {
  contentChoices,
  contentListKey,
  contentLists,
  contentNodes,
} from "@/lib/career/content-selection";
import { careerIdSchema, careerLanguageSchema } from "@/lib/career/model";
import type { ReviewProposal } from "@/lib/career/review-proposal";
import type {
  CareerDocument,
  CareerResume,
} from "@/types-and-constants/career";
import { EVIDENCE_DETAIL_KEYS } from "@/types-and-constants/career";
import type {
  ReviewSelection,
  ReviewSelectionState,
} from "@/types-and-constants/resume-review";
import { REVIEW_SELECTION_LISTS } from "@/types-and-constants/resume-review";

export const ORIGINAL_REVIEW_BYTES = 16 * 1024 * 1024;

const targetSchema = z.strictObject({
  sectionId: careerIdSchema.optional(),
  entryId: careerIdSchema.optional(),
  fieldId: careerIdSchema.optional(),
  property: z.enum(EVIDENCE_DETAIL_KEYS).optional(),
});
const listSchema = z.enum(REVIEW_SELECTION_LISTS);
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
  }),
  selection: z.object({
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
  }),
});

export type OriginalReview = Pick<
  z.infer<typeof originalSchema>,
  "resume" | "review"
> & {
  states: Map<string, ReviewSelectionState>;
  orders: Map<string, string[]>;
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
 * @param profileIncluded Whether the user opted in to profile and contact information.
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

/** Read the original export selected on this device after enforcing its byte limit.
 * @param file File chosen by the user.
 * @returns The selection evidence or a user-facing error.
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
    return "Choose the original review JSON downloaded from Review with your AI. Older exports do not include the selection details needed for Content & order.";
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
  return { resume, review, states, orders };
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
  return (
    mismatch &&
    `The original review and proposal have a different ${mismatch}. Choose the files from the same review.`
  );
}

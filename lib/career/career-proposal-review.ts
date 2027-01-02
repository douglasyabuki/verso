import {
  type CareerProposal,
  type CareerProposalContext,
  type CareerProposalRow,
  careerProposalRows,
  editableText,
} from "@/lib/career/career-update-proposal";
import type { RichText } from "@/lib/career/wording";

/** One suggestion with the user's progress on it. */
export type CareerReviewRow = CareerProposalRow & {
  /** `update` means it is part of the unsaved Career update. */
  progress: "new" | "skipped" | "update" | "saved";
  selected: boolean;
  /** It and everything it needs can go into an update. */
  usable: boolean;
  /** Name of a needed suggestion that is not usable yet. */
  waitsFor?: string;
  /** Text the user can edit in the review, with their edit applied. */
  text?: RichText;
  edited: boolean;
};

export type CareerReviewCounts = {
  additions: number;
  changes: number;
  attention: number;
  selected: number;
  skipped: number;
  /** Suggestions the user can still decide on. */
  remaining: number;
};

const OPEN = new Set<CareerProposalRow["status"]>([
  "ready",
  "duplicate",
  "stale",
  "editing",
]);

/** Combine the state of every suggestion in the workspace with the user's choices.
 * @param proposal Parsed proposal.
 * @param context Saved workspace, stable IDs, and stored choices.
 * @returns {CareerReviewRow[]} One row per change, in proposal order.
 * @example reviewCareerProposal(proposal, { ...context, selected: ["c1"], skipped: [], saved: [], inUpdate: [] })
 */
export function reviewCareerProposal(
  proposal: CareerProposal,
  {
    selected,
    skipped,
    saved,
    inUpdate,
    ...context
  }: CareerProposalContext & {
    selected: readonly string[];
    skipped: readonly string[];
    saved: readonly string[];
    /** Changes in the unsaved Career update made from this proposal. */
    inUpdate: readonly string[];
  },
): CareerReviewRow[] {
  const rows = careerProposalRows(proposal, context);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const chosen = new Set(selected);
  const passed = new Set(skipped);
  const done = new Set(saved);
  const included = new Set(inUpdate);
  /** Find the first change in a dependency chain that fails a check. */
  const failing = (
    id: string,
    passes: (row: CareerProposalRow) => boolean,
    seen = new Set<string>(),
  ): string | undefined => {
    const row = byId.get(id);
    if (!row || !passes(row)) return id;
    if (seen.has(id)) return undefined;
    seen.add(id);
    for (const need of row.needs) {
      const failed = failing(need, passes, seen);
      if (failed !== undefined) return failed;
    }
    return undefined;
  };
  const ready = ({ id, status }: CareerProposalRow) =>
    status === "ready" && !included.has(id);
  return rows.map((row): CareerReviewRow => {
    const { id, status } = row;
    const progress = included.has(id)
      ? "update"
      : // A later edit makes a saved value look stale.
        status === "saved" || (status === "stale" && done.has(id))
        ? "saved"
        : passed.has(id)
          ? "skipped"
          : "new";
    const blocker = failing(id, ready);
    const blocking =
      blocker !== undefined && blocker !== id ? byId.get(blocker) : undefined;
    const text = row.change && editableText(row.change);
    return {
      ...row,
      progress,
      usable: blocker === undefined,
      ...(blocking && {
        waitsFor: `${blocking.entry ?? blocking.section} · ${blocking.label}`,
      }),
      selected:
        blocker === undefined &&
        failing(id, (item) => chosen.has(item.id) && !passed.has(item.id)) ===
          undefined,
      ...(text !== undefined && { text }),
      edited: context.edits?.[id] !== undefined,
    };
  });
}

/** Decide whether a suggestion needs an individual decision or a fix.
 * @param row Reviewed suggestion.
 * @returns {boolean} True for undecided duplicates, stale, blocked, and invalid suggestions.
 * @example rows.filter(needsAttention).length
 */
export function needsAttention({ progress, status }: CareerReviewRow): boolean {
  return progress === "new" && status !== "ready";
}

/** Count suggestions for the summary and the AI menu.
 * @param rows Reviewed suggestions.
 * @returns {CareerReviewCounts} Counts of suggestions that are not saved or in an update.
 * @example countCareerReview(rows).remaining
 */
export function countCareerReview(
  rows: readonly CareerReviewRow[],
): CareerReviewCounts {
  const open = rows.filter(({ progress }) => progress === "new");
  const count = (test: (row: CareerReviewRow) => boolean) =>
    open.filter(test).length;
  return {
    additions: count(({ kind }) => kind === "addition"),
    changes: count(({ kind }) => kind === "change"),
    attention: count(needsAttention),
    selected: count(({ selected }) => selected),
    skipped: rows.filter(({ progress }) => progress === "skipped").length,
    remaining: count(({ status }) => OPEN.has(status)),
  };
}

/** List the suggestions that one action may select together.
 * Duplicates, stale values, and changes to shared facts need their own choice.
 * @param rows Reviewed suggestions, already filtered.
 * @returns {string[]} IDs safe to select together.
 * @example bulkSelectable(visibleRows)
 */
export function bulkSelectable(rows: readonly CareerReviewRow[]): string[] {
  return rows.flatMap(({ id, progress, usable, confirm }) =>
    progress === "new" && usable && !confirm ? [id] : [],
  );
}

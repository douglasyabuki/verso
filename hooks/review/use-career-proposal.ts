"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

import {
  type CareerReviewCounts,
  type CareerReviewRow,
  countCareerReview,
  reviewCareerProposal,
} from "@/lib/career/career-proposal-review";
import {
  fitsOneSave,
  savedPartScope,
  withoutUpdatePart,
} from "@/lib/career/career-update";
import {
  dependents,
  planCareerUpdate,
  savedKey,
  withNeeded,
} from "@/lib/career/career-update-proposal";
import { careerUpdateParts } from "@/lib/career/model";
import type { RichText } from "@/lib/career/wording";
import type { CareerController, CareerState } from "@/stores/career/controller";
import {
  type CareerProposalItem,
  type CareerProposalWork,
  ProposalProgress,
} from "@/stores/career/proposal-progress";
import type { CareerDraft } from "@/types-and-constants/career";

/** One proposal with its suggestions compared to the saved workspace. */
export type CareerProposalReview = CareerProposalItem & {
  rows: CareerReviewRow[];
  counts: CareerReviewCounts;
  /** An unsaved Career update made from this proposal exists. */
  staged: boolean;
};

export type CareerProposals = ReturnType<typeof useCareerProposals>;

type Drafts = Pick<CareerState, "draft" | "orderDraft" | "recovery">;

/** List the records that have unsaved edits or stored recovery.
 * @param controller Owner of the open drafts.
 * @param drafts Open drafts and recovery.
 * @returns Editing scopes; the records of a Career update are listed one by one.
 * @example busyScopes(controller, controller.getSnapshot())
 */
function busyScopes(
  controller: CareerController,
  { draft, recovery }: Drafts,
): string[] {
  const open = draft && controller.isDirty() ? [draft] : [];
  return [...open, ...recovery].flatMap(({ scope, values }) => {
    if (scope.startsWith("career-update/"))
      return (careerUpdateParts(values) ?? []).map((part) =>
        savedPartScope(part.scope),
      );
    // This form also edits the language that receives the certificate.
    const owner = (values as { languageEntryId?: unknown } | null)
      ?.languageEntryId;
    return scope.startsWith("language-evidence/") && typeof owner === "string"
      ? [scope, `entry/${owner}`]
      : [scope];
  });
}

/** Find the unsaved Career update made from a proposal.
 * @param work Stored progress.
 * @param drafts Open drafts and recovery.
 * @returns The draft, or undefined after it was saved or discarded.
 * @example stagedDraft(work, controller.getSnapshot())?.scope
 */
function stagedDraft(
  { staged }: CareerProposalWork,
  { draft, recovery }: Drafts,
): CareerDraft | undefined {
  return staged
    ? ([draft, ...recovery].find((item) => item?.draftId === staged.draftId) ??
        undefined)
    : undefined;
}

/** List the changes that are still part of the unsaved update.
 * @param work Stored progress.
 * @param drafts Open drafts and recovery.
 * @returns Change IDs whose record is in the draft.
 * @example changesInUpdate(work, controller.getSnapshot())
 */
function changesInUpdate(work: CareerProposalWork, drafts: Drafts): string[] {
  const draft = stagedDraft(work, drafts);
  const scopes = new Set(
    (draft && careerUpdateParts(draft.values))?.map(({ scope }) =>
      savedPartScope(scope),
    ),
  );
  return Object.entries(work.staged?.changes ?? {}).flatMap(([scope, ids]) =>
    scopes.has(savedPartScope(scope)) ? ids : [],
  );
}

/** Review Career details proposals and turn selected suggestions into one unsaved update.
 * @param controller Owner of the workspace, drafts, and stored progress.
 * @param state Current controller snapshot.
 * @returns Stored proposals, their suggestions, and the actions of the review.
 * @example const proposals = useCareerProposals(controller, state)
 */
export function useCareerProposals(
  controller: CareerController,
  state: CareerState,
) {
  const progress = useMemo(
    () => new ProposalProgress(controller),
    [controller],
  );
  useEffect(() => progress.start(), [progress]);
  const { items, loaded, stored } = useSyncExternalStore(
    progress.subscribe,
    progress.getSnapshot,
    progress.getSnapshot,
  );
  const [preparing, setPreparing] = useState(false);
  const { head } = state;
  const document = head?.document;
  const workspaceId = head?.workspaceId;
  // Typing in a draft must not compare every suggestion again.
  const drafts = JSON.stringify({
    busy: busyScopes(controller, state),
    staged: items.map(({ work }) => ({
      open: Boolean(stagedDraft(work, state)),
      ids: changesInUpdate(work, state),
    })),
  });
  const reviews = useMemo((): CareerProposalReview[] => {
    if (!document || !workspaceId) return [];
    const { busy, staged } = JSON.parse(drafts) as {
      busy: string[];
      staged: { open: boolean; ids: string[] }[];
    };
    return items.map((item, index) => {
      const { work, proposal, ids } = item;
      const rows = reviewCareerProposal(proposal, {
        ...work,
        workspaceId,
        document,
        ids,
        busy: new Set(busy),
        inUpdate: staged[index].ids,
      });
      return {
        ...item,
        rows,
        counts: countCareerReview(rows),
        staged: staged[index].open,
      };
    });
  }, [items, document, workspaceId, drafts]);

  /** Read one proposal's latest suggestions outside rendering. */
  const latest = (id: string) => {
    const current = controller.getSnapshot();
    const item = progress
      .getSnapshot()
      .items.find(({ work }) => work.id === id);
    if (!item || !current.head) return null;
    const { work, proposal, ids } = item;
    return {
      ...item,
      head: current.head,
      rows: reviewCareerProposal(proposal, {
        ...work,
        workspaceId: current.head.workspaceId,
        document: current.head.document,
        ids,
        busy: new Set(busyScopes(controller, current)),
        inUpdate: changesInUpdate(work, current),
      }),
    };
  };
  const rowsOf = (id: string) =>
    reviews.find(({ work }) => work.id === id)?.rows ?? [];

  return {
    reviews,
    loaded,
    stored,
    preparing,
    /** Undecided suggestions in every proposal. */
    remaining: reviews.reduce((sum, { counts }) => sum + counts.remaining, 0),
    progress,
    /** Select suggestions together with the new records they need. */
    select(id: string, changeIds: readonly string[]) {
      progress.update(id, (work) => {
        const added = withNeeded(rowsOf(id), new Set(changeIds));
        return {
          selected: [...new Set([...work.selected, ...added])],
          skipped: work.skipped.filter((item) => !added.has(item)),
        };
      });
    },
    /** Clear suggestions together with those that need them. */
    deselect(id: string, changeIds: readonly string[]) {
      const removed = new Set(
        changeIds.flatMap((item) => [item, ...dependents(rowsOf(id), item)]),
      );
      progress.update(id, (work) => ({
        selected: work.selected.filter((item) => !removed.has(item)),
      }));
    },
    /** Skip one suggestion together with those that need it. */
    skip(id: string, changeId: string) {
      const skipped = [changeId, ...dependents(rowsOf(id), changeId)];
      progress.update(id, (work) => ({
        skipped: [...new Set([...work.skipped, ...skipped])],
        selected: work.selected.filter((item) => !skipped.includes(item)),
      }));
    },
    /** Take back a skip, including what it skipped and what it needs. */
    restore(id: string, changeId: string) {
      const rows = rowsOf(id);
      const restored = withNeeded(rows, new Set([changeId]));
      for (const item of dependents(rows, changeId)) restored.add(item);
      progress.update(id, (work) => ({
        skipped: work.skipped.filter((item) => !restored.has(item)),
      }));
    },
    /** Replace the suggested text, or return to it when no text is given. */
    edit(id: string, changeId: string, text?: RichText) {
      progress.update(id, ({ edits }) => {
        const next = { ...edits };
        if (text === undefined) delete next[changeId];
        else next[changeId] = text;
        return { edits: next };
      });
    },
    /** Agree to add a similar record, or to replace the exact saved value on screen. */
    accept(id: string, row: CareerReviewRow) {
      progress.update(id, ({ accepted, selected }) => ({
        accepted: {
          ...accepted,
          [row.id]: row.status === "duplicate" ? true : savedKey(row.saved!),
        },
        selected: [
          ...new Set([
            ...selected,
            ...withNeeded(rowsOf(id), new Set([row.id])),
          ]),
        ],
      }));
    },
    /** Open the selected suggestions as one unsaved Career update.
     * The caller has already resolved other open drafts. */
    async prepare(id: string): Promise<{ scope: string } | { error: string }> {
      const expected = rowsOf(id)
        .filter(({ selected }) => selected)
        .map((row) => row.id);
      setPreparing(true);
      try {
        await controller.refresh();
        const current = latest(id);
        if (!current) return { error: "These suggestions are not available." };
        const { rows, head, ids, proposal } = current;
        const selected = new Set(
          rows.filter((row) => row.selected).map((row) => row.id),
        );
        if (expected.some((item) => !selected.has(item)))
          return {
            error:
              "Some selected suggestions changed. Check the ones that need attention, then try again.",
          };
        const plan = planCareerUpdate(
          rows,
          selected,
          head.document,
          ids,
          proposal,
        );
        if (typeof plan === "string") return { error: plan };
        if (!fitsOneSave(head.document, plan.parts))
          return {
            error:
              "These suggestions are too large for one Save. Select fewer, save them, then continue with the rest.",
          };
        const scope = controller.openCareerUpdate(plan.parts);
        const { draft, error } = controller.getSnapshot();
        if (!scope || draft?.scope !== scope)
          return {
            error: error || "Save or cancel the open form, then try again.",
          };
        progress.update(id, () => ({
          staged: { draftId: draft.draftId, changes: plan.changes },
        }));
        return { scope };
      } finally {
        setPreparing(false);
      }
    },
    /** Leave one record out of the open update; its suggestions return to the review.
     * Returns what to do next, or why the record must stay. */
    removeFromUpdate(scope: string): "changed" | "empty" | { error: string } {
      const { head, draft } = controller.getSnapshot();
      const parts = draft && careerUpdateParts(draft.values);
      if (!head || !parts) return { error: "The update is not open." };
      const next = withoutUpdatePart(head.document, parts, scope);
      if (typeof next === "string") return { error: next };
      if (!next.length) return "empty";
      controller.change(next);
      const kept = new Set(next.map((part) => savedPartScope(part.scope)));
      for (const { work } of progress.getSnapshot().items)
        if (work.staged?.draftId === draft.draftId) {
          const { draftId, changes } = work.staged;
          progress.update(work.id, () => ({
            staged: {
              draftId,
              changes: Object.fromEntries(
                Object.entries(changes).filter(([item]) =>
                  kept.has(savedPartScope(item)),
                ),
              ),
            },
          }));
        }
      return "changed";
    },
    /** Find the draft scope of the unsaved update made from a proposal. */
    updateScope(id: string): string | undefined {
      const work = items.find((item) => item.work.id === id)?.work;
      return work && stagedDraft(work, state)?.scope;
    },
  };
}

"use client";

import { useEffect, useEffectEvent, useRef } from "react";

import type { AgentReviews } from "@/hooks/agent-reviews/use-agent-reviews";
import type {
  CareerProposalReview,
  CareerProposals,
} from "@/hooks/review/use-career-proposal";
import { errorMessage } from "@/lib/error-message";
import type { CareerHead } from "@/stores/career/persistence";
import type { CareerProposalWork } from "@/stores/career/proposal-progress";
import type { CareerProposalSummary } from "@/types-and-constants/agent-review";

/** Whether the user has made no choice yet, so a corrected version can take its place. */
const untouched = ({
  selected,
  skipped,
  edits,
  saved,
  staged,
}: CareerProposalWork) =>
  !selected.length &&
  !skipped.length &&
  !saved.length &&
  !staged &&
  !Object.keys(edits).length;

/** Bring Career details suggestions from connected apps into the local review.
 * They only become reviewable; nothing is selected or saved.
 * @param options Connector store, stored proposals, open workspace, and feedback.
 * @param options.agents Mounted connector, or null for guests.
 * @param options.proposals Stored proposals of this workspace.
 * @param options.head Saved workspace.
 * @param options.reviewing The review is on screen, so its content must not change by itself.
 * @param options.onArrival Called for suggestions that arrive while the workspace is open.
 * @param options.onError Called with a message when an action fails.
 * @returns Newer versions waiting for the user, and actions to load and remove suggestions.
 * @example const received = useReceivedCareer({ agents, proposals, head, reviewing, onArrival, onError })
 */
export function useReceivedCareer({
  agents,
  proposals,
  head,
  reviewing,
  onArrival,
  onError,
}: {
  agents: AgentReviews | null;
  proposals: CareerProposals;
  head: CareerHead | null | undefined;
  reviewing: boolean;
  onArrival: (summary: CareerProposalSummary, id: string) => void;
  onError: (message: string) => void;
}) {
  const store = agents?.store;
  const { progress, reviews, loaded } = proposals;
  const listed = agents?.state.connections?.careerProposals;
  const mine = (listed ?? []).filter(
    ({ workspaceId, generation }) =>
      workspaceId === head?.workspaceId && generation === head.generation,
  );
  const local = ({ id }: CareerProposalSummary) =>
    reviews.find(({ work }) => work.received?.id === id);
  /** Versions being loaded, and those listed when the workspace opened. */
  const loading = useRef(new Set<string>());
  const known = useRef<Set<string> | null>(null);
  const version = ({ id, number }: CareerProposalSummary) => `${id}/${number}`;

  /** Load one version into the review and return its local ID. */
  const load = async (
    summary: CareerProposalSummary,
  ): Promise<string | null> => {
    if (!store) return null;
    const stored = await store.careerSuggestions(summary.id);
    return progress.add(stored.proposal, {
      id: summary.id,
      number: stored.summary.number,
      appName: stored.summary.appName,
    });
  };

  const receive = useEffectEvent(() => {
    if (!listed || !loaded) return;
    const past = known.current;
    known.current = new Set([...(past ?? []), ...listed.map(version)]);
    for (const summary of mine) {
      const existing = local(summary);
      const key = version(summary);
      if (
        summary.handled ||
        loading.current.has(key) ||
        (existing &&
          (existing.work.received!.number >= summary.number ||
            reviewing ||
            !untouched(existing.work)))
      )
        continue;
      loading.current.add(key);
      load(summary)
        .then((id) => {
          if (id && past && !past.has(key)) onArrival(summary, id);
        })
        // The next check tries again.
        .catch(() => {})
        .finally(() => loading.current.delete(key));
    }
  });
  const identity = `${head?.workspaceId}/${head?.generation}`;
  useEffect(() => receive(), [listed, loaded, identity, reviewing]);

  useEffect(
    () =>
      progress.onCompleted(({ received }) => {
        if (received)
          void store
            ?.markCareerHandled(received.id, received.number)
            .catch(() => {});
      }),
    [progress, store],
  );

  return {
    /** Corrected version of a proposal whose review the user already started. */
    newer(review: CareerProposalReview): CareerProposalSummary | undefined {
      const { received } = review.work;
      return received
        ? mine.find(
            ({ id, number }) => id === received.id && number > received.number,
          )
        : undefined;
    },
    /** Load suggestions on request; returns their local ID, or null after a failure. */
    async open(summary: CareerProposalSummary): Promise<string | null> {
      const existing = local(summary);
      if (existing && existing.work.received!.number >= summary.number)
        return existing.work.id;
      try {
        if (!mine.some(({ id }) => id === summary.id))
          throw new Error("These suggestions belong to another workspace.");
        return await load(summary);
      } catch (error) {
        onError(errorMessage(error));
        return null;
      }
    },
    /** Delete suggestions from this browser and, when received, from the account. */
    async remove({ work }: CareerProposalReview): Promise<void> {
      const { received } = work;
      if (received && listed?.some(({ id }) => id === received.id) && store)
        try {
          await store.removeCareerProposal(received);
        } catch (error) {
          onError(errorMessage(error));
          void store.load({ supersede: true }).catch(() => {});
          return;
        }
      progress.remove(work.id);
    },
  };
}

export type ReceivedCareer = ReturnType<typeof useReceivedCareer>;

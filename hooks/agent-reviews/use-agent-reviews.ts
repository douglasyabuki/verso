"use client";

import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import type { AccountSession } from "@/stores/account/session";
import {
  type AgentReviewState,
  AgentReviewStore,
  awaitsAnswer,
  awaitsCareerAnswer,
} from "@/stores/agent-reviews/agent-review-store";
import type { AgentReviewSummary } from "@/types-and-constants/agent-review";

/** Mounted connector store with its current state. */
export type AgentReviews = { store: AgentReviewStore; state: AgentReviewState };

/** How often Verso looks for suggestions. */
export const AGENT_REVIEW_SYNC = {
  /** While an answer or a correction is likely and the tab is visible. */
  waitingMs: 30_000,
  /** Checks pause after this long without input; returning to the tab checks again. */
  idleMs: 900_000,
  /** Shortest gap between checks on focus while a review waits, and otherwise. */
  focusWaitingMs: 5_000,
  focusMs: 60_000,
} as const;

/** Decide whether to look for suggestions now.
 * @param check What prompted the check and what is known about the tab.
 * @returns {boolean} False while hidden, too soon, or when the timer has nothing to wait for.
 * @example shouldCheck({ reason: "timer", visible: true, waiting: true, sinceCheck: 30_000, sinceInput: 0 })
 */
export function shouldCheck({
  reason,
  visible,
  waiting,
  sinceCheck,
  sinceInput,
}: {
  reason: "timer" | "focus";
  visible: boolean;
  waiting: boolean;
  sinceCheck: number;
  sinceInput: number;
}): boolean {
  if (!visible) return false;
  if (reason === "focus")
    return (
      sinceCheck >=
      (waiting ? AGENT_REVIEW_SYNC.focusWaitingMs : AGENT_REVIEW_SYNC.focusMs)
    );
  return waiting && sinceInput < AGENT_REVIEW_SYNC.idleMs;
}

const empty: AgentReviewState = { connections: null, busy: null, error: null };
const noop = () => () => {};

/** Own one connector store for an authenticated owner and watch for suggestions.
 * The workspace remounts per owner, so the store never crosses accounts.
 * @param options Mounted session, session-invalid callback, and a callback for suggestions that arrive while the workspace is open.
 * @returns {AgentReviews | null} Store and state for an authenticated owner; null for guests and unavailable accounts.
 * @example const agents = useAgentReviews({ session, onSessionInvalid, onArrival })
 */
export function useAgentReviews({
  session,
  onSessionInvalid,
  onArrival,
}: {
  session?: AccountSession;
  onSessionInvalid?: () => void;
  onArrival?: (review: AgentReviewSummary) => void;
}): AgentReviews | null {
  const [store] = useState(() =>
    session?.kind === "authenticated"
      ? new AgentReviewStore(
          { sessionId: session.sessionId },
          { onSessionInvalid },
        )
      : null,
  );
  const state = useSyncExternalStore(
    store?.subscribe ?? noop,
    store?.getSnapshot ?? (() => empty),
    store?.getSnapshot ?? (() => empty),
  );
  const known = useRef<Map<string, number> | null>(null);
  const announce = useEffectEvent((review: AgentReviewSummary) =>
    onArrival?.(review),
  );
  const { connections } = state;
  useEffect(() => {
    if (!connections) {
      known.current = null;
      return;
    }
    const before = known.current;
    known.current = new Map(
      connections.reviews.map(({ id, proposal }) => [
        id,
        proposal?.number ?? 0,
      ]),
    );
    // The first list describes the past; later ones can bring news.
    if (!before) return;
    for (const review of connections.reviews)
      if (
        before.has(review.id) &&
        (review.proposal?.number ?? 0) > before.get(review.id)!
      )
        announce(review);
  }, [connections]);
  useEffect(() => {
    if (!store) return;
    store.start();
    let checked = Date.now();
    let input = Date.now();
    store.load().catch(() => {});
    const check = (reason: "timer" | "focus") => {
      const now = Date.now();
      const current = store.getSnapshot().connections;
      if (
        !shouldCheck({
          reason,
          visible: document.visibilityState === "visible",
          waiting: Boolean(
            current?.reviews.some((review) => awaitsAnswer(review, now)) ||
            (current && awaitsCareerAnswer(current, now)),
          ),
          sinceCheck: now - checked,
          sinceInput: now - input,
        })
      )
        return;
      checked = now;
      store.load().catch(() => {});
    };
    const active = () => {
      input = Date.now();
    };
    const focus = () => {
      active();
      check("focus");
    };
    const visible = () => {
      if (document.visibilityState === "visible") focus();
    };
    const timer = setInterval(
      () => check("timer"),
      AGENT_REVIEW_SYNC.waitingMs,
    );
    window.addEventListener("focus", focus);
    window.addEventListener("pointerdown", active);
    window.addEventListener("keydown", active);
    document.addEventListener("visibilitychange", visible);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", focus);
      window.removeEventListener("pointerdown", active);
      window.removeEventListener("keydown", active);
      document.removeEventListener("visibilitychange", visible);
      store.dispose();
    };
  }, [store]);
  return store && { store, state };
}

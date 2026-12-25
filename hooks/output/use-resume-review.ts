"use client";

import { useLayoutEffect, useRef, useState } from "react";

import {
  availableReviewEntries,
  exportResumeReview,
  prepareResumeReview,
  reviewRecords,
  reviewRecordsExist,
  reviewReferences,
} from "@/lib/career/resume-review";
import { reviewInstructions } from "@/lib/career/review-instructions";
import { downloadFile } from "@/lib/output/files";
import type { CareerController, CareerState } from "@/stores/career/controller";
import type { CareerHead } from "@/stores/career/persistence";
import {
  type LivePreview,
  ReviewPdfBlocked,
  type SavedPreview,
} from "@/stores/output/live-preview";
import type { ResumeOutputIssue } from "@/types-and-constants/career";
import type { ReviewAdditionalEntry } from "@/types-and-constants/resume-review";

type Pdf =
  | { kind: "preparing" }
  | { kind: "ready"; output: SavedPreview }
  | { kind: "blocked"; issues: ResumeOutputIssue[] }
  | { kind: "failed" };

type Pinned = {
  id: string;
  /** Reissued whenever the shared records or profile choice change. */
  contextId: string;
  head: CareerHead;
  base: NonNullable<ReturnType<typeof prepareResumeReview>>;
  choices: ReviewAdditionalEntry[];
  selected: Set<string>;
  references: ReturnType<typeof reviewReferences>;
  includeProfile: boolean;
  abort: AbortController;
  pdf: Pdf;
  json: ReturnType<typeof exportResumeReview>;
  instructions: string;
};

type ReviewSession = {
  owner: CareerController;
  resumeId: string;
  observed: CareerHead | null;
  offline: boolean;
  waiting: boolean;
  pinned: Pinned | null;
  dispose: () => void;
};

type InvalidReason = "records-deleted" | "resume-deleted" | "workspace-changed";

type ReviewView =
  | { kind: "closed" }
  | { kind: "waiting" }
  | { kind: "invalid"; reason: InvalidReason }
  | {
      kind: "review";
      revision: number;
      latestRevision: number;
      waiting: boolean;
      offline: boolean;
      choices: ReviewAdditionalEntry[];
      selected: ReadonlySet<string>;
      json: Pinned["json"];
      instructions: string;
      pdf: "preparing" | "ready" | "failed" | "blocked";
      issues: ResumeOutputIssue[];
    };

/** Verify the pinned workspace lifetime and the selected career record identities.
 * @param pinned Reviewed snapshot and its currently referenced records.
 * @param head Latest observed committed head.
 * @param resumeId Reviewed resume identity.
 * @returns {InvalidReason | null} Cause of invalidation, or null when the review can continue.
 * @example invalidReason(pinned, controller.getSnapshot().head, resumeId)
 */
function invalidReason(
  pinned: Pinned,
  head: CareerHead | null,
  resumeId: string,
): InvalidReason | null {
  if (
    !head ||
    head.workspaceId !== pinned.head.workspaceId ||
    head.collectionId !== pinned.head.collectionId ||
    head.generation !== pinned.head.generation
  )
    return "workspace-changed";
  if (!head.document.resumes.some(({ id }) => id === resumeId))
    return "resume-deleted";
  if (
    head !== pinned.head &&
    !reviewRecordsExist(reviewRecords(head.document), pinned.references)
  )
    return "records-deleted";
  return null;
}

/** Check whether an account's latest acknowledged head could be unsynced.
 * @param state Active controller state.
 * @param account Whether this is an account workspace.
 * @returns {boolean} True while offline or showing the acknowledged cache.
 * @example offlineAccount(controller.getSnapshot(), true)
 */
function offlineAccount(state: CareerState, account: boolean) {
  const status = state.saveStatus;
  return (
    account &&
    (!navigator.onLine ||
      status.kind === "offline-cached" ||
      ("reason" in status && status.reason === "offline"))
  );
}

/** Own one ephemeral review without changing the active editor or its draft.
 * @param controller Active career owner and authoritative observed head.
 * @param preview Shared PDF coordinator.
 * @param account Whether this workspace can have remote changes.
 * @returns Review view and operations for opening, updating, downloading and closing it.
 * @example const review = useResumeReview(controller, coordinator, signedIn)
 */
export function useResumeReview(
  controller: CareerController,
  preview: LivePreview,
  account: boolean,
) {
  const [state, setState] = useState<{
    owner: CareerController;
    view: ReviewView;
  }>(() => ({ owner: controller, view: { kind: "closed" } }));
  const view: ReviewView =
    state.owner === controller ? state.view : { kind: "closed" };
  const setView = (view: ReviewView) => setState({ owner: controller, view });
  const current = useRef<ReviewSession | null>(null);
  useLayoutEffect(
    () => () => {
      current.current?.dispose();
      current.current = null;
    },
    [controller],
  );

  /** Publish dialog data without exposing internal identity checks or PDF resources.
   * @param session Current review.
   * @returns {void} Updates the rendered snapshot.
   * @example show(session)
   */
  function show(session: ReviewSession) {
    if (current.current !== session) return;
    const pin = session.pinned;
    if (!pin) return setView({ kind: "waiting" });
    setView({
      kind: "review",
      revision: pin.head.revision,
      latestRevision: session.observed?.revision ?? pin.head.revision,
      waiting: session.waiting,
      offline: session.offline,
      choices: pin.choices,
      selected: pin.selected,
      json: pin.json,
      instructions: pin.instructions,
      pdf: pin.pdf.kind,
      issues: pin.pdf.kind === "blocked" ? pin.pdf.issues : [],
    });
  }

  /** Clear the entire session before publishing the invalidation notice.
   * @param reason Why the pinned review cannot be used.
   * @returns {void} Removes downloads and releases the captured head.
   * @example invalidate("records-deleted")
   */
  function invalidate(reason: InvalidReason) {
    current.current?.dispose();
    current.current = null;
    setView({ kind: "invalid", reason });
  }

  /** Rebuild only the JSON and instructions as sharing options or PDF status change.
   * @param pin Pinned review projection and options.
   * @returns {void} Updates the matching JSON artifact and instructions.
   * @example updateExport(pin)
   */
  function updateExport(pin: Pinned) {
    const base =
      pin.pdf.kind === "blocked"
        ? { ...pin.base, issues: pin.pdf.issues }
        : pin.base;
    pin.json = exportResumeReview(
      base,
      pin.head.revision,
      pin.id,
      pin.selected,
      pin.includeProfile,
      pin.pdf.kind === "ready",
      pin.contextId,
    );
    pin.instructions = reviewInstructions(pin.json.resume, pin.json.review);
  }

  /** Start compilation against the pinned head and reject obsolete completions.
   * @param session Review that owns the request.
   * @param pin Head that should be compiled.
   * @returns {void} Starts preparing the PDF independently of the preview target.
   * @example preparePdf(session, session.pinned)
   */
  function preparePdf(session: ReviewSession, pin: Pinned) {
    pin.pdf = { kind: "preparing" };
    show(session);
    void preview
      .requestReviewPdf(
        session.owner,
        pin.head,
        session.resumeId,
        pin.abort.signal,
      )
      .then(
        (output): Pdf => ({ kind: "ready", output }),
        (error: unknown): Pdf =>
          error instanceof ReviewPdfBlocked
            ? { kind: "blocked", issues: error.issues }
            : { kind: "failed" },
      )
      .then((pdf) => {
        if (
          current.current !== session ||
          session.pinned !== pin ||
          pin.abort.signal.aborted
        )
          return;
        const invalid = invalidReason(
          pin,
          session.owner.getSnapshot().head,
          session.resumeId,
        );
        if (invalid) return invalidate(invalid);
        pin.pdf = pdf;
        updateExport(pin);
        show(session);
      });
  }

  /** Capture a head only after an ongoing Save settles.
   * @param session Review opened by the user.
   * @param head Latest committed head after Save.
   * @returns {void} Adopts the head, retaining still eligible selection on explicit refresh.
   * @example capture(session, head)
   */
  function capture(session: ReviewSession, head: CareerHead) {
    const base = prepareResumeReview(
      head.document,
      session.resumeId,
      head.revision,
    );
    if (!base) return invalidate("resume-deleted");
    const previous = session.pinned;
    previous?.abort.abort();
    const id = crypto.randomUUID().slice(0, 8);
    const contextId = crypto.randomUUID();
    const selected = new Set(
      base.choices.flatMap(({ entryId }) =>
        previous?.selected.has(entryId) ? [entryId] : [],
      ),
    );
    const includeProfile = previous?.includeProfile ?? false;
    const json = exportResumeReview(
      base,
      head.revision,
      id,
      selected,
      includeProfile,
      false,
      contextId,
    );
    const pin: Pinned = {
      id,
      contextId,
      head,
      base,
      choices: base.choices,
      selected,
      includeProfile,
      references: reviewReferences(base, selected),
      abort: new AbortController(),
      pdf: { kind: "preparing" },
      json,
      instructions: reviewInstructions(json.resume, json.review),
    };
    session.pinned = pin;
    session.waiting = false;
    preparePdf(session, pin);
  }

  /** Observe committed head changes synchronously so an observed deletion stays invalid after Undo.
   * @param session Open review.
   * @returns {void} Updates freshness and available choices or invalidates the review.
   * @example controller.subscribe(() => observe(session))
   */
  function observe(session: ReviewSession) {
    if (current.current !== session) return;
    const state = session.owner.getSnapshot();
    const { head, saving } = state;
    const headChanged = session.observed !== head;
    const offline = offlineAccount(state, account);
    const offlineChanged = offline !== session.offline;
    session.observed = head;
    session.offline = offline;
    if (session.pinned && headChanged) {
      const invalid = invalidReason(session.pinned, head, session.resumeId);
      if (invalid) return invalidate(invalid);
      if (head)
        session.pinned.choices = availableReviewEntries(
          session.pinned.base,
          reviewRecords(head.document),
        );
    }
    if (session.waiting && !saving) {
      if (head) capture(session, head);
      else invalidate("workspace-changed");
    } else if (headChanged || offlineChanged) show(session);
  }

  /** Recheck the current owner before handling an action that reads pinned content.
   * @returns {Pinned | null} An immediately valid review, or null after invalidation.
   * @example const pin = checkedPin()
   */
  function checkedPin() {
    const session = current.current;
    const pin = session?.pinned;
    if (!pin || session.owner !== controller) return null;
    const invalid = invalidReason(
      pin,
      controller.getSnapshot().head,
      session.resumeId,
    );
    if (!invalid) return pin;
    invalidate(invalid);
    return null;
  }

  return {
    view,
    open(resumeId: string) {
      current.current?.dispose();
      const sync = () => observe(session);
      const disconnect = controller.subscribe(sync);
      const session: ReviewSession = {
        owner: controller,
        resumeId,
        observed: null,
        offline: false,
        waiting: true,
        pinned: null,
        dispose: () => {
          disconnect();
          window.removeEventListener("online", sync);
          window.removeEventListener("offline", sync);
          session.pinned?.abort.abort();
          session.pinned = null;
          session.observed = null;
        },
      };
      current.current = session;
      window.addEventListener("online", sync);
      window.addEventListener("offline", sync);
      show(session);
      sync();
    },
    close() {
      current.current?.dispose();
      current.current = null;
      setView({ kind: "closed" });
    },
    refresh() {
      const pin = checkedPin();
      const session = current.current;
      if (!pin || !session) return;
      if (pin.pdf.kind === "preparing") pin.abort.abort();
      session.waiting = true;
      observe(session);
      show(session);
    },
    select(ids: readonly string[], include: boolean) {
      const pin = checkedPin();
      const session = current.current;
      if (!pin || !session || !session.observed) return;
      const eligible = new Set(
        availableReviewEntries(
          pin.base,
          reviewRecords(session.observed.document),
        ).map(({ entryId }) => entryId),
      );
      const selected = new Set(pin.selected);
      for (const id of ids) {
        if (include && eligible.has(id)) selected.add(id);
        if (!include) selected.delete(id);
      }
      if (
        selected.size !== pin.selected.size ||
        [...selected].some((id) => !pin.selected.has(id))
      )
        pin.contextId = crypto.randomUUID();
      pin.selected = selected;
      pin.references = reviewReferences(pin.base, selected);
      updateExport(pin);
      show(session);
    },
    includeProfile(include: boolean) {
      const pin = checkedPin();
      const session = current.current;
      if (!pin || !session) return;
      if (pin.includeProfile !== include) pin.contextId = crypto.randomUUID();
      pin.includeProfile = include;
      updateExport(pin);
      show(session);
    },
    retry() {
      const pin = checkedPin();
      const session = current.current;
      if (pin?.pdf.kind === "failed" && session && !session.waiting)
        preparePdf(session, pin);
    },
    download(part: "pdf" | "json") {
      const pin = checkedPin();
      if (!pin || current.current?.waiting || pin.pdf.kind === "preparing")
        return;
      const stem = `verso-review-r${pin.head.revision}-${pin.id}`;
      if (part === "json")
        downloadFile(
          JSON.stringify(pin.json, null, 2),
          `${stem}.json`,
          "application/json",
          pin.abort.signal,
        );
      else if (pin.pdf.kind === "ready")
        downloadFile(
          pin.pdf.output.bytes,
          `${stem}.pdf`,
          "application/pdf",
          pin.abort.signal,
        );
    },
    instructions() {
      const pin = checkedPin();
      return pin && !current.current?.waiting && pin.pdf.kind !== "preparing"
        ? pin.instructions
        : null;
    },
  };
}

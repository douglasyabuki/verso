"use client";

import { useLayoutEffect, useRef, useState } from "react";

import {
  type OriginalReview,
  originalReviewMismatch,
  parseOriginalReview,
} from "@/lib/career/content-review";
import {
  availableReviewEntries,
  exportResumeReview,
  prepareResumeReview,
  reviewRecords,
  reviewRecordsExist,
  reviewReferences,
} from "@/lib/career/resume-review";
import { reviewInstructions } from "@/lib/career/review-instructions";
import type { ReviewProposal } from "@/lib/career/review-proposal";
import { wordingText } from "@/lib/career/wording";
import { errorMessage } from "@/lib/error-message";
import { downloadFile } from "@/lib/output/files";
import type { CareerController, CareerState } from "@/stores/career/controller";
import type { CareerHead } from "@/stores/career/persistence";
import {
  type LivePreview,
  ReviewPdfBlocked,
  type SavedPreview,
} from "@/stores/output/live-preview";
import { ReleaseError, type ReleaseStore } from "@/stores/releases/release-store";
import type { ResumeOutputIssue } from "@/types-and-constants/career";
import {
  RELEASE_ROUTES,
  type ReviewLinkSummary,
} from "@/types-and-constants/releases";
import type { ReviewAdditionalEntry } from "@/types-and-constants/resume-review";

type Pdf =
  | { kind: "preparing" }
  | { kind: "ready"; output: SavedPreview }
  | { kind: "blocked"; issues: ResumeOutputIssue[] }
  | { kind: "failed" };

/** Progress of sharing the displayed files through a review link. */
export type ReviewLinkStep = {
  /** `confirm` waits for the customer; nothing has been sent for this package. */
  kind: "idle" | "checking" | "confirm" | "creating";
  /** Why the last attempt copied nothing. */
  notice?: { title: string; message: string };
  /** The last create request has no answer; retrying resends it. */
  unconfirmed?: boolean;
};

type Pinned = {
  /** Link created for the package named by `key`, and the current step. */
  link: { key: string; id: string } | null;
  step: ReviewLinkStep;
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

/** JSON this tab handed over, kept so its proposal can be checked later. */
type SharedReview = {
  workspaceId: string;
  generation: number;
  original: OriginalReview;
};

/** Handed-over reviews one tab remembers; the oldest is dropped first. */
const SHARED_REVIEWS = 20;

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
      /** Whether the displayed files can be shared through a link right now. */
      linkable: boolean;
      step: ReviewLinkStep;
      /** Name and contact details printed in the PDF. */
      contacts: string[];
    };

const LINK_ENDED = {
  title: "The review link ended",
  message:
    "It expired or was revoked. Confirm to create a new link for these files.",
};

/** Name the exact files a link would share. Choices and PDF outcomes change it.
 * @param pin Pinned review.
 * @returns {string} Key that differs whenever the JSON or PDF would.
 * @example packageKey(pin)
 */
function packageKey(pin: Pinned) {
  return `${pin.contextId}/${pin.pdf.kind}`;
}

/** List the profile text the saved PDF prints.
 * @param pin Pinned review.
 * @returns {string[]} Full name, contact values and link labels in printed order.
 * @example printedContacts(pin)
 */
function printedContacts({ base }: Pinned): string[] {
  return [...(base.profile?.fields ?? []), ...(base.profile?.links ?? [])]
    .map((item) =>
      "fact" in item
        ? item.fact
        : wordingText(item.effective ?? item.shared) ||
          ("url" in item ? String(item.url) : ""),
    )
    .filter(Boolean);
}

/** Serialize the JSON that downloads and links share byte for byte.
 * @param pin Pinned review.
 * @returns {string} Formatted review JSON.
 * @example reviewFile(pin)
 */
function reviewFile(pin: Pinned) {
  return JSON.stringify(pin.json, null, 2);
}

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
 * @param releases Owner's link store; null for guests, who cannot create links.
 * @returns Review view and operations for opening, updating, downloading and closing it.
 * @example const review = useResumeReview(controller, coordinator, signedIn)
 */
export function useResumeReview(
  controller: CareerController,
  preview: LivePreview,
  account: boolean,
  releases: ReleaseStore | null = null,
) {
  const [state, setState] = useState<{
    owner: CareerController;
    view: ReviewView;
  }>(() => ({ owner: controller, view: { kind: "closed" } }));
  const view: ReviewView =
    state.owner === controller ? state.view : { kind: "closed" };
  const setView = (view: ReviewView) => setState({ owner: controller, view });
  const current = useRef<ReviewSession | null>(null);
  const shared = useRef<SharedReview[]>([]);
  useLayoutEffect(
    () => () => {
      current.current?.dispose();
      current.current = null;
      shared.current = [];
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
      linkable: linkable(session, pin),
      step: pin.step,
      contacts: printedContacts(pin),
    });
  }

  /** Decide whether the pinned files can be uploaded.
   * @param session Current review.
   * @param pin Its pinned files.
   * @returns {boolean} False for guests, while offline, saving, or preparing the PDF.
   * @example linkable(session, pin)
   */
  function linkable(session: ReviewSession, pin: Pinned) {
    return Boolean(
      releases &&
      pin.head.collectionId &&
      !session.offline &&
      !session.waiting &&
      pin.pdf.kind !== "preparing",
    );
  }

  /** Write the prompt for one active link.
   * @param pin Files the link serves.
   * @param link Active link.
   * @returns {string} Self-contained prompt with absolute file URLs.
   * @example linkPrompt(pin, link)
   */
  function linkPrompt(pin: Pinned, { token, pdfBytes }: ReviewLinkSummary) {
    const url = (path: string) =>
      new URL(path, window.location.origin).toString();
    return reviewInstructions(pin.json.resume, pin.json.review, {
      page: url(RELEASE_ROUTES.review(token)),
      json: url(RELEASE_ROUTES.reviewJson(token)),
      ...(pdfBytes !== null && { pdf: url(RELEASE_ROUTES.reviewPdf(token)) }),
    });
  }

  /** Run one link request for the displayed files and discard it if they change.
   * @param kind Step shown while waiting.
   * @param work Request that returns the active link, or null when it ended.
   * @param failure Step to show when the request fails.
   * @returns The prompt and its link, or null when nothing may be copied.
   * @example await linkStep("checking", work, failure)
   */
  async function linkStep(
    kind: "checking" | "creating",
    work: (
      pin: Pinned,
      store: ReleaseStore,
      session: ReviewSession,
    ) => Promise<ReviewLinkSummary | null>,
    failure: (error: unknown) => ReviewLinkStep,
  ) {
    const pin = checkedPin();
    const session = current.current;
    if (!pin || !session || !releases || !linkable(session, pin)) return null;
    if (pin.step.kind === "checking" || pin.step.kind === "creating")
      return null;
    const key = packageKey(pin);
    const step: ReviewLinkStep = { kind };
    pin.step = step;
    show(session);
    let found: ReviewLinkSummary | null = null;
    let next: ReviewLinkStep;
    try {
      found = await work(pin, releases, session);
      next = found ? { kind: "idle" } : { kind: "confirm", notice: LINK_ENDED };
    } catch (error) {
      next = failure(error);
    }
    // A closed, refreshed or invalidated review must not copy a stale prompt.
    if (current.current !== session || session.pinned !== pin) return null;
    if (pin.step !== step) return null;
    if (packageKey(pin) !== key) {
      pin.step = { kind: "idle" };
      show(session);
      return null;
    }
    if (found) {
      pin.link = { key, id: found.id };
      remember(pin);
    } else if (next.notice === LINK_ENDED) pin.link = null;
    pin.step = next;
    show(session);
    return found && { prompt: linkPrompt(pin, found), link: found };
  }

  /** Keep the handed-over JSON after the dialog closes, replacing the same review.
   * @param pin Files that were downloaded or shared by link.
   * @returns {void} Records the evidence a returned proposal is checked against.
   * @example remember(pin)
   */
  function remember(pin: Pinned) {
    const original = parseOriginalReview(reviewFile(pin));
    if (typeof original === "string") return;
    const { workspaceId, generation } = pin.head;
    shared.current = [
      ...shared.current.filter(
        (item) =>
          item.workspaceId === workspaceId &&
          item.generation === generation &&
          item.original.review.selectionContextId !== pin.contextId,
      ),
      { workspaceId, generation, original },
    ].slice(-SHARED_REVIEWS);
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
    const includeProfile = previous?.includeProfile ?? true;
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
      link: null,
      step: { kind: "idle" },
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
      // Show links created or revoked elsewhere since this tab last looked.
      void releases?.load().catch(() => {});
    },
    /** Copy the current files' link again after the server confirms it is still
     * active, or ask for confirmation when there is none. */
    async copyLink() {
      const pin = checkedPin();
      const session = current.current;
      if (!pin || !session || !linkable(session, pin)) return null;
      const link = pin.link;
      if (link?.key !== packageKey(pin)) {
        if (pin.step.kind === "idle") {
          pin.step = { kind: "confirm" };
          show(session);
        }
        return null;
      }
      return linkStep(
        "checking",
        async (_pin, store) =>
          (await store.load({ supersede: true })).reviewLinks.find(
            ({ id }) => id === link.id,
          ) ?? null,
        (error) => ({
          kind: "idle",
          notice: {
            title: "The review link could not be checked",
            message: `Nothing was copied. ${errorMessage(error)}`,
          },
        }),
      );
    },
    /** Create the confirmed link from the same bytes the downloads save. */
    async createLink() {
      return linkStep(
        "creating",
        async (pin, store, session) => {
          const { head, pdf } = pin;
          const { list, linkId } = await store.createReviewLink(
            packageKey(pin),
            {
              scope: {
                collectionId: head.collectionId!,
                workspaceId: head.workspaceId,
                generation: head.generation,
                revision: head.revision,
                resumeId: session.resumeId,
              },
              review: reviewFile(pin),
              ...(pdf.kind === "ready" && {
                pdf: {
                  bytes: pdf.output.bytes,
                  fingerprint: pdf.output.tag.fingerprint,
                },
              }),
            },
          );
          return list.reviewLinks.find(({ id }) => id === linkId) ?? null;
        },
        (error) =>
          error instanceof ReleaseError && error.code === "offline"
            ? {
                kind: "confirm",
                unconfirmed: true,
                notice: {
                  title: "The review link is unconfirmed",
                  message:
                    "The server did not answer. Retry checks the same request.",
                },
              }
            : {
                kind: "confirm",
                notice: {
                  title: "The review link was not created",
                  message: errorMessage(error),
                },
              },
      );
    },
    cancelLink() {
      const session = current.current;
      const pin = session?.pinned;
      if (!pin || pin.step.kind !== "confirm") return;
      pin.step = { kind: "idle" };
      show(session);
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
      if (part === "json") {
        downloadFile(
          reviewFile(pin),
          `${stem}.json`,
          "application/json",
          pin.abort.signal,
        );
        remember(pin);
      } else if (pin.pdf.kind === "ready")
        downloadFile(
          pin.pdf.output.bytes,
          `${stem}.pdf`,
          "application/pdf",
          pin.abort.signal,
        );
    },
    /** Find the JSON this tab handed over for a proposal in the current workspace. */
    findOriginal(proposal: ReviewProposal) {
      const head = controller.getSnapshot().head;
      return (
        shared.current.find(
          ({ workspaceId, generation, original }) =>
            workspaceId === head?.workspaceId &&
            generation === head.generation &&
            !originalReviewMismatch(proposal, original),
        )?.original ?? null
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

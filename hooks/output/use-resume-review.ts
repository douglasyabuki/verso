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
  reviewsText,
} from "@/lib/career/resume-review";
import { reviewInstructions } from "@/lib/career/review-instructions";
import type { ReviewProposal } from "@/lib/career/review-proposal";
import { styleColors } from "@/lib/career/review-styles";
import { wordingText } from "@/lib/career/wording";
import { errorMessage } from "@/lib/error-message";
import { downloadFile } from "@/lib/output/files";
import { readPageCount } from "@/lib/output/page-count";
import { PageImageError, renderReviewImages } from "@/lib/output/page-images";
import { OwnerRequestError } from "@/stores/account/owner-request";
import type { AgentReviewStore } from "@/stores/agent-reviews/agent-review-store";
import type { CareerController, CareerState } from "@/stores/career/controller";
import type { CareerHead } from "@/stores/career/persistence";
import { previewLayouts, runLayoutTests } from "@/stores/output/layout-trials";
import {
  type LivePreview,
  ReviewPdfBlocked,
  type SavedPreview,
} from "@/stores/output/live-preview";
import type { ReleaseStore } from "@/stores/releases/release-store";
import {
  AGENT_REVIEW_LIMITS,
  type AgentReviewSummary,
} from "@/types-and-constants/agent-review";
import type { ResumeOutputIssue } from "@/types-and-constants/career";
import {
  RELEASE_ROUTES,
  type ReviewLinkSummary,
} from "@/types-and-constants/releases";
import {
  FOCUSED_REVIEW_PREFIX,
  REVIEW_AREAS,
  type ReviewAdditionalEntry,
  type ReviewArea,
  type ReviewLayoutTests,
  type ReviewPageGoal,
} from "@/types-and-constants/resume-review";

type Pdf =
  | { kind: "preparing" }
  | {
      kind: "ready";
      output: SavedPreview;
      /** Null when the pages could not be counted; the review continues. */
      pages: number | null;
    }
  | { kind: "blocked"; issues: ResumeOutputIssue[] }
  | { kind: "failed" };

/** Layout changes rendered for one pinned review. `result` is null when they could not run. */
type LayoutTesting =
  | { kind: "running"; done: number; total: number }
  | { kind: "done"; result: ReviewLayoutTests | null };

/** Progress of sharing the displayed files through a review link. */
export type ReviewLinkStep = {
  /** `confirm` waits for the customer; nothing has been sent for this package. */
  kind: "idle" | "checking" | "confirm" | "creating";
  /** Why the last attempt copied nothing. */
  notice?: { title: string; message: string };
  /** The last create request has no answer; retrying resends it. */
  unconfirmed?: boolean;
};

/** Progress of sending the displayed files to one connected AI app. */
export type ReviewSendStep = {
  /** `confirm` waits for the customer; nothing has been uploaded for this package. */
  kind: "idle" | "confirm" | "sending";
  /** Connection the package goes to. */
  appId: string;
  /** Why the last attempt sent nothing, or that its outcome is unknown. */
  notice?: { title: string; message: string };
  /** The last request has no answer; retrying resends it. */
  unconfirmed?: boolean;
};

/** Why the current choices cannot be handed over. */
export type ReviewSetupIssue =
  /** No area is chosen. */
  | "areas"
  /** Only Layout is chosen, and it needs a PDF that could not be prepared. */
  | "pdf"
  /** The maximum number of pages is not a whole number of 1 or more. */
  | "goal";

/** Choices one ongoing review keeps while its files are prepared again. */
type ReviewPreferences = {
  /** Review flow and workspace lifetime these choices belong to. */
  key: string;
  /** Requested areas; Layout stays remembered while its PDF is unavailable. */
  areas: ReadonlySet<ReviewArea>;
  goal: ReviewPageGoal;
  selected: ReadonlySet<string>;
  includeProfile: boolean;
};

type PinnedSource = {
  /** Link created for the package named by `key`, and the current step. */
  link: { key: string; id: string } | null;
  step: ReviewLinkStep;
  send: ReviewSendStep;
  /** Last review sent from this package, by exact files, goal and app. */
  sent: { key: string; review: AgentReviewSummary } | null;
  id: string;
  head: CareerHead;
  base: NonNullable<ReturnType<typeof prepareResumeReview>>;
  choices: ReviewAdditionalEntry[];
  /** Replaced as a whole; also held by the hook for the next preparation. */
  preferences: ReviewPreferences;
  abort: AbortController;
  pdf: Pdf;
  /** Rendered layout changes; null until Layout is reviewed with a ready PDF. */
  tests: LayoutTesting | null;
};

/** Everything derived from the pinned content, choices and PDF outcome. */
type ReviewFiles = {
  /** Effective areas and shared records that `contextId` stands for. */
  signature: string;
  /** Reissued whenever the effective areas, shared records or profile change. */
  contextId: string;
  references: ReturnType<typeof reviewReferences>;
  json: ReturnType<typeof exportResumeReview>;
  instructions: string;
};

type Pinned = PinnedSource & ReviewFiles;

type ReviewSession = {
  owner: CareerController;
  resumeId: string;
  flowId: number;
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
      includeProfile: boolean;
      /** Chosen areas, including Layout while its PDF is unavailable. */
      requested: ReadonlySet<ReviewArea>;
      goal: ReviewPageGoal;
      /** Pages of the saved PDF once counted. */
      pages: number | null;
      /** Why these choices cannot be handed over, if anything is wrong. */
      setupIssue: ReviewSetupIssue | null;
      json: Pinned["json"];
      instructions: string;
      pdf: "preparing" | "ready" | "failed" | "blocked";
      /** Progress of layout changes still being rendered for these files. */
      testing: { done: number; total: number } | null;
      issues: ResumeOutputIssue[];
      /** Whether the displayed files can be shared through a link right now. */
      linkable: boolean;
      step: ReviewLinkStep;
      /** Whether the displayed files can be sent to a connected app right now. */
      sendable: boolean;
      send: ReviewSendStep;
      /** Review already sent with exactly the displayed files and goal. */
      sent: AgentReviewSummary | null;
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

/** Name the exact review one app would receive. The page goal is part of it.
 * @param pin Pinned review.
 * @param appId Chosen connection.
 * @returns {string} Key that differs whenever the app would read something else.
 * @example sendKey(pin, app.id)
 */
function sendKey(pin: Pinned, appId: string) {
  return JSON.stringify([packageKey(pin), pin.preferences.goal, appId]);
}

/** Drop Layout from the chosen areas when there is no PDF to judge it by.
 * @param pin Choices and PDF outcome.
 * @returns {ReviewArea[]} Areas the files and prompt cover, in fixed order.
 * @example effectiveAreas(pin)
 */
function effectiveAreas({ preferences, pdf }: PinnedSource): ReviewArea[] {
  const visual = pdf.kind !== "blocked" && pdf.kind !== "failed";
  return REVIEW_AREAS.filter(
    (area) => preferences.areas.has(area) && (area !== "Layout" || visual),
  );
}

/** Explain why the chosen areas and page goal cannot be handed over.
 * @param pin Choices and PDF outcome.
 * @returns {ReviewSetupIssue | null} First problem, or null when the choices are complete.
 * @example setupIssue(pin)
 */
function setupIssue(pin: PinnedSource): ReviewSetupIssue | null {
  const { areas, goal } = pin.preferences;
  if (!areas.size) return "areas";
  const effective = effectiveAreas(pin);
  if (!effective.length) return "pdf";
  return effective.includes("Layout") &&
    goal.kind === "max" &&
    !(Number.isSafeInteger(goal.pages) && goal.pages >= 1)
    ? "goal"
    : null;
}

/** Read the progress of layout tests that the current files still wait for.
 * @param pin Choices, PDF outcome and tests.
 * @returns Finished and planned tests, or null when the files need no more results.
 * @example testingLayout(pin)
 */
function testingLayout(pin: PinnedSource) {
  return pin.tests?.kind === "running" && effectiveAreas(pin).includes("Layout")
    ? { done: pin.tests.done, total: pin.tests.total }
    : null;
}

/** Derive the JSON and prompt from the pinned content and current choices.
 * @param pin Pinned review projection, choices and PDF outcome.
 * @param previous Files being replaced; their context ID is kept while they share the same records.
 * @returns {ReviewFiles} Matching JSON, instructions and referenced records.
 * @example deriveFiles(pin, pin)
 */
function deriveFiles(pin: PinnedSource, previous?: ReviewFiles): ReviewFiles {
  const { base, pdf, head, preferences } = pin;
  const areas = effectiveAreas(pin);
  const text = reviewsText(areas);
  const selected = text ? preferences.selected : new Set<string>();
  const profile = text && preferences.includeProfile;
  const signature = JSON.stringify([areas, [...selected].sort(), profile]);
  const contextId =
    previous?.signature === signature
      ? previous.contextId
      : crypto.randomUUID();
  const json = exportResumeReview(
    {
      ...base,
      ...(pdf.kind === "blocked" && { issues: pdf.issues }),
      ...(pin.tests?.kind === "done" &&
        pin.tests.result && { layoutTests: pin.tests.result }),
    },
    head.revision,
    pin.id,
    selected,
    profile,
    pdf.kind === "ready",
    contextId,
    areas,
  );
  return {
    signature,
    contextId,
    references: reviewReferences(base, selected),
    json,
    instructions: reviewInstructions(json.resume, json.review, {
      goal: preferences.goal,
      pages: pageCount(pdf),
    }),
  };
}

/** Read the counted pages of a prepared PDF.
 * @param pdf PDF outcome.
 * @returns {number | null} Page count, or null while unknown.
 * @example pageCount(pin.pdf)
 */
function pageCount(pdf: Pdf) {
  return pdf.kind === "ready" ? pdf.pages : null;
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
 * @param agents Owner's connected AI apps; null for guests.
 * @returns Review view and operations for opening, choosing areas and content, downloading and closing it. Every handoff refuses incomplete choices.
 * @example const review = useResumeReview(controller, coordinator, signedIn)
 */
export function useResumeReview(
  controller: CareerController,
  preview: LivePreview,
  account: boolean,
  releases: ReleaseStore | null = null,
  agents: AgentReviewStore | null = null,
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
  const preferences = useRef<ReviewPreferences | null>(null);
  useLayoutEffect(
    () => () => {
      current.current?.dispose();
      current.current = null;
      shared.current = [];
      preferences.current = null;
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
      selected: pin.preferences.selected,
      includeProfile: pin.preferences.includeProfile,
      requested: pin.preferences.areas,
      goal: pin.preferences.goal,
      pages: pageCount(pin.pdf),
      setupIssue: setupIssue(pin),
      json: pin.json,
      instructions: pin.instructions,
      pdf: pin.pdf.kind,
      testing: testingLayout(pin),
      issues: pin.pdf.kind === "blocked" ? pin.pdf.issues : [],
      linkable: linkable(session, pin),
      step: pin.step,
      sendable: Boolean(agents) && transferable(session, pin),
      send: pin.send,
      sent:
        pin.sent?.key === sendKey(pin, pin.send.appId) ? pin.sent.review : null,
      contacts: printedContacts(pin),
    });
  }

  /** Decide whether the pinned files can be uploaded to the account.
   * @param session Current review.
   * @param pin Its pinned files.
   * @returns {boolean} False for guests, incomplete choices, and while offline, saving, preparing the PDF, or testing layouts.
   * @example transferable(session, pin)
   */
  function transferable(session: ReviewSession, pin: Pinned) {
    return Boolean(
      pin.head.collectionId &&
      !session.offline &&
      !session.waiting &&
      pin.pdf.kind !== "preparing" &&
      !testingLayout(pin) &&
      !setupIssue(pin),
    );
  }

  /** Decide whether the pinned files can be shared through a link.
   * @param session Current review.
   * @param pin Its pinned files.
   * @returns {boolean} True for an account whose files can be uploaded.
   * @example linkable(session, pin)
   */
  function linkable(session: ReviewSession, pin: Pinned) {
    return Boolean(releases) && transferable(session, pin);
  }

  /** Name the saved content one upload was prepared from.
   * @param pin Its pinned files.
   * @param resumeId Reviewed resume.
   * @returns Identity the server compares with the saved workspace.
   * @example uploadScope(pin, session.resumeId)
   */
  function uploadScope({ head }: Pinned, resumeId: string) {
    return {
      collectionId: head.collectionId!,
      workspaceId: head.workspaceId,
      generation: head.generation,
      revision: head.revision,
      resumeId,
    };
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
      goal: pin.preferences.goal,
      pages: pageCount(pin.pdf),
      links: {
        page: url(RELEASE_ROUTES.review(token)),
        json: url(RELEASE_ROUTES.reviewJson(token)),
        ...(pdfBytes !== null && {
          pdf: url(RELEASE_ROUTES.reviewPdf(token)),
        }),
      },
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

  /** Rebuild only the JSON and instructions as choices or PDF status change.
   * @param pin Pinned review projection and choices.
   * @returns {void} Updates the matching JSON artifact, references and instructions.
   * @example updateExport(pin)
   */
  function updateExport(pin: Pinned) {
    Object.assign(pin, deriveFiles(pin, pin));
  }

  /** Change preferences of the open review and rebuild its files.
   * @param change Replaced preferences.
   * @returns {void} Keeps the change for the rest of this review flow.
   * @example choose({ includeProfile: false })
   */
  function choose(change: Partial<Omit<ReviewPreferences, "key">>) {
    const pin = checkedPin();
    const session = current.current;
    if (!pin || !session) return;
    pin.preferences = { ...pin.preferences, ...change };
    preferences.current = pin.preferences;
    testLayout(session, pin);
    updateExport(pin);
    show(session);
  }

  /** Forget unused details that were deleted while the review did not share them.
   * @param pin Review that remains valid for this head.
   * @param head Latest observed committed head.
   * @returns {void} Updates the available choices and the remembered selection.
   * @example keepAvailable(pin, head)
   */
  function keepAvailable(pin: Pinned, head: CareerHead) {
    pin.choices = availableReviewEntries(
      pin.base,
      reviewRecords(head.document),
    );
    const available = new Set(pin.choices.map(({ entryId }) => entryId));
    const selected = [...pin.preferences.selected].filter((id) =>
      available.has(id),
    );
    if (selected.length === pin.preferences.selected.size) return;
    pin.preferences = { ...pin.preferences, selected: new Set(selected) };
    preferences.current = pin.preferences;
  }

  /** Decide whether files and instructions can leave Verso right now.
   * @param pin Pinned review.
   * @returns {boolean} False while saving, preparing the PDF, testing layouts, or with incomplete choices.
   * @example handoffReady(pin)
   */
  function handoffReady(pin: Pinned) {
    return (
      !current.current?.waiting &&
      pin.pdf.kind !== "preparing" &&
      !testingLayout(pin) &&
      !setupIssue(pin)
    );
  }

  /** Render layout changes once per pinned review, when Layout is reviewed with a ready PDF.
   * Removing Layout leaves the results out of the files and keeps them for later.
   * @param session Review that owns the tests.
   * @param pin Its pinned files.
   * @returns {void} Starts the tests; the review continues without results that fail.
   * @example testLayout(session, pin)
   */
  function testLayout(session: ReviewSession, pin: Pinned) {
    const { pdf, head, base } = pin;
    const resume = head.document.resumes.find(
      ({ id }) => id === session.resumeId,
    );
    if (
      pin.tests ||
      pdf.kind !== "ready" ||
      !resume ||
      !effectiveAreas(pin).includes("Layout")
    )
      return;
    const update = (tests: LayoutTesting) => {
      if (
        current.current !== session ||
        session.pinned !== pin ||
        pin.abort.signal.aborted
      )
        return;
      pin.tests = tests;
      if (tests.kind === "done") updateExport(pin);
      show(session);
    };
    pin.tests = { kind: "running", done: 0, total: 0 };
    void runLayoutTests(
      {
        preview,
        owner: session.owner,
        head,
        content: base.content,
        signal: pin.abort.signal,
      },
      resume,
      base.layout,
      pdf.output.bytes,
      (done, total) => update({ kind: "running", done, total }),
    )
      .catch(() => null)
      .then((result) => update({ kind: "done", result }));
  }

  /** Draw the saved pages and, for a Layout review, its most useful tested layouts.
   * @param session Review that owns the files.
   * @param pin Its pinned files.
   * @param bytes PDF of the saved resume.
   * @param limit Bytes left beside the review JSON.
   * @returns Images in the order the app reads them.
   * @example await reviewImages(session, pin, pdf.output.bytes, limit)
   */
  function reviewImages(
    session: ReviewSession,
    pin: Pinned,
    bytes: Uint8Array,
    limit: number,
  ) {
    const { base, head, json, preferences, abort } = pin;
    const { signal } = abort;
    const results = json.layoutTests;
    const resume = head.document.resumes.find(
      ({ id }) => id === session.resumeId,
    );
    return renderReviewImages(
      bytes,
      styleColors(base.styles),
      limit,
      signal,
      results && resume
        ? () =>
            previewLayouts(
              {
                preview,
                owner: session.owner,
                head,
                content: base.content,
                signal,
              },
              resume,
              base.layout,
              results,
              preferences.goal,
            )
        : undefined,
    );
  }

  /** Start compilation against the pinned head and reject obsolete completions.
   * @param session Review that owns the request.
   * @param pin Head that should be compiled.
   * @returns {void} Starts preparing the PDF independently of the preview target.
   * @example preparePdf(session, session.pinned)
   */
  function preparePdf(session: ReviewSession, pin: Pinned) {
    pin.pdf = { kind: "preparing" };
    updateExport(pin);
    show(session);
    void preview
      .requestReviewPdf(
        session.owner,
        pin.head,
        session.resumeId,
        pin.abort.signal,
      )
      .then(
        async (output): Promise<Pdf> => ({
          kind: "ready",
          output,
          pages: await readPageCount(output.bytes).catch(() => null),
        }),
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
        testLayout(session, pin);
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
    session.pinned?.abort.abort();
    const key = `${session.flowId}/${head.workspaceId}/${head.generation}`;
    const kept = preferences.current?.key === key ? preferences.current : null;
    preferences.current = {
      key,
      areas: kept?.areas ?? new Set(REVIEW_AREAS),
      goal: kept?.goal ?? { kind: "none" },
      selected: new Set(
        base.choices.flatMap(({ entryId }) =>
          kept?.selected.has(entryId) ? [entryId] : [],
        ),
      ),
      includeProfile: kept?.includeProfile ?? true,
    };
    const source: PinnedSource = {
      link: null,
      step: { kind: "idle" },
      send: { kind: "idle", appId: "" },
      sent: null,
      id: `${FOCUSED_REVIEW_PREFIX}${crypto.randomUUID().slice(0, 8)}`,
      head,
      base,
      choices: base.choices,
      preferences: preferences.current,
      abort: new AbortController(),
      pdf: { kind: "preparing" },
      tests: null,
    };
    const pin: Pinned = { ...source, ...deriveFiles(source) };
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
        keepAvailable(session.pinned, head);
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
    /** Prepare files; the same flow keeps its areas, goal and sharing choices. */
    open(resumeId: string, flowId: number) {
      current.current?.dispose();
      const sync = () => observe(session);
      const disconnect = controller.subscribe(sync);
      const session: ReviewSession = {
        owner: controller,
        resumeId,
        flowId,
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
      void agents?.load().catch(() => {});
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
          const { pdf } = pin;
          const { list, linkId } = await store.createReviewLink(
            packageKey(pin),
            {
              scope: uploadScope(pin, session.resumeId),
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
          error instanceof OwnerRequestError && error.code === "offline"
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
    /** Ask before the displayed files go to one connected app. */
    askToSend(appId: string) {
      const pin = checkedPin();
      const session = current.current;
      if (!pin || !session || !agents || !transferable(session, pin)) return;
      if (pin.send.kind !== "idle") return;
      pin.send = { kind: "confirm", appId };
      show(session);
    },
    cancelSend() {
      const session = current.current;
      const pin = session?.pinned;
      if (!pin || pin.send.kind !== "confirm") return;
      pin.send = { kind: "idle", appId: pin.send.appId };
      show(session);
    },
    /** Send the confirmed files. Saved pages are drawn from the same PDF bytes the download saves. */
    async send() {
      const pin = checkedPin();
      const session = current.current;
      if (!pin || !session || !agents || !transferable(session, pin)) return;
      if (pin.send.kind !== "confirm") return;
      const { appId } = pin.send;
      const key = sendKey(pin, appId);
      const step: ReviewSendStep = { kind: "sending", appId };
      const { pdf } = pin;
      const review = reviewFile(pin);
      pin.send = step;
      show(session);
      let next: ReviewSendStep = { kind: "idle", appId };
      let sent: AgentReviewSummary | undefined;
      try {
        const { connections, sentId } = await agents.send(key, async () => ({
          scope: {
            ...uploadScope(pin, session.resumeId),
            appId,
            goal: pin.preferences.goal,
          },
          review,
          pdf:
            pdf.kind === "ready"
              ? {
                  fingerprint: pdf.output.tag.fingerprint,
                  images: await reviewImages(
                    session,
                    pin,
                    pdf.output.bytes,
                    AGENT_REVIEW_LIMITS.packageBytes -
                      new TextEncoder().encode(review).byteLength,
                  ),
                }
              : null,
        }));
        sent = connections.reviews.find(({ id }) => id === sentId);
        if (!sent)
          next = {
            kind: "confirm",
            appId,
            notice: {
              title: "The sent review ended",
              message: "It was removed or expired. Send it again to continue.",
            },
          };
      } catch (error) {
        const unanswered =
          error instanceof OwnerRequestError && error.code === "offline";
        next = {
          kind: "confirm",
          appId,
          unconfirmed: unanswered,
          notice: unanswered
            ? {
                title: "Sending is unconfirmed",
                message:
                  "The server did not answer. Retry checks the same request.",
              }
            : {
                title: "The review was not sent",
                message:
                  error instanceof OwnerRequestError ||
                  error instanceof PageImageError
                    ? error.message
                    : "The page images could not be prepared. Retry, or download the files and attach them to your AI.",
              },
        };
      }
      if (current.current !== session || session.pinned !== pin) return;
      if (pin.send !== step) return;
      if (sent) {
        pin.sent = { key, review: sent };
        remember(pin);
      }
      pin.send = next;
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
      if (pin.pdf.kind === "preparing" || pin.tests?.kind === "running")
        pin.abort.abort();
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
      const selected = new Set(pin.preferences.selected);
      for (const id of ids) {
        if (include && eligible.has(id)) selected.add(id);
        if (!include) selected.delete(id);
      }
      choose({ selected });
    },
    includeProfile(include: boolean) {
      choose({ includeProfile: include });
    },
    /** Add or remove one review area. */
    chooseArea(area: ReviewArea, include: boolean) {
      const pin = checkedPin();
      if (!pin) return;
      const areas = new Set(pin.preferences.areas);
      if (include) areas.add(area);
      else areas.delete(area);
      choose({ areas });
    },
    /** Change the page goal, which only the prompt states. */
    chooseGoal(goal: ReviewPageGoal) {
      choose({ goal });
    },
    retry() {
      const pin = checkedPin();
      const session = current.current;
      if (pin?.pdf.kind === "failed" && session && !session.waiting)
        preparePdf(session, pin);
    },
    download(part: "pdf" | "json") {
      const pin = checkedPin();
      if (!pin || !handoffReady(pin)) return;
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
      return pin && handoffReady(pin) ? pin.instructions : null;
    },
  };
}

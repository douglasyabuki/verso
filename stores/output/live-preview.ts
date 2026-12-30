import { draftConflict } from "@/lib/career/conflict";
import type { PreviewResumeScope } from "@/lib/career/model";
import { resumePdfBase } from "@/lib/career/pdf-filename";
import {
  previewCheckpoint,
  projectPreview,
  resumePreviewScope,
} from "@/lib/career/preview-projection";
import type {
  PreviewRequest,
  PreviewWorkerInput,
  PreviewWorkerOutput,
  PreviewWorkerResult,
} from "@/lib/career/preview-protocol";
import {
  freezeResume,
  sameReview,
  VERSION_BLOCKED,
  VERSION_CHANGED,
} from "@/lib/career/versions";
import type { CareerController, CareerState } from "@/stores/career/controller";
import type { CareerHead } from "@/stores/career/persistence";
import type { PreviewOutput } from "@/stores/output/preview-coordinator";
import type {
  CareerDraft,
  CareerResume,
  ResumeOutputIssue,
} from "@/types-and-constants/career";

export type SavedPreview = PreviewOutput & {
  kind: "saved";
  /** Download name from the committed head this output was verified for, which can
   * be newer than the `revision` its bytes were rendered at. */
  fileName: string;
};
export type DraftPreview = Omit<PreviewOutput, "revision" | "trigger"> & {
  kind: "draft";
};
export type ResumePreview = SavedPreview | DraftPreview;
export type SavedPdfAction = "download" | "capture";
type Lane = "saved" | "draft";
type Phase = "idle" | "pending" | "updating" | "blocked" | "failed" | "paused";
type Failure = { message: string; log: string };
type Target = {
  head: CareerHead;
  resume: CareerResume;
  draft: CareerDraft | null;
  scope: PreviewResumeScope | null;
};
type Job = {
  id: number;
  target: Target;
  lane: Lane;
  manual: boolean;
  obsolete: boolean;
  inspect: boolean;
  comparison: boolean;
  cached: SavedPreview | null;
  review?: ReviewPdfRequest;
  trial?: TrialRequest;
};
/** One changed copy of a resume to measure. It never reaches the pane or a file. */
type TrialRequest = {
  target: Target;
  signal: AbortSignal;
  finish: (result: Uint8Array | Error) => void;
};
type ReviewPdfRequest = {
  target: Target;
  signal: AbortSignal;
  finish: (result: SavedPreview | Error) => void;
};

/** A review PDF could not be prepared because the reviewed content is incomplete.
 * @example if (error instanceof ReviewPdfBlocked) showIssues(error.issues)
 */
export class ReviewPdfBlocked extends Error {
  constructor(readonly issues: ResumeOutputIssue[]) {
    super("The saved resume has PDF readiness issues.");
  }
}
export type ComparisonPreview = {
  head: CareerHead;
  phase: "pending" | "updating" | "ready" | "blocked" | "failed";
  output: SavedPreview | null;
  issues?: ResumeOutputIssue[];
  failure?: Failure;
};
const emptyComparison: ReadonlyMap<string, ComparisonPreview> = new Map();

type Snapshot = {
  candidate: ResumePreview | null;
  displayed: ResumePreview | null;
  saved: SavedPreview | null;
  draft: boolean;
  /** The displayed PDF once verified for the current draft, including reused saved
   * bytes. The only gate for downloading a draft; null when verification is lost. */
  verifiedDraft: ResumePreview | null;
  matchesSaved: boolean;
  phase: Phase;
  issues: ResumeOutputIssue[];
  failure: Failure | null;
  savedFailure: Failure | null;
  actions: readonly SavedPdfAction[];
  /** Offer a direct link after the first download; it works while `saved` is current. */
  directDownload: boolean;
};

const empty: Snapshot = {
  candidate: null,
  displayed: null,
  saved: null,
  draft: false,
  verifiedDraft: null,
  matchesSaved: false,
  phase: "idle",
  issues: [],
  failure: null,
  savedFailure: null,
  actions: [],
  directDownload: false,
};

/** Share the worker between the preview pane and saved resume comparison.
 * @example const preview = new LivePreview(); preview.observe(controller.getSnapshot())
 */
export class LivePreview {
  private state = empty;
  private owner: CareerController | null = null;
  private capture: {
    frozen: ReturnType<typeof freezeResume> | null;
    resumeId: string;
    head: CareerHead;
    reject: (error: Error) => void;
  } | null = null;
  private review: ReviewPdfRequest | null = null;
  private trials = new Set<TrialRequest>();
  private listeners = new Set<() => void>();
  private issueListeners = new Set<() => void>();
  private worker: Worker | null = null;
  private pieces = new Map<string, string>();
  private nextId = 0;
  private workerError: ((reason: Error) => void) | null = null;
  private active: Job | null = null;
  private target: Target | null = null;
  private selected = "";
  private editor = false;
  private automaticSaved = false;
  /** Live preview preference: when off, drafts render only on an explicit Update. */
  private live = true;
  private visible = false;
  private text = false;
  private gesture = false;
  private sorting = false;
  private saving = false;
  private conflict = false;
  private savedHead: CareerHead | null = null;
  private draftVersion: CareerDraft | null = null;
  private candidateJob: Job | null = null;
  private readySaved: SavedPreview | null = null;
  private readyDraft: DraftPreview | null = null;
  private urls = new Set<string>();
  private retainedUrls = new Map<string, number>();
  private head: CareerHead | null = null;
  private comparison = emptyComparison;
  private comparisonIds: readonly string[] = [];
  private comparisonOrder: readonly string[] = [];
  private comparisonListeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Pending saved output; "manual" compiles even while Live preview is off. */
  private savedIntent: "manual" | "automatic" | false = false;
  /** Pending readiness check, which also reuses the retained PDF when it still
   * matches the saved resume. It never compiles. */
  private inspectSaved = false;
  private draftIntent: "manual" | "automatic" | null = null;
  private actions = new Map<SavedPdfAction, (output: SavedPreview) => void>();

  /** Subscribe to the pane or action status. @example preview.subscribe(render) */
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Read one immutable pane snapshot. @example preview.getSnapshot().phase */
  getSnapshot = () => this.state;

  /** Subscribe to issue changes independently of compile status. @example preview.subscribeIssues(render) */
  subscribeIssues = (listener: () => void) => {
    this.issueListeners.add(listener);
    return () => {
      this.issueListeners.delete(listener);
    };
  };

  /** Read issues for the current preview target. @example preview.getIssues() */
  getIssues = () => this.state.issues;

  /** Subscribe to saved comparison results independently of the preview pane.
   * @example preview.subscribeComparison(render)
   */
  subscribeComparison = (listener: () => void) => {
    this.comparisonListeners.add(listener);
    return () => {
      this.comparisonListeners.delete(listener);
    };
  };

  /** Read the selected resumes' versioned preparation state. @example preview.getComparison().get(id) */
  getComparison = () => this.comparison;

  /** Retain results for this pair and request only the listed IDs, in priority order.
   * @example preview.compare([left, right], [right, left])
   */
  compare(ids: readonly string[], order: readonly string[]) {
    this.comparisonIds = ids;
    this.comparisonOrder = order;
    this.syncComparison();
    if (this.active?.comparison && !this.isCurrent(this.active))
      this.supersede();
    this.schedule();
  }

  /** Retry a failed compile for a resume still requested by comparison.
   * @example preview.retryComparison(resume.id)
   */
  retryComparison(id: string) {
    const result = this.comparison.get(id);
    if (result?.phase !== "failed" || !this.comparisonOrder.includes(id))
      return;
    this.setComparison(id, { ...result, phase: "pending", failure: undefined });
    this.schedule();
  }

  /** Hold a comparison viewer's URL through staging and promotion.
   * @example const release = preview.retainOutput(saved); release()
   */
  retainOutput(output: SavedPreview) {
    const { url } = output;
    this.retainedUrls.set(url, (this.retainedUrls.get(url) ?? 0) + 1);
    return () => {
      const count = this.retainedUrls.get(url) ?? 0;
      if (count > 1) this.retainedUrls.set(url, count - 1);
      else this.retainedUrls.delete(url);
      this.collectUrls();
    };
  }

  /** Connect synchronously to the authoritative controller. @example preview.connect(controller) */
  connect(controller: CareerController) {
    const sync = () =>
      this.observe(
        controller.getSnapshot(),
        controller.hasPreviewDraft(controller.getSnapshot().draft),
      );
    sync();
    return controller.subscribe(sync);
  }

  /** Set destination policy without copying or subscribing React to PDF status.
   * `automaticSaved` lets committed output render without an explicit Update;
   * `live` lets drafts render as they change.
   * @example preview.configure(id, true, true, controller, true)
   */
  configure(
    resumeId: string,
    editor: boolean,
    automaticSaved: boolean,
    controller: CareerController,
    live = true,
  ) {
    if (this.owner && this.owner !== controller) this.dispose();
    this.owner = controller;
    const opened = editor && !this.editor;
    const resumed =
      (automaticSaved && !this.automaticSaved) || (live && !this.live);
    this.selected = resumeId;
    this.editor = editor;
    this.automaticSaved = automaticSaved;
    this.live = live;
    const state = controller.getSnapshot();
    this.observe(state, controller.hasPreviewDraft(state.draft));
    if (
      opened &&
      !this.target?.draft &&
      this.target &&
      this.savedHead !== this.target.head
    ) {
      this.savedIntent = "automatic";
      this.schedule();
    } else if (resumed) this.schedule();
  }

  /** Invalidate immediately using committed and form identity. @example preview.observe(state, true) */
  observe(state: CareerState, hasDraft: boolean) {
    const head = state.head;
    const workspaceChanged =
      this.head &&
      (head?.workspaceId !== this.head.workspaceId ||
        head.generation !== this.head.generation);
    this.head = head;
    if (workspaceChanged) {
      this.stopWorker();
      this.comparisonIds = [];
      this.comparisonOrder = [];
      this.publishComparison(emptyComparison);
    }
    const resume =
      head?.document.resumes.find((item) => item.id === this.selected) ??
      head?.document.resumes[0];
    const previous = this.target;
    const scope =
      this.editor && resume && state.draft
        ? resumePreviewScope(state.draft, resume.id)
        : null;
    // Same-version objects are also republished when an immutable Save is prepared.
    const draft = scope && hasDraft && state.draft ? state.draft : null;
    const sameIdentity =
      previous &&
      head &&
      resume &&
      previous.head.collectionId === head.collectionId &&
      previous.head.workspaceId === head.workspaceId &&
      previous.head.generation === head.generation &&
      previous.resume.id === resume.id;
    const headChanged = previous?.head !== head;
    const draftChanged =
      previous?.draft?.draftId !== draft?.draftId ||
      previous?.draft?.draftVersion !== draft?.draftVersion ||
      previous?.draft?.baseline !== draft?.baseline;
    const savingChanged = this.saving !== state.saving;
    if (!headChanged && !draftChanged && !savingChanged && sameIdentity) return;
    if (!sameIdentity && previous) this.resetPane();
    if (this.capture && headChanged && head && !this.matchesCapture(head))
      this.rejectCapture(VERSION_CHANGED);
    this.target = head && resume ? { head, resume, draft, scope } : null;
    this.saving = state.saving;
    this.syncComparison();
    if (
      draft &&
      head &&
      (headChanged ||
        previous?.draft?.baseline !== draft.baseline ||
        previous?.draft?.draftId !== draft.draftId ||
        savingChanged)
    )
      this.conflict = Boolean(draftConflict(head, draft));
    else if (!draft) this.conflict = false;
    if (headChanged || !sameIdentity) {
      this.savedHead = null;
      this.publish({ saved: null, savedFailure: null });
      this.savedIntent =
        this.target &&
        (this.actions.size ||
          this.editor ||
          (sameIdentity && this.automaticSaved))
          ? "automatic"
          : false;
      // Without automatic output, the retained PDF may still match this head.
      this.inspectSaved = Boolean(
        this.target &&
        (!this.savedIntent || (!this.automaticSaved && this.readySaved)),
      );
      const cached = this.currentSaved();
      if (cached && this.savedIntent && (this.visible || this.editor)) {
        this.readySaved = cached;
        this.savedHead = head;
        this.savedIntent = false;
        this.inspectSaved = false;
        this.publish({ saved: cached });
        if (!draft) this.offer(cached, null);
      }
    }
    if (draftChanged || headChanged) {
      this.draftVersion = null;
      this.draftIntent = draft ? "automatic" : null;
      if (
        this.state.draft !== Boolean(draft) ||
        this.state.issues.length ||
        this.state.failure ||
        this.state.verifiedDraft ||
        this.state.matchesSaved
      )
        this.publish({
          draft: Boolean(draft),
          issues: empty.issues,
          failure: null,
          verifiedDraft: null,
          matchesSaved: false,
        });
    }
    if (
      savingChanged &&
      state.saving &&
      draft &&
      (this.active?.lane === "draft" || this.candidateJob?.lane === "draft")
    ) {
      // An unsuccessful Save or an unconfirmed Cancel may leave this exact form open.
      this.draftVersion = null;
      this.draftIntent = "automatic";
      this.publish({ verifiedDraft: null });
    }
    if (this.active && !this.isCurrent(this.active)) this.supersede();
    if (this.candidateJob && !this.isCurrent(this.candidateJob))
      this.dropCandidate();
    if (!draft && previous?.draft && sameIdentity && this.target) {
      if (this.savedHead === this.target.head && this.readySaved)
        this.offer(this.readySaved, null);
      else this.savedIntent = "automatic";
    }
    if (this.target) {
      const phase = this.conflict
        ? "paused"
        : this.active && this.isPaneJob(this.active) && !this.active.obsolete
          ? "updating"
          : this.draftIntent || this.savedIntent
            ? "pending"
            : this.state.phase;
      if (phase !== this.state.phase)
        this.publish({
          phase,
          ...(phase === "paused" ? { verifiedDraft: null } : {}),
        });
    }
    this.deliver();
    this.schedule();
  }

  /** Defer automatic jobs while hidden; mobile entry can explicitly request the draft.
   * @example preview.setVisible(true)
   */
  setVisible(visible: boolean) {
    this.visible = visible;
    if (
      !visible &&
      this.active &&
      !this.active.comparison &&
      !this.active.manual &&
      !this.active.obsolete &&
      !this.actions.size
    ) {
      if (this.active.lane === "draft") this.draftIntent = "automatic";
      else if (this.active.inspect) this.inspectSaved = true;
      else this.savedIntent = "automatic";
      this.supersede();
      if (!this.active.inspect) this.publish({ phase: "pending" });
    }
    this.schedule();
  }

  /** Suspend automatic draft dispatch while editing text or holding a gesture.
   * @example preview.interaction(true, false)
   */
  interaction(text: boolean, gesture: boolean) {
    if (text === this.text && gesture === this.gesture) return;
    this.text = text;
    this.gesture = gesture;
    if (
      (text || gesture) &&
      this.active?.lane === "draft" &&
      !this.active.manual
    ) {
      this.draftIntent = "automatic";
      this.supersede();
      this.publish({ phase: "pending" });
    }
    this.schedule();
  }

  /** Defer automatic output while a sortable gesture is open.
   * @example preview.setSorting(true)
   */
  setSorting = (sorting: boolean) => {
    const wasSorting = this.sorting;
    this.sorting = sorting;
    if (wasSorting === sorting) return;
    if (sorting && this.active?.lane === "draft" && !this.active.manual) {
      this.draftIntent = "automatic";
      this.supersede();
      this.publish({ phase: "pending" });
    }
    this.schedule();
  };

  /** Update the latest eligible version immediately. @example preview.update() */
  update = () => {
    if (!this.target || this.saving) return;
    if (this.target.draft) {
      if (this.conflict) return;
      if (this.active?.lane === "draft" && this.isCurrent(this.active)) {
        this.active.manual = true;
        return;
      }
      if (
        this.draftVersion?.draftId === this.target.draft.draftId &&
        this.draftVersion.draftVersion === this.target.draft.draftVersion &&
        !this.state.failure
      )
        return;
      this.draftIntent = "manual";
    } else {
      const saved = this.currentSaved();
      if (saved) {
        this.offer(saved, null);
        return;
      }
      if (
        this.active?.lane === "saved" &&
        !this.active.inspect &&
        this.isPaneJob(this.active) &&
        this.isCurrent(this.active)
      ) {
        if (this.active.comparison) this.savedIntent = "manual";
        return;
      }
      this.savedIntent = "manual";
    }
    this.schedule(true);
  };

  /** Request saved bytes once, following new heads for the same resume until delivery.
   * @example preview.requestSaved("download", download)
   */
  requestSaved(
    action: SavedPdfAction,
    deliver: (output: SavedPreview) => void,
  ) {
    if (!this.target || this.actions.has(action)) return;
    this.actions.set(action, deliver);
    this.publish({ actions: [...this.actions.keys()], savedFailure: null });
    if (this.deliver()) return;
    if (
      this.active?.lane === "saved" &&
      !this.active.inspect &&
      this.isPaneJob(this.active) &&
      this.isCurrent(this.active)
    ) {
      if (this.active.comparison) this.savedIntent = "automatic";
      return;
    }
    this.savedIntent = "automatic";
    if (this.active?.lane === "draft" && !this.active.obsolete) {
      this.draftIntent = this.active.manual ? "manual" : "automatic";
      this.supersede();
    } else if (this.active?.comparison && !this.active.obsolete) {
      const id = this.active.target.resume.id;
      const entry = this.comparison.get(id);
      if (entry) this.setComparison(id, { ...entry, phase: "pending" });
      this.supersede();
    }
    this.schedule(true);
  }

  private matchesCapture(head: CareerHead) {
    const pin = this.capture;
    if (
      !pin ||
      pin.head.collectionId !== head.collectionId ||
      pin.head.workspaceId !== head.workspaceId ||
      pin.head.generation !== head.generation
    )
      return false;
    if (head === pin.head) return true;
    if (!pin.frozen) return false;
    try {
      return sameReview(freezeResume(head.document, pin.resumeId), pin.frozen);
    } catch {
      return false;
    }
  }

  private rejectCapture(message: string) {
    if (!this.capture) return;
    this.capture.reject(new Error(message));
    this.capture = null;
    this.actions.delete("capture");
    this.publish({ actions: [...this.actions.keys()] });
  }

  /** Pin the review while the saved worker lane renders, even in Manual mode or with the pane hidden.
   * @param owner Controller that initiated this review.
   * @param head Acknowledged head at review time.
   * @param resumeId Selected resume.
   * @returns Saved bytes and frozen content. Rejects on selection, owner, generation, snapshot or filename change.
   * @example await preview.requestCapture(controller,head,resumeId)
   */
  async requestCapture(
    owner: CareerController,
    head: CareerHead,
    resumeId: string,
  ) {
    if (
      this.owner !== owner ||
      !this.target ||
      this.target.resume.id !== resumeId ||
      this.capture
    )
      throw new Error(VERSION_CHANGED);
    let frozen: ReturnType<typeof freezeResume> | null = null;
    try {
      frozen = freezeResume(head.document, resumeId);
    } catch (error) {
      // Let the worker populate Issues with navigation targets for blocked output.
      if (!(error instanceof Error) || error.message !== VERSION_BLOCKED)
        throw error;
    }
    const output = await new Promise<SavedPreview>((resolve, reject) => {
      this.capture = {
        head,
        resumeId,
        frozen,
        reject,
      };
      if (!this.target || !this.matchesCapture(this.target.head))
        return this.rejectCapture(VERSION_CHANGED);
      this.requestSaved("capture", (saved) => {
        if (!this.target || !this.matchesCapture(this.target.head))
          return this.rejectCapture(VERSION_CHANGED);
        this.capture = null;
        resolve(saved);
      });
    });
    if (!frozen) throw new Error(VERSION_BLOCKED);
    return { output, frozen };
  }

  /** Prepare saved bytes for a pinned review without changing the editor preview.
   * @param owner Active workspace controller.
   * @param head The immutable committed head reviewed by the customer.
   * @param resumeId Resume to render, independent of the pane's selection.
   * @param signal Cancels preparation and releases the returned PDF's URL.
   * @returns {Promise<SavedPreview>} Verified saved PDF; rejects on cancellation, readiness, or compilation failure.
   * @example await preview.requestReviewPdf(controller, head, resumeId, signal)
   */
  requestReviewPdf(
    owner: CareerController,
    head: CareerHead,
    resumeId: string,
    signal: AbortSignal,
  ): Promise<SavedPreview> {
    const resume = head.document.resumes.find(({ id }) => id === resumeId);
    if (signal.aborted) return Promise.reject(signal.reason);
    if (
      this.owner !== owner ||
      !resume ||
      this.review ||
      !this.reviewHeadMatches(head, resumeId)
    )
      return Promise.reject(new Error(VERSION_CHANGED));

    return new Promise((resolve, reject) => {
      const abort = () => {
        if (this.active?.review === review) this.supersede();
        review.finish(new DOMException("Review canceled", "AbortError"));
        this.schedule();
      };
      const review: ReviewPdfRequest = {
        target: { head, resume, draft: null, scope: null },
        signal,
        finish: (result) => {
          if (this.review !== review) return;
          this.review = null;
          signal.removeEventListener("abort", abort);
          if (result instanceof Error) reject(result);
          else resolve(result);
        },
      };
      this.review = review;
      signal.addEventListener("abort", abort, { once: true });
      this.schedule();
    });
  }

  /** Render a changed copy of a resume after all other PDF work. Nothing is saved or displayed.
   * @param owner Active workspace controller.
   * @param head Committed head that supplies the content.
   * @param resume Changed copy of one of its resumes.
   * @param signal Cancels the trial.
   * @returns {Promise<Uint8Array>} PDF bytes; rejects on cancellation, readiness, compilation failure, or a replaced workspace.
   * @example await preview.requestTrial(controller, head, { ...resume, layout }, signal)
   */
  requestTrial(
    owner: CareerController,
    head: CareerHead,
    resume: CareerResume,
    signal: AbortSignal,
  ): Promise<Uint8Array> {
    if (signal.aborted) return Promise.reject(signal.reason);
    if (this.owner !== owner || !this.reviewHeadMatches(head, resume.id))
      return Promise.reject(new Error(VERSION_CHANGED));

    return new Promise((resolve, reject) => {
      const abort = () => {
        if (this.active?.trial === trial) this.supersede();
        trial.finish(new DOMException("Trial canceled", "AbortError"));
      };
      const trial: TrialRequest = {
        target: { head, resume, draft: null, scope: null },
        signal,
        finish: (result) => {
          if (!this.trials.delete(trial)) return;
          signal.removeEventListener("abort", abort);
          if (result instanceof Error) reject(result);
          else resolve(result);
        },
      };
      this.trials.add(trial);
      signal.addEventListener("abort", abort, { once: true });
      // Rescheduling would restart the delay of a pending pane update.
      if (this.timer === null) this.schedule();
    });
  }

  /** Return only the saved PDF verified for the currently observed head. @example preview.currentSaved() */
  currentSaved = () => {
    if (this.saving || !this.target) return null;
    if (this.target.head === this.savedHead) return this.readySaved;
    const cached = this.comparison.get(this.target.resume.id);
    return cached?.head === this.target.head && cached.phase === "ready"
      ? cached.output
      : null;
  };

  /** Verify a rendered candidate before replacing the readable version.
   * @example preview.promote(candidate)
   */
  promote(candidate: ResumePreview) {
    if (
      this.state.candidate !== candidate ||
      (this.candidateJob && !this.isCurrent(this.candidateJob))
    )
      return false;
    const verified = this.candidateJob?.lane === "draft";
    this.candidateJob = null;
    // A saved candidate can finish after a newer draft started compiling.
    const compiling =
      this.active?.lane === "draft" && this.isCurrent(this.active);
    this.publish({
      displayed: candidate,
      verifiedDraft: verified ? candidate : null,
      candidate: null,
      phase: this.draftIntent ? "pending" : compiling ? "updating" : "idle",
    });
    return true;
  }

  /** Preserve the readable document when the candidate viewer fails. @example preview.viewerFailed(candidate, reason) */
  viewerFailed(candidate: ResumePreview, message: string) {
    if (this.state.candidate !== candidate) return;
    this.draftVersion = null;
    this.dropCandidate();
    this.publish({
      phase: "failed",
      failure: { message, log: "" },
      verifiedDraft: null,
    });
  }

  /** Release this workspace's resources. @example preview.dispose() */
  dispose() {
    this.stopWorker();
    this.comparisonIds = [];
    this.comparisonOrder = [];
    this.publishComparison(emptyComparison);
    this.resetPane();
    this.owner = null;
    this.head = null;
    this.target = null;
    this.visible = false;
  }

  private publish(patch: Partial<Snapshot>) {
    const previous = this.state;
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
    if (
      previous.issues !== this.state.issues ||
      previous.draft !== this.state.draft
    )
      for (const listener of this.issueListeners) listener();
    this.collectUrls();
  }

  private collectUrls() {
    const retained = [
      this.readySaved,
      this.readyDraft,
      this.state.displayed,
      this.state.candidate,
      ...Array.from(this.comparison.values(), ({ output }) => output),
    ];
    for (const url of this.urls)
      if (
        !this.retainedUrls.has(url) &&
        !retained.some((item) => item?.url === url)
      ) {
        URL.revokeObjectURL(url);
        this.urls.delete(url);
      }
  }

  private publishComparison(next: ReadonlyMap<string, ComparisonPreview>) {
    this.comparison = next;
    for (const listener of this.comparisonListeners) listener();
    this.collectUrls();
  }

  private setComparison(id: string, result: ComparisonPreview) {
    this.publishComparison(new Map(this.comparison).set(id, result));
  }

  private syncComparison() {
    if (!this.comparisonIds.length && !this.comparison.size) return;
    const head = this.head;
    const next = new Map<string, ComparisonPreview>();
    if (head)
      for (const id of this.comparisonIds) {
        if (!head.document.resumes.some((resume) => resume.id === id)) continue;
        const previous = this.comparison.get(id);
        const cached =
          this.readySaved?.tag.resumeId === id ? this.readySaved : null;
        if (
          previous?.head === head &&
          (previous.phase !== "updating" || this.comparisonOrder.includes(id))
        )
          next.set(id, previous);
        else if (cached && this.savedHead === head)
          next.set(id, { head, phase: "ready", output: cached });
        else
          next.set(id, {
            head,
            phase: "pending",
            output: previous?.output ?? cached,
          });
      }
    if (
      next.size !== this.comparison.size ||
      Array.from(next).some(([id, value]) => this.comparison.get(id) !== value)
    )
      this.publishComparison(next);
  }

  private stopWorker() {
    this.review?.finish(new Error(VERSION_CHANGED));
    for (const trial of [...this.trials])
      trial.finish(new Error(VERSION_CHANGED));
    this.active = null;
    this.worker?.terminate();
    this.worker = null;
    this.workerError?.(new Error("Preview closed"));
    this.pieces.clear();
  }

  private resetPane() {
    this.rejectCapture(VERSION_CHANGED);
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.readySaved = null;
    this.readyDraft = null;
    this.savedHead = null;
    this.candidateJob = null;
    this.draftVersion = null;
    this.savedIntent = false;
    this.inspectSaved = false;
    this.draftIntent = null;
    this.actions.clear();
    this.publish(empty);
  }

  private supersede() {
    if (!this.active || this.active.obsolete) return;
    this.active.obsolete = true;
    this.worker?.postMessage({
      kind: "supersede",
      id: this.active.id,
    } satisfies PreviewWorkerInput);
    this.workerError?.(new DOMException("Preview superseded", "AbortError"));
  }

  private isCurrent(job: Job) {
    if (job.trial)
      return (
        !job.obsolete &&
        this.trials.has(job.trial) &&
        this.reviewHeadMatches(job.target.head, job.target.resume.id)
      );
    if (job.review)
      return (
        !job.obsolete &&
        this.review === job.review &&
        !job.review.signal.aborted &&
        this.reviewHeadMatches(job.target.head, job.target.resume.id)
      );
    if (job.obsolete || this.head !== job.target.head) return false;
    if (job.comparison)
      return (
        this.comparisonOrder.includes(job.target.resume.id) ||
        (this.isPaneJob(job) &&
          (this.actions.size > 0 || (this.visible && !!this.savedIntent)))
      );
    if (!this.isPaneJob(job)) return false;
    if (job.lane === "saved") return true;
    const draft = this.target?.draft;
    return (
      !this.saving &&
      !this.conflict &&
      draft?.draftId === job.target.draft?.draftId &&
      draft?.draftVersion === job.target.draft?.draftVersion &&
      draft?.baseline === job.target.draft?.baseline
    );
  }

  private isPaneJob(job: Job) {
    return (
      !job.review &&
      !job.trial &&
      this.target?.head === job.target.head &&
      this.target.resume.id === job.target.resume.id
    );
  }

  private reviewHeadMatches(reviewed: CareerHead, resumeId: string) {
    const latest = this.owner?.getSnapshot().head;
    return (
      latest?.workspaceId === reviewed.workspaceId &&
      latest.collectionId === reviewed.collectionId &&
      latest.generation === reviewed.generation &&
      latest.document.resumes.some(({ id }) => id === resumeId)
    );
  }

  private schedule(immediate = false) {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    if (this.active || this.saving) return;
    const priority = this.actions.size > 0;
    if (!priority && this.review) {
      const review = this.review;
      if (this.reviewHeadMatches(review.target.head, review.target.resume.id)) {
        void this.run("saved", true, undefined, review);
        return;
      }
      review.finish(new Error(VERSION_CHANGED));
    }
    const comparisonId = this.comparisonOrder.find(
      (id) => this.comparison.get(id)?.phase === "pending",
    );
    if (!priority && comparisonId && this.head) {
      const resume = this.head.document.resumes.find(
        ({ id }) => id === comparisonId,
      );
      if (resume) {
        void this.run("saved", true, {
          head: this.head,
          resume,
          draft: null,
          scope: null,
        });
        return;
      }
    }
    if (!this.target) return;
    const draft = this.draftIntent;
    const manual = draft === "manual";
    const idle = this.visible && !this.text && !this.gesture && !this.sorting;
    const draftEligible =
      draft && !this.conflict && (manual || (this.live && idle));
    const savedNow = priority || immediate || this.savedIntent === "manual";
    // Without automatic saved output, only the inspection runs on its own.
    const savedEligible = this.savedIntent
      ? savedNow || ((this.automaticSaved || this.inspectSaved) && idle)
      : this.inspectSaved && (savedNow || idle);
    const lane =
      priority && savedEligible
        ? "saved"
        : draftEligible
          ? "draft"
          : savedEligible
            ? "saved"
            : null;
    if (!lane) {
      const [trial] = this.trials;
      if (trial) void this.run("saved", true, undefined, undefined, trial);
      return;
    }
    if (manual || savedNow) void this.run(lane, true);
    else
      this.timer = setTimeout(() => {
        this.timer = null;
        void this.run(lane, false);
      }, 300);
  }

  private deliver() {
    const saved = this.currentSaved();
    if (!saved) return false;
    const actions = [...this.actions.entries()];
    if (actions.length) {
      this.actions.clear();
      this.readySaved = saved;
      this.savedHead = this.target?.head ?? null;
      this.publish({
        actions: [],
        savedFailure: null,
        saved,
        ...(actions.some(([kind]) => kind === "download")
          ? { directDownload: true }
          : {}),
      });
      for (const [, deliver] of actions)
        if (this.currentSaved() === saved) deliver(saved);
    }
    return true;
  }

  private offer(output: ResumePreview, job: Job | null) {
    this.candidateJob = job;
    if (this.state.displayed?.url === output.url) {
      this.candidateJob = null;
      this.publish({
        displayed: output,
        verifiedDraft: job?.lane === "draft" ? output : null,
        candidate: null,
        phase: "idle",
        failure: null,
      });
    } else
      this.publish({ candidate: output, phase: "updating", failure: null });
  }

  private dropCandidate() {
    this.candidateJob = null;
    this.publish({ candidate: null });
  }

  private async run(
    lane: Lane,
    manual: boolean,
    comparisonTarget?: Target,
    review?: ReviewPdfRequest,
    trial?: TrialRequest,
  ) {
    const pinned = review ?? trial;
    const target = pinned?.target ?? comparisonTarget ?? this.target;
    if (!target || this.active || this.saving) return;
    const id = target.resume.id;
    const comparison = Boolean(comparisonTarget);
    const inspect =
      lane === "saved" &&
      !pinned &&
      !comparison &&
      !(this.savedIntent && (manual || this.automaticSaved));
    const retained = this.comparison.get(id);
    const cached =
      this.readySaved?.tag.resumeId === id
        ? this.readySaved
        : (retained?.output ?? null);
    const job: Job = {
      id: ++this.nextId,
      target,
      lane,
      manual,
      inspect,
      obsolete: false,
      comparison,
      cached:
        trial ||
        (review && cached?.tag.generation !== target.head.generation)
          ? null
          : cached,
      review,
      trial,
    };
    this.active = job;
    if (comparison) {
      this.setComparison(id, {
        head: target.head,
        phase: "updating",
        output: cached,
      });
    } else if (!pinned) {
      if (lane === "draft") this.draftIntent = null;
      else {
        if (!inspect) this.savedIntent = false;
        this.inspectSaved = false;
      }
    }
    const forPane = () =>
      this.isPaneJob(job) &&
      !comparison &&
      (lane === "draft" || !this.target?.draft);
    const forComparison = () =>
      !pinned &&
      lane === "saved" &&
      !inspect &&
      this.comparisonOrder.includes(id);
    if (forPane() && !inspect)
      this.publish({
        phase: "updating",
        failure: null,
        issues: empty.issues,
        verifiedDraft: null,
      });
    try {
      const checkpoint = previewCheckpoint(() => this.isCurrent(job));
      const draft = lane === "draft" ? target.draft : null;
      const scope = draft ? target.scope : null;
      const pieces = await projectPreview(
        target.head.document,
        target.resume,
        draft,
        scope,
        checkpoint,
      );
      await checkpoint();
      const message = await this.runWorker(
        pieces,
        {
          id: job.id,
          resumeId: target.resume.id,
          revision: target.head.revision,
          inspect,
          draft:
            draft && scope
              ? { id: draft.draftId, version: draft.draftVersion, scope }
              : null,
          reuse: {
            // Inspection only revalidates the pane's own PDF.
            saved:
              inspect && cached !== this.readySaved
                ? undefined
                : job.cached?.tag.fingerprint,
            draft: pinned ? undefined : this.readyDraft?.tag.fingerprint,
          },
        },
        checkpoint,
      );
      if (!this.isCurrent(job)) return;
      if (pinned && message.kind === "blocked") {
        pinned.finish(new ReviewPdfBlocked(message.issues));
        return;
      }
      if (trial && message.kind === "ready" && message.result.bytes?.length)
        trial.finish(message.result.bytes);
      else if (message.kind === "ready" && !trial) this.accept(job, message.result);
      else if (message.kind === "inspected" && forPane())
        this.publish({
          phase: this.savedIntent ? "pending" : "idle",
          issues: empty.issues,
        });
      else if (message.kind === "blocked") {
        if (forPane())
          this.publish({
            phase: "blocked",
            issues: message.issues,
            verifiedDraft: null,
          });
        if (forComparison())
          this.setComparison(id, {
            head: target.head,
            phase: "blocked",
            output: cached,
            issues: message.issues,
          });
        if (lane === "saved" && this.isPaneJob(job)) {
          if (comparison && this.savedIntent) {
            this.savedIntent = false;
            if (!this.target?.draft)
              this.publish({ phase: "blocked", issues: message.issues });
          }
          this.failSaved({
            message: message.issues.map((issue) => issue.message).join(" "),
            log: "",
          });
        }
      } else if (message.kind === "failed") throw message;
      else if (pinned)
        pinned.finish(new Error("The review PDF could not be prepared."));
    } catch (error) {
      if (this.isCurrent(job)) {
        const failure = {
          message: String((error as Failure).message ?? error),
          log: (error as Failure).log ?? "",
        };
        pinned?.finish(new Error(failure.message));
        if (forPane())
          this.publish({ phase: "failed", failure, verifiedDraft: null });
        if (forComparison())
          this.setComparison(id, {
            head: target.head,
            phase: "failed",
            output: cached,
            failure,
          });
        if (lane === "saved" && this.isPaneJob(job)) {
          if (comparison && this.savedIntent) {
            this.savedIntent = false;
            if (!this.target?.draft) this.publish({ phase: "failed", failure });
          }
          this.failSaved(failure);
        }
      }
    } finally {
      pinned?.finish(new Error(VERSION_CHANGED));
      if (this.active === job) {
        this.active = null;
        this.schedule();
        // A finished job that staged nothing must not leave the pane updating,
        // e.g. a saved job that completes after a draft opened.
        if (
          !this.active &&
          !this.state.candidate &&
          this.state.phase === "updating"
        )
          this.publish({
            phase: this.draftIntent || this.savedIntent ? "pending" : "idle",
          });
      }
    }
  }

  private failSaved(failure: Failure) {
    this.rejectCapture(
      this.state.phase === "blocked" ? VERSION_BLOCKED : failure.message,
    );
    if (this.actions.size) {
      this.actions.clear();
      this.publish({ savedFailure: failure, actions: [] });
    }
  }

  private accept(job: Job, result: PreviewWorkerResult) {
    const { head, resume, draft } = job.target;
    const prior =
      result.reuse === "saved"
        ? job.cached
        : result.reuse === "draft"
          ? this.readyDraft
          : null;
    const tag = {
      generation: head.generation,
      resumeId: resume.id,
      fingerprint: result.fingerprint,
    };
    const bytes = prior?.bytes ?? result.bytes!;
    if (
      job.review &&
      (result.template !== resume.template ||
        (result.reuse
          ? result.reuse !== "saved" ||
            !job.cached ||
            job.cached.tag.resumeId !== resume.id ||
            job.cached.tag.generation !== head.generation ||
            job.cached.tag.fingerprint !== result.fingerprint
          : !result.bytes?.length))
    )
      throw new Error("The prepared PDF did not match this review.");
    const url =
      (!job.review ? prior?.url : undefined) ??
      URL.createObjectURL(
        new Blob([bytes as Uint8Array<ArrayBuffer>], {
          type: "application/pdf",
        }),
      );
    if (!job.review) this.urls.add(url);
    const base = {
      tag,
      bytes,
      url,
      key: JSON.stringify([tag.generation, tag.resumeId, tag.fingerprint]),
      targetPages: result.targetPages,
      template: result.template,
      keepOverflow: prior?.keepOverflow ?? result.keepOverflow ?? [],
      language: resume.language,
      resumeName: resume.name,
    };
    if (job.lane === "draft") {
      this.draftVersion = draft;
      if (prior?.kind === "saved") {
        this.publish({ matchesSaved: true });
        this.offer({ ...prior, targetPages: result.targetPages }, job);
      } else {
        this.readyDraft = { ...base, kind: "draft" };
        this.offer(this.readyDraft, job);
      }
    } else {
      const saved: SavedPreview = {
        ...base,
        kind: "saved",
        fileName: `${resumePdfBase(head.document, resume)}.pdf`,
        revision:
          !job.review && prior?.kind === "saved"
            ? prior.revision
            : head.revision,
        trigger: "editor-open",
      };
      if (job.review) {
        job.review.signal.addEventListener(
          "abort",
          () => URL.revokeObjectURL(url),
          { once: true },
        );
        job.review.finish(saved);
        return;
      }
      const forPane =
        this.isPaneJob(job) &&
        (!job.comparison ||
          this.actions.size > 0 ||
          (this.visible && this.savedIntent));
      if (forPane) {
        this.readySaved = saved;
        this.savedHead = head;
      }
      if (this.comparisonIds.includes(resume.id))
        this.setComparison(resume.id, { head, phase: "ready", output: saved });
      if (forPane) {
        this.savedIntent = false;
        this.inspectSaved = false;
        this.publish({ saved });
        this.deliver();
        if (!this.target?.draft) this.offer(saved, job.comparison ? null : job);
      }
    }
  }

  private async runWorker(
    pieces: Map<string, string>,
    request: PreviewRequest,
    checkpoint: () => Promise<void>,
  ) {
    const worker = (this.worker ??= new Worker(
      new URL("../../lib/career/preview.worker.ts", import.meta.url),
      { type: "module" },
    ));
    const receive = (input: PreviewWorkerInput, compiling = false) =>
      new Promise<PreviewWorkerOutput>((resolve, reject) => {
        const finish = () => {
          clearTimeout(timer);
          worker.onmessage = null;
          worker.onerror = null;
          worker.onmessageerror = null;
          this.workerError = null;
        };
        const fail = (error: Error, crashed = false) => {
          finish();
          if (crashed && this.worker === worker) {
            worker.terminate();
            this.worker = null;
            this.pieces.clear();
          }
          reject(error);
        };
        const timer = setTimeout(
          () => fail(new Error("Preview worker timed out"), true),
          compiling ? 155_000 : 10_000,
        );
        this.workerError = (error) => {
          if (!compiling || error.name !== "AbortError") fail(error);
        };
        worker.onmessage = ({ data }: MessageEvent<PreviewWorkerOutput>) => {
          const id = data.kind === "ready" ? data.result.id : data.id;
          if (id !== request.id) return;
          finish();
          resolve(data);
        };
        worker.onerror = (event) =>
          fail(new Error(event.message || "Preview worker crashed"), true);
        worker.onmessageerror = () =>
          fail(
            new Error("Preview worker returned an unreadable response"),
            true,
          );
        try {
          worker.postMessage(input);
        } catch (error) {
          fail(error as Error, true);
        }
      });
    await receive({ kind: "begin", id: request.id });
    let batch: Extract<PreviewWorkerInput, { kind: "pieces" }>["pieces"] = [];
    let size = 0;
    const flush = async () => {
      await checkpoint();
      await receive({ kind: "pieces", id: request.id, pieces: batch });
      batch = [];
      size = 0;
    };
    for (const key of this.pieces.keys())
      if (!pieces.has(key)) {
        batch.push([key, null]);
        if (batch.length >= 128) await flush();
      }
    for (const [key, value] of pieces)
      if (this.pieces.get(key) !== value) {
        for (let offset = 0; offset < value.length; offset += 16_384) {
          const chunk = value.slice(offset, offset + 16_384);
          batch.push([key, chunk, offset > 0]);
          size += chunk.length;
          if (batch.length >= 128 || size >= 16_384) await flush();
        }
      }
    if (batch.length) await flush();
    await checkpoint();
    const result = receive({ kind: "run", request }, true);
    this.pieces = pieces;
    return result;
  }
}

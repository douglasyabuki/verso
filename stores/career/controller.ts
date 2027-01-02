import { historyStep, rebaseCareerUpdate } from "@/lib/career/career-update";
import {
  applyCommitted,
  archiveBarrier,
  commitScopeRequest,
  sameScopedValues,
  scopeFingerprint,
} from "@/lib/career/commit";
import { draftConflict, recoveryWordingLanguage } from "@/lib/career/conflict";
import {
  devicePreferencesSchema,
  readDevicePreferences,
  writeDevicePreferences,
} from "@/lib/career/device-preferences";
import { layoutDefaults, sameLayout } from "@/lib/career/layout";
import {
  applyScope,
  careerDocumentSchema,
  createCareerDocument,
  readScope,
  resumeDetailsSchema,
  resumeLayoutSchema,
  UnsupportedWorkspaceError,
  validateDocument,
} from "@/lib/career/model";
import { destinationScope, settingsPanel } from "@/lib/career/navigation";
import { canonicalJson } from "@/lib/career/output";
import {
  CAREER_HISTORY_BYTES,
  type CareerRecordTarget,
  decideRecordOperation,
  type RecordDeleteAttempt,
  recordDigest,
  type RecordHistoryRequest,
  recordUndoBytes,
} from "@/lib/career/record-deletion";
import { hasDraftChanges } from "@/lib/career/recovery";
import {
  RESUME_BUNDLE_EXPIRED,
  type ResumeDeleteRequest,
  type ResumeImpact,
  type ResumeRestoreRequest,
  type ResumeReview,
  reviewResumeDeletion,
  scopeResumeId,
} from "@/lib/career/resume-deletion";
import { createResume } from "@/lib/career/resumes";
import { type ArchivedVersion, backupParts } from "@/lib/career/version-backup";
import {
  followDetailChange,
  singleLine,
  VERSION_UNAVAILABLE,
  versionTitleSchema,
} from "@/lib/career/version-details";
import {
  freezeResume,
  sameReview,
  snapshotPdfBase,
  VERSION_CHANGED,
  versionDigests,
  type VersionSnapshot,
} from "@/lib/career/versions";
import { errorMessage } from "@/lib/error-message";
import {
  AccountSync,
  type AccountSyncReason,
} from "@/stores/career/account-sync";
import type {
  CareerBackend,
  ReplaceOptions,
  WorkspaceIdentity,
  WorkspaceResetOutcome,
} from "@/stores/career/backend";
import {
  type CareerHead,
  CareerStorageError,
  openCareerStorage,
  RECORD_UNDO_LEASE_MS,
  saveFailureReason,
  type SaveRequest,
} from "@/stores/career/persistence";
import type { CareerProposalWork } from "@/stores/career/proposal-progress";
import type { LivePreview } from "@/stores/output/live-preview";
import type {
  CareerDocument,
  CareerDraft,
  CareerUpdatePart,
} from "@/types-and-constants/career";
import {
  describeSaveStatus,
  type SaveFailureReason,
  type SaveStatus,
  type StorageMode,
} from "@/types-and-constants/career-status";
import {
  devicePreferenceDefaults,
  type DevicePreferences,
} from "@/types-and-constants/settings";
import {
  type CollectionReview,
  VERSION_DETAIL_LIMITS,
  type VersionDetailChange,
  type VersionDetailRequest,
  type VersionDetails,
  type VersionListItem,
  type VersionMetadata,
} from "@/types-and-constants/versions";

export type CareerDraftTarget = "form" | "order";

type WorkspaceReplacementResult =
  { ok: true } | { ok: false; reason: SaveFailureReason; message: string };

export type CareerControllerOptions = {
  /** Open this owner's storage; defaults to the guest IndexedDB backend. */
  openBackend?: () => Promise<CareerBackend>;
  /** Owner kind of `openBackend`, used for status wording if it fails to open. */
  owner?: "guest" | "account";
};

type ScopeStep = {
  scope: string;
  before: unknown;
  after: unknown;
  bytes: number;
  /** Deletion whose retained private versions this step restores. */
  bundle?: string;
  /** Private versions removed with, or restored to, this step's resume. */
  versions?: string[];
};

type ResumeReviewMode = "delete" | "undo" | "redo";

/** A resume deletion awaiting confirmation, also when Undo or Redo would remove
 * a resume with private versions or public URLs. */
export type ResumeReviewState = {
  mode: ResumeReviewMode;
  scope: string;
  name: string;
  /** Null until the affected records are read. */
  review: ResumeReview | null;
  status: "loading" | "ready" | "committing" | "unconfirmed";
  message: string;
};

/** One dispatched resume deletion, kept until its outcome is confirmed. */
type ResumeAttempt = {
  mode: ResumeReviewMode;
  request: ResumeDeleteRequest;
  impact: ResumeImpact;
  value: unknown;
  /** History entry that an Undo or Redo moves. */
  step?: ScopeStep;
  /** The user confirmed this deletion in the review dialog. */
  reviewed: boolean;
};

const RETRY_HISTORY = "Retry the interrupted history action first.";
const RESUME_UNCONFIRMED =
  "Your account has not confirmed the deletion. Retry to check it.";

/** Name the Web Lock a tab holds while its history can restore a deletion.
 * @param id Deletion operation ID.
 * @returns {string} Lock name shared by this browser's tabs.
 * @example bundleLock(request.operationId)
 */
const bundleLock = (id: string) => `verso-resume-undo/${id}`;

type RecordStep = {
  record: RecordDeleteAttempt & {
    inverse: NonNullable<RecordDeleteAttempt["inverse"]>;
  };
  bytes: number;
};
type Step = ScopeStep | RecordStep;

/** Cross-tab notification for one owner's tabs. Messages are hints; storage and
 * server checks stay authoritative. `at` lets account tabs share freshness. */
type TabMessage =
  | {
      type: "saved" | "checked";
      at: number;
      revision: number;
      generation: number;
    }
  | { type: "replaced" | "reset" | "recovery" | "versions" };

/** Account deletion work this tab still has to resolve or finish. */
export type WorkspaceDeletionStatus =
  /** The reviewed workspace still exists and the attempt could still commit, or the server did not answer. */
  | {
      kind: "pending";
      reason: "unconfirmed" | "offline";
      operationId: string;
    }
  /** The server deleted the workspace; this browser's local copy still needs clearing. */
  | { kind: "cleanup-pending"; operationId: string };

/** Outcome of a workspace data deletion command, for the confirmation dialog. */
export type WorkspaceDeletionResult =
  | {
      ok: true;
      by: "this-request" | "another-request" | "unknown";
      cleanup: "complete" | "pending";
    }
  | {
      ok: false;
      reason: SaveFailureReason | "pending" | "cancelled";
      message: string;
    };

/** Where a refresh reads committed state: this browser (cached account head or
 * guest IndexedDB, no network) or a conditional server check (accounts). */
export type RefreshSource = "local" | "remote";

/** Hex SHA-256 of text, matching the server's receipt request hash.
 * @param text Request fingerprint.
 * @returns {Promise<string>} Lowercase hex digest.
 * @example await sha256(draft.fingerprint)
 */
async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}
export type DiscardResult =
  | { kind: "discarded"; draftId: string; draftVersion: number }
  | { kind: "refused" }
  | { kind: "unconfirmed"; message: string };

export type RecoveryDiscardResult = "discarded" | "changed" | "unconfirmed";

export type CareerState = {
  preferences: DevicePreferences;
  preferenceStatus: string;
  ready: boolean;
  head: CareerHead | null;
  draft: CareerDraft | null;
  orderDraft: CareerDraft | null;
  orderError: string;
  orderRecoveryStatus: string;
  recovery: CareerDraft[];
  recoveryCleanupPending: boolean;
  error: string;
  /** Toolbar text derived from saveStatus; kept for display only. */
  status: string;
  /** Typed committed-workspace Save status, separate from recovery/preview/backup. */
  saveStatus: SaveStatus;
  /** Where Saves commit for this tab. */
  storageMode: StorageMode;
  /** Commits made in this tab's memory only since entering session mode. */
  sessionCommits: number;
  recoveryStatus: string;
  saving: boolean;
  durable: boolean;
  undoCount: number;
  redoCount: number;
  historyBoundary: boolean;
  /** Unresolved account deletion or pending local cleanup; null when none. */
  workspaceDeletion: WorkspaceDeletionStatus | null;
  /** A record Delete awaiting receipt resolution or explicit retry. */
  recordDeletion: RecordDeleteAttempt | null;
  recoveredRecordDeletion: Pick<
    RecordDeleteAttempt,
    "request" | "sectionId"
  > | null;
  /** Newest-first private versions of the active collection; null until loaded. */
  versions: VersionListItem[] | null;
  versionsError: string;
  resumeReview: ResumeReviewState | null;
  /** Latest deletion confirmed through a review, for feedback and focus. */
  deletedResume: {
    mode: ResumeReviewMode;
    resumeId: string;
    /** Resume listed after the deleted one, for focus. */
    nextId?: string;
    impact: ResumeImpact;
  } | null;
  /** The stored workspace is in an unsupported format. It is never written; the
   * owner can review its identity and delete it to start fresh. */
  blocked: {
    workspaceId: string;
    revision: number;
    generation: number;
    template: string | undefined;
    message: string;
    /** The stored document as read, for an optional raw download. */
    document: unknown;
  } | null;
  /** Set when this tab adopted a fresh workspace after deletion here or elsewhere. */
  workspaceReset: {
    source: "here" | "elsewhere";
    at: number;
    workspaceId: string;
  } | null;
};

/** Own one tab's committed content, independent form/order drafts, recovery scheduling, and bounded workspace history.
 * @example const controller = new CareerController(); await controller.initialize(); controller.dispose()
 */
export class CareerController {
  private state: CareerState = {
    preferences: { ...devicePreferenceDefaults },
    preferenceStatus: "",
    ready: false,
    head: null,
    draft: null,
    orderDraft: null,
    orderError: "",
    orderRecoveryStatus: "",
    recovery: [],
    recoveryCleanupPending: false,
    error: "",
    status: describeSaveStatus({ kind: "opening" }),
    saveStatus: { kind: "opening" },
    storageMode: "unavailable",
    sessionCommits: 0,
    recoveryStatus: "",
    saving: false,
    durable: false,
    undoCount: 0,
    redoCount: 0,
    historyBoundary: false,
    workspaceDeletion: null,
    recordDeletion: null,
    recoveredRecordDeletion: null,
    versions: null,
    versionsError: "",
    resumeReview: null,
    deletedResume: null,
    blocked: null,
    workspaceReset: null,
  };
  private listeners = new Set<() => void>();
  /** Incremented when this tab adopts a fresh workspace; queued recovery writes from before are dropped. */
  private workspaceEpoch = 0;
  /** True while a deletion is sent or resolved; recovery writes wait and resume on failure. */
  private deletionInFlight = false;
  private storage: CareerBackend | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private maxTimer: ReturnType<typeof setTimeout> | undefined;
  private channel: BroadcastChannel | null = null;
  private undo: Step[] = [];
  private redo: Step[] = [];
  private committedIds = new Set<string>();
  private saveListeners = new Set<(draftId: string) => void>();
  private pristineDraftIds = new Set<string>();
  private pendingRecovery: Partial<Record<CareerDraftTarget, CareerDraft>> = {};
  private recoveryRead = 0;
  private disposed = false;
  private closing: Promise<void> | null = null;
  private lifecycle = 0;
  private session = false;
  private refreshPending = false;
  private accountSync: AccountSync | null = null;
  private writeChain: Promise<void> = Promise.resolve();
  private recoveryRemovals = new Set<Promise<boolean>>();
  private pendingHistory: {
    direction: "undo" | "redo";
    step: ScopeStep;
    request: SaveRequest;
  } | null = null;
  private pendingRecordHistory: RecordHistoryRequest | null = null;
  private resumeAttempt: ResumeAttempt | null = null;
  private pendingRestore: {
    step: ScopeStep;
    request: ResumeRestoreRequest;
  } | null = null;
  /** Retained deletions this tab's history references, with their lock releases. */
  private bundles = new Map<string, () => void>();
  private versionRead = 0;
  private recordRecoveryTimer: ReturnType<typeof setTimeout> | undefined;

  /** Owner kind for status wording before (or without) an open backend. */
  private get owner(): "guest" | "account" {
    return this.options.owner ?? "guest";
  }

  constructor(private readonly options: CareerControllerOptions = {}) {}

  private preferenceVersion = 0;
  private preferencesLoaded = false;
  private preferenceWrites: Promise<void> = Promise.resolve();

  /** Apply immediate browser preferences, serializing durable writes without workspace history.
   * @param patch Valid preference changes, or no changes to retry persistence.
   * @returns Completion; failures retain current-tab values with retry feedback.
   * @example await controller.changePreferences({ livePreview: false })
   */
  async changePreferences(
    patch: Partial<DevicePreferences> = {},
  ): Promise<void> {
    const preferences = devicePreferencesSchema.parse({
      ...this.state.preferences,
      ...patch,
    });
    const version = ++this.preferenceVersion;
    this.publish({
      preferences,
      preferenceStatus: "Saving browser preferences...",
    });
    this.preferenceWrites = this.preferenceWrites
      .catch(() => {})
      .then(async () => {
        try {
          if (!this.storage) throw new Error("Browser storage is unavailable.");
          await this.storage.writeDevicePreferences(
            writeDevicePreferences(preferences),
          );
          this.preferencesLoaded = true;
          if (!this.disposed && version === this.preferenceVersion)
            this.publish({ preferenceStatus: "Browser preferences saved." });
        } catch (error) {
          if (!this.disposed && version === this.preferenceVersion)
            this.publish({
              preferenceStatus: `Preferences apply in this tab only. Retry saving. ${errorMessage(error)}`,
            });
        }
      });
    await this.preferenceWrites;
  }

  /** Run noncritical cleanup without disabling editing or tab notifications.
   * @returns Maintenance completion; errors are exposed and retried on next load/save.
   * @example await this.maintain()
   */
  private async maintain(): Promise<void> {
    if (!(await this.retryRecoveryCleanup())) return;
    try {
      if (this.preferencesLoaded) await this.storage?.pruneCompleted();
    } catch (error) {
      this.publish({
        error: `Storage maintenance needs retry. ${errorMessage(error)}`,
      });
    }
  }

  /** Retry only previously confirmed, version-specific recovery removals.
   * @returns True when all pending intents are cleaned up.
   * @example await controller.retryRecoveryCleanup()
   */
  async retryRecoveryCleanup(): Promise<boolean> {
    try {
      await this.storage?.retryDraftCleanup();
      this.publish({ recoveryCleanupPending: false });
      return true;
    } catch {
      this.publish({ recoveryCleanupPending: true });
      return false;
    }
  }

  /** Observe a confirmed discard's physical cleanup through disposal.
   * @param finished True after removal, false when the durable intent needs retry.
   * @returns No value.
   * @example this.watchRecoveryCleanup(removal.finished)
   */
  private watchRecoveryCleanup(finished: Promise<boolean>): void {
    this.recoveryRemovals.add(finished);
    void finished.then((removed) => {
      this.recoveryRemovals.delete(finished);
      if (!removed) this.publish({ recoveryCleanupPending: true });
    });
  }

  /** Merge durable drafts with interrupted receipt requests without hiding newer edits.
   * Stored drafts without changes are removed instead of offered.
   * @returns Unresolved versions for recovery discovery; no automatic restoration or commit.
   * @example const recovery = await this.readRecovery()
   */
  private async readRecovery(): Promise<CareerDraft[]> {
    if (!this.storage) return [];
    const drafts: CareerDraft[] = [];
    for (const draft of await this.storage.drafts()) {
      if (hasDraftChanges(draft)) drafts.push(draft);
      // Earlier releases stored reverted edits; a failed removal retries on the next read.
      else
        await this.storage
          .removeUnchangedDraft(draft.draftId, draft.draftVersion)
          .catch(() => {});
    }
    for (const draft of await this.storage.uncertainDrafts()) {
      if (!drafts.some((item) => item.draftId === draft.draftId))
        drafts.push(draft);
    }
    return drafts;
  }

  /** Read the stable snapshot for useSyncExternalStore.
   * @returns {CareerState} Current immutable published state.
   * @example controller.getSnapshot()
   */
  getSnapshot = (): CareerState => this.state;

  /** Report whether a form has stored or edited values without comparing its payload.
   * @param draft Open form version.
   * @returns True once the form has been edited or restored.
   * @example controller.hasPreviewDraft(state.draft)
   */
  hasPreviewDraft = (draft: CareerDraft | null) =>
    Boolean(draft && !this.pristineDraftIds.has(draft.draftId));

  /** Subscribe to controller state changes.
   * @param listener Callback invoked after publication.
   * @returns Cleanup function removing the subscription.
   * @example const unsubscribe = controller.subscribe(render)
   */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Observe confirmed durable Saves; tab-only Saves are not reported.
   * @param listener Receives the ID of each draft whose values were committed.
   * @returns Cleanup function removing the listener.
   * @example const stop = controller.onSaved((draftId) => staged.delete(draftId))
   */
  onSaved = (listener: (draftId: string) => void): (() => void) => {
    this.saveListeners.add(listener);
    return () => this.saveListeners.delete(listener);
  };

  /** Read stored Career proposal progress for the open workspace.
   * @returns {Promise<CareerProposalWork[]>} Stored progress; rejects when browser storage is unavailable.
   * @example await controller.proposalWork()
   */
  async proposalWork(): Promise<CareerProposalWork[]> {
    const { head } = this.state;
    if (!this.storage || !head) throw new Error("Storage unavailable.");
    return this.storage.proposalWork(head);
  }

  /** Store Career proposal progress without touching drafts or saved content.
   * @param work Complete progress of one proposal.
   * @returns {Promise<void>} Durable completion; rejects when it stays only in this tab.
   * @example await controller.saveProposalWork(work)
   */
  async saveProposalWork(work: CareerProposalWork): Promise<void> {
    if (!this.storage) throw new Error("Storage unavailable.");
    await this.storage.saveProposalWork(work);
  }

  /** Remove stored Career proposal progress.
   * @param id Proposal ID.
   * @returns {Promise<void>} Durable completion.
   * @example await controller.removeProposalWork(id)
   */
  async removeProposalWork(id: string): Promise<void> {
    await this.storage?.removeProposalWork(id);
  }

  /** Publish changed fields and current history bounds.
   * @param patch State changes.
   * @returns {void} No value.
   * @example this.publish({ error: "Save failed" })
   */
  private publish(patch: Partial<CareerState>): void {
    if (this.disposed) return;
    this.state = {
      ...this.state,
      ...patch,
      ...(patch.saveStatus && !("status" in patch)
        ? {
            status: describeSaveStatus(
              patch.saveStatus,
              this.storage?.kind ?? this.owner,
            ),
          }
        : {}),
      undoCount: this.undo.length,
      redoCount: this.redo.length,
    };
    this.listeners.forEach((listener) => listener());
    this.settleBundles();
  }

  /** Forget history and unresolved history work when its generation ends.
   * @returns {void} No value; publication retires the dropped deletions.
   * @example this.clearHistory()
   */
  private clearHistory(): void {
    this.undo = [];
    this.redo = [];
    this.pendingHistory = null;
    this.pendingRestore = null;
    this.resumeAttempt = null;
    this.committedIds.clear();
    this.detailAttempts.clear();
    this.versionRead++;
    this.state = {
      ...this.state,
      versions: null,
      versionsError: "",
      resumeReview: null,
    };
  }

  /** Select one independent editing lane without copying its state.
   * @param target Form or section entry-order draft.
   * @returns Current draft, or null for an unopened lane.
   * @example this.draftFor("order")
   */
  private draftFor(target: CareerDraftTarget): CareerDraft | null {
    return target === "order" ? this.state.orderDraft : this.state.draft;
  }

  /** Publish lane-local draft diagnostics alongside shared committed/history state.
   * @param target Editing lane whose draft/error/recovery fields are updated.
   * @param patch State changes; committed head and saving status remain shared.
   * @returns No value; the other lane is preserved.
   * @example this.publishFor("order", { error: "Order Save failed" })
   */
  private publishFor(
    target: CareerDraftTarget,
    patch: Partial<CareerState>,
  ): void {
    if (target === "form") {
      this.publish(patch);
      return;
    }
    const { draft, error, recoveryStatus, ...shared } = patch;
    this.publish({
      ...shared,
      ...("draft" in patch ? { orderDraft: draft } : {}),
      ...("error" in patch ? { orderError: error } : {}),
      ...("recoveryStatus" in patch
        ? { orderRecoveryStatus: recoveryStatus }
        : {}),
    });
  }

  private capturing = false;
  /** Unanswered title or note changes by version and record, retried before newer ones. */
  private detailAttempts = new Map<string, VersionDetailRequest>();

  /** Capture one private version after the form and order guard has resolved.
   * @param resumeId Reviewed resume.
   * @param preview This workspace's worker coordinator.
   * @param progress Dialog progress listener.
   * @param entered Private title; stored with the capture.
   * @returns Confirmation text for the creation or a prior commitment. Throws on unavailable storage, stale output or uncertain dispatch.
   * @example await controller.createVersion(id,preview,setProgress,"Designer · Dec 23")
   */
  async createVersion(
    resumeId: string,
    preview: LivePreview,
    progress: (message: string) => void,
    entered: string,
  ): Promise<{ title: string; description?: string }> {
    const title = singleLine(entered);
    if (!versionTitleSchema.safeParse(title).success)
      throw new Error(
        `Enter a version title of up to ${VERSION_DETAIL_LIMITS.title} characters.`,
      );
    const { head } = this.state;
    const storage = this.storage;
    const eligible = () =>
      !this.disposed &&
      !this.session &&
      this.storage === storage &&
      this.state.durable &&
      !this.state.saving &&
      !this.state.workspaceDeletion &&
      !(
        this.state.saveStatus.kind === "failed" &&
        (this.state.error || this.state.orderError)
      ) &&
      !this.hasUnsavedChanges() &&
      ["durable", "account"].includes(this.state.storageMode) &&
      !["offline-cached", "unavailable", "saving", "opening"].includes(
        this.state.saveStatus.kind,
      );
    if (
      this.capturing ||
      !storage?.captureVersion ||
      !head?.collectionId ||
      !eligible()
    )
      throw new Error(
        "Finish saving to your account or browser storage before creating a version. Tab-only changes cannot be captured.",
      );
    this.capturing = true;
    try {
      const { workspaceId, collectionId, generation, revision } = head;
      if (storage.reconcileVersion) {
        progress("Checking the previous attempt…");
        const status = await storage.reconcileVersion(collectionId, resumeId);
        if (status === "committed") {
          this.versionsChanged();
          return {
            title: "Previous version created",
            description: "It keeps the title from that attempt.",
          };
        }
        if (status === "retired")
          throw new Error(
            "The previous attempt was retired without creating a version. Review the saved resume again.",
          );
      }
      progress("Preparing the saved PDF…");
      const { output, frozen } = await preview.requestCapture(
        this,
        head,
        resumeId,
      );
      const bytes = Uint8Array.from(output.bytes);
      const fingerprint = output.tag.fingerprint;
      const { snapshotSha256, pdfSha256 } = await versionDigests(
        frozen,
        bytes,
        fingerprint,
      );
      const current = this.state.head;
      if (
        !eligible() ||
        current?.collectionId !== collectionId ||
        current.generation !== generation ||
        current.workspaceId !== workspaceId ||
        (current !== head &&
          !sameReview(freezeResume(current.document, resumeId), frozen))
      )
        throw new Error(VERSION_CHANGED);
      const request = Object.freeze({
        operationId: crypto.randomUUID(),
        workspaceId,
        collectionId,
        generation,
        revision,
        resumeId,
        snapshotSha256,
        pdfSha256,
        fingerprint,
        title,
        pdfBaseFilename: frozen.pdfBaseFilename,
      });
      progress("Storing the private version…");
      await storage.captureVersion(
        Object.freeze({
          request,
          snapshot: frozen.snapshot,
          pdf: new Blob([bytes], { type: "application/pdf" }),
        }),
      );
      this.versionsChanged();
      return { title: "Private version created" };
    } finally {
      this.capturing = false;
    }
  }

  /** Read the active collection's private versions for Overview and comparison.
   * @returns {Promise<void>} Completion; failures are published in `versionsError`.
   * @example await controller.loadVersions()
   */
  async loadVersions(): Promise<void> {
    const { storage } = this;
    const read = ++this.versionRead;
    const publish = (patch: Partial<CareerState>) => {
      if (read === this.versionRead) this.publish(patch);
    };
    if (!storage?.listVersions || !this.state.durable)
      return publish({ versions: [], versionsError: "" });
    try {
      publish({ versions: await storage.listVersions(), versionsError: "" });
    } catch (error) {
      publish({
        versionsError:
          saveFailureReason(error) === "offline"
            ? "Versions could not be loaded. Check your connection and try again."
            : errorMessage(error),
      });
    }
  }

  /** Refresh versions here and in this owner's other tabs.
   * @returns {void} No value.
   * @example this.versionsChanged()
   */
  private versionsChanged(): void {
    this.announce("versions");
    void this.loadVersions();
  }

  /** Read one stored version artifact.
   * @param version Listed version.
   * @param part Original PDF bytes, or the frozen resume content.
   * @returns PDF Blob or parsed snapshot. Throws when the version is no longer available.
   * @example const pdf = await controller.versionPart(version, "pdf")
   */
  async versionPart(version: VersionMetadata, part: "pdf"): Promise<Blob>;
  async versionPart(
    version: VersionMetadata,
    part: "snapshot",
  ): Promise<VersionSnapshot>;
  async versionPart(
    version: VersionMetadata,
    part: "pdf" | "snapshot",
  ): Promise<Blob | VersionSnapshot> {
    let value;
    try {
      value = await this.storage?.versionPart?.(version, part);
    } catch (error) {
      if (saveFailureReason(error) === "offline")
        throw new Error(
          "This version could not be loaded. Check your connection and try again.",
        );
      throw error;
    }
    if (!value) throw new Error("This version is no longer available.");
    return typeof value === "string"
      ? (JSON.parse(value) as VersionSnapshot)
      : value;
  }

  /** Resolve a version's download name, without the optional capture date.
   * @param version Listed version.
   * @returns {Promise<string>} Captured base, or one from the frozen names for a version that predates filenames. Throws when that snapshot cannot be read.
   * @example await controller.versionPdfBase(version) // "Ana-Souza-Application"
   */
  async versionPdfBase(version: VersionMetadata): Promise<string> {
    return (
      version.pdfBaseFilename ??
      snapshotPdfBase(await this.versionPart(version, "snapshot"))
    );
  }

  /** Read one version's private title and notes.
   * @param version Listed version.
   * @returns {Promise<VersionDetails>} Details with notes newest first. Throws when the version is no longer available.
   * @example const { notes } = await controller.versionDetails(version)
   */
  async versionDetails(version: VersionMetadata): Promise<VersionDetails> {
    let details;
    try {
      details = await this.storage?.versionDetails?.(version);
    } catch (error) {
      if (saveFailureReason(error) === "offline")
        throw new Error(
          "Notes could not be loaded. Check your connection and try again.",
        );
      throw error;
    }
    if (!details) throw new Error(VERSION_UNAVAILABLE);
    return details;
  }

  /** Commit one title or note change. It never touches the capture, Save history or drafts.
   * An unanswered change is resent with its original request before a different change to
   * the same title or note, so a lost response cannot apply twice or add a second note.
   * @param version Listed version.
   * @param change Normalized change with the revision the user saw.
   * @returns {Promise<VersionDetails>} Details after storage confirms the change; rejects with a message to show. Any rejection by storage reloads the list first.
   * @example await controller.changeVersionDetails(version, { kind: "rename", title, revision: version.titleRevision })
   */
  async changeVersionDetails(
    version: VersionMetadata,
    change: VersionDetailChange,
  ): Promise<VersionDetails> {
    const { head, durable } = this.state;
    const { storage } = this;
    if (!storage?.changeVersionDetails || !head || !durable)
      throw new Error("Version storage is unavailable.");
    const { workspaceId, generation, revision } = head;
    const { versionId, collectionId, resumeId } = version;
    const record = JSON.stringify([
      collectionId,
      versionId,
      "noteId" in change ? change.noteId : "title",
    ]);
    const send = async (request: VersionDetailRequest) => {
      this.detailAttempts.set(record, request);
      try {
        const details = await storage.changeVersionDetails!(request);
        this.detailAttempts.delete(record);
        return details;
      } catch (error) {
        // Any other rejection proves that this request never commits.
        if (!["offline", "session"].includes(saveFailureReason(error)))
          this.detailAttempts.delete(record);
        throw error;
      }
    };
    const pending = this.detailAttempts.get(record);
    let next = change;
    let details: VersionDetails | undefined;
    try {
      // The same text with a newer revision is a new decision: the user has
      // seen a later saved value and is replacing it.
      if (pending && canonicalJson(pending.change) === canonicalJson(change))
        details = await send(pending);
      else if (pending)
        try {
          await send(pending);
          next = followDetailChange(pending.change, change);
        } catch (error) {
          if (this.detailAttempts.has(record)) throw error;
        }
      details ??= await send({
        operationId: crypto.randomUUID(),
        versionId,
        collectionId,
        resumeId,
        workspaceId,
        generation,
        revision,
        change: next,
      });
    } catch (error) {
      const reason = saveFailureReason(error);
      if (reason === "offline")
        throw new Error(
          "Your account has not confirmed this change. Check your connection and try again.",
        );
      // A rejected change means that the list may be out of date.
      if (reason !== "session") await this.loadVersions();
      throw error;
    }
    this.announce("versions");
    await this.loadVersions();
    return details;
  }

  /** Permanently delete one private version. Repeating an unconfirmed deletion is safe.
   * @param version Listed version.
   * @returns {Promise<void>} Completion after storage confirms it; rejects with a message to show.
   * @example await controller.deleteVersion(version)
   */
  async deleteVersion(version: VersionMetadata): Promise<void> {
    const { head } = this.state;
    if (!this.storage?.deleteVersion || !head)
      throw new Error("Version storage is unavailable.");
    const { workspaceId, generation, revision } = head;
    const { versionId, collectionId, resumeId } = version;
    try {
      await this.storage.deleteVersion({
        versionId,
        collectionId,
        resumeId,
        workspaceId,
        generation,
        revision,
      });
    } catch (error) {
      if (saveFailureReason(error) === "offline")
        throw new Error(
          "Your account has not confirmed the deletion. Check your connection and try again.",
        );
      throw error;
    }
    this.announce("versions");
    await this.loadVersions();
  }

  /** Detect unsaved changes in either independently saved lane.
   * @returns True when a form or order differs from its own baseline.
   * @example controller.hasUnsavedChanges()
   */
  hasUnsavedChanges(): boolean {
    return this.isDirty("form") || this.isDirty("order");
  }

  /** Identify drafts that must resolve before a destination or workspace action.
   * @param next Destination scope; omitted for history/replacement/workspace-wide actions.
   * @returns Form then order targets; same-section entry navigation retains order. Data retains all drafts; device panels retain ordinary editor drafts but guard departure from Settings workspace forms.
   * @example controller.navigationTargets(`entry/${entry.id}`)
   */
  navigationTargets(next?: string): CareerDraftTarget[] {
    const targets: CareerDraftTarget[] = [];
    // Recovery/export is a safe utility destination, not a draft resolution.
    const panel = next ? settingsPanel(next) : null;
    const settingsForm = ["languages", "defaults"].includes(
      this.state.draft?.scope ?? "",
    );
    if (
      next === "backups" ||
      panel === "data" ||
      (panel && !["languages", "defaults"].includes(panel) && !settingsForm)
    )
      return targets;
    if (next) next = destinationScope(next) ?? next;
    const sameSelection =
      next?.startsWith("resume-content/") &&
      this.state.draft?.scope ===
        next.replace(/^resume-content\//, "selection/");
    if (this.state.draft && this.state.draft.scope !== next && !sameSelection)
      targets.push("form");
    const order = this.state.orderDraft;
    if (order) {
      const sectionId = order.scope.split("/")[1];
      const section = this.state.head?.document.sections.find(
        (item) => item.id === sectionId,
      );
      const retainsOrder =
        next === `list/${sectionId}` ||
        next === order.scope ||
        Boolean(
          next &&
          section?.entries.some((entry) => next === `entry/${entry.id}`),
        );
      if (!retainsOrder) targets.push("order");
    }
    return targets;
  }

  /** Open durable guest state and discover unresolved recovery without restoring it automatically.
   * @returns {Promise<void>} Readiness; storage failures retain an explicitly unsaved memory workspace.
   * @example await controller.initialize()
   */
  async initialize(): Promise<void> {
    if (this.storage && !this.disposed) return;
    this.disposed = false;
    const lifecycle = ++this.lifecycle;
    try {
      if (this.closing) {
        await this.closing;
        if (this.disposed || lifecycle !== this.lifecycle) return;
        this.closing = null;
      }
      const storage: CareerBackend = await (
        this.options.openBackend ?? openCareerStorage
      )();
      if (this.disposed || lifecycle !== this.lifecycle) {
        storage.close();
        return;
      }
      this.storage = storage;
      this.preferencesLoaded = false;
      let head: CareerHead;
      let offlineStart = false;
      try {
        head = await storage.load(createCareerDocument());
      } catch (error) {
        // An unreachable account server opens the last server-confirmed head cached
        // on this device, disclosed as possibly stale; Saves wait for reconnection.
        const cached =
          saveFailureReason(error) === "offline"
            ? await storage.cachedHead?.()
            : undefined;
        if (!cached) throw error;
        head = cached;
        offlineStart = true;
      }
      if (this.disposed || lifecycle !== this.lifecycle) {
        storage.close();
        return;
      }
      // Install coordination before fallible maintenance.
      this.channel?.close();
      this.channel = new BroadcastChannel(storage.channelName);
      this.channel.onmessage = (event: MessageEvent<unknown>) =>
        this.receive(event.data);
      this.accountSync?.stop();
      this.accountSync =
        storage.kind === "account" && storage.check
          ? new AccountSync({
              lockName: `${storage.channelName}-sync`,
              check: () => this.refresh("remote"),
              announce: (at) => this.announce("checked", at),
            })
          : null;
      try {
        this.publish({
          preferences: readDevicePreferences(
            await storage.readDevicePreferences(),
          ),
        });
        this.preferencesLoaded = true;
      } catch (error) {
        this.publish({
          preferenceStatus: `Device preferences could not be loaded. Defaults are active. ${errorMessage(error)}`,
        });
      }
      await this.maintain();
      const recovery = await this.readRecovery();
      if (this.disposed || lifecycle !== this.lifecycle) {
        storage.close();
        return;
      }
      this.publish({
        ready: true,
        head,
        recovery,
        durable: true,
        storageMode: storage.kind === "account" ? "account" : "durable",
        saveStatus: offlineStart
          ? { kind: "offline-cached", revision: head.revision }
          : { kind: "saved", revision: head.revision },
      });
      this.accountSync?.start(offlineStart ? undefined : Date.now());
      if (!offlineStart) {
        await this.resolvePendingDeletions();
        await this.reconcilePending();
      }
      await this.recoverRecordDeletion();
      if (!offlineStart) await this.retireBundles();
    } catch (error) {
      if (this.disposed || lifecycle !== this.lifecycle) return;
      if (
        (!this.state.head || this.state.blocked) &&
        error instanceof UnsupportedWorkspaceError &&
        error.identity &&
        this.storage
      ) {
        // Keep storage open only for a reviewed deletion; nothing else reads or writes it.
        const identity = error.identity;
        this.publish({
          ready: true,
          head: {
            key: "guest",
            workspaceId: crypto.randomUUID(),
            revision: 0,
            generation: 0,
            document: createCareerDocument(),
          },
          blocked: {
            ...identity,
            template: error.template,
            message: error.message,
            document: error.document,
          },
          saveStatus: { kind: "unavailable", reason: "unsupported" },
          storageMode: "unavailable",
          error: error.message,
          durable: false,
        });
        return;
      }
      if (!this.state.head) {
        // Never pair the memory fallback head with an open durable store.
        this.storage?.close();
        this.storage = null;
        this.channel?.close();
        this.channel = null;
        this.accountSync?.stop();
        this.accountSync = null;
        this.publish({
          ready: true,
          head: {
            key: "guest",
            workspaceId: crypto.randomUUID(),
            revision: 0,
            generation: 0,
            document: createCareerDocument(),
          },
          saveStatus: {
            kind: "unavailable",
            reason:
              error instanceof UnsupportedWorkspaceError
                ? "unsupported"
                : this.owner === "account"
                  ? "account"
                  : "storage",
          },
          storageMode: "unavailable",
          error: errorMessage(error),
          durable: false,
        });
      } else this.publish({ error: errorMessage(error) });
    }
  }

  /** Handle one cross-tab notification; any notice of newer state triggers a local refresh.
   * @param data Message payload from another tab of the same owner.
   * @returns {void} No value.
   */
  private receive(data: unknown): void {
    const message = data as Partial<TabMessage> | null;
    if (message?.type === "recovery") {
      void this.reloadRecovery();
      return;
    }
    if (message?.type === "versions") {
      if (this.state.versions) void this.loadVersions();
      return;
    }
    if (
      message &&
      (message.type === "saved" || message.type === "checked") &&
      typeof message.at === "number"
    ) {
      this.accountSync?.observe(message.at);
      const head = this.state.head;
      if (
        head &&
        head.revision === message.revision &&
        head.generation === message.generation
      )
        return;
    }
    void this.refresh("local");
  }

  /** Notify this owner's other tabs; saved/checked notices also share account freshness.
   * @param type Notification kind.
   * @param at Completion time for saved/checked notices.
   * @returns {void} No value.
   */
  private announce(type: TabMessage["type"], at = Date.now()): void {
    const head = this.state.head;
    const message: TabMessage =
      type === "recovery" || type === "versions"
        ? { type }
        : type === "replaced" || type === "reset" || !head
          ? { type: type === "reset" ? "reset" : "replaced" }
          : { type, at, revision: head.revision, generation: head.generation };
    try {
      this.channel?.postMessage(message);
    } catch {}
  }

  /** Request a cost-bounded freshness check for a focus, visibility, reconnect, or input event.
   * Guests reread local IndexedDB on focus/visibility (no network). Accounts apply the shared
   * sync bounds; a reconnect also resolves pending account Saves through operation status.
   * @param reason Trigger.
   * @returns {Promise<void>} Completion; never throws.
   * @example void controller.sync("focus")
   */
  async sync(reason: AccountSyncReason): Promise<void> {
    if (!this.accountSync) {
      if (reason === "focus" || reason === "visible") await this.refresh();
      return;
    }
    if (reason === "focus" || reason === "visible") await this.reloadRecovery();
    await this.accountSync.request(reason);
    if (reason === "online") {
      await this.reconcilePending();
      await this.recoverRecordDeletion();
      if (!this.state.resumeReview) await this.resolveResumeAttempt();
    }
  }

  /** Record owner input so idle tabs pause periodic account checks and resume on return.
   * @returns {void} No value.
   * @example controller.activity()
   */
  activity(): void {
    this.accountSync?.activity();
  }

  /** Read committed state for a refresh without transferring unchanged account documents.
   * @param source Local cache/IndexedDB, or a conditional server check.
   * @returns Newer or current head, or null when the account head is unchanged.
   */
  private async readHead(source: RefreshSource): Promise<CareerHead | null> {
    const storage = this.storage!;
    const known = this.state.head;
    if (!storage.check || !known) return storage.load();
    if (source === "local") {
      const cached = await storage.cachedHead?.();
      // A server-confirmed fresh workspace cached by another tab after deletion.
      if (
        cached &&
        cached.workspaceId !== known.workspaceId &&
        cached.generation > known.generation
      )
        return cached;
      if (cached && cached.workspaceId === known.workspaceId) {
        if (
          cached.generation === known.generation &&
          cached.revision === known.revision
        )
          return null;
        if (
          cached.generation > known.generation ||
          (cached.generation === known.generation &&
            cached.revision > known.revision)
        )
          return cached;
      }
    }
    const result = await storage.check(known);
    return result === "unchanged" ? null : result;
  }

  /** Recheck committed state on tab notifications, focus, or account sync without replacing a local draft.
   * @param source "local" reads this browser only (cached account head, or guest IndexedDB);
   * "remote" performs a conditional account check. Guests always read IndexedDB.
   * @returns {Promise<boolean>} True when committed state was read; same-scope differences remain recoverable and visible.
   * @example await controller.refresh()
   */
  async refresh(source: RefreshSource = "remote"): Promise<boolean> {
    if (!this.storage || this.session) return false;
    if (this.state.saving) {
      // Apply other-tab notifications after the local Save settles.
      this.refreshPending = true;
      return false;
    }
    this.refreshPending = false;
    try {
      const head = await this.readHead(source);
      if (this.disposed) return false;
      await this.reloadRecovery();
      if (this.disposed) return false;
      if (!head) {
        if (this.state.saveStatus.kind === "offline-cached" && this.state.head)
          this.publish({
            saveStatus: { kind: "saved", revision: this.state.head.revision },
          });
        return true;
      }
      // Only deletion changes the workspace ID: this tab's drafts, history, and
      // pending work belong to deleted data and must not reach the fresh workspace.
      if (
        this.state.head &&
        head.workspaceId !== this.state.head.workspaceId &&
        head.generation > this.state.head.generation
      ) {
        await this.adoptFreshWorkspace(head, "elsewhere");
        return true;
      }
      if (
        this.state.head &&
        (head.generation < this.state.head.generation ||
          (head.generation === this.state.head.generation &&
            head.revision < this.state.head.revision))
      )
        return true;
      const advanced =
        !this.state.head ||
        head.generation !== this.state.head.generation ||
        head.revision !== this.state.head.revision;
      if (head.generation !== this.state.head?.generation) {
        this.clearHistory();
      }
      this.publish({
        head,
        ...(advanced
          ? {
              saveStatus: { kind: "remote-update", revision: head.revision },
              historyBoundary:
                head.generation === this.state.head?.generation &&
                this.state.historyBoundary,
            }
          : this.state.saveStatus.kind === "offline-cached"
            ? { saveStatus: { kind: "saved", revision: head.revision } }
            : {}),
      });
      for (const target of ["form", "order"] as const) {
        const draft = this.draftFor(target);
        if (draft && draftConflict(head, draft)) {
          this.publishFor(target, {
            error:
              target === "order"
                ? "Saved entry order changed. Your pending order is retained until you choose which order to keep."
                : "Committed content changed. Your draft is retained until you choose which version to keep.",
          });
        }
      }
      return true;
    } catch (error) {
      const reason = saveFailureReason(error);
      if (reason === "session") this.accountSync?.pause();
      // Background account checks stay quiet offline; Saves report their own status.
      if (reason !== "offline" && reason !== "session")
        this.publish({ error: errorMessage(error) });
      return false;
    }
  }

  /** Resolve pending account Saves after reconnecting or opening, without resending them.
   * Each draft carrying a prepared operation ID is looked up once: a receipt matching its
   * request hash is recorded and acknowledged, removing that exact draft version; an unknown
   * outcome stays pending for an explicit Retry save. No request is sent when nothing is pending.
   * @returns {Promise<number>} Number of Saves the server confirmed.
   * @example await controller.reconcilePending()
   */
  async reconcilePending(): Promise<number> {
    const storage = this.storage;
    if (
      !storage?.operationStatus ||
      !storage.resolveCommitted ||
      this.session ||
      this.state.saving
    )
      return 0;
    const pending = new Map<string, CareerDraft>();
    for (const draft of [
      this.state.draft,
      this.state.orderDraft,
      ...this.state.recovery,
    ])
      if (draft?.operationId && draft.fingerprint)
        pending.set(draft.operationId, draft);
    let resolved = 0;
    for (const draft of pending.values()) {
      const operationId = draft.operationId!;
      let status;
      try {
        status = await storage.operationStatus(operationId);
      } catch {
        return resolved;
      }
      if (
        this.disposed ||
        status.status !== "committed" ||
        status.kind !== "save" ||
        status.requestHash !== (await sha256(draft.fingerprint!))
      )
        continue;
      try {
        await storage.resolveCommitted(operationId, status.result);
      } catch {
        continue;
      }
      resolved++;
      for (const target of ["form", "order"] as const) {
        const lane = this.draftFor(target);
        if (
          lane?.operationId === operationId &&
          lane.draftVersion === draft.draftVersion
        )
          this.publishFor(target, { draft: null, error: "" });
      }
      this.publish({
        recovery: this.state.recovery.filter(
          (item) => item.operationId !== operationId,
        ),
      });
    }
    if (resolved > 0 && (await this.refresh("remote"))) {
      this.accountSync?.observe(Date.now());
      if (this.state.head)
        this.publish({
          saveStatus: { kind: "saved", revision: this.state.head.revision },
        });
    }
    return resolved;
  }

  /** Start a clean editing scope; callers must resolve an existing dirty scope first.
   * @param scope Existing scope path.
   * @param target Independent form or section entry-order lane (default form).
   * @param refreshPristine Reread the saved values after a stored draft was discarded.
   * @returns {void} Opens an uncommitted draft without history or committed writes.
   * @example controller.open("profile")
   */
  open(
    scope: string,
    target: CareerDraftTarget = "form",
    refreshPristine = false,
  ): void {
    const head = this.state.head;
    const current = this.draftFor(target);
    if (
      !head ||
      (current &&
        (!refreshPristine ||
          current.scope !== scope ||
          !this.pristineDraftIds.has(current.draftId)))
    )
      return;
    if (target === "order" && !scope.startsWith("entries/")) {
      this.publishFor(target, {
        error: "Entry-order drafts require an entries scope.",
      });
      return;
    }
    const draft = this.pristineDraft(head, scope);
    if (!draft) {
      this.publishFor(target, {
        error: "Record not found. Return to Career details.",
      });
      return;
    }
    if (current) this.pristineDraftIds.delete(current.draftId);
    this.publishFor(target, {
      draft,
      error: "",
      recoveryStatus: "No unsaved changes",
    });
  }

  /** Open the reviewed AI suggestions as one unsaved Career update.
   * @param parts Records and their proposed values, in dependency order.
   * @returns {string | null} The draft's scope, or null when another draft is open, a record is missing, or the values cannot be saved.
   * @example const scope = controller.openCareerUpdate(update.parts)
   */
  openCareerUpdate(parts: CareerUpdatePart[]): string | null {
    const { head, draft, saving } = this.state;
    if (!head || saving || (draft && this.isDirty())) return null;
    const scope = `career-update/${crypto.randomUUID()}`;
    const baseline = structuredClone(readScope(head.document, scope, parts));
    if (baseline === undefined) {
      this.publish({
        error: "A record changed. Review the suggestions again.",
      });
      return null;
    }
    try {
      applyScope(head.document, scope, parts);
    } catch (error) {
      this.publish({ error: errorMessage(error) });
      return null;
    }
    if (draft) this.pristineDraftIds.delete(draft.draftId);
    this.publish({
      draft: {
        draftId: crypto.randomUUID(),
        draftVersion: 1,
        workspaceId: head.workspaceId,
        scope,
        baseline,
        baselineRevision: head.revision,
        generation: head.generation,
        values: baseline,
      },
      error: "",
    });
    this.change(parts);
    return scope;
  }

  /** Create an untouched draft of one scope without publishing it.
   * @param head Committed workspace that supplies the baseline.
   * @param scope Existing scope path.
   * @returns A draft equal to its baseline, or null when the record is missing.
   * @example const draft = this.pristineDraft(head, "profile")
   */
  private pristineDraft(head: CareerHead, scope: string): CareerDraft | null {
    const baseline = structuredClone(readScope(head.document, scope));
    if (baseline === undefined) return null;
    const draftId = crypto.randomUUID();
    this.pristineDraftIds.add(draftId);
    return {
      draftId,
      draftVersion: 1,
      workspaceId: head.workspaceId,
      scope,
      baseline,
      baselineRevision: head.revision,
      generation: head.generation,
      values: structuredClone(baseline),
      wordingLanguage: recoveryWordingLanguage(head, scope),
    };
  }

  /** Update only form values and schedule separate recovery; never mutate committed content or history.
   * @param values New draft values, including temporarily malformed input.
   * @param target Draft to update; the other lane is unchanged (default form).
   * @returns {void} Published uncommitted draft.
   * @example controller.change({ ...draft.values, name: "Engineer" })
   */
  change(values: unknown, target: CareerDraftTarget = "form"): void {
    const draft = this.draftFor(target);
    if (!draft) return;
    if (
      draft.scope.startsWith("resume-layout/") &&
      values &&
      typeof values === "object" &&
      !("defaults" in values) &&
      resumeLayoutSchema.safeParse(draft.baseline).success
    )
      values = { ...values, defaults: layoutDefaults(draft.baseline) };
    this.pristineDraftIds.delete(draft.draftId);
    const changed = {
      ...draft,
      draftVersion: draft.draftVersion + 1,
      values: structuredClone(values),
      operationId: undefined,
      fingerprint: undefined,
    };
    this.pendingRecovery[target] = changed;
    this.publishFor(target, {
      draft: changed,
      recoveryStatus: "Recovery pending · workspace not saved",
      error: "",
    });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.flushRecovery();
    }, 500);
    this.maxTimer ??= setTimeout(() => {
      void this.flushRecovery();
    }, 2000);
  }

  /** Detect unsaved scope changes.
   * @param target Draft to compare with its own baseline (default form).
   * @returns {boolean} True when current values differ from the committed baseline.
   * @example controller.isDirty()
   */
  isDirty(target: CareerDraftTarget = "form"): boolean {
    const draft = this.draftFor(target);
    if (draft?.scope.startsWith("resume-layout/"))
      return !sameLayout(draft.values, draft.baseline);
    return Boolean(
      draft && !sameScopedValues(draft.scope, draft.values, draft.baseline),
    );
  }

  /** Flush the captured draft version serially, removing its stored version when edits were reverted; announce recovery failures without false save status.
   * @returns {Promise<void>} Recovery attempt completion; failures remain visible with values in memory.
   * @example await controller.flushRecovery()
   */
  async flushRecovery(): Promise<void> {
    clearTimeout(this.timer);
    clearTimeout(this.maxTimer);
    this.timer = undefined;
    this.maxTimer = undefined;
    // A deletion in flight resumes recovery when it fails; edits stay in memory meanwhile.
    if (this.deletionInFlight) return;
    const captured = (["form", "order"] as const).flatMap((target) => {
      const draft = this.draftFor(target);
      const pending = this.pendingRecovery[target];
      return draft &&
        pending?.draftId === draft.draftId &&
        pending.draftVersion === draft.draftVersion
        ? [{ target, draft, pending }]
        : [];
    });
    // The writer's observed workspace fences writes from before a deletion.
    const workspaceId = this.state.head?.workspaceId;
    const epoch = this.workspaceEpoch;
    const write = async () => {
      for (const { target, draft, pending } of captured) {
        // A queued flush must not resurrect a draft resolved before its turn.
        if (
          epoch !== this.workspaceEpoch ||
          this.draftFor(target)?.draftId !== draft.draftId
        )
          continue;
        try {
          if (!this.storage || !workspaceId)
            throw new Error(
              "Browser storage unavailable. Newer edits have no durable recovery; export recovery and keep this tab open.",
            );
          const changed = hasDraftChanges(draft);
          if (changed)
            await this.storage.writeDraft(
              { ...draft, updatedAt: new Date().toISOString() },
              workspaceId,
            );
          else {
            await this.storage.removeUnchangedDraft(
              draft.draftId,
              draft.draftVersion,
              workspaceId,
            );
            this.recoveryRead++;
            this.publish({
              recovery: this.state.recovery.filter(
                (item) =>
                  item.draftId !== draft.draftId ||
                  item.draftVersion > draft.draftVersion,
              ),
            });
          }
          if (this.pendingRecovery[target] === pending)
            delete this.pendingRecovery[target];
          this.announce("recovery");
          const current = this.draftFor(target);
          if (
            current?.draftVersion === draft.draftVersion &&
            current.draftId === draft.draftId
          )
            this.publishFor(target, {
              recoveryStatus: changed
                ? `Recovery stored \u00b7 draft ${draft.draftVersion} \u00b7 workspace not saved`
                : "No changes to recover",
            });
        } catch (error) {
          // Another tab deleted this workspace's data: adopt the fresh workspace.
          if (saveFailureReason(error) === "replaced") {
            void this.refresh("local");
            continue;
          }
          this.publishFor(target, {
            error: errorMessage(error),
            recoveryStatus:
              "Recovery failed \u00b7 newer edits exist only in this tab. Export recovery.",
          });
        }
      }
    };
    this.writeChain = this.writeChain.then(write);
    await this.writeChain;
  }

  /** Resolve the exact open draft, then clean up its recovery independently.
   * @param target Only this lane is discarded (default form).
   * @param reopen Replace the discarded draft with the saved values in the same update, keeping its form open.
   * @returns Confirmation for the resolved version, or a retained/refused outcome.
   * @example const result = await controller.cancel()
   */
  async cancel(
    target: CareerDraftTarget = "form",
    reopen = false,
  ): Promise<DiscardResult> {
    const draft = this.draftFor(target);
    if (!draft || this.state.saving) return { kind: "refused" };
    const { draftId, draftVersion } = draft;
    const resolved = { kind: "discarded", draftId, draftVersion } as const;
    const close = () => {
      const current = this.draftFor(target);
      if (current?.draftId !== draftId || current.draftVersion !== draftVersion)
        return false;
      delete this.pendingRecovery[target];
      this.recoveryRead++;
      const { head } = this.state;
      this.publishFor(target, {
        draft: reopen && head ? this.pristineDraft(head, draft.scope) : null,
        error: "",
        recoveryStatus: "",
        recovery: this.state.recovery.filter(
          (item) =>
            item.draftId !== draftId || item.draftVersion > draftVersion,
        ),
      });
      return true;
    };
    if (this.pristineDraftIds.delete(draftId)) {
      close();
      return resolved;
    }
    clearTimeout(this.timer);
    clearTimeout(this.maxTimer);
    this.timer = undefined;
    this.maxTimer = undefined;
    this.publish({ saving: true });
    const confirmation = this.writeChain.then(
      async (): Promise<DiscardResult> => {
        try {
          const cleanup = this.storage
            ? await this.storage.confirmDraftDiscard(
                draftId,
                draftVersion,
                draft.operationId,
              )
            : null;
          if (cleanup) {
            this.watchRecoveryCleanup(cleanup.finished);
            this.announce("recovery");
          }
          if (close()) return resolved;
          this.publishFor(target, {
            error:
              "Newer edits were retained. Review them before discarding again.",
          });
          return { kind: "refused" };
        } catch (error) {
          const message = `Discard unconfirmed; draft retained. ${errorMessage(error)}`;
          this.publishFor(target, { error: message });
          return { kind: "unconfirmed", message };
        } finally {
          this.publish({ saving: false });
          clearTimeout(this.timer);
          this.timer = undefined;
          if (this.hasUnsavedChanges() && !this.disposed)
            this.timer = setTimeout(() => {
              void this.flushRecovery();
            }, 500);
        }
      },
    );
    this.writeChain = confirmation.then(() => {});
    return confirmation;
  }

  /** Save one scope as one atomic history step, retrying the same immutable operation after an uncertain response.
   * @param memory Explicit session-only choice when durable commit is unavailable.
   * @param target Only this lane is saved; the other draft/baseline is retained (default form).
   * @param reopen Replace the saved draft with the committed values in the same update, keeping its form open.
   * @returns {Promise<boolean>} True only after confirmed local completion (or explicit memory-only commit).
   * @example await controller.save()
   */
  async save(
    memory = false,
    target: CareerDraftTarget = "form",
    reopen = false,
  ): Promise<boolean> {
    const draft = this.draftFor(target);
    const head = this.state.head;
    if (!draft || !head || this.state.saving) return false;
    if (!this.isDirty(target)) {
      return (await this.cancel(target, reopen)).kind === "discarded";
    }
    this.publishFor(target, {
      saving: true,
      error: "",
      saveStatus: { kind: "saving" },
    });
    let cleanupPending = false;
    try {
      // A prepared request may already have committed (notably resume creation).
      // Its receipt must be checked before trying to apply that creation again.
      if (!draft.operationId && draftConflict(head, draft)?.wordingLanguage)
        throw new CareerStorageError(
          "conflict",
          "Review the recovered wording for this resume's language before saving.",
        );
      if (
        !draft.operationId &&
        !archiveBarrier(head.document, draft.scope, draft.values)
      )
        applyScope(head.document, draft.scope, draft.values);
      const operationId = draft.operationId ?? crypto.randomUUID();
      // Automatic publication ended; only a prepared request keeps its original field.
      const automaticResumeId = draft.operationId
        ? draft.automaticResumeId
        : undefined;
      const fingerprint =
        draft.fingerprint ?? scopeFingerprint({ ...draft, automaticResumeId });
      const captured = {
        ...draft,
        operationId,
        fingerprint,
        automaticResumeId,
      };
      this.publishFor(target, { draft: captured });
      const request: SaveRequest = {
        id: operationId,
        workspaceId: draft.workspaceId,
        generation: draft.generation,
        scope: draft.scope,
        baseline: draft.baseline,
        values: draft.values,
        draftId: draft.draftId,
        draftVersion: draft.draftVersion,
        fingerprint,
        baselineRevision: draft.baselineRevision,
        automaticResumeId,
      };
      let next: CareerHead;
      if (memory) {
        const decision = commitScopeRequest(head, request);
        if (!decision.ok)
          throw new CareerStorageError(decision.reason, decision.message);
        next = decision.head;
        this.session = true;
      } else {
        if (!this.storage || this.session)
          throw new CareerStorageError(
            "storage",
            "Durable Save unavailable. Export recovery or explicitly choose Save in this tab only.",
          );
        await this.flushRecovery();
        await this.storage.writeDraft(
          { ...captured, updatedAt: new Date().toISOString() },
          head.workspaceId,
        );
        await this.storage.prepare(
          request,
          !draft.operationId,
          head.workspaceId,
        );
        next = await this.storage.commit(operationId);
        try {
          await this.storage.acknowledge(operationId);
        } catch {
          // The commit is confirmed; the receipt stays protected and is
          // acknowledged on the next load. Report it as informational status.
          cleanupPending = true;
        }
      }
      if (!this.committedIds.has(operationId)) {
        const { scope, before, after } = historyStep(
          draft.scope,
          draft.baseline,
          draft.values,
          next.document,
        );
        this.addStep({
          scope,
          before,
          after,
          bytes: new TextEncoder().encode(JSON.stringify([before, after]))
            .byteLength,
        });
        this.committedIds.add(operationId);
        // Retries only need recent identities; keep the set bounded.
        while (this.committedIds.size > 1000)
          this.committedIds.delete(this.committedIds.values().next().value!);
      }
      const current = this.draftFor(target);
      const rebased =
        current &&
        current.draftId === draft.draftId &&
        current.draftVersion !== draft.draftVersion
          ? {
              ...current,
              baseline: structuredClone(draft.values),
              baselineRevision: next.revision,
              generation: next.generation,
              operationId: undefined,
              fingerprint: undefined,
            }
          : null;
      // Recovery may have flushed these edits before the durable Save completed.
      if (rebased && !memory) this.pendingRecovery[target] = rebased;
      this.publishFor(target, {
        head: next,
        draft:
          rebased ?? (reopen ? this.pristineDraft(next, draft.scope) : null),
        saveStatus: memory
          ? { kind: "session", revision: next.revision }
          : cleanupPending
            ? { kind: "cleanup-retry", revision: next.revision }
            : { kind: "saved", revision: next.revision },
        ...(memory
          ? {
              storageMode: this.storage
                ? ("session" as const)
                : ("unavailable" as const),
              sessionCommits: this.state.sessionCommits + 1,
            }
          : {}),
        recoveryStatus: "",
        recovery: this.state.recovery.filter(
          (item) => item.draftId !== draft.draftId,
        ),
      });
      if (rebased) await this.flushRecovery();
      if (!memory) {
        this.announce("saved");
        for (const listener of this.saveListeners) listener(draft.draftId);
        // An acknowledged Save proves the session and returns the current head.
        this.accountSync?.resume();
        this.accountSync?.observe(Date.now());
      }
      await this.maintain();
      return true;
    } catch (error) {
      const reason = saveFailureReason(error);
      // A rejected scope means newer committed content exists: read it once so both
      // versions can be compared. An invalid session pauses sync until sign-in.
      if (
        reason === "conflict" ||
        reason === "replaced" ||
        reason === "archived"
      )
        this.refreshPending = true;
      if (reason === "session") this.accountSync?.pause();
      this.publishFor(target, {
        error:
          target === "order"
            ? `Order Save not confirmed. Your pending order is retained. Export recovery from Settings › Data, or cancel this order and start again. ${errorMessage(error)}`
            : errorMessage(error),
        saveStatus: { kind: "failed", reason },
      });
      return false;
    } finally {
      this.publishFor(target, { saving: false });
      if (this.refreshPending) void this.refresh();
    }
  }

  /** Bound history by serialized scope patch bytes and count, visibly exposing dropped steps.
   * @param step Successful committed patch.
   * @returns {void} No value; oversized Saves remain valid without retained undo.
   * @example this.addStep(step)
   */
  private addStep(step: Step): void {
    this.redo = [];
    if (step.bytes > CAREER_HISTORY_BYTES) {
      this.undo = [];
      this.publish({ historyBoundary: true });
      return;
    }
    this.undo.push(step);
    this.trimHistory();
  }

  /** Drop the oldest Undo entries beyond the count and byte budgets.
   * @returns {void} No value; a dropped entry is disclosed as a history boundary.
   * @example this.trimHistory()
   */
  private trimHistory(): void {
    let bytes = this.undo.reduce((sum, item) => sum + item.bytes, 0);
    while (this.undo.length > 100 || bytes > CAREER_HISTORY_BYTES) {
      bytes -= this.undo.shift()!.bytes;
      this.publish({ historyBoundary: true });
    }
  }

  /** Review a resume deletion before offering confirmation in `resumeReview`.
   * @param resumeId Saved resume.
   * @returns {Promise<void>} Completion once the affected records or an error are published.
   * @example await controller.reviewResumeDeletion(resume.id)
   */
  async reviewResumeDeletion(resumeId: string): Promise<void> {
    if (
      this.state.resumeReview?.status === "committing" ||
      !(await this.resumeHistoryReady())
    )
      return;
    await this.loadReview("delete", `resume/${resumeId}`);
  }

  /** Resolve an earlier unconfirmed deletion before starting another.
   * @returns {Promise<boolean>} True when no deletion is outstanding.
   * @example if (!(await this.resumeHistoryReady())) return
   */
  private async resumeHistoryReady(): Promise<boolean> {
    if (!this.resumeAttempt) return true;
    if ((await this.resolveResumeAttempt()) !== "pending") return true;
    this.publish({
      error:
        "Your account has not confirmed an earlier resume deletion. Reconnect, then try again.",
    });
    return false;
  }

  /** Read the affected records, catching up first when the account is newer.
   * @param scope Deletion scope.
   * @returns Review bound to the saved content this tab shows.
   * @example const review = await this.readReview("resume/application")
   */
  private async readReview(scope: string): Promise<ResumeReview> {
    const { head } = this.state;
    if (this.session || !this.storage?.reviewResumeDeletion) {
      // Tab-only Saves never touch stored versions or public URLs.
      const review = head && (await reviewResumeDeletion(head, scope, [], []));
      if (!review) throw new Error("This resume no longer exists.");
      return review;
    }
    const review = await this.storage.reviewResumeDeletion(scope);
    if (review.request.revision !== head?.revision) await this.refresh();
    return review;
  }

  /** Publish a fresh review, replacing any earlier one.
   * @param mode Delete, or the history direction that removes the resume.
   * @param scope Deletion scope.
   * @param message Reason a previous confirmation did not apply.
   * @returns Completion; a failed read stays open for retry.
   * @example await this.loadReview("delete", "resume/application")
   */
  private async loadReview(
    mode: ResumeReviewMode,
    scope: string,
    message = "",
  ): Promise<void> {
    const id = scopeResumeId(scope);
    const loading: ResumeReviewState = {
      mode,
      scope,
      name:
        this.state.head?.document.resumes.find((item) => item.id === id)
          ?.name ?? "",
      review: null,
      status: "loading",
      message,
    };
    this.publish({ resumeReview: loading });
    const settle = (patch: Partial<ResumeReviewState>) => {
      if (this.state.resumeReview === loading)
        this.publish({
          resumeReview: { ...loading, status: "ready", ...patch },
        });
    };
    try {
      const review = await this.readReview(scope);
      settle({ review, name: review.impact.name });
    } catch (error) {
      settle({
        message:
          saveFailureReason(error) === "offline"
            ? "The affected versions and URLs could not be checked. Check your connection and try again."
            : errorMessage(error),
      });
    }
  }

  /** Read the affected records again after a failed review.
   * @returns {Promise<void>} Completion of the new review.
   * @example await controller.retryResumeReview()
   */
  async retryResumeReview(): Promise<void> {
    const open = this.state.resumeReview;
    if (open && !open.review) await this.loadReview(open.mode, open.scope);
  }

  /** Commit the reviewed deletion, or retry its unconfirmed request.
   * @returns {Promise<boolean>} True after confirmation. Otherwise the review shows what to do next.
   * @example await controller.confirmResumeDeletion()
   */
  async confirmResumeDeletion(): Promise<boolean> {
    const open = this.state.resumeReview;
    const { head } = this.state;
    if (!open?.review || !head || this.state.saving) return false;
    if (this.hasUnsavedChanges()) {
      this.publish({
        resumeReview: {
          ...open,
          message: "Save or discard open edits before deleting this resume.",
        },
      });
      return false;
    }
    const { review, mode, scope } = open;
    const source = mode === "undo" ? this.undo : this.redo;
    const step = mode === "delete" ? undefined : source.at(-1);
    if (step && (!("scope" in step) || step.scope !== scope)) {
      this.publish({ resumeReview: null });
      return false;
    }
    return this.commitResumeDeletion(
      this.resumeAttempt ?? {
        mode,
        request: { ...review.request, operationId: crypto.randomUUID() },
        impact: review.impact,
        value: structuredClone(readScope(head.document, scope)),
        step,
        reviewed: true,
      },
    );
  }

  /** Close the review. An unconfirmed deletion is cancelled, or adopted when it had committed.
   * @returns {Promise<void>} Completion of any cancellation.
   * @example await controller.closeResumeReview()
   */
  async closeResumeReview(): Promise<void> {
    if (this.state.resumeReview?.status === "committing") return;
    this.publish({ resumeReview: null });
    await this.resolveResumeAttempt();
  }

  /** Dispatch one deletion and apply its outcome.
   * @param attempt Immutable request with the history it changes.
   * @returns {Promise<boolean>} True on confirmation. A changed review opens again; a lost response keeps the attempt for retry.
   * @example await this.commitResumeDeletion(attempt)
   */
  private async commitResumeDeletion(attempt: ResumeAttempt): Promise<boolean> {
    const { head, resumeReview: open } = this.state;
    const { request, mode } = attempt;
    if (!head) return false;
    this.publish({
      saving: true,
      error: "",
      saveStatus: { kind: "saving" },
      ...(open
        ? { resumeReview: { ...open, status: "committing", message: "" } }
        : {}),
    });
    try {
      let next = head;
      let retained = false;
      if (this.session) next = applyCommitted(head, request.scope, null);
      else {
        if (!this.storage?.resumeOperation)
          throw new CareerStorageError("storage", "Storage unavailable.");
        // The lock precedes the durable record, so no other tab retires it.
        if (!this.resumeAttempt) await this.holdBundle(request.operationId);
        this.resumeAttempt = attempt;
        ({ head: next, retained } = await this.storage.resumeOperation(
          request,
          "commit",
        ));
      }
      this.completeResumeDeletion(attempt, next, retained);
      return true;
    } catch (error) {
      const reason = saveFailureReason(error);
      const unconfirmed = reason === "offline" || reason === "session";
      if (!unconfirmed) this.resumeAttempt = null;
      if (reason === "session") this.accountSync?.pause();
      const message = unconfirmed ? RESUME_UNCONFIRMED : errorMessage(error);
      this.publish({
        saving: false,
        saveStatus: { kind: "failed", reason },
        ...(this.state.resumeReview
          ? {
              resumeReview: {
                ...this.state.resumeReview,
                status: unconfirmed ? "unconfirmed" : "ready",
                message,
              },
            }
          : { error: message }),
      });
      if (reason === "conflict" || reason === "replaced") {
        await this.refresh();
        if (this.state.head?.generation === request.generation)
          await this.loadReview(mode, request.scope, errorMessage(error));
      }
      return false;
    } finally {
      this.publish({ saving: false });
      if (this.refreshPending) void this.refresh();
    }
  }

  /** Cancel an unconfirmed deletion, or adopt it when the account had committed it.
   * @returns Outcome; `pending` when the account did not answer.
   * @example await this.resolveResumeAttempt()
   */
  private async resolveResumeAttempt(): Promise<
    "none" | "committed" | "cancelled" | "pending"
  > {
    const attempt = this.resumeAttempt;
    if (!attempt || !this.storage?.resumeOperation) return "none";
    try {
      const { status, head, retained } = await this.storage.resumeOperation(
        attempt.request,
        "retire",
      );
      if (this.resumeAttempt !== attempt) return "none";
      if (status === "committed")
        this.completeResumeDeletion(attempt, head, retained);
      else {
        this.resumeAttempt = null;
        this.adoptRecordCommit(head);
      }
      return status;
    } catch {
      return "pending";
    }
  }

  /** Move history and adopt a confirmed deletion.
   * @param attempt Confirmed deletion.
   * @param head Head after the deletion.
   * @param retained Whether Undo can restore the private versions.
   * @returns {void} No value.
   * @example this.completeResumeDeletion(attempt, head, true)
   */
  private completeResumeDeletion(
    attempt: ResumeAttempt,
    head: CareerHead,
    retained: boolean,
  ): void {
    const { mode, request, impact, value, step, reviewed } = attempt;
    const { versions } = impact;
    const resumeId = scopeResumeId(request.scope);
    const resumes = this.state.head?.document.resumes ?? [];
    const index = resumes.findIndex((resume) => resume.id === resumeId);
    const nextId = index < 0 ? undefined : resumes[index + 1]?.id;
    this.resumeAttempt = null;
    const bundle = retained ? { bundle: request.operationId } : {};
    const removal = { before: value, after: null, versions, ...bundle };
    if (mode === "delete")
      this.addStep({ ...removal, scope: request.scope, bytes: impact.bytes });
    else if (step) {
      const source = mode === "undo" ? this.undo : this.redo;
      if (source.at(-1) === step) source.pop();
      const moved = { ...step, versions, ...bundle };
      if (mode === "undo")
        this.redo.push(retained ? { ...moved, bytes: impact.bytes } : moved);
      else if (impact.undo) {
        this.undo.push({ ...moved, bytes: impact.bytes });
        this.trimHistory();
      } else {
        this.undo = [];
        this.publish({ historyBoundary: true });
      }
    }
    this.adoptRecordCommit(head);
    this.publish({
      resumeReview: null,
      ...(reviewed
        ? {
            deletedResume: {
              mode,
              resumeId,
              nextId,
              impact,
            },
          }
        : {}),
    });
    if (versions.length) this.versionsChanged();
  }

  /** Undo a creation or redo a deletion. Versions or public URLs that this history
   * entry does not already cover open a review instead of committing.
   * @param direction History direction that removes the resume.
   * @param step Entry at the top of that direction.
   * @param head Current head.
   * @returns {Promise<boolean>} True after a confirmed removal; false when a review opened or it failed.
   * @example await this.removeResumeStep("undo", step, head)
   */
  private async removeResumeStep(
    direction: "undo" | "redo",
    step: ScopeStep,
    head: CareerHead,
  ): Promise<boolean> {
    this.publish({ saving: true, saveStatus: { kind: "saving" } });
    let attempt: ResumeAttempt;
    try {
      const saved = direction === "undo" ? step.after : step.before;
      const matches = () =>
        this.state.head &&
        sameScopedValues(
          step.scope,
          readScope(this.state.head.document, step.scope),
          saved,
        );
      if (!matches())
        throw new Error(
          "History scope changed. Review current content; history cannot overwrite it.",
        );
      // A refresh while reading must apply immediately, not after this Save settles.
      this.publish({ saving: false });
      const review = await this.readReview(step.scope);
      if (!matches() || this.state.head?.generation !== head.generation)
        throw new Error(
          "History scope changed. Review current content; history cannot overwrite it.",
        );
      const { impact } = review;
      const expected = direction === "redo" ? (step.versions ?? []) : [];
      if (
        impact.versions.join() !== expected.join() ||
        impact.latest.length ||
        impact.pinned.length
      ) {
        this.publish({
          saveStatus: { kind: "saved", revision: this.state.head.revision },
          resumeReview: {
            mode: direction,
            scope: step.scope,
            name: impact.name,
            review,
            status: "ready",
            message: "",
          },
        });
        return false;
      }
      attempt = {
        mode: direction,
        request: { ...review.request, operationId: crypto.randomUUID() },
        impact,
        value: saved,
        step,
        reviewed: false,
      };
    } catch (error) {
      this.publish({
        saving: false,
        error: errorMessage(error),
        saveStatus: { kind: "failed", reason: saveFailureReason(error) },
      });
      return false;
    }
    return this.commitResumeDeletion(attempt);
  }

  /** Restore a deleted resume with its retained private versions.
   * @param direction History direction that restores the resume.
   * @param step Entry at the top of that direction.
   * @param head Current head.
   * @returns {Promise<boolean>} True after confirmation. Expired versions drop the entry and leave the resume deleted.
   * @example await this.restoreResumeStep("undo", step, head)
   */
  private async restoreResumeStep(
    direction: "undo" | "redo",
    step: ScopeStep,
    head: CareerHead,
  ): Promise<boolean> {
    const pending = this.pendingRestore;
    const source = direction === "undo" ? this.undo : this.redo;
    this.publish({ saving: true, saveStatus: { kind: "saving" } });
    try {
      if (pending && pending.step !== step) throw new Error(RETRY_HISTORY);
      if (!this.storage?.resumeOperation || !head.collectionId)
        throw new CareerStorageError("storage", "Storage unavailable.");
      const request: ResumeRestoreRequest = pending?.request ?? {
        kind: "resume-restore",
        operationId: crypto.randomUUID(),
        deletionId: step.bundle!,
        workspaceId: head.workspaceId,
        collectionId: head.collectionId,
        generation: head.generation,
        revision: head.revision,
        scope: step.scope,
      };
      this.pendingRestore = { step, request };
      const result = await this.storage.resumeOperation(request, "commit");
      this.pendingRestore = null;
      // The versions are active again, so there is nothing left to retire.
      this.bundles.get(request.deletionId)?.();
      this.bundles.delete(request.deletionId);
      source.pop();
      const { before, after, scope, versions } = step;
      (direction === "undo" ? this.redo : this.undo).push({
        scope,
        before,
        after,
        versions,
        bytes: new TextEncoder().encode(JSON.stringify([before, after]))
          .byteLength,
      });
      this.adoptRecordCommit(result.head);
      this.versionsChanged();
      return true;
    } catch (error) {
      const reason = saveFailureReason(error);
      const expired =
        (error as { serverCode?: string } | null)?.serverCode === "not_found";
      if (!["offline", "session", "storage"].includes(reason))
        this.pendingRestore = pending?.step === step ? null : pending;
      if (expired) {
        source.pop();
        this.publish({ historyBoundary: true });
      }
      if (reason === "conflict" || reason === "replaced")
        this.refreshPending = true;
      this.publish({
        error: expired ? RESUME_BUNDLE_EXPIRED : errorMessage(error),
        saveStatus: { kind: "failed", reason },
      });
      return false;
    } finally {
      this.publish({ saving: false });
      if (this.refreshPending) void this.refresh();
    }
  }

  /** Hold a Web Lock while this tab's history can restore a deletion, so other
   * tabs do not retire its versions.
   * @param id Deletion operation ID.
   * @returns {Promise<void>} Resolves once the lock is held, or when locks are unavailable.
   * @example await this.holdBundle(request.operationId)
   */
  private holdBundle(id: string): Promise<void> {
    return new Promise((ready) => {
      const fallback = () => {
        if (!this.bundles.has(id)) this.bundles.set(id, () => {});
        ready();
      };
      if (!navigator.locks) return fallback();
      navigator.locks
        .request(
          bundleLock(id),
          () =>
            new Promise<void>((release) => {
              this.bundles.set(id, release);
              ready();
            }),
        )
        .catch(fallback);
    });
  }

  /** Retire retained versions that this tab's history no longer references.
   * A failure leaves their durable record for a later start to retire.
   * @returns {void} No value.
   * @example this.settleBundles()
   */
  private settleBundles(): void {
    if (!this.bundles.size) return;
    const live = new Set([
      this.resumeAttempt?.request.operationId,
      ...[...this.undo, ...this.redo].map((step) =>
        "bundle" in step ? step.bundle : undefined,
      ),
    ]);
    const expired = [...this.bundles.keys()].filter((id) => !live.has(id));
    if (!expired.length) return;
    for (const id of expired) {
      this.bundles.get(id)!();
      this.bundles.delete(id);
    }
    void this.storage?.discardResumeDeletions?.(expired).catch(() => {});
  }

  /** Retire deletions left by closed tabs, first settling any unconfirmed request.
   * @returns {Promise<void>} Completion; failures retry at the next start.
   * @example await this.retireBundles()
   */
  private async retireBundles(): Promise<void> {
    const { storage } = this;
    if (!storage?.resumeDeletions || !navigator.locks) return;
    try {
      for (const request of await storage.resumeDeletions()) {
        const id = request.operationId;
        if (this.bundles.has(id)) continue;
        await navigator.locks.request(
          bundleLock(id),
          { ifAvailable: true },
          async (lock) => {
            if (!lock) return;
            // Guest deletions commit with their record, so only accounts can be unresolved.
            if (storage.kind === "account")
              await storage.resumeOperation?.(request, "retire");
            await storage.discardResumeDeletions?.([id]);
          },
        );
      }
    } catch {}
  }

  /** Execute a distinct committed command using the same scope-safe Save boundary.
   * @param scope Affected scope.
   * @param values Proposed complete scope values.
   * @param reviewed Optional reviewed baseline; reject changes since the user's review before opening the immutable command.
   * @returns {Promise<boolean>} Confirmed commit outcome; failures leave an editable draft.
   * @example await controller.command(`entry/${id}`, archivedEntry)
   */
  async command(
    scope: string,
    values: unknown,
    reviewed?: unknown,
  ): Promise<boolean> {
    if (this.state.draft) return false;
    if (
      reviewed !== undefined &&
      this.state.head &&
      !sameScopedValues(
        scope,
        readScope(this.state.head.document, scope),
        reviewed,
      )
    ) {
      this.publish({
        error: "This record changed. Review it again before continuing.",
      });
      return false;
    }
    this.open(scope);
    this.change(values);
    return this.save();
  }

  /** Archive or restore one career record without rewriting an open draft.
   * @param target Record to change.
   * @param archived Desired archive state.
   * @returns True after the archive change is confirmed.
   * @example await controller.setRecordArchived({ kind: "entry", id }, false)
   */
  async setRecordArchived(
    target: CareerRecordTarget,
    archived: boolean,
  ): Promise<boolean> {
    const { head, saving } = this.state;
    if (!head || saving) return false;
    const scope = `${target.kind}/${target.id}`;
    const record = readScope(head.document, scope);
    if (!record || typeof record !== "object" || !("archived" in record))
      return false;
    if (record.archived === archived) return true;
    const operation = {
      id: crypto.randomUUID(),
      workspaceId: head.workspaceId,
      generation: head.generation,
      scope: `archive-${scope}`,
      baseline: record.archived,
      values: archived,
      baselineRevision: head.revision,
    };
    const request = { ...operation, fingerprint: scopeFingerprint(operation) };
    this.publish({ saving: true, error: "", saveStatus: { kind: "saving" } });
    try {
      const next = this.session
        ? applyCommitted(head, request.scope, archived)
        : await this.commitRecordArchive(request);
      this.addStep({
        scope: request.scope,
        before: record.archived,
        after: archived,
        bytes: 12,
      });
      this.adoptRecordCommit(next);
      return true;
    } catch (error) {
      this.refreshPending = true;
      this.publish({
        error: errorMessage(error),
        saveStatus: { kind: "failed", reason: saveFailureReason(error) },
      });
      return false;
    } finally {
      this.publish({ saving: false });
      if (this.refreshPending) void this.refresh();
    }
  }

  /** Run an archive-only Save through the durable backend.
   * @param request Immutable archive mutation.
   * @returns Acknowledged head.
   * @example await this.commitRecordArchive(request)
   */
  private async commitRecordArchive(request: SaveRequest): Promise<CareerHead> {
    if (!this.storage)
      throw new CareerStorageError("storage", "Storage unavailable.");
    await this.storage.prepare(request, true, request.workspaceId);
    const next = await this.storage.commit(request.id);
    await this.storage.acknowledge(request.id).catch(() => {});
    return next;
  }

  /** Adopt a confirmed record mutation while retaining dirty drafts.
   * @param head Authoritative head after the mutation.
   * @example this.adoptRecordCommit(head)
   */
  private adoptRecordCommit(head: CareerHead): void {
    const current = this.state.head;
    if (
      current &&
      (current.generation > head.generation || current.revision > head.revision)
    )
      return;
    const open = this.state.draft;
    const pristine = open && this.pristineDraftIds.delete(open.draftId);
    this.publish({
      head,
      ...(pristine ? { draft: this.pristineDraft(head, open.scope) } : {}),
      error: "",
      saveStatus: this.session
        ? { kind: "session", revision: head.revision }
        : { kind: "saved", revision: head.revision },
      ...(this.session
        ? { sessionCommits: this.state.sessionCommits + 1 }
        : {}),
    });
    if (!this.session) this.announce("saved");
  }

  /** Store an immutable reviewed Delete before its first dispatch.
   * @param attempt Previously reviewed request and eligible inverse.
   * @returns Commit outcome, pending acknowledgment, or a request for fresh review.
   * @example await controller.deleteCareerRecord(attempt)
   */
  async deleteCareerRecord(
    attempt: RecordDeleteAttempt,
  ): Promise<"committed" | "pending" | "review"> {
    if (
      !this.storage?.prepareRecordDeletion ||
      this.state.saving ||
      this.session ||
      this.state.recordDeletion ||
      this.hasUnsavedChanges()
    )
      return "review";
    this.publish({ saving: true });
    try {
      await this.storage.prepareRecordDeletion(attempt);
    } catch (error) {
      this.publish({ error: errorMessage(error) });
      return "review";
    } finally {
      this.publish({ saving: false });
    }
    return this.settleRecordDeletion(attempt, "first");
  }

  /** Check, retry, or retire a persisted Delete with its original request.
   * @param attempt Prepared record operation.
   * @param mode Receipt lookup, first dispatch, explicit retry, or cancellation.
   * @returns Outcome for the pending operation.
   * @example await controller.settleRecordDeletion(attempt, "retry")
   */
  async settleRecordDeletion(
    attempt: RecordDeleteAttempt,
    mode: "check" | "first" | "retry" | "retire",
  ): Promise<"committed" | "pending" | "review"> {
    const storage = this.storage;
    if (
      !storage?.recordOperation ||
      !storage.recordOperationStatus ||
      this.state.saving
    )
      return "pending";
    const { request } = attempt;
    this.publish({ saving: true });
    try {
      let head: CareerHead;
      let status: "committed" | "cancelled" | "unknown";
      if (mode === "check") {
        status = await storage.recordOperationStatus(request);
        head = await storage.load();
        if (
          status === "unknown" &&
          (head.workspaceId !== request.workspaceId ||
            head.generation !== request.generation ||
            head.revision !== request.revision)
        ) {
          ({ status, head } = await storage.recordOperation(request, "retire"));
        }
      } else {
        try {
          ({ status, head } = await storage.recordOperation(request, mode));
        } catch (error) {
          if (
            mode === "retire" ||
            (!["conflict", "replaced"].includes(saveFailureReason(error)) &&
              (error as { serverCode?: string } | null)?.serverCode !==
                "deletion_cancelled")
          )
            throw error;
          ({ status, head } = await storage.recordOperation(request, "retire"));
        }
      }
      if (this.disposed) return "pending";
      if (head.workspaceId !== this.state.head?.workspaceId) {
        await this.adoptFreshWorkspace(head, "elsewhere");
      } else if (status !== "unknown") {
        this.adoptRecordCommit(head);
      }
      if (status === "unknown") {
        this.publish({ recordDeletion: attempt });
        return "pending";
      }
      this.publish({
        recordDeletion: null,
        ...(mode === "check" &&
        status === "committed" &&
        head.workspaceId === request.workspaceId &&
        head.generation === request.generation
          ? {
              recoveredRecordDeletion: {
                request,
                sectionId: attempt.sectionId,
              },
            }
          : {}),
      });
      // A confirmed deletion stays confirmed even if this device's Undo handoff fails.
      try {
        const latest =
          status === "committed" && mode !== "check"
            ? await storage.load()
            : head;
        if (latest.workspaceId !== head.workspaceId)
          await this.adoptFreshWorkspace(latest, "elsewhere");
        else if (latest.revision > head.revision)
          this.adoptRecordCommit(latest);
        await this.finishRecordDeletion(attempt, status, latest);
      } catch {
        this.scheduleRecordRecovery();
      }
      return status === "committed" ? "committed" : "review";
    } catch (error) {
      this.publish({
        recordDeletion: attempt,
        error: errorMessage(error),
        saveStatus: { kind: "failed", reason: saveFailureReason(error) },
      });
      return "pending";
    } finally {
      this.publish({ saving: false });
      if (this.refreshPending) void this.refresh();
    }
  }

  /** Register Undo from the confirmed Delete only if its inverse still applies.
   * @param attempt Durable original attempt.
   * @param status Confirmed outcome.
   * @param head Latest authoritative head.
   * @example await this.finishRecordDeletion(attempt, "committed", head)
   */
  private async finishRecordDeletion(
    attempt: RecordDeleteAttempt,
    status: "committed" | "cancelled",
    head: CareerHead,
  ): Promise<void> {
    const storage = this.storage;
    const { request, inverse } = attempt;
    const token = crypto.randomUUID();
    const id = request.operationId;
    if (!storage) return;
    if (!(await storage.claimRecordUndo?.(id, token))) {
      const pending = await storage?.recordDeletionAttempts?.();
      if (pending?.some((item) => item.request.operationId === id))
        this.scheduleRecordRecovery();
      return;
    }
    if (this.disposed) return;
    let step: RecordStep | undefined;
    if (status === "committed" && request.undo && inverse) {
      const history = this.recordHistoryRequest(
        { ...attempt, inverse },
        head,
        "undo",
      );
      const bytes = recordUndoBytes(history);
      const applicable =
        bytes &&
        (await decideRecordOperation(head, history, false, {
          kind: request.kind,
          requestHash: await recordDigest(request),
          inverseHash: await recordDigest([request.target, inverse]),
          revision: request.revision + 1,
        }));
      if (applicable && bytes) step = { record: { request, inverse }, bytes };
    }
    if (this.disposed) return;
    // Stage the step under the token check before deleting the durable inverse.
    // An aborted IndexedDB transaction leaves the inverse for the next claimant.
    try {
      const finalized = await storage.finishRecordUndo?.(id, token, () => {
        if (this.disposed) return false;
        if (step) this.undo.push(step);
        return true;
      });
      if (!finalized || this.disposed) return;
    } finally {
      if (step && this.undo.at(-1) === step) this.undo.pop();
    }
    if (step) this.addStep(step);
    else if (status === "committed") {
      this.redo = [];
      this.publish({ historyBoundary: true });
    }
    this.publish({});
  }

  /** Retry local handoff after another tab's lease can expire. @example this.scheduleRecordRecovery() */
  private scheduleRecordRecovery(): void {
    clearTimeout(this.recordRecoveryTimer);
    if (!this.disposed)
      this.recordRecoveryTimer = setTimeout(
        () => void this.recoverRecordDeletion(),
        RECORD_UNDO_LEASE_MS,
      );
  }

  /** Recover interrupted Delete handoffs without replaying mutations.
   * @example await this.recoverRecordDeletion()
   */
  private async recoverRecordDeletion(): Promise<void> {
    if (this.disposed || !this.storage?.recordDeletionAttempts) return;
    if (this.state.saving) return this.scheduleRecordRecovery();
    try {
      for (const attempt of await this.storage.recordDeletionAttempts())
        if ((await this.settleRecordDeletion(attempt, "check")) === "pending")
          break;
    } catch {
      this.scheduleRecordRecovery();
    }
  }

  /** Prepare a history request bound to the deletion that supplied its inverse.
   * @param record Confirmed deletion and inverse.
   * @param head Current workspace head.
   * @param direction Requested history operation.
   * @returns Complete immutable request.
   * @example this.recordHistoryRequest(step.record, head, "undo")
   */
  private recordHistoryRequest(
    record: RecordStep["record"],
    head: CareerHead,
    direction: "undo" | "redo",
  ): RecordHistoryRequest {
    return {
      kind: direction === "undo" ? "record-undo" : "record-redo",
      operationId: crypto.randomUUID(),
      deletionId: record.request.operationId,
      target: record.request.target,
      workspaceId: record.request.workspaceId,
      generation: record.request.generation,
      revision: head.revision,
      inverse: record.inverse,
    };
  }

  /** Commit one deletion history step with the same retry fence as Delete.
   * @param direction Undo or Redo.
   * @param step Applicable record history step.
   * @param head Current head.
   * @returns True on acknowledged commit.
   * @example await this.recordHistory("undo", step, head)
   */
  private async recordHistory(
    direction: "undo" | "redo",
    step: RecordStep,
    head: CareerHead,
  ): Promise<boolean> {
    const storage = this.storage;
    if (
      !storage?.recordOperation ||
      this.session ||
      this.state.recordDeletion ||
      this.pendingHistory
    )
      return false;
    const pending = this.pendingRecordHistory;
    const request =
      pending ?? this.recordHistoryRequest(step.record, head, direction);
    if (!recordUndoBytes(request)) return false;
    this.publish({ saving: true, saveStatus: { kind: "saving" } });
    try {
      this.pendingRecordHistory = request;
      let result;
      try {
        if (
          request.kind !== `record-${direction}` ||
          request.deletionId !== step.record.request.operationId
        )
          throw new Error("Retry the interrupted history action first.");
        result = await storage.recordOperation(
          request,
          pending ? "retry" : "first",
        );
      } catch (error) {
        if (!["conflict", "replaced"].includes(saveFailureReason(error)))
          throw error;
        result = await storage.recordOperation(request, "retire");
      }
      this.pendingRecordHistory = null;
      this.adoptRecordCommit(result.head);
      if (result.status !== "committed") {
        this.publish({
          error: "Delete history no longer applies to the saved content.",
        });
        return false;
      }
      (direction === "undo" ? this.undo : this.redo).pop();
      (direction === "undo" ? this.redo : this.undo).push(step);
      this.publish({});
      return true;
    } catch (error) {
      this.publish({
        error: errorMessage(error),
        saveStatus: { kind: "failed", reason: saveFailureReason(error) },
      });
      return false;
    } finally {
      this.publish({ saving: false });
      if (this.refreshPending) void this.refresh();
    }
  }

  /** Undo/redo only committed scopes; edited forms must be resolved first and invoked again separately.
   * An untouched form stays open and adopts the resulting saved values.
   * @param direction History direction.
   * @returns {Promise<boolean>} True after one confirmed history operation; false on dirty/conflicting/failed state.
   * @example await controller.history("undo")
   */
  async history(direction: "undo" | "redo"): Promise<boolean> {
    if (this.hasPreviewDraft(this.state.draft) || this.state.orderDraft) {
      this.publish({
        error:
          "Resolve pending forms with Cancel, Discard, or Save, then invoke history separately. Undo after Save undoes that Save.",
      });
      return false;
    }
    if (this.state.saving) return false;
    if (this.resumeAttempt) {
      const outcome = await this.resolveResumeAttempt();
      if (outcome === "committed") return true;
      if (outcome === "pending") return this.resumeHistoryReady();
    }
    const source = direction === "undo" ? this.undo : this.redo;
    const step = source.at(-1);
    const head = this.state.head;
    if (!step || !head || this.state.saving) return false;
    if (this.pendingRestore && this.pendingRestore.step !== step) {
      this.publish({ error: RETRY_HISTORY });
      return false;
    }
    if ("record" in step) return this.recordHistory(direction, step, head);
    if (this.pendingRecordHistory) return false;
    if (
      !this.session &&
      !this.pendingHistory &&
      step.scope.startsWith("resume/")
    ) {
      const target = direction === "undo" ? step.before : step.after;
      if (target === null && this.storage?.reviewResumeDeletion)
        return this.removeResumeStep(direction, step, head);
      if (target !== null && step.bundle)
        return this.restoreResumeStep(direction, step, head);
    }
    const baseline = direction === "undo" ? step.after : step.before;
    const values = direction === "undo" ? step.before : step.after;
    this.publish({ saving: true, saveStatus: { kind: "saving" } });
    let cleanupPending = false;
    try {
      const retry = this.pendingHistory;
      if (retry && (retry.direction !== direction || retry.step !== step))
        throw new Error(
          "Resolve the interrupted history operation by retrying the same Undo/Redo first.",
        );
      if (
        !retry &&
        !sameScopedValues(
          step.scope,
          readScope(head.document, step.scope, baseline),
          baseline,
        )
      )
        throw new Error(
          "History scope changed. Review current content; history cannot overwrite it.",
        );
      const id = retry?.request.id ?? crypto.randomUUID();
      const archiveHistory = step.scope.startsWith("archive-");
      const request = retry?.request ?? {
        id,
        workspaceId: head.workspaceId,
        generation: head.generation,
        scope: step.scope,
        baseline,
        values,
        draftId: archiveHistory ? undefined : id,
        draftVersion: archiveHistory ? undefined : 1,
        baselineRevision: head.revision,
        fingerprint: scopeFingerprint({
          workspaceId: head.workspaceId,
          generation: head.generation,
          scope: step.scope,
          baseline,
          values,
          draftId: archiveHistory ? undefined : id,
          draftVersion: archiveHistory ? undefined : 1,
        }),
      };
      let next: CareerHead;
      if (this.session) next = applyCommitted(head, step.scope, values);
      else {
        if (!this.storage) throw new Error("Storage unavailable.");
        this.pendingHistory = { direction, step, request };
        if (!archiveHistory)
          await this.storage.writeDraft(
            {
              draftId: request.draftId!,
              draftVersion: 1,
              workspaceId: request.workspaceId,
              generation: request.generation,
              baselineRevision: request.baselineRevision ?? head.revision,
              scope: request.scope,
              baseline: request.baseline,
              values: request.values,
              operationId: request.id,
              fingerprint: request.fingerprint,
            },
            head.workspaceId,
          );
        await this.storage.prepare(request, !retry, head.workspaceId);
        next = await this.storage.commit(request.id);
        try {
          await this.storage.acknowledge(request.id);
        } catch {
          cleanupPending = true;
        }
      }
      this.pendingHistory = null;
      source.pop();
      (direction === "undo" ? this.redo : this.undo).push(step);
      const open = this.state.draft;
      const untouched = open && this.pristineDraftIds.delete(open.draftId);
      this.publish({
        head: next,
        ...(untouched ? { draft: this.pristineDraft(next, open.scope) } : {}),
        error: "",
        saveStatus: this.session
          ? { kind: "session", revision: next.revision }
          : cleanupPending
            ? { kind: "cleanup-retry", revision: next.revision }
            : { kind: "saved", revision: next.revision },
        ...(this.session
          ? { sessionCommits: this.state.sessionCommits + 1 }
          : {}),
      });
      if (!this.session) this.announce("saved");
      await this.maintain();
      return true;
    } catch (error) {
      this.publish({
        error: errorMessage(error),
        saveStatus: { kind: "failed", reason: saveFailureReason(error) },
      });
      return false;
    } finally {
      this.publish({ saving: false });
      if (this.refreshPending) void this.refresh();
    }
  }

  /** Restore an explicit recovery record as an uncommitted draft, retaining both versions on conflict.
   * @param draft Selected durable/imported draft.
   * @param replacePristine Allow a recovery dialog to replace the untouched editor for this scope.
   * @returns True when recovery opens without a history step or committed mutation.
   * @example controller.restore(draft)
   */
  restore(draft: CareerDraft, replacePristine = false): boolean {
    const target = draft.scope.startsWith("entries/") ? "order" : "form";
    const current = this.draftFor(target);
    if (this.state.saving) return false;
    if (
      current &&
      (!replacePristine ||
        (current.scope !== draft.scope &&
          !(
            current.scope.startsWith("resume-content/") &&
            draft.scope ===
              current.scope.replace(/^resume-content\//, "selection/")
          )) ||
        !this.pristineDraftIds.delete(current.draftId))
    )
      return false;
    this.publishFor(target, {
      draft: structuredClone(draft),
      error: "",
      recoveryStatus: "Recovered uncommitted draft",
    });
    return true;
  }

  /** Explicitly discard one listed recovery record without opening it.
   * @param draft Unresolved recovery entry chosen from the recovery list.
   * @returns Durable confirmation, a changed version to review again, or an unconfirmed intent.
   * @example await controller.discardRecovery(state.recovery[0])
   */
  async discardRecovery(draft: CareerDraft): Promise<RecoveryDiscardResult> {
    const storage = this.storage;
    if (
      !storage ||
      this.state.saving ||
      this.state.draft?.draftId === draft.draftId ||
      this.state.orderDraft?.draftId === draft.draftId
    )
      return "unconfirmed";
    this.publish({ saving: true });
    const confirmation = this.writeChain.then(
      async (): Promise<RecoveryDiscardResult> => {
        try {
          const cleanup = await storage.confirmDraftDiscard(
            draft.draftId,
            draft.draftVersion,
            draft.operationId,
            draft,
          );
          this.watchRecoveryCleanup(cleanup.finished);
        } catch (error) {
          if (saveFailureReason(error) === "conflict")
            return (await this.reloadRecovery()) ? "changed" : "unconfirmed";
          return "unconfirmed";
        }
        this.recoveryRead++;
        this.publish({
          recovery: this.state.recovery.filter(
            (item) =>
              item.draftId !== draft.draftId ||
              item.draftVersion > draft.draftVersion,
          ),
        });
        this.announce("recovery");
        return "discarded";
      },
    );
    this.writeChain = confirmation.then(() => {});
    try {
      return await confirmation;
    } finally {
      this.publish({ saving: false });
      if (this.refreshPending) void this.refresh();
    }
  }

  /** Explicitly accept current committed baseline while keeping recovered values for further editing.
   * @param target Conflicted lane to reconcile (default form).
   * @returns {boolean} False for missing targets, requiring restore-as-new or export.
   * @example controller.reconcile()
   */
  reconcile(target: CareerDraftTarget = "form"): boolean {
    const draft = this.draftFor(target);
    const head = this.state.head;
    if (!draft || !head) return false;
    const rebased = rebaseCareerUpdate(head.document, draft);
    const baseline = readScope(head.document, draft.scope, rebased.values);
    if (
      baseline === undefined ||
      (baseline &&
        draft.baseline &&
        typeof baseline === "object" &&
        typeof draft.baseline === "object" &&
        "id" in baseline &&
        "id" in draft.baseline &&
        baseline.id !== draft.baseline.id)
    ) {
      this.publishFor(target, {
        error:
          "Original record missing. Use Restore as new or Export recovery.",
      });
      return false;
    }
    const changed = {
      ...draft,
      values: rebased.values,
      workspaceId: head.workspaceId,
      baseline: structuredClone(baseline),
      baselineRevision: head.revision,
      generation: head.generation,
      wordingLanguage: recoveryWordingLanguage(head, draft.scope),
      operationId: undefined,
      fingerprint: undefined,
      draftVersion: draft.draftVersion + 1,
    };
    this.pendingRecovery[target] = changed;
    this.publishFor(target, {
      draft: changed,
      error: "Reconciled draft · review and Save to commit.",
    });
    void this.flushRecovery();
    return true;
  }

  /** Rehome a missing recovered entry explicitly as a new draft with fresh identities.
   * @param sectionId User-chosen existing destination section.
   * @param entry Explicitly regenerated entry values.
   * @returns {void} Uncommitted entries draft; original recovery remains until explicit resolution.
   * @example controller.restoreAsNew(section.id, duplicateEntry(recoveredEntry))
   */
  restoreAsNew(sectionId: string, entry: unknown): void {
    const { head, draft } = this.state;
    if (!head || !draft) return;
    if (
      !entry ||
      typeof entry !== "object" ||
      !("id" in entry) ||
      typeof entry.id !== "string"
    )
      return;
    const scope = `new-entry/${sectionId}/${entry.id}`;
    const baseline = readScope(head.document, scope);
    if (baseline !== null) return;
    const changed = {
      ...draft,
      scope,
      workspaceId: head.workspaceId,
      baseline,
      values: entry,
      baselineRevision: head.revision,
      generation: head.generation,
      operationId: undefined,
      fingerprint: undefined,
      draftVersion: draft.draftVersion + 1,
    };
    this.pendingRecovery.form = changed;
    this.publish({
      draft: changed,
      error: "Restored as new · review and Save to commit.",
    });
    void this.flushRecovery();
  }

  /** Restore a missing resume scope as a fresh, explicitly reviewed creation draft.
   * @param language Active language selected by the user; missing facts/wording are never translated.
   * @returns {Promise<boolean>} True when a validated creation draft opens; original recovery remains available.
   * @example await controller.restoreResumeAsNew("pt-BR")
   */
  async restoreResumeAsNew(language: string): Promise<boolean> {
    const { head, draft } = this.state;
    if (!head || !draft || !draft.scope.startsWith("resume")) return false;
    try {
      const created = createResume(head.document, language);
      const kind = draft.scope.split("/")[0];
      const schema = careerDocumentSchema.shape.resumes.element;
      const resume =
        kind === "resume"
          ? { ...schema.parse(draft.values), id: created.id, language }
          : kind === "resume-content"
            ? {
                ...created,
                ...schema
                  .pick({
                    selection: true,
                    profileSelection: true,
                    summaryIncluded: true,
                  })
                  .parse(draft.values),
              }
            : kind === "resume-layout"
              ? {
                  ...created,
                  layout: {
                    ...schema.shape.layout.parse(draft.values),
                    defaults:
                      schema.shape.layout.parse(draft.values).defaults ??
                      layoutDefaults(draft.baseline),
                  },
                }
              : kind === "resume-wording"
                ? {
                    ...created,
                    overrides: schema.shape.overrides.parse(draft.values),
                  }
                : {
                    ...created,
                    ...resumeDetailsSchema.parse(draft.values),
                  };
      applyScope(head.document, `resume/${created.id}`, resume);
      await this.flushRecovery();
      if (this.state.draft !== draft) return false;
      const changed: CareerDraft = {
        ...draft,
        draftId: crypto.randomUUID(),
        draftVersion: 1,
        workspaceId: head.workspaceId,
        generation: head.generation,
        baselineRevision: head.revision,
        scope: `resume/${created.id}`,
        baseline: null,
        values: resume,
        operationId: undefined,
        fingerprint: undefined,
        wordingLanguage: undefined,
      };
      this.pendingRecovery.form = changed;
      this.publish({
        recovery: this.state.recovery.some(
          (item) => item.draftId === draft.draftId,
        )
          ? this.state.recovery
          : [...this.state.recovery, structuredClone(draft)],
        draft: changed,
        error:
          draft.wordingLanguage && draft.wordingLanguage !== language
            ? `Review the recovered ${draft.wordingLanguage} wording for this new ${language} resume before saving.`
            : "Restored as a new resume draft. Review and Save; original recovery is retained separately.",
      });
      void this.flushRecovery();
      return true;
    } catch (error) {
      this.publish({
        error: `Cannot restore this resume yet. Retain or export recovery and reconcile its references. ${errorMessage(error)}`,
      });
      return false;
    }
  }

  /** Replace/rollback using an already-reviewed revision, preserving recovery and resetting committed history.
   * @param reviewed Destination head reviewed by the user.
   * @param incoming Validated incoming content, or undefined for rollback.
   * @param kind Whether incoming content is from a file or the browser's guest workspace.
   * @param options Incoming versions (none for a workspace-only file) and the collections the review counted.
   * @returns Acknowledged adoption or a failure for this review to display.
   * @example await controller.replace(reviewed, incoming, "replace", { versions, collections })
   */
  async replace(
    reviewed: CareerHead,
    incoming?: CareerDocument,
    kind: "replace" | "import" = "replace",
    options: ReplaceOptions = {},
  ): Promise<WorkspaceReplacementResult> {
    if (
      !this.storage ||
      this.session ||
      this.state.saving ||
      this.state.draft ||
      this.state.orderDraft
    )
      return {
        ok: false,
        reason: "invalid",
        message:
          "Finish any open edits and make sure durable saving is available before continuing.",
      };
    this.publish({ saving: true });
    try {
      if (incoming) validateDocument(incoming);
      const head = await this.storage.replace(
        reviewed,
        incoming,
        kind,
        options,
      );
      const recovery = await this.readRecovery().catch(() => undefined);
      this.clearHistory();
      this.publish({
        head,
        error: recovery
          ? ""
          : "Workspace saved. Unsaved drafts could not be refreshed. Reload to check them.",
        historyBoundary: false,
        saveStatus: { kind: "saved", revision: head.revision },
        ...(recovery ? { recovery } : {}),
      });
      this.announce("replaced");
      void this.loadVersions();
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        reason: saveFailureReason(error),
        message: errorMessage(error),
      };
    } finally {
      this.publish({ saving: false });
      if (this.refreshPending) void this.refresh();
    }
  }

  /** Permanently delete the reviewed workspace's data and adopt a fresh workspace.
   * Deletes committed content, the previous workspace, history, open and stored drafts,
   * recovery, and receipts (and, for accounts, public PDFs). Open drafts are allowed: they
   * are part of what the user confirmed deleting. Nothing is discarded until storage
   * confirms the deletion; on failure the drafts stay open and recovery resumes.
   * @param reviewed Workspace identity and revision shown in the confirmation.
   * @returns Deleted outcome, or a failure the dialog shows: `conflict` (the workspace changed since review; state is refreshed), `pending` (account outcome unresolved), or another Save failure reason.
   * @example await controller.deleteWorkspaceData(state.head)
   */
  async deleteWorkspaceData(
    reviewed: WorkspaceIdentity,
  ): Promise<WorkspaceDeletionResult> {
    const storage = this.storage;
    if (
      !storage ||
      this.session ||
      !this.state.durable ||
      this.state.workspaceDeletion?.kind === "pending"
    )
      return {
        ok: false,
        reason: "invalid",
        message: this.state.workspaceDeletion
          ? "Resolve the earlier deletion attempt first."
          : "Durable saving must be available before deleting workspace data.",
      };
    return this.runDeletion(() => storage.resetWorkspace(reviewed));
  }

  /** Delete a stored workspace in an unsupported format after the owner reviewed its
   * identity, then open the fresh workspace. Storage rechecks the reviewed workspace
   * ID, revision, and generation inside its authoritative transaction; a changed or
   * cancelled attempt deletes nothing.
   * @param reviewed Identity shown in the blocked screen's confirmation.
   * @returns Outcome as for `deleteWorkspaceData`.
   * @example await controller.deleteBlockedWorkspace(state.blocked!)
   */
  async deleteBlockedWorkspace(
    reviewed: WorkspaceIdentity,
  ): Promise<WorkspaceDeletionResult> {
    const storage = this.storage;
    const blocked = this.state.blocked;
    if (!storage || !blocked)
      return { ok: false, reason: "invalid", message: "Nothing to delete." };
    if (
      blocked.workspaceId !== reviewed.workspaceId ||
      blocked.revision !== reviewed.revision ||
      blocked.generation !== reviewed.generation
    )
      return {
        ok: false,
        reason: "conflict",
        message:
          "Your workspace changed since you reviewed it. Nothing was deleted.",
      };
    const result = await this.runDeletion(() =>
      storage.resetWorkspace(reviewed),
    );
    if (result.ok || result.reason === "conflict") {
      // Open the fresh workspace, or re-read the changed stored one for a new
      // review, through the normal path.
      this.refreshPending = false;
      this.storage?.close();
      this.storage = null;
      // A stale review keeps the blocked screen and its dialog mounted.
      if (result.ok) this.publish({ blocked: null, head: null, ready: false });
      await this.initialize();
    }
    return result;
  }

  /** Re-read stored recovery, including drafts other tabs stored, without restoring any.
   * @returns The stored drafts, or null when a read fails and the current list is kept.
   * @example await controller.reloadRecovery()
   */
  async reloadRecovery(): Promise<CareerDraft[] | null> {
    const read = ++this.recoveryRead;
    const recovery = await this.readRecovery().catch(() => undefined);
    if (recovery && read === this.recoveryRead && !this.disposed)
      this.publish({ recovery });
    return recovery ?? null;
  }

  /** Account only: resolve an unconfirmed deletion attempt from server state and its receipt.
   * Also retries this browser's cleanup after a confirmed deletion. Never resends the attempt.
   * @param operationId Attempt from `workspaceDeletion`.
   * @returns Outcome as for `deleteWorkspaceData`.
   * @example await controller.resolveWorkspaceDeletion(id)
   */
  async resolveWorkspaceDeletion(
    operationId: string,
  ): Promise<WorkspaceDeletionResult> {
    const storage = this.storage;
    if (!storage?.resolveReset)
      return { ok: false, reason: "invalid", message: "Nothing to resolve." };
    return this.runDeletion(() => storage.resolveReset!(operationId));
  }

  /** Account only: resend the same deletion attempt (same operation ID and reviewed identity).
   * @param operationId Attempt from `workspaceDeletion`.
   * @returns Outcome as for `deleteWorkspaceData`; a changed workspace rejects without deleting.
   * @example await controller.retryWorkspaceDeletion(id)
   */
  async retryWorkspaceDeletion(
    operationId: string,
  ): Promise<WorkspaceDeletionResult> {
    const storage = this.storage;
    if (!storage?.retryReset)
      return { ok: false, reason: "invalid", message: "Nothing to retry." };
    return this.runDeletion(() => storage.retryReset!(operationId));
  }

  /** Account only: keep the workspace by cancelling the attempt on the server.
   * Serialized with the attempt under the owner lock; if the attempt already committed,
   * the deletion is reported and adopted instead.
   * @param operationId Attempt from `workspaceDeletion`.
   * @returns `cancelled`, a deleted outcome, or `pending` when the server did not answer.
   * @example await controller.cancelWorkspaceDeletion(id)
   */
  async cancelWorkspaceDeletion(
    operationId: string,
  ): Promise<WorkspaceDeletionResult> {
    const storage = this.storage;
    if (!storage?.cancelReset)
      return { ok: false, reason: "invalid", message: "Nothing to cancel." };
    return this.runDeletion(() => storage.cancelReset!(operationId));
  }

  /** Run one deletion step with Saves blocked, then apply its outcome.
   * @param work Storage call producing the outcome.
   * @returns Dialog result; drafts and recovery resume whenever nothing was deleted.
   * @example await this.runDeletion(() => storage.resetWorkspace(reviewed))
   */
  private async runDeletion(
    work: () => Promise<WorkspaceResetOutcome>,
  ): Promise<WorkspaceDeletionResult> {
    if (this.state.saving || this.deletionInFlight)
      return {
        ok: false,
        reason: "invalid",
        message: "Wait for the current Save to finish, then try again.",
      };
    this.publish({ saving: true });
    try {
      // Store the latest typing first, so a failed deletion keeps it after reload.
      await this.flushRecovery();
      this.deletionInFlight = true;
      const outcome = await work();
      if (outcome.status === "deleted") {
        await this.adoptFreshWorkspace(outcome.head, "here");
        this.publish({
          workspaceDeletion:
            outcome.cleanup === "pending" && outcome.operationId
              ? { kind: "cleanup-pending", operationId: outcome.operationId }
              : null,
        });
        this.announce("reset");
        return { ok: true, by: outcome.by, cleanup: outcome.cleanup };
      }
      if (outcome.status === "pending") {
        this.publish({
          workspaceDeletion: {
            kind: "pending",
            reason: outcome.reason,
            operationId: outcome.operationId,
          },
        });
        return {
          ok: false,
          reason: "pending",
          message:
            outcome.reason === "offline"
              ? "Verso could not reach your account, so it cannot tell yet whether your workspace was deleted."
              : "Your account has not confirmed the deletion. Your workspace and public PDF links are unchanged for now, but the request could still complete.",
        };
      }
      this.publish({ workspaceDeletion: null });
      if (outcome.reason === "changed") this.refreshPending = true;
      return outcome.reason === "cancelled"
        ? {
            ok: false,
            reason: "cancelled",
            message:
              "Deletion cancelled. Your workspace and public PDF links are unchanged.",
          }
        : {
            ok: false,
            reason: "conflict",
            message:
              "Your workspace changed since you reviewed it. Nothing was deleted.",
          };
    } catch (error) {
      const reason = saveFailureReason(error);
      if (reason === "conflict" || reason === "replaced")
        this.refreshPending = true;
      if (reason === "session") this.accountSync?.pause();
      return {
        ok: false,
        reason,
        message: errorMessage(error),
      };
    } finally {
      this.deletionInFlight = false;
      this.publish({ saving: false });
      // Nothing was deleted: drafts still belong to the active workspace.
      if (this.hasUnsavedChanges() && !this.disposed) void this.flushRecovery();
      if (this.refreshPending) void this.refresh();
    }
  }

  /** Adopt a fresh workspace after this workspace's data was deleted here or elsewhere.
   * Open drafts, queued recovery writes, history, and pending refreshes belong to the deleted
   * data and are dropped without writing discard intents (storage no longer holds them).
   * @param head Fresh committed head with a new workspace ID.
   * @param source Whether this tab or another tab/device deleted the data.
   * @returns Completion after recovery is re-read for the fresh workspace.
   * @example await this.adoptFreshWorkspace(head, "elsewhere")
   */
  private async adoptFreshWorkspace(
    head: CareerHead,
    source: "here" | "elsewhere",
  ): Promise<void> {
    clearTimeout(this.timer);
    clearTimeout(this.maxTimer);
    this.timer = undefined;
    this.maxTimer = undefined;
    this.workspaceEpoch++;
    this.clearHistory();
    this.pendingRecordHistory = null;
    this.pristineDraftIds.clear();
    this.pendingRecovery = {};
    this.recoveryRead++;
    this.refreshPending = false;
    this.publish({
      head,
      draft: null,
      orderDraft: null,
      error: "",
      orderError: "",
      recoveryStatus: "",
      orderRecoveryStatus: "",
      recovery: [],
      historyBoundary: false,
      saveStatus: { kind: "saved", revision: head.revision },
      workspaceReset: { source, at: Date.now(), workspaceId: head.workspaceId },
      recordDeletion: null,
      recoveredRecordDeletion: null,
      ...(source === "elsewhere" ? { workspaceDeletion: null } : {}),
    });
    const recovery = await this.readRecovery().catch(() => undefined);
    if (recovery && this.state.head?.workspaceId === head.workspaceId)
      this.publish({ recovery });
  }

  /** Account only: resolve deletion attempts left by an interrupted response or another tab.
   * @returns Completion; unresolved attempts stay pending with their actions.
   * @example await this.resolvePendingDeletions()
   */
  private async resolvePendingDeletions(): Promise<void> {
    const markers = await this.storage?.pendingResets?.().catch(() => []);
    for (const marker of markers ?? []) {
      const result = await this.resolveWorkspaceDeletion(marker.operationId);
      if (!result.ok && result.reason === "pending") return;
    }
  }

  /** Read the version IDs a replacement or restore review shows and later rechecks.
   * @returns {Promise<CollectionReview>} Active and previous version IDs; both empty when the storage keeps no versions.
   * @example await controller.collections()
   */
  async collections(): Promise<CollectionReview> {
    return (
      (await this.storage?.collections?.()) ?? {
        active: [],
        previous: null,
      }
    );
  }

  /** Discard staged account uploads after a replacement review closed unadopted.
   * @returns {Promise<void>} Completion; never throws.
   * @example await controller.discardStagedImport()
   */
  async discardStagedImport(): Promise<void> {
    await this.storage?.discardStaged?.().catch(() => undefined);
  }

  /** Package the saved workspace with its active private versions as one Backup with versions.
   * @returns {Promise<Blob>} The file, at most 72 MiB. Throws in tab-only mode, when saved content changed meanwhile (state is refreshed), a payload no longer matches, or the file would be too large.
   * @example download(await controller.exportBackup(), BACKUP_FILENAME)
   */
  async exportBackup(): Promise<Blob> {
    const storage = this.storage;
    const known = this.state.head;
    // Tab-only commits hold a head that durable storage never saw.
    if (this.session)
      throw new Error(
        "Private versions can't be included while Saves stay in this tab. Return to durable saving to include them.",
      );
    if (!storage?.exportCollection || !known || !this.state.durable)
      throw new Error(
        "Durable saving must be available to download a backup with private versions.",
      );
    let exported;
    try {
      exported = await storage.exportCollection();
    } catch (error) {
      if (saveFailureReason(error) === "conflict") void this.refresh();
      if (saveFailureReason(error) === "offline")
        throw new Error(
          "The backup could not be prepared. Check your connection and try again.",
        );
      throw error;
    }
    const { head, versions } = exported;
    if (
      head.workspaceId !== known.workspaceId ||
      head.generation !== known.generation ||
      head.revision !== known.revision
    ) {
      void this.refresh();
      throw new Error(
        "Saved content changed while the backup was prepared. Try again.",
      );
    }
    const archived: ArchivedVersion[] = [];
    for (const { metadata, snapshot, pdf } of versions) {
      const { collectionId, ...entry } = metadata;
      void collectionId;
      archived.push({
        metadata: entry,
        snapshot,
        pdf: new Uint8Array(await pdf.arrayBuffer()),
      });
    }
    const { parts } = await backupParts(
      head.workspaceId,
      head.document,
      archived,
    );
    return new Blob(parts, { type: "application/json" });
  }

  /** Read one previous workspace for review/export before adoption.
   * @returns Previous committed head, or undefined when unavailable.
   * @example await controller.previous()
   */
  async previous(): Promise<CareerHead | undefined> {
    return this.storage?.previous();
  }

  /** Import validated recovery as unresolved work, never as commit receipts or committed content.
   * @param drafts Imported structurally validated records; those without changes are skipped, and a file with none is rejected.
   * @returns {Promise<void>} Completed separate recovery writes; source remains usable after failures.
   * @example await controller.importRecovery(envelope.drafts)
   */
  async importRecovery(drafts: CareerDraft[]): Promise<void> {
    const workspaceId = this.state.head?.workspaceId;
    if (!this.storage || !workspaceId)
      throw new Error(
        "Recovery storage unavailable. Keep the source file available.",
      );
    const imported = drafts.filter(hasDraftChanges).map((draft) => ({
      ...draft,
      draftId: crypto.randomUUID(),
      operationId: undefined,
      fingerprint: undefined,
      automaticResumeId: undefined,
    }));
    if (!imported.length)
      throw new Error("This recovery file has no changes to restore.");
    let completed = 0;
    try {
      for (const draft of imported) {
        await this.storage.writeDraft(draft, workspaceId);
        completed++;
      }
      this.publish({
        recoveryStatus: "Recovery imported · no workspace changes committed",
      });
    } catch (error) {
      throw new Error(
        `Imported ${completed} of ${imported.length} recovery drafts. Keep the source file; no workspace changes were committed. ${errorMessage(error)}`,
      );
    } finally {
      await this.reloadRecovery();
      if (completed) this.announce("recovery");
    }
  }

  /** Preserve latest recovery best-effort and release this tab's timers/channel/database/listeners.
   * @returns Completion of best-effort recovery and closing the connection.
   * @example controller.dispose()
   */
  dispose(): Promise<void> {
    if (this.disposed && this.closing) return this.closing;
    const storage = this.storage;
    const closing = this.flushRecovery()
      .then(() => Promise.all(this.recoveryRemovals))
      .finally(() => storage?.close())
      .then(() => {
        // A remount keeps this tab's history, and with it the locks.
        if (!this.disposed) return;
        for (const release of this.bundles.values()) release();
        this.bundles.clear();
      });
    this.disposed = true;
    this.lifecycle++;
    clearTimeout(this.recordRecoveryTimer);
    clearTimeout(this.timer);
    clearTimeout(this.maxTimer);
    this.timer = undefined;
    this.maxTimer = undefined;
    this.channel?.close();
    this.channel = null;
    this.accountSync?.stop();
    this.accountSync = null;
    this.listeners.clear();
    this.closing = closing;
    return closing;
  }

  /** Read the durable workspace for review before leaving session mode.
   * @returns Current durable head, or undefined when durable storage is unavailable.
   * @example const durable = await controller.durableHead()
   */
  async durableHead(): Promise<CareerHead | undefined> {
    if (!this.storage) return undefined;
    return this.storage.load();
  }

  /** Leave explicit session-only mode after review, restoring durable Saves.
   * `keep-durable` discards this tab's session commits and shows the durable
   * workspace. `replace-durable` adopts this tab's workspace through the atomic
   * reviewed replacement path, preserving the outgoing durable workspace as the
   * one previous workspace. Drafts must be resolved first; recovery is retained.
   * @param choice Which committed workspace to keep.
   * @param reviewed Durable head the user reviewed; a newer durable revision rejects replacement.
   * @returns True after durable Saves are available again; false when blocked or failed.
   * @example await controller.leaveSessionMode("keep-durable", reviewed)
   */
  async leaveSessionMode(
    choice: "keep-durable" | "replace-durable",
    reviewed: CareerHead,
  ): Promise<boolean> {
    const head = this.state.head;
    if (
      !this.storage ||
      !this.session ||
      !head ||
      this.state.saving ||
      this.state.draft ||
      this.state.orderDraft
    )
      return false;
    this.publish({ saving: true });
    try {
      const next =
        choice === "replace-durable"
          ? await this.storage.replace(
              reviewed,
              validateDocument(structuredClone(head.document)),
            )
          : await this.storage.load();
      if (
        choice === "keep-durable" &&
        (next.generation !== reviewed.generation ||
          next.revision !== reviewed.revision)
      )
        throw new CareerStorageError(
          "conflict",
          "Workspace changed since review. Review the current workspace again.",
        );
      const recovery = await this.readRecovery().catch(() => undefined);
      this.session = false;
      this.clearHistory();
      this.publish({
        head: next,
        error: recovery
          ? ""
          : "Durable saving resumed. Unsaved drafts could not be refreshed. Reload to check them.",
        historyBoundary: false,
        storageMode: this.storage.kind === "account" ? "account" : "durable",
        sessionCommits: 0,
        saveStatus: { kind: "saved", revision: next.revision },
        ...(recovery ? { recovery } : {}),
      });
      if (choice === "replace-durable") this.announce("replaced");
      return true;
    } catch (error) {
      this.publish({ error: errorMessage(error) });
      return false;
    } finally {
      this.publish({ saving: false });
      if (this.refreshPending) void this.refresh();
    }
  }
}

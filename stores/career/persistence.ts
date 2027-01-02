import {
  commitScopeRequest,
  type CommittedHead,
  replaceHead,
  resetHead,
  scopeFingerprint,
  type ScopeRequest,
} from "@/lib/career/commit";
import {
  createCareerDocument,
  draftSchema,
  UnsupportedWorkspaceError,
  validateDocument,
} from "@/lib/career/model";
import { canonicalJson, sha256Hex } from "@/lib/career/output";
import {
  CAREER_HISTORY_BYTES,
  decideRecordOperation,
  type RecordDeleteAttempt,
  recordDigest,
  type RecordOperationRequest,
  type RecordOperationResult,
  type RecordReceipt,
} from "@/lib/career/record-deletion";
import { matchesDraftVersion } from "@/lib/career/recovery";
import {
  decideResumeDeletion,
  decideResumeRestore,
  removedResumes,
  RESUME_BUNDLE_EXPIRED,
  RESUME_REVIEW_REQUIRED,
  RESUME_REVIEW_STALE,
  type ResumeDeleteRequest,
  type ResumeOperationRequest,
  type ResumeOperationResult,
  type ResumeReview,
  reviewResumeDeletion,
} from "@/lib/career/resume-deletion";
import {
  archiveProblem,
  reviewIds,
  sameCollections,
} from "@/lib/career/version-backup";
import {
  applyVersionDetailChange,
  capturedVersionDetails,
  checkVersionDetailsBudget,
  emptyVersionDetails,
  VERSION_SCOPE_CHANGED,
  VERSION_UNAVAILABLE,
  VersionDetailError,
  versionDetailsBytes,
} from "@/lib/career/version-details";
import {
  currentVersionScope,
  freezeResume,
  resumeStarts,
  sameReview,
  VERSION_CHANGED,
  VERSION_RENDERER,
  versionDigests,
  versionLimit,
} from "@/lib/career/versions";
import type {
  CareerBackend,
  CollectionExport,
  ReplaceOptions,
  WorkspaceIdentity,
  WorkspaceResetMarker,
  WorkspaceResetOutcome,
} from "@/stores/career/backend";
import type { CareerProposalWork } from "@/stores/career/proposal-progress";
import {
  type CareerDocument,
  type CareerDraft,
  DRAFT_BYTES,
  mib,
} from "@/types-and-constants/career";
import type { SaveFailureReason } from "@/types-and-constants/career-status";
import type {
  CollectionReview,
  PreparedVersion,
  VersionDeleteRequest,
  VersionDetailRequest,
  VersionDetails,
  VersionListItem,
  VersionMetadata,
  VersionRequest,
} from "@/types-and-constants/versions";

/** Typed storage failure so callers never classify errors by message text.
 * @example throw new CareerStorageError("conflict", "This scope changed in another save.")
 */
export class CareerStorageError extends Error {
  constructor(
    readonly code: SaveFailureReason,
    message: string,
  ) {
    super(message);
    this.name = "Error";
  }
}

/** Classify any Save/replacement failure without inspecting message text.
 * IndexedDB/DOM exceptions (abort, quota, closed database) are storage failures.
 * @param error Unknown thrown value.
 * @returns Failure reason; other errors are request/validation failures.
 * @example saveFailureReason(new DOMException("full", "QuotaExceededError")) // "storage"
 */
export function saveFailureReason(error: unknown): SaveFailureReason {
  if (error instanceof CareerStorageError) return error.code;
  if (typeof DOMException !== "undefined" && error instanceof DOMException)
    return "storage";
  return "invalid";
}

export { sameScope } from "@/lib/career/commit";

/** Committed head; `key` is present only on guest IndexedDB records. */
export type CareerHead = CommittedHead & {
  key?: "guest";
  resumeStarts?: Record<string, number>;
};

export type SaveRequest = ScopeRequest;

type Operation = {
  request: SaveRequest;
  completedAt?: number;
  awaitingAcknowledgment?: boolean;
  result?: Pick<CareerHead, "revision" | "generation">;
};
/** Guest version row. `deletion` hides it while its deleted resume can be restored. */
type StoredVersion = VersionMetadata & {
  requestHash: string;
  deletion?: string;
};

/** Deleted resume kept for Undo. Account databases store only the request. */
type ResumeBundle = {
  request: ResumeDeleteRequest;
  createdAt: number;
  value?: unknown;
  bytes?: number;
  versions?: string[];
};

type ResolvedDraft = { id: string; version: number; operationId?: string };

/** Preferences-store key prefixes owned by workspace data (device settings use other keys). */
const RESOLVED_PREFIX = "resolved-draft/";
const RESET_PREFIX = "workspace-reset/";
const RECORD_ATTEMPT = "career-record-attempt/";
const RECORD_RECEIPT = "career-record-receipt/";
const RESUME_BUNDLE = "resume-deletion/";
const VERSION_DELETED = "version-deleted/";
export const RECORD_UNDO_LEASE_MS = 5_000;

/** Error for a write prepared against a workspace whose data was deleted.
 * @returns {CareerStorageError} Typed `replaced` rejection.
 * @example throw deletedWorkspace()
 */
const deletedWorkspace = () =>
  new CareerStorageError(
    "replaced",
    "This workspace's data was deleted. The change was not stored; this tab now uses the fresh workspace.",
  );

const VERSION_MARKER = "version-attempt/";
/** Receipt hash of a packaged version: no local capture request can match it. */
const IMPORTED = "imported";
export const COLLECTIONS_CHANGED =
  "Private versions changed since review. Review the workspace again.";
const VERSION_STORES = [
  "versions",
  "versionSnapshots",
  "versionPdfs",
  "versionDetails",
] as const;
const prefixRange = (prefix: string) =>
  IDBKeyRange.bound(prefix, prefix + "\uffff");
const collectionRange = (collectionId: string) =>
  IDBKeyRange.bound([collectionId], [collectionId, []]);
const STORES = [
  ...VERSION_STORES,
  "heads",
  "previous",
  "drafts",
  "operations",
  "preferences",
  "careerProposals",
] as const;

/** Await a request inside its owning transaction.
 * @param request IndexedDB request.
 * @returns Promise resolving to the request result; transaction completion is acknowledged separately.
 * @example await requestResult(store.get("guest"))
 */
function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Delete one deleted account's local recovery database after the server confirmed deletion.
 * Never touches the guest workspace or other accounts' databases.
 * @param userId Deleted account owner.
 * @param waitMs How long to wait while another open tab blocks deletion.
 * @returns {Promise<"deleted" | "blocked" | "failed">} `blocked` when another tab still holds the database open after `waitMs` (the browser finishes deletion once it closes); `failed` on an IndexedDB error.
 * @example await deleteAccountStorage(user.id)
 */
export function deleteAccountStorage(
  userId: string,
  waitMs = 3_000,
): Promise<"deleted" | "blocked" | "failed"> {
  return new Promise((resolve) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.deleteDatabase(`verso-account-${userId}`);
    } catch {
      resolve("failed");
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    request.onsuccess = () => {
      clearTimeout(timer);
      resolve("deleted");
    };
    request.onerror = () => {
      clearTimeout(timer);
      resolve("failed");
    };
    request.onblocked = () => {
      timer ??= setTimeout(() => resolve("blocked"), waitMs);
    };
  });
}

/** Open the target-only local database; never reads or converts legacy browser storage.
 * @param name Database name: `verso-local` for guests and device preferences, or an
 * account-isolated `verso-account-<userId>` database for account recovery.
 * @returns {Promise<CareerStorage>} Open storage owner; caller must close it on unmount.
 * @example const storage = await openCareerStorage()
 */
export async function openCareerStorage(
  name = "verso-local",
): Promise<CareerStorage> {
  const request = indexedDB.open(name, 4);
  request.onupgradeneeded = (event) => {
    for (const store of STORES)
      if (!request.result.objectStoreNames.contains(store))
        request.result.createObjectStore(store);
    if (event.oldVersion === 1) {
      for (const name of ["heads", "previous"]) {
        const store = request.transaction!.objectStore(name);
        const read = store.get("guest");
        read.onsuccess = () => {
          if (read.result)
            store.put(
              { ...read.result, collectionId: crypto.randomUUID() },
              "guest",
            );
        };
      }
    }
  };
  return new CareerStorage(await requestResult(request), name);
}

/** Own transactional committed workspace, recovery, receipts, and previous-workspace storage.
 * @param database Open IndexedDB database.
 * @example const storage = await openCareerStorage(); await storage.load(); storage.close()
 */
export class CareerStorage implements CareerBackend {
  readonly kind = "guest";

  readonly channelName: string;

  /** Key of this database's head record: the committed guest head, or the
   * last acknowledged account head cached in an account-isolated database. */
  private readonly headKey: "guest" | "account";

  constructor(
    private database: IDBDatabase,
    name = "verso-local",
  ) {
    this.channelName = name;
    this.headKey = name === "verso-local" ? "guest" : "account";
    database.onversionchange = () => database.close();
  }

  /** Read the cached account head without any network request.
   * @returns Last acknowledged/loaded server head, or undefined when none was cached.
   * @example await local.cachedAccountHead()
   */
  async cachedAccountHead(): Promise<CareerHead | undefined> {
    if (this.headKey !== "account") return undefined;
    const head = await this.transaction(["heads"], "readonly", (tx) =>
      requestResult<CareerHead | undefined>(
        tx.objectStore("heads").get("account"),
      ),
    );
    if (!head) return undefined;
    validateDocument(head.document);
    return head;
  }

  /** Cache a server-acknowledged account head for other tabs and offline start.
   * Never replaces a newer cached generation/revision written by another tab.
   * @param head Server-confirmed committed head.
   * @returns Completion; the cache is a hint and never proves a commit.
   * @example await local.cacheAccountHead(head)
   */
  async cacheAccountHead(head: CommittedHead): Promise<void> {
    if (this.headKey !== "account") return;
    await this.transaction(
      ["heads", "drafts", "operations", "preferences", "careerProposals"],
      "readwrite",
      async (tx) => {
        const store = tx.objectStore("heads");
        const current = await requestResult<CareerHead | undefined>(
          store.get("account"),
        );
        // Generation is monotonic across deletion, so a late response for a deleted
        // workspace can never replace the fresh workspace's cached head.
        if (
          current &&
          (current.generation > head.generation ||
            (current.workspaceId === head.workspaceId &&
              current.generation === head.generation &&
              current.revision > head.revision))
        )
          return;
        // Only deletion changes an account's workspace ID. Every record written
        // while this browser was bound to the cached workspace belongs to deleted
        // data; removing it with the head install keeps any later retry a no-op.
        if (current && current.workspaceId !== head.workspaceId)
          await this.removeWorkspaceRecords(tx);
        store.put(
          {
            workspaceId: head.workspaceId,
            collectionId: head.collectionId,
            revision: head.revision,
            generation: head.generation,
            document: head.document,
          },
          "account",
        );
      },
    );
  }

  /** Remove recovery, prepared requests, and cleanup intents inside a head-install transaction.
   * Deletion markers stay so each attempt is resolved by its own receipt lookup.
   * @param tx Transaction over drafts, operations, preferences, and careerProposals.
   * @param workspaceId Remove only records naming this workspace; omitted removes every record bound to the replaced head.
   * @returns Completion of the queued deletes.
   * @example await this.removeWorkspaceRecords(tx, deletedId)
   */
  private async removeWorkspaceRecords(
    tx: IDBTransaction,
    workspaceId?: string,
  ): Promise<void> {
    const drafts = tx.objectStore("drafts");
    const operations = tx.objectStore("operations");
    const proposals = tx.objectStore("careerProposals");
    if (workspaceId === undefined) {
      proposals.clear();
      drafts.clear();
      operations.clear();
      const preferences = tx.objectStore("preferences");
      const keys = await requestResult(preferences.getAllKeys());
      for (const key of keys)
        if (
          typeof key === "string" &&
          [
            RESOLVED_PREFIX,
            RECORD_ATTEMPT,
            RECORD_RECEIPT,
            VERSION_MARKER,
            RESUME_BUNDLE,
            VERSION_DELETED,
          ].some((prefix) => key.startsWith(prefix))
        )
          preferences.delete(key);
      return;
    }
    for (const work of await requestResult<CareerProposalWork[]>(
      proposals.getAll(),
    ))
      if (work.workspaceId === workspaceId) proposals.delete(work.id);
    for (const draft of await requestResult<CareerDraft[]>(drafts.getAll()))
      if (draft.workspaceId === workspaceId) drafts.delete(draft.draftId);
    for (const operation of await requestResult<Operation[]>(
      operations.getAll(),
    ))
      if (operation.request.workspaceId === workspaceId)
        operations.delete(operation.request.id);
    const preferences = tx.objectStore("preferences");
    const markers = await requestResult<VersionRequest[]>(
      preferences.getAll(
        IDBKeyRange.bound(VERSION_MARKER, VERSION_MARKER + "\uffff"),
      ),
    );
    for (const marker of markers)
      if (marker.workspaceId === workspaceId)
        preferences.delete(
          this.versionMarkerKey(marker.collectionId, marker.resumeId),
        );
    const attempts = await requestResult<RecordDeleteAttempt[]>(
      preferences.getAll(
        IDBKeyRange.bound(RECORD_ATTEMPT, `${RECORD_ATTEMPT}\uffff`),
      ),
    );
    for (const attempt of attempts)
      if (attempt.request.workspaceId === workspaceId)
        preferences.delete(RECORD_ATTEMPT + attempt.request.operationId);
    const bundles = await requestResult<ResumeBundle[]>(
      preferences.getAll(prefixRange(RESUME_BUNDLE)),
    );
    for (const { request } of bundles)
      if (request.workspaceId === workspaceId)
        preferences.delete(RESUME_BUNDLE + request.operationId);
  }

  /** Reject a write whose writer observed a workspace other than the stored one.
   * @param tx Transaction including heads.
   * @param workspaceId Workspace the writer observed; undefined skips the fence.
   * @returns Completion; throws `replaced` after that workspace's data was deleted.
   * @example await this.assertWorkspace(tx, head.workspaceId)
   */
  private async assertWorkspace(
    tx: IDBTransaction,
    workspaceId: string | undefined,
  ): Promise<void> {
    if (workspaceId === undefined) return;
    const head = await requestResult<CareerHead | undefined>(
      tx.objectStore("heads").get(this.headKey),
    );
    if (head && head.workspaceId !== workspaceId) throw deletedWorkspace();
  }

  /** Durably record one account deletion attempt before it is sent.
   * @param marker Stable operation ID, reviewed identity, and request hash.
   * @returns Completion; throws `replaced` when this browser already uses another workspace, or a storage error (then nothing may be sent).
   * @example await local.writeResetMarker(marker)
   */
  async writeResetMarker(marker: WorkspaceResetMarker): Promise<void> {
    await this.transaction(
      ["heads", "preferences"],
      "readwrite",
      async (tx) => {
        await this.assertWorkspace(tx, marker.reviewed.workspaceId);
        tx.objectStore("preferences").put(
          structuredClone(marker),
          `${RESET_PREFIX}${marker.operationId}`,
        );
      },
    );
  }

  /** List unresolved account deletion attempts.
   * @returns {Promise<WorkspaceResetMarker[]>} Markers in creation order.
   * @example await local.resetMarkers()
   */
  async resetMarkers(): Promise<WorkspaceResetMarker[]> {
    return this.transaction(["preferences"], "readonly", async (tx) => {
      const store = tx.objectStore("preferences");
      const keys = await requestResult(store.getAllKeys());
      const values = await requestResult(store.getAll());
      return keys
        .flatMap((key, index) =>
          typeof key === "string" && key.startsWith(RESET_PREFIX)
            ? [values[index] as WorkspaceResetMarker]
            : [],
        )
        .sort((a, b) => a.createdAt - b.createdAt);
    });
  }

  /** Remove one resolved deletion attempt's marker; other attempts are untouched.
   * @param operationId Resolved attempt.
   * @returns Completion.
   * @example await local.removeResetMarker(id)
   */
  async removeResetMarker(operationId: string): Promise<void> {
    await this.transaction(["preferences"], "readwrite", async (tx) => {
      tx.objectStore("preferences").delete(`${RESET_PREFIX}${operationId}`);
    });
  }

  /** Finish one server-confirmed account deletion in this browser in a single transaction.
   * Old-workspace records are removed only together with installing the fresh head, so a
   * delayed retry after newer work exists removes nothing but its own marker.
   * @param operationId Deletion attempt whose marker is resolved.
   * @param deletedId Workspace ID the server deleted.
   * @param head Fresh server head.
   * @returns Completion; failure leaves everything unchanged for a retry.
   * @example await local.completeWorkspaceReset(id, deletedId, head)
   */
  async completeWorkspaceReset(
    operationId: string,
    deletedId: string,
    head: CommittedHead,
  ): Promise<void> {
    await this.transaction(
      ["heads", "drafts", "operations", "preferences", "careerProposals"],
      "readwrite",
      async (tx) => {
        const heads = tx.objectStore("heads");
        const current = await requestResult<CareerHead | undefined>(
          heads.get(this.headKey),
        );
        const install = () =>
          heads.put(
            {
              workspaceId: head.workspaceId,
              collectionId: head.collectionId,
              revision: head.revision,
              generation: head.generation,
              document: head.document,
            },
            this.headKey,
          );
        if (!current) {
          // Without a cached head, writes were unfenced: remove only records that
          // name the deleted workspace and keep everything else.
          await this.removeWorkspaceRecords(tx, deletedId);
          install();
        } else if (
          current.workspaceId !== head.workspaceId &&
          current.generation < head.generation
        ) {
          await this.removeWorkspaceRecords(tx);
          install();
        }
        // Otherwise this head or a newer one is already installed. That install
        // removed the deleted workspace's records, and newer work stays.
        tx.objectStore("preferences").delete(`${RESET_PREFIX}${operationId}`);
      },
    );
  }

  /** Permanently delete the reviewed guest workspace's data and adopt a fresh workspace atomically.
   * One transaction rechecks the reviewed identity and revision, clears the previous workspace,
   * drafts, receipts, and cleanup intents, and installs a fresh schema-2 head with a new
   * workspace ID. Device preferences stay.
   * @param reviewed Identity and revision the user confirmed deleting.
   * @returns {Promise<WorkspaceResetOutcome>} The fresh head; throws `conflict` without writes when the workspace changed since review.
   * @example await storage.resetWorkspace(reviewed)
   */
  async resetWorkspace(
    reviewed: WorkspaceIdentity,
  ): Promise<WorkspaceResetOutcome> {
    if (this.headKey !== "guest")
      throw new CareerStorageError(
        "invalid",
        "Account workspace data is deleted through the account.",
      );
    const document = validateDocument(createCareerDocument());
    const head = await this.transaction(
      [...STORES],
      "readwrite",
      async (tx) => {
        const heads = tx.objectStore("heads");
        const current = await requestResult<CareerHead | undefined>(
          heads.get("guest"),
        );
        if (!current)
          throw new CareerStorageError(
            "conflict",
            "Workspace changed since you reviewed it. Review it again.",
          );
        const decision = resetHead(
          current,
          reviewed,
          document,
          crypto.randomUUID(),
        );
        if (!decision.ok)
          throw new CareerStorageError(decision.reason, decision.message);
        tx.objectStore("previous").clear();
        await this.removeWorkspaceRecords(tx);
        for (const store of VERSION_STORES) tx.objectStore(store).clear();
        const next: CareerHead = {
          ...decision.head,
          key: "guest",
          collectionId: crypto.randomUUID(),
          resumeStarts: {},
        };
        heads.put(next, "guest");
        return next;
      },
    );
    return { status: "deleted", by: "this-request", head, cleanup: "complete" };
  }

  /** Read browser preferences independently of workspace/recovery data.
   * @returns Stored versioned record or undefined. @example await storage.readDevicePreferences()
   */
  async readDevicePreferences(): Promise<unknown> {
    return this.transaction(["preferences"], "readonly", (tx) =>
      requestResult(tx.objectStore("preferences").get("device-settings-v1")),
    );
  }

  /** Persist browser preferences with transaction-completion acknowledgment.
   * @param values Validated preference record. @returns Completion or storage failure.
   * @example await storage.writeDevicePreferences({ version: 1, values })
   */
  async writeDevicePreferences(values: unknown): Promise<void> {
    await this.transaction(["preferences"], "readwrite", async (tx) => {
      await requestResult(
        tx.objectStore("preferences").put(values, "device-settings-v1"),
      );
    });
  }

  /** Release the database connection after the owning view unmounts.
   * @returns {void} No value.
   * @example storage.close()
   */
  close(): void {
    this.database.close();
  }

  /** Execute a strict-durability transaction, acknowledging only complete.
   * @param names Stores affected atomically.
   * @param mode Readonly or readwrite.
   * @param action Request-only async transaction work, without network/hashing/compiler awaits.
   * @returns Promise of action result after transaction completion; rejects on abort without partial writes.
   * @example storage.transaction(["heads"], "readonly", tx => ...)
   */
  private async transaction<T>(
    names: (typeof STORES)[number][],
    mode: IDBTransactionMode,
    action: (transaction: IDBTransaction) => Promise<T>,
  ): Promise<T> {
    let tx: IDBTransaction;
    try {
      tx = this.database.transaction(names, mode, { durability: "strict" });
    } catch {
      tx = this.database.transaction(names, mode);
    }
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () =>
        reject(tx.error ?? new Error("Storage transaction aborted."));
      tx.onerror = () => {};
    });
    try {
      const result = await action(tx);
      await done;
      return result;
    } catch (error) {
      try {
        tx.abort();
      } catch {}
      await done.catch(() => {});
      throw error;
    }
  }

  /** Load or atomically initialize clean schema-2 guest content.
   * @param initial Initial content only used when no committed head exists.
   * @returns {Promise<CareerHead>} Durable committed head.
   * @example await storage.load(createCareerDocument())
   */
  async load(initial?: CareerDocument): Promise<CareerHead> {
    return this.transaction(
      ["heads"],
      initial ? "readwrite" : "readonly",
      async (tx) => {
        const store = tx.objectStore("heads");
        const current = await requestResult<CareerHead | undefined>(
          store.get("guest"),
        );
        if (current) {
          try {
            validateDocument(current.document);
          } catch (error) {
            // Keep the stored record untouched and name it for a reviewed deletion.
            if (error instanceof UnsupportedWorkspaceError) {
              error.identity = {
                workspaceId: current.workspaceId,
                revision: current.revision,
                generation: current.generation,
              };
              error.document = current.document;
            }
            throw error;
          }
          return current;
        }
        if (!initial) throw new Error("No saved workspace is available.");
        const head: CareerHead = {
          key: "guest",
          workspaceId: crypto.randomUUID(),
          collectionId: crypto.randomUUID(),
          revision: 0,
          generation: 0,
          document: validateDocument(initial),
        };
        store.put(head, "guest");
        return head;
      },
    );
  }

  /** Persist a bounded recovery version, refusing to replace a newer acknowledged version.
   * @param draft Uncommitted scope/baseline values; malformed field values remain recoverable.
   * @param workspaceId Workspace the writer observed when it captured the draft. A write
   * from a tab that has not adopted a fresh workspace yet is rejected as `replaced`.
   * @returns {Promise<void>} Resolves only when the recovery transaction completes.
   * @example await storage.writeDraft(draft, head.workspaceId)
   */
  async writeDraft(draft: CareerDraft, workspaceId?: string): Promise<void> {
    draftSchema.parse(draft);
    if (
      new TextEncoder().encode(JSON.stringify(draft)).byteLength > DRAFT_BYTES
    )
      throw new CareerStorageError(
        "storage",
        `Recovery exceeds ${mib(DRAFT_BYTES)}. Keep this tab open and export recovery chunks.`,
      );
    await this.transaction(["drafts", "heads"], "readwrite", async (tx) => {
      await this.assertWorkspace(tx, workspaceId);
      const store = tx.objectStore("drafts");
      const old = await requestResult<CareerDraft | undefined>(
        store.get(draft.draftId),
      );
      if (!old || old.draftVersion <= draft.draftVersion)
        store.put(structuredClone(draft), draft.draftId);
    });
  }

  /** Remove a stored draft whose edits were reverted, preserving newer typing.
   * @param id Draft identity.
   * @param version Version without changes; a stored version above it is retained.
   * @param workspaceId Workspace the writer observed; rejects after its data was deleted.
   * @returns {Promise<void>} Completed atomic removal; nothing happens when no such version is stored.
   * @example await storage.removeUnchangedDraft(draft.draftId, draft.draftVersion)
   */
  async removeUnchangedDraft(
    id: string,
    version: number,
    workspaceId?: string,
  ): Promise<void> {
    await this.transaction(["drafts", "heads"], "readwrite", async (tx) => {
      await this.assertWorkspace(tx, workspaceId);
      const store = tx.objectStore("drafts");
      const stored = await requestResult<CareerDraft | undefined>(
        store.get(id),
      );
      if (stored && stored.draftVersion <= version) store.delete(id);
    });
  }

  /** Return unresolved drafts without age/count expiry or destructive cleanup.
   * @returns {Promise<CareerDraft[]>} All durable uncommitted recovery records.
   * @example await storage.drafts()
   */
  async drafts(): Promise<CareerDraft[]> {
    return this.transaction(
      ["drafts", "preferences"],
      "readonly",
      async (tx) => {
        const drafts = await requestResult<CareerDraft[]>(
          tx.objectStore("drafts").getAll(),
        );
        const versions = await this.resolvedDrafts(tx);
        return drafts.filter(
          (draft) => (versions.get(draft.draftId) ?? -1) < draft.draftVersion,
        );
      },
    );
  }

  /** Read Career proposal progress, dropping progress of a replaced workspace.
   * @param identity Workspace and generation now open.
   * @returns {Promise<CareerProposalWork[]>} Progress that still applies; other tabs may have stored it.
   * @example await storage.proposalWork(head)
   */
  async proposalWork(
    identity: Pick<WorkspaceIdentity, "workspaceId" | "generation">,
  ): Promise<CareerProposalWork[]> {
    return this.transaction(["careerProposals"], "readwrite", async (tx) => {
      const store = tx.objectStore("careerProposals");
      const works = await requestResult<CareerProposalWork[]>(store.getAll());
      return works.filter((work) => {
        const current =
          work.workspaceId === identity.workspaceId &&
          work.generation === identity.generation;
        // A tab that still shows an older generation must not drop newer work.
        if (!current && work.generation <= identity.generation)
          store.delete(work.id);
        return current;
      });
    });
  }

  /** Store the review progress of one Career proposal.
   * @param work Complete progress; it replaces the stored copy.
   * @returns {Promise<void>} Durable completion; rejects after the workspace was deleted.
   * @example await storage.saveProposalWork(work)
   */
  async saveProposalWork(work: CareerProposalWork): Promise<void> {
    await this.transaction(
      ["careerProposals", "heads"],
      "readwrite",
      async (tx) => {
        await this.assertWorkspace(tx, work.workspaceId);
        tx.objectStore("careerProposals").put(work, work.id);
      },
    );
  }

  /** Remove the review progress of one Career proposal.
   * @param id Proposal ID.
   * @returns {Promise<void>} Durable completion.
   * @example await storage.removeProposalWork(id)
   */
  async removeProposalWork(id: string): Promise<void> {
    await this.transaction(["careerProposals"], "readwrite", async (tx) => {
      tx.objectStore("careerProposals").delete(id);
    });
  }

  /** Read resolved versions in the same transaction as recovery discovery.
   * @param tx Transaction including preferences.
   * @returns Maximum explicitly resolved version per draft.
   * @example await this.resolvedDrafts(tx)
   */
  private async resolvedDrafts(tx: IDBTransaction) {
    const store = tx.objectStore("preferences");
    const keys = await requestResult(store.getAllKeys());
    const values = await requestResult(store.getAll());
    const versions = new Map<string, number>();
    for (const [i, key] of keys.entries()) {
      if (typeof key !== "string" || !key.startsWith(RESOLVED_PREFIX)) continue;
      const { id, version } = values[i] as ResolvedDraft;
      versions.set(id, Math.max(version, versions.get(id) ?? -1));
    }
    return versions;
  }

  /** Discard the explicitly resolved recovery version and older stored versions of it, preserving newer typing.
   * @param id Draft identity.
   * @param version Resolved version; a stored version above it is retained.
   * @param operationId Interrupted request explicitly resolved with this draft.
   * @returns {Promise<void>} Completed conditional cleanup.
   * @example await storage.discardDraft(draft.draftId, draft.draftVersion)
   */
  async discardDraft(
    id: string,
    version: number,
    operationId?: string,
  ): Promise<void> {
    const cleanup = await this.recordDiscard(id, version, operationId);
    await cleanup.finished;
  }

  /** Acknowledge the durable discard intent before physical recovery cleanup completes.
   * @param id Resolved draft identity.
   * @param version Highest resolved version.
   * @param operationId Explicitly resolved interrupted request.
   * @param reviewed When supplied, refuse if the stored record has advanced since review.
   * @returns A cleanup result only after the intent commits; rejects before confirmation.
   * @example await storage.confirmDraftDiscard(draft.draftId, draft.draftVersion)
   */
  async confirmDraftDiscard(
    id: string,
    version: number,
    operationId?: string,
    reviewed?: CareerDraft,
  ) {
    const cleanup = await this.recordDiscard(
      id,
      version,
      operationId,
      reviewed,
    );
    return {
      finished: cleanup.finished.then(
        () => true,
        () => false,
      ),
    };
  }

  /** Write a versioned intent, then begin retryable removal.
   * @param id Resolved draft identity.
   * @param version Highest resolved version.
   * @param operationId Explicitly resolved interrupted request.
   * @param reviewed Stored draft version displayed to the user, if this was a recovery review.
   * @returns The separate removal promise after durable confirmation.
   * @example await this.recordDiscard(id, version)
   */
  private async recordDiscard(
    id: string,
    version: number,
    operationId?: string,
    reviewed?: CareerDraft,
  ) {
    const key = `${RESOLVED_PREFIX}${id}/${version}`;
    const intent = { id, version, operationId };
    await this.transaction(
      reviewed ? ["drafts", "preferences"] : ["preferences"],
      "readwrite",
      async (tx) => {
        if (reviewed) {
          const current = await requestResult<CareerDraft | undefined>(
            tx.objectStore("drafts").get(id),
          );
          if (
            current &&
            (current.draftVersion > version ||
              (current.draftVersion === version &&
                !matchesDraftVersion(reviewed, current)))
          )
            throw new CareerStorageError(
              "conflict",
              "A newer draft is available.",
            );
        }
        tx.objectStore("preferences").put(intent, key);
      },
    );
    return { finished: this.cleanupDraft(key, intent) };
  }

  /** Retry durable, explicitly resolved versions; never delete a newer draft.
   * @returns Completion of all pending cleanup attempts; failure retains the intent for next load.
   * @example await storage.retryDraftCleanup()
   */
  async retryDraftCleanup(): Promise<void> {
    const intents = await this.transaction(
      ["preferences"],
      "readonly",
      async (tx) => {
        const store = tx.objectStore("preferences");
        const keys = await requestResult(store.getAllKeys());
        const values = await requestResult(store.getAll());
        return keys.flatMap((key, index) =>
          typeof key === "string" && key.startsWith(RESOLVED_PREFIX)
            ? [
                {
                  key,
                  value: values[index] as {
                    id: string;
                    version: number;
                    operationId?: string;
                  },
                },
              ]
            : [],
        );
      },
    );
    for (const { key, value } of intents) await this.cleanupDraft(key, value);
  }

  /** Remove a resolved version (and older stored versions of it) with its durable intent in one transaction.
   * @param key Internal cleanup intent identity.
   * @param intent Explicitly resolved draft identity/version.
   * @returns Completed atomic cleanup, preserving any newer recovery.
   * @example await this.cleanupDraft(key, { id, version })
   */
  private async cleanupDraft(
    key: string,
    intent: { id: string; version: number; operationId?: string },
  ): Promise<void> {
    await this.transaction(
      ["drafts", "preferences", "operations"],
      "readwrite",
      async (tx) => {
        const store = tx.objectStore("drafts");
        const draft = await requestResult<CareerDraft | undefined>(
          store.get(intent.id),
        );
        // The resolved in-memory version is the newest; older stored versions of
        // the same draft were never newer edits, so they resolve with it.
        const resolved =
          draft !== undefined && draft.draftVersion <= intent.version;
        if (resolved) store.delete(intent.id);
        const operationId =
          intent.operationId ??
          (draft?.draftVersion === intent.version
            ? draft.operationId
            : undefined);
        if (operationId) {
          const operations = tx.objectStore("operations");
          const operation = await requestResult<Operation | undefined>(
            operations.get(operationId),
          );
          if (
            operation?.request.draftId === intent.id &&
            operation.request.draftVersion === intent.version
          ) {
            if (operation.result)
              operations.put(
                { ...operation, awaitingAcknowledgment: false },
                operationId,
              );
            else operations.delete(operationId);
          }
        }
        tx.objectStore("preferences").delete(key);
      },
    );
  }

  /** Persist one immutable request before attempting its commit.
   * @param request Validated scope/baseline/payload and stable operation identity.
   * @param fresh True only for a newly allocated operation ID, false for any retry/recovery.
   * @param workspaceId Workspace the writer observed; rejected as `replaced` after its data was deleted.
   * @returns {Promise<void>} Durable request confirmation; unknown retries and ID reuse with different bytes throw.
   * @example await storage.prepare(request, true, head.workspaceId)
   */
  async prepare(
    request: SaveRequest,
    fresh = true,
    workspaceId?: string,
  ): Promise<void> {
    if (scopeFingerprint(request) !== request.fingerprint)
      throw new CareerStorageError(
        "invalid",
        "Save request fingerprint differs from its immutable content.",
      );
    await this.transaction(
      ["operations", "heads", "preferences"],
      "readwrite",
      async (tx) => {
        await this.assertWorkspace(tx, workspaceId);
        if (
          await requestResult(
            tx.objectStore("preferences").getKey(RECORD_RECEIPT + request.id),
          )
        )
          throw new CareerStorageError(
            "invalid",
            "This operation ID belongs to a career record operation.",
          );
        const store = tx.objectStore("operations");
        const old = await requestResult<Operation | undefined>(
          store.get(request.id),
        );
        if (
          old &&
          (old.request.fingerprint !== request.fingerprint ||
            (old.request.baselineRevision !== undefined &&
              old.request.baselineRevision !== request.baselineRevision))
        )
          throw new CareerStorageError(
            "invalid",
            "Operation identity cannot be reused with changed content.",
          );
        if (!old && !fresh)
          throw new CareerStorageError(
            "uncertain",
            "Save outcome unknown. Compare current content and reconcile before a new Save.",
          );
        if (!old)
          store.put(
            { request: structuredClone(request) } satisfies Operation,
            request.id,
          );
      },
    );
  }

  /** Atomically recheck generation and scope, commit a Save, receipt, and exact recovery cleanup.
   * @param operationId Previously prepared stable operation ID.
   * @returns {Promise<CareerHead>} Prior receipt or newly acknowledged head; missing history is unknown and never replayed.
   * @example await storage.commit(operationId)
   */
  async commit(operationId: string): Promise<CareerHead> {
    return this.transaction(
      ["heads", "operations", "drafts", "versions"],
      "readwrite",
      async (tx) => {
        const operations = tx.objectStore("operations");
        const operation = await requestResult<Operation | undefined>(
          operations.get(operationId),
        );
        if (!operation)
          throw new CareerStorageError(
            "uncertain",
            "Save outcome unknown. Compare current content and reconcile before a new Save.",
          );
        const request = operation.request;
        const heads = tx.objectStore("heads");
        const head = await requestResult<CareerHead>(heads.get("guest"));
        if (
          head.workspaceId !== request.workspaceId ||
          head.generation !== request.generation
        )
          throw new CareerStorageError(
            "replaced",
            "Workspace was replaced. Compare or restore this draft as new.",
          );
        if (operation.result) {
          if (request.draftId) {
            const drafts = tx.objectStore("drafts");
            const draft = await requestResult<CareerDraft | undefined>(
              drafts.get(request.draftId),
            );
            if (draft?.draftVersion === request.draftVersion)
              drafts.delete(request.draftId);
          }
          return head;
        }
        const decision = commitScopeRequest(head, request);
        if (!decision.ok)
          throw new CareerStorageError(decision.reason, decision.message);
        const next = decision.head;
        const removed = removedResumes(head.document, next.document);
        if (
          removed.length &&
          (await this.activeVersions(tx, head)).some(({ resumeId }) =>
            removed.includes(resumeId),
          )
        )
          throw Object.assign(
            new CareerStorageError("conflict", RESUME_REVIEW_REQUIRED),
            { serverCode: "review_required" },
          );
        next.resumeStarts = resumeStarts(
          head.resumeStarts ?? {},
          head.document,
          next,
        );
        heads.put(next, "guest");
        operations.put(
          {
            ...operation,
            completedAt: Date.now(),
            awaitingAcknowledgment: true,
            result: { revision: next.revision, generation: next.generation },
          },
          operationId,
        );
        if (request.draftId) {
          const drafts = tx.objectStore("drafts");
          const draft = await requestResult<CareerDraft | undefined>(
            drafts.get(request.draftId),
          );
          if (
            draft !== undefined &&
            request.draftVersion !== undefined &&
            draft.draftVersion <= request.draftVersion
          )
            drafts.delete(request.draftId);
        }
        return next;
      },
    );
  }

  /** Read one prepared immutable request.
   * @param operationId Stable operation ID.
   * @returns The stored request, or undefined when none is retained.
   * @example const request = await storage.operation(id)
   */
  async operation(operationId: string): Promise<SaveRequest | undefined> {
    return this.transaction(["operations"], "readonly", async (tx) => {
      const operation = await requestResult<Operation | undefined>(
        tx.objectStore("operations").get(operationId),
      );
      return operation?.request;
    });
  }

  /** Record a commit confirmed elsewhere (the account server) and clean up the exact draft version.
   * The receipt stays protected until acknowledged, like a local guest commit.
   * @param operationId Prepared operation that the server acknowledged.
   * @param result Server-committed revision and generation.
   * @returns Completion; throws `uncertain` when the request is no longer stored.
   * @example await storage.recordCommitted(id, { revision: 4, generation: 0 })
   */
  async recordCommitted(
    operationId: string,
    result: Pick<CareerHead, "revision" | "generation">,
  ): Promise<void> {
    await this.transaction(
      ["operations", "drafts"],
      "readwrite",
      async (tx) => {
        const operations = tx.objectStore("operations");
        const operation = await requestResult<Operation | undefined>(
          operations.get(operationId),
        );
        if (!operation)
          throw new CareerStorageError(
            "uncertain",
            "Save outcome unknown. Compare current content and reconcile before a new Save.",
          );
        if (!operation.result)
          operations.put(
            {
              ...operation,
              completedAt: Date.now(),
              awaitingAcknowledgment: true,
              result,
            },
            operationId,
          );
        const { draftId, draftVersion } = operation.request;
        if (draftId) {
          const drafts = tx.objectStore("drafts");
          const draft = await requestResult<CareerDraft | undefined>(
            drafts.get(draftId),
          );
          if (draft?.draftVersion === draftVersion) drafts.delete(draftId);
        }
      },
    );
  }

  /** Mark a received commit outcome eligible for bounded receipt retention.
   * @param operationId Confirmed immutable Save/Undo/Redo operation.
   * @returns Completed acknowledgment; failure leaves the receipt protected.
   * @example await storage.acknowledge(request.id)
   */
  async acknowledge(operationId: string): Promise<void> {
    await this.transaction(["operations"], "readwrite", async (tx) => {
      const store = tx.objectStore("operations");
      const operation = await requestResult<Operation | undefined>(
        store.get(operationId),
      );
      if (operation?.result)
        store.put({ ...operation, awaitingAcknowledgment: false }, operationId);
    });
  }

  /** Durably retain the reviewed Delete and its eligible inverse before dispatch.
   * @param attempt Immutable request and optional inverse.
   * @returns Completion after the attempt is stored.
   * @example await storage.prepareRecordDeletion({ request, inverse })
   */
  async prepareRecordDeletion(attempt: RecordDeleteAttempt): Promise<void> {
    await this.transaction(
      ["heads", "preferences"],
      "readwrite",
      async (tx) => {
        await this.assertWorkspace(tx, attempt.request.workspaceId);
        const store = tx.objectStore("preferences");
        const key = RECORD_ATTEMPT + attempt.request.operationId;
        if (await requestResult(store.get(key)))
          throw new CareerStorageError(
            "invalid",
            "This Delete is already prepared.",
          );
        store.put(attempt, key);
      },
    );
  }

  /** Find interrupted record deletions without reading form or order recovery.
   * @returns Pending deletions for this workspace owner.
   * @example await storage.recordDeletionAttempts()
   */
  async recordDeletionAttempts(): Promise<RecordDeleteAttempt[]> {
    return this.transaction(["preferences"], "readonly", (tx) =>
      requestResult(
        tx
          .objectStore("preferences")
          .getAll(IDBKeyRange.bound(RECORD_ATTEMPT, `${RECORD_ATTEMPT}\uffff`)),
      ),
    );
  }

  /** Claim one Undo handoff, replacing any abandoned lease.
   * @param id Delete operation ID.
   * @param token Claimant's unique token.
   * @returns True when this claimant may register the history step.
   * @example await storage.claimRecordUndo(id, crypto.randomUUID())
   */
  async claimRecordUndo(id: string, token: string): Promise<boolean> {
    return this.transaction(["preferences"], "readwrite", async (tx) => {
      const store = tx.objectStore("preferences");
      const key = RECORD_ATTEMPT + id;
      const attempt = await requestResult<RecordDeleteAttempt | undefined>(
        store.get(key),
      );
      if (!attempt || (attempt.claim && attempt.claim.until > Date.now()))
        return false;
      store.put(
        {
          ...attempt,
          claim: { token, until: Date.now() + RECORD_UNDO_LEASE_MS },
        },
        key,
      );
      return true;
    });
  }

  /** Clear the retained inverse after its matching claimant finishes the handoff.
   * @param id Delete operation ID.
   * @param token Token of the current claim.
   * @param register Synchronously register the step under the token fence. False retains the inverse.
   * @returns False when another tab owns the handoff.
   * @example await storage.finishRecordUndo(id, token)
   */
  async finishRecordUndo(
    id: string,
    token: string,
    register?: () => boolean,
  ): Promise<boolean> {
    return this.transaction(["preferences"], "readwrite", async (tx) => {
      const store = tx.objectStore("preferences");
      const key = RECORD_ATTEMPT + id;
      const attempt = await requestResult<RecordDeleteAttempt | undefined>(
        store.get(key),
      );
      if (attempt?.claim?.token !== token) return false;
      if (register?.() === false) return false;
      store.delete(key);
      return true;
    });
  }

  /** Verify a local receipt without dispatching the mutating request again.
   * @param request Exact original bytes.
   * @returns Recorded outcome or unknown.
   * @example await storage.recordOperationStatus(request)
   */
  async recordOperationStatus(
    request: RecordOperationRequest,
  ): Promise<"committed" | "cancelled" | "unknown"> {
    const hash = await recordDigest(request);
    const receipt = await this.transaction(["preferences"], "readonly", (tx) =>
      requestResult<RecordReceipt | undefined>(
        tx.objectStore("preferences").get(RECORD_RECEIPT + request.operationId),
      ),
    );
    if (!receipt || receipt.requestHash !== hash) return "unknown";
    return receipt.kind === "record-cancelled" ? "cancelled" : "committed";
  }

  /** Commit a guest record operation and compact receipt atomically.
   * The digest work runs outside IndexedDB, then a write transaction compares the
   * exact head used by the decision. A racing Save forces a new decision.
   * @param request Immutable operation.
   * @param mode First dispatch, explicit retry, or retirement.
   * @returns Confirmed outcome and current head.
   * @example await storage.recordOperation(request, "retry")
   */
  async recordOperation(
    request: RecordOperationRequest,
    mode: "first" | "retry" | "retire",
  ): Promise<RecordOperationResult> {
    if (this.headKey !== "guest")
      throw new CareerStorageError(
        "invalid",
        "Account changes require server acknowledgment.",
      );
    const hash = await recordDigest(request);
    const key = RECORD_RECEIPT + request.operationId;
    for (;;) {
      const { head, marker, original } = await this.transaction(
        ["heads", "preferences"],
        "readonly",
        async (tx) => {
          const store = tx.objectStore("preferences");
          const marker = await requestResult<RecordReceipt | undefined>(
            store.get(key),
          );
          const head = await requestResult<CareerHead | undefined>(
            tx.objectStore("heads").get("guest"),
          );
          const original =
            mode === "retire" || marker || request.kind === "record-delete"
              ? undefined
              : await requestResult<RecordReceipt | undefined>(
                  store.get(RECORD_RECEIPT + request.deletionId),
                );
          return { head, marker, original };
        },
      );
      if (!head)
        throw new CareerStorageError("replaced", "Reload the saved workspace.");
      const decision =
        mode !== "retire" && !marker
          ? await decideRecordOperation(
              head,
              request,
              mode === "retry",
              original,
            )
          : null;
      const result = await this.transaction(
        ["heads", "preferences", "operations"],
        "readwrite",
        async (tx) => {
          const store = tx.objectStore("preferences");
          const heads = tx.objectStore("heads");
          const existing = await requestResult<RecordReceipt | undefined>(
            store.get(key),
          );
          const current = await requestResult<CareerHead>(heads.get("guest"));
          if (existing) {
            if (existing.requestHash !== hash)
              throw new CareerStorageError(
                "invalid",
                "This operation ID belongs to a different request.",
              );
            if (existing.kind === "record-cancelled" && mode !== "retire")
              throw new CareerStorageError(
                "conflict",
                "This operation was retired. Review the current record again.",
              );
            return {
              status:
                existing.kind === "record-cancelled"
                  ? "cancelled"
                  : "committed",
              head: current,
            } as const;
          }
          if (
            await requestResult(
              tx.objectStore("operations").getKey(request.operationId),
            )
          )
            throw new CareerStorageError(
              "invalid",
              "This operation ID belongs to a Save.",
            );
          if (mode === "retire") {
            store.put(
              {
                kind: "record-cancelled",
                requestHash: hash,
                revision: current.revision,
              } satisfies RecordReceipt,
              key,
            );
            return { status: "cancelled", head: current } as const;
          }
          if (
            mode === "retry" &&
            (current.revision !== request.revision ||
              current.workspaceId !== request.workspaceId ||
              current.generation !== request.generation)
          )
            throw new CareerStorageError(
              "conflict",
              "The saved workspace advanced. Review the record again.",
            );
          if (
            current.workspaceId !== head.workspaceId ||
            current.revision !== head.revision ||
            current.generation !== head.generation
          )
            return null;
          if (!decision)
            throw new CareerStorageError(
              "conflict",
              "The saved workspace changed. Review the record again.",
            );
          store.put(
            {
              kind: request.kind,
              requestHash: hash,
              revision: decision.head.revision,
              inverseHash: decision.inverseHash,
            } satisfies RecordReceipt,
            key,
          );
          heads.put(decision.head, "guest");
          return { status: "committed", head: decision.head } as const;
        },
      );
      if (result) return result;
    }
  }

  /** Discover interrupted completed Saves whose exact draft cleanup already committed.
   * @returns Recoverable requests for explicit comparison/retry, never automatic replay.
   * @example const interrupted = await storage.uncertainDrafts()
   */
  async uncertainDrafts(): Promise<CareerDraft[]> {
    return this.transaction(
      ["operations", "heads", "preferences"],
      "readonly",
      async (tx) => {
        const operations = await requestResult<Operation[]>(
          tx.objectStore("operations").getAll(),
        );
        const head = await requestResult<CareerHead | undefined>(
          tx.objectStore("heads").get(this.headKey),
        );
        const versions = await this.resolvedDrafts(tx);
        return operations
          .filter(
            (op) =>
              op.awaitingAcknowledgment &&
              op.request.draftId &&
              op.request.draftVersion &&
              (versions.get(op.request.draftId) ?? -1) <
                op.request.draftVersion,
          )
          .map(({ request }) => ({
            draftId: request.draftId!,
            draftVersion: request.draftVersion!,
            workspaceId: request.workspaceId,
            generation: request.generation,
            baselineRevision: request.baselineRevision ?? head?.revision ?? 0,
            scope: request.scope,
            baseline: request.baseline,
            values: request.values,
            operationId: request.id,
            fingerprint: request.fingerprint,
            automaticResumeId: request.automaticResumeId,
          }));
      },
    );
  }

  private versionMarkerKey(collectionId: string, resumeId: string) {
    return VERSION_MARKER + JSON.stringify([collectionId, resumeId]);
  }

  /** Read or conditionally change the account capture marker, without saving PDF bytes locally.
   * @param collectionId Reviewed collection.
   * @param resumeId Resume within the collection.
   * @param change Request to reserve or operation ID to acknowledge.
   * @returns Prior request, or undefined if no attempt existed.
   * @example await local.versionMarker(collectionId,resumeId,request)
   */
  async versionMarker(
    collectionId: string,
    resumeId: string,
    change?: VersionRequest | string,
  ) {
    return this.transaction(
      ["heads", "preferences"],
      change ? "readwrite" : "readonly",
      async (tx) => {
        const store = tx.objectStore("preferences");
        const key = this.versionMarkerKey(collectionId, resumeId);
        const prior = await requestResult<VersionRequest | undefined>(
          store.get(key),
        );
        if (typeof change === "string") {
          if (prior?.operationId === change) store.delete(key);
        } else if (change) {
          await this.assertWorkspace(tx, change.workspaceId);
          if (prior && canonicalJson(prior) !== canonicalJson(change))
            throw new Error(
              "Resolve the previous attempt before creating another version.",
            );
          if (!prior) store.add(change, key);
        }
        return prior;
      },
    );
  }

  /** Commit a guest version with its metadata receipt. All hashing precedes the write transaction.
   * @param prepared Immutable review and exact saved PDF.
   * @returns Completion after every write, including the initial title, or an identical receipt. Rejects stale reviews and quota failures.
   * @example await storage.captureVersion(prepared)
   */
  async captureVersion({ request, pdf, snapshot }: PreparedVersion) {
    const {
      operationId: versionId,
      collectionId,
      title,
      ...identity
    } = request;
    const key = [collectionId, versionId];
    const requestHash = await sha256Hex(canonicalJson(request));
    const bytes = new Uint8Array(await pdf.arrayBuffer());
    if (
      (await sha256Hex(bytes)) !== request.pdfSha256 ||
      (await sha256Hex(snapshot)) !== request.snapshotSha256
    )
      throw new Error(VERSION_CHANGED);
    const receipt = async (tx: IDBTransaction) => {
      const prior = await requestResult<{ requestHash: string } | undefined>(
        tx.objectStore("versions").get(key),
      );
      if (prior && prior.requestHash !== requestHash)
        throw new Error("Version request identity was reused.");
      return prior;
    };
    if (await this.transaction(["versions"], "readonly", receipt)) return;
    const frozen = freezeResume((await this.load()).document, request.resumeId);
    const reviewed = { snapshot, pdfBaseFilename: request.pdfBaseFilename };
    if (!sameReview(frozen, reviewed)) throw new Error(VERSION_CHANGED);
    const { snapshotBytes, pdfBytes } = await versionDigests(
      frozen,
      bytes,
      request.fingerprint,
    );
    await this.transaction(
      ["heads", "preferences", ...VERSION_STORES],
      "readwrite",
      async (tx) => {
        if (await receipt(tx)) return;
        if (
          await requestResult(
            tx
              .objectStore("preferences")
              .getKey(VERSION_DELETED + `${collectionId}/${versionId}`),
          )
        )
          throw new Error(VERSION_CHANGED);
        const current = await requestResult<CareerHead>(
          tx.objectStore("heads").get("guest"),
        );
        if (!currentVersionScope(current, request, current.resumeStarts ?? {}))
          throw new Error(VERSION_CHANGED);
        const committed = freezeResume(current.document, request.resumeId);
        if (!sameReview(committed, reviewed)) throw new Error(VERSION_CHANGED);
        const existing = await this.activeVersions(tx, current);
        const metadata: VersionMetadata = {
          ...identity,
          collectionId,
          versionId,
          pdfBaseFilename: committed.pdfBaseFilename,
          rendererId: VERSION_RENDERER,
          capturedAt: new Date().toISOString(),
          snapshotBytes,
          pdfBytes,
        };
        const details =
          title === undefined ? undefined : capturedVersionDetails(title);
        const limit = versionLimit(
          await this.versionUsage(tx, collectionId, existing),
          { ...metadata, detailsBytes: versionDetailsBytes(details) },
        );
        if (limit) throw new Error(limit);
        if (details) tx.objectStore("versionDetails").add(details, key);
        tx.objectStore("versions").add({ ...metadata, requestHash }, key);
        tx.objectStore("versionSnapshots").add(snapshot, key);
        tx.objectStore("versionPdfs").add(pdf, key);
      },
    );
  }

  /** List active guest metadata without opening snapshot or PDF stores.
   * @returns Newest first with titles and note counts, for this collection only.
   * @example await storage.listVersions()
   */
  async listVersions(): Promise<VersionListItem[]> {
    return this.transaction(
      ["heads", "versions", "versionDetails"],
      "readonly",
      async (tx) => {
        const head = await requestResult<CareerHead>(
          tx.objectStore("heads").get("guest"),
        );
        const rows = await this.activeVersions(tx, head);
        if (!rows.length) return [];
        const stored = await this.collectionDetails(tx, head.collectionId!);
        return rows
          .map(({ requestHash, ...metadata }) => {
            void requestHash;
            const { title, titleRevision, notes, revision } =
              stored.get(metadata.versionId) ?? emptyVersionDetails();
            return {
              ...metadata,
              title,
              titleRevision,
              noteCount: notes.length,
              detailRevision: revision,
            };
          })
          .sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));
      },
    );
  }

  /** Read every stored title and note record of one collection.
   * @param tx Transaction including versionDetails.
   * @param collectionId Active collection.
   * @returns {Promise<Map<string, VersionDetails>>} Details by version ID; versions without any are absent.
   * @example await this.collectionDetails(tx, head.collectionId)
   */
  private async collectionDetails(
    tx: IDBTransaction,
    collectionId: string,
  ): Promise<Map<string, VersionDetails>> {
    const store = tx.objectStore("versionDetails");
    const range = collectionRange(collectionId);
    const keys = await requestResult(store.getAllKeys(range));
    const values = await requestResult<VersionDetails[]>(store.getAll(range));
    return new Map(
      keys.map((key, index) => [(key as string[])[1], values[index]]),
    );
  }

  /** Add the size of each version's private details for the collection limits.
   * @param tx Transaction including versionDetails.
   * @param collectionId Collection the rows belong to.
   * @param rows Version metadata.
   * @returns Rows with `detailsBytes`.
   * @example await this.versionUsage(tx, collectionId, existing)
   */
  private async versionUsage(
    tx: IDBTransaction,
    collectionId: string,
    rows: StoredVersion[],
  ) {
    const stored = await this.collectionDetails(tx, collectionId);
    return rows.map((row) => ({
      ...row,
      detailsBytes: versionDetailsBytes(stored.get(row.versionId)),
    }));
  }

  /** Read one active version's private title and notes.
   * @param key Listed version.
   * @returns {Promise<VersionDetails | undefined>} Details, or undefined for inactive keys.
   * @example await storage.versionDetails(version)
   */
  async versionDetails({
    collectionId,
    versionId,
  }: Pick<VersionMetadata, "collectionId" | "versionId">): Promise<
    VersionDetails | undefined
  > {
    return this.transaction(
      ["heads", "versions", "versionDetails"],
      "readonly",
      async (tx) => {
        const head = await requestResult<CareerHead>(
          tx.objectStore("heads").get("guest"),
        );
        if (head?.collectionId !== collectionId) return;
        const key = [collectionId, versionId];
        const row = await requestResult<StoredVersion | undefined>(
          tx.objectStore("versions").get(key),
        );
        if (!row || row.deletion) return;
        return (
          (await requestResult<VersionDetails | undefined>(
            tx.objectStore("versionDetails").get(key),
          )) ?? emptyVersionDetails()
        );
      },
    );
  }

  /** Commit one title or note change in a transaction that never opens the capture's payloads.
   * The transaction outcome is always known here, so guests keep no change receipts.
   * @param request Change and the resume lifetime it was made in.
   * @returns {Promise<VersionDetails>} Stored details. Throws `conflict` for a competing edit, a replaced workspace or a missing version, and `invalid` at a limit.
   * @example await storage.changeVersionDetails(request)
   */
  async changeVersionDetails(
    request: VersionDetailRequest,
  ): Promise<VersionDetails> {
    const { collectionId, versionId, resumeId, change } = request;
    const key = [collectionId, versionId];
    return this.transaction(
      ["heads", "versions", "versionDetails"],
      "readwrite",
      async (tx) => {
        const head = await requestResult<CareerHead>(
          tx.objectStore("heads").get("guest"),
        );
        if (!currentVersionScope(head, request, head.resumeStarts ?? {}))
          throw new CareerStorageError("conflict", VERSION_SCOPE_CHANGED);
        const rows = await this.activeVersions(tx, head);
        if (
          !rows.some(
            (row) => row.versionId === versionId && row.resumeId === resumeId,
          )
        )
          throw new CareerStorageError("conflict", VERSION_UNAVAILABLE);
        const stored = await this.collectionDetails(tx, collectionId);
        const details = stored.get(versionId) ?? emptyVersionDetails();
        try {
          const next = applyVersionDetailChange(
            details,
            change,
            new Date().toISOString(),
          );
          const others = rows.reduce(
            (sum, row) =>
              row.versionId === versionId
                ? sum
                : sum + versionDetailsBytes(stored.get(row.versionId)),
            0,
          );
          checkVersionDetailsBudget(others, details, next);
          if (next !== details) tx.objectStore("versionDetails").put(next, key);
          return next;
        } catch (error) {
          if (error instanceof VersionDetailError)
            throw new CareerStorageError(
              error.code === "conflict" ? "conflict" : "invalid",
              error.message,
            );
          throw error;
        }
      },
    );
  }

  /** Read one private guest payload if its collection is still active.
   * @param key Metadata selected from the active list.
   * @param part Which artifact to load.
   * @returns Original PDF Blob or canonical snapshot text, undefined for inactive keys.
   * @example await storage.versionPart(version,"pdf")
   */
  async versionPart(
    {
      collectionId,
      versionId,
    }: Pick<VersionMetadata, "collectionId" | "versionId">,
    part: "pdf" | "snapshot",
  ) {
    const store = part === "pdf" ? "versionPdfs" : "versionSnapshots";
    return this.transaction(
      ["heads", "versions", store],
      "readonly",
      async (tx) => {
        const head = await requestResult<CareerHead>(
          tx.objectStore("heads").get("guest"),
        );
        if (head?.collectionId !== collectionId) return;
        const key = [collectionId, versionId];
        const row = await requestResult<StoredVersion | undefined>(
          tx.objectStore("versions").get(key),
        );
        if (!row || row.deletion) return;
        return requestResult<Blob | string | undefined>(
          tx.objectStore(store).get(key),
        );
      },
    );
  }

  /** Read versions of the active collection, without those of deleted resumes.
   * @param tx Transaction including versions.
   * @param head Current guest head.
   * @returns Stored metadata rows in key order.
   * @example await this.activeVersions(tx, head)
   */
  private async activeVersions(
    tx: IDBTransaction,
    head: CareerHead | undefined,
  ): Promise<StoredVersion[]> {
    if (!head?.collectionId) return [];
    const rows = await requestResult<StoredVersion[]>(
      tx.objectStore("versions").getAll(collectionRange(head.collectionId)),
    );
    return rows.filter(({ deletion }) => !deletion);
  }

  /** Permanently delete one guest version, leaving a tombstone that stops a late capture retry.
   * @param request Version and the resume lifetime it was listed in.
   * @returns Completion, also when the version is already gone. Throws `conflict` after replacement or restoration.
   * @example await storage.deleteVersion({ ...version, revision: head.revision })
   */
  async deleteVersion(request: VersionDeleteRequest): Promise<void> {
    const { collectionId, versionId } = request;
    const key = [collectionId, versionId];
    await this.transaction(
      ["heads", "preferences", ...VERSION_STORES],
      "readwrite",
      async (tx) => {
        const head = await requestResult<CareerHead>(
          tx.objectStore("heads").get("guest"),
        );
        if (!currentVersionScope(head, request, head.resumeStarts ?? {}))
          throw new CareerStorageError("conflict", VERSION_SCOPE_CHANGED);
        for (const store of VERSION_STORES) tx.objectStore(store).delete(key);
        tx.objectStore("preferences").put(
          true,
          VERSION_DELETED + `${collectionId}/${versionId}`,
        );
      },
    );
  }

  /** Review the private versions one resume deletion affects.
   * @param scope `resume/<id>`.
   * @returns Exact impact and the request that confirms it. Throws `conflict` when the resume is missing.
   * @example await storage.reviewResumeDeletion("resume/application")
   */
  async reviewResumeDeletion(scope: string): Promise<ResumeReview> {
    const { head, versions } = await this.readVersions();
    const review = await reviewResumeDeletion(head, scope, versions, []);
    if (!review)
      throw new CareerStorageError("conflict", "This resume no longer exists.");
    const { impact, request } = review;
    return { impact, request };
  }

  /** Read the guest head with its active version metadata.
   * @returns Consistent head and versions.
   * @example const { head, versions } = await this.readVersions()
   */
  private async readVersions() {
    return this.transaction(["heads", "versions"], "readonly", async (tx) => {
      const head = await requestResult<CareerHead>(
        tx.objectStore("heads").get("guest"),
      );
      return { head, versions: await this.activeVersions(tx, head) };
    });
  }

  /** Commit or retire one guest resume deletion or restoration with its receipt.
   * Digests run outside IndexedDB; a write transaction then compares the records the
   * decision used, so a racing Save or capture forces a new decision.
   * @param request Immutable request; repeating a committed one returns its receipt.
   * @param mode Commit, or permanently retire an unresolved request.
   * @returns Durable outcome and current head.
   * @example await storage.resumeOperation(request, "commit")
   */
  async resumeOperation(
    request: ResumeOperationRequest,
    mode: "commit" | "retire",
  ): Promise<ResumeOperationResult> {
    if (this.headKey !== "guest")
      throw new CareerStorageError(
        "invalid",
        "Account changes require server acknowledgment.",
      );
    const requestHash = await recordDigest(request);
    const key = RECORD_RECEIPT + request.operationId;
    const ids = (rows: StoredVersion[]) =>
      rows.map(({ versionId }) => versionId).join();
    for (;;) {
      const read = await this.readVersions();
      const decision =
        mode === "commit" && request.kind === "resume-delete"
          ? await decideResumeDeletion(
              read.head,
              request,
              read.head.resumeStarts ?? {},
              read.versions,
              [],
            )
          : null;
      const result = await this.transaction(
        ["heads", "preferences", ...VERSION_STORES],
        "readwrite",
        async (tx): Promise<ResumeOperationResult | null> => {
          const preferences = tx.objectStore("preferences");
          const heads = tx.objectStore("heads");
          const receipt = await requestResult<
            { kind: string; requestHash: string } | undefined
          >(preferences.get(key));
          const head = await requestResult<CareerHead>(heads.get("guest"));
          if (receipt) {
            if (receipt.requestHash !== requestHash)
              throw new CareerStorageError(
                "invalid",
                "This operation ID belongs to a different request.",
              );
            const cancelled = receipt.kind === "record-cancelled";
            if (cancelled && mode === "commit")
              throw new CareerStorageError(
                "conflict",
                "This operation was retired. Review the resume again.",
              );
            const bundle = await requestResult(
              preferences.getKey(RESUME_BUNDLE + request.operationId),
            );
            return {
              status: cancelled ? "cancelled" : "committed",
              head,
              retained: bundle !== undefined,
            };
          }
          const finish = (kind: string, revision: number) =>
            preferences.put({ kind, requestHash, revision }, key);
          if (mode === "retire") {
            finish("record-cancelled", head.revision);
            return { status: "cancelled", head, retained: false };
          }
          let retained = false;
          const versions = await this.activeVersions(tx, head);
          let next: CareerHead;
          if (request.kind === "resume-delete") {
            if (
              head.workspaceId !== read.head.workspaceId ||
              head.generation !== read.head.generation ||
              head.revision !== read.head.revision ||
              ids(versions) !== ids(read.versions)
            )
              return null;
            if (!decision)
              throw new CareerStorageError("conflict", RESUME_REVIEW_STALE);
            const { impact, value } = decision;
            next = decision.head;
            const { operationId, collectionId } = request;
            retained = impact.undo && impact.versions.length > 0;
            if (retained) {
              await this.trimBundles(tx, CAREER_HISTORY_BYTES - impact.bytes);
              preferences.put(
                {
                  request,
                  value,
                  bytes: impact.bytes,
                  versions: impact.versions,
                  createdAt: Date.now(),
                } satisfies ResumeBundle,
                RESUME_BUNDLE + operationId,
              );
            }
            for (const row of versions) {
              if (!impact.versions.includes(row.versionId)) continue;
              const rowKey = [collectionId, row.versionId];
              if (impact.undo)
                tx.objectStore("versions").put(
                  { ...row, deletion: operationId },
                  rowKey,
                );
              else
                for (const store of VERSION_STORES)
                  tx.objectStore(store).delete(rowKey);
            }
          } else {
            const bundleKey = RESUME_BUNDLE + request.deletionId;
            const bundle = await requestResult<ResumeBundle | undefined>(
              preferences.get(bundleKey),
            );
            if (!bundle || bundle.request.scope !== request.scope)
              throw Object.assign(
                new CareerStorageError("invalid", RESUME_BUNDLE_EXPIRED),
                { serverCode: "not_found" },
              );
            const parked = (
              await requestResult<StoredVersion[]>(
                tx
                  .objectStore("versions")
                  .getAll(collectionRange(request.collectionId)),
              )
            ).filter(({ deletion }) => deletion === request.deletionId);
            const decided = decideResumeRestore(
              head,
              request,
              bundle.value,
              await this.versionUsage(tx, request.collectionId, parked),
              await this.versionUsage(tx, request.collectionId, versions),
            );
            if (typeof decided === "string")
              throw new CareerStorageError("conflict", decided);
            next = decided;
            for (const { deletion, ...row } of parked) {
              void deletion;
              tx.objectStore("versions").put(row, [
                row.collectionId,
                row.versionId,
              ]);
            }
            preferences.delete(bundleKey);
          }
          next.resumeStarts = resumeStarts(
            head.resumeStarts ?? {},
            head.document,
            next,
          );
          heads.put(next, "guest");
          finish(request.kind, next.revision);
          return { status: "committed", head: next, retained };
        },
      );
      if (result) return result;
    }
  }

  /** Remember an account deletion before dispatch, so a reload can resolve and retire it.
   * @param request Immutable deletion request.
   * @returns Completion of the local write.
   * @example await local.recordResumeDeletion(request)
   */
  async recordResumeDeletion(request: ResumeDeleteRequest): Promise<void> {
    await this.transaction(
      ["heads", "preferences"],
      "readwrite",
      async (tx) => {
        await this.assertWorkspace(tx, request.workspaceId);
        tx.objectStore("preferences").put(
          { request, createdAt: Date.now() } satisfies ResumeBundle,
          RESUME_BUNDLE + request.operationId,
        );
      },
    );
  }

  /** List deletions this browser still retains for Undo.
   * @returns {Promise<ResumeDeleteRequest[]>} Original requests.
   * @example await storage.resumeDeletions()
   */
  async resumeDeletions(): Promise<ResumeDeleteRequest[]> {
    const bundles = await this.transaction(["preferences"], "readonly", (tx) =>
      requestResult<ResumeBundle[]>(
        tx.objectStore("preferences").getAll(prefixRange(RESUME_BUNDLE)),
      ),
    );
    return bundles.map(({ request }) => request);
  }

  /** Permanently remove deleted versions that no history entry can restore.
   * @param ids Deletion operation IDs; unknown IDs are ignored.
   * @returns Completion.
   * @example await storage.discardResumeDeletions([deletionId])
   */
  async discardResumeDeletions(ids: string[]): Promise<void> {
    await this.transaction(
      ["preferences", ...VERSION_STORES],
      "readwrite",
      (tx) =>
        this.dropBundles(tx, ({ request }) =>
          ids.includes(request.operationId),
        ),
    );
  }

  /** Delete the bundles a predicate selects, with their hidden version rows.
   * @param tx Transaction over preferences and the version stores.
   * @param drop Selects bundles to remove.
   * @returns Completion of the queued deletes.
   * @example await this.dropBundles(tx, () => true)
   */
  private async dropBundles(
    tx: IDBTransaction,
    drop: (bundle: ResumeBundle) => boolean,
  ): Promise<void> {
    const preferences = tx.objectStore("preferences");
    const bundles = await requestResult<ResumeBundle[]>(
      preferences.getAll(prefixRange(RESUME_BUNDLE)),
    );
    for (const bundle of bundles.sort((a, b) => b.createdAt - a.createdAt)) {
      if (!drop(bundle)) continue;
      const { operationId, collectionId } = bundle.request;
      for (const versionId of bundle.versions ?? [])
        for (const store of VERSION_STORES)
          tx.objectStore(store).delete([collectionId, versionId]);
      preferences.delete(RESUME_BUNDLE + operationId);
    }
  }

  /** Keep the newest bundles that fit a byte budget.
   * @param tx Transaction over preferences and the version stores.
   * @param budget Bytes that may stay retained.
   * @returns Completion.
   * @example await this.trimBundles(tx, CAREER_HISTORY_BYTES)
   */
  private trimBundles(tx: IDBTransaction, budget: number): Promise<void> {
    let bytes = 0;
    return this.dropBundles(tx, (bundle) => {
      bytes += bundle.bytes ?? 0;
      return bytes > budget;
    });
  }

  /** Read the version IDs of both collections inside a transaction.
   * @param tx Transaction including versions.
   * @param head Current guest head.
   * @param prior Previous workspace, if any.
   * @returns {Promise<CollectionReview>} Sorted IDs of active and previous versions.
   * @example await this.readCollections(tx, head, prior)
   */
  private async readCollections(
    tx: IDBTransaction,
    head: CareerHead,
    prior: CareerHead | undefined,
  ): Promise<CollectionReview> {
    return {
      active: reviewIds(await this.activeVersions(tx, head)),
      previous: prior ? reviewIds(await this.activeVersions(tx, prior)) : null,
    };
  }

  /** Count what a replacement or restore would move, for its review.
   * @returns {Promise<CollectionReview>} Version IDs of the active and previous collections.
   * @example await storage.collections()
   */
  async collections(): Promise<CollectionReview> {
    return this.transaction(
      ["heads", "previous", "versions"],
      "readonly",
      async (tx) =>
        this.readCollections(
          tx,
          await requestResult<CareerHead>(tx.objectStore("heads").get("guest")),
          await requestResult<CareerHead | undefined>(
            tx.objectStore("previous").get("guest"),
          ),
        ),
    );
  }

  /** Read the committed workspace with every active version and payload in one transaction.
   * @returns {Promise<CollectionExport>} Consistent head and versions, newest first; PDFs are the stored Blobs.
   * @example const { head, versions } = await storage.exportCollection()
   */
  async exportCollection(): Promise<CollectionExport> {
    return this.transaction(
      ["heads", ...VERSION_STORES],
      "readonly",
      async (tx) => {
        const head = await requestResult<CareerHead>(
          tx.objectStore("heads").get(this.headKey),
        );
        if (!head) throw new Error("No saved workspace to export.");
        validateDocument(head.document);
        const rows = (await this.activeVersions(tx, head)).sort((a, b) =>
          b.capturedAt.localeCompare(a.capturedAt),
        );
        const stored = await this.collectionDetails(tx, head.collectionId!);
        const versions: CollectionExport["versions"] = [];
        for (const { requestHash, deletion, ...metadata } of rows) {
          void requestHash;
          void deletion;
          const key = [metadata.collectionId, metadata.versionId];
          const snapshot = await requestResult<string | undefined>(
            tx.objectStore("versionSnapshots").get(key),
          );
          const pdf = await requestResult<Blob | undefined>(
            tx.objectStore("versionPdfs").get(key),
          );
          if (snapshot === undefined || !pdf)
            throw new Error("A stored version is incomplete.");
          const details = stored.get(metadata.versionId);
          versions.push({
            metadata: { ...metadata, ...(details ? { details } : {}) },
            snapshot,
            pdf,
          });
        }
        return { head, versions };
      },
    );
  }

  /** Replace or roll back only the destination revision reviewed by the user, rotating one previous workspace atomically.
   * Replacement adopts the incoming versions (none for a workspace-only backup) in a fresh
   * collection; rollback swaps the collections with their workspaces.
   * @param reviewed Destination head that was reviewed.
   * @param incoming Validated incoming document, or undefined to use the previous workspace.
   * @param kind Ignored by guest storage.
   * @param options Packaged versions to adopt and the collections the review counted.
   * @returns {Promise<CareerHead>} Newly committed generation; failure changes neither head, previous workspace nor any collection.
   * @example await storage.replace(reviewed, incoming, "replace", { versions, collections })
   */
  async replace(
    reviewed: CareerHead,
    incoming?: CareerDocument,
    kind?: "replace" | "import",
    options: ReplaceOptions = {},
  ): Promise<CareerHead> {
    void kind;
    if (incoming) validateDocument(incoming);
    const versions = options.versions ?? [];
    const problem = !versions.length
      ? undefined
      : !incoming
        ? "Restoring takes no incoming versions."
        : archiveProblem(
            incoming,
            versions.map(({ metadata }) => metadata),
          );
    if (problem) throw new CareerStorageError("invalid", problem);
    return this.transaction(
      ["heads", "previous", "preferences", ...VERSION_STORES],
      "readwrite",
      async (tx) => {
        const heads = tx.objectStore("heads");
        const previous = tx.objectStore("previous");
        const current = await requestResult<CareerHead>(heads.get("guest"));
        const stale = replaceHead(current, reviewed, current.document);
        if (!stale.ok)
          throw new CareerStorageError(stale.reason, stale.message);
        const prior = await requestResult<CareerHead | undefined>(
          previous.get("guest"),
        );
        if (
          options.collections &&
          !sameCollections(
            options.collections,
            await this.readCollections(tx, current, prior),
          )
        )
          throw new CareerStorageError("conflict", COLLECTIONS_CHANGED);
        const decision = replaceHead(
          current,
          reviewed,
          validateDocument(incoming ?? prior?.document),
        );
        if (!decision.ok)
          throw new CareerStorageError(decision.reason, decision.message);
        const collectionId: string = incoming
          ? crypto.randomUUID()
          : prior!.collectionId!;
        const next = { ...decision.head, collectionId, resumeStarts: {} };
        // Deletion history ends with its generation.
        await this.dropBundles(tx, () => true);
        if (incoming && prior?.collectionId) {
          for (const store of VERSION_STORES)
            tx.objectStore(store).delete(collectionRange(prior.collectionId));
          tx.objectStore("preferences").delete(
            prefixRange(`${VERSION_DELETED}${prior.collectionId}/`),
          );
        }
        for (const { metadata: entry, snapshot, pdf } of versions) {
          const { details, ...metadata } = entry;
          const key = [collectionId, metadata.versionId];
          if (details) tx.objectStore("versionDetails").add(details, key);
          tx.objectStore("versions").add(
            {
              ...metadata,
              collectionId,
              requestHash: IMPORTED,
            } satisfies StoredVersion,
            key,
          );
          tx.objectStore("versionSnapshots").add(snapshot, key);
          tx.objectStore("versionPdfs").add(pdf, key);
        }
        previous.put(current, "guest");
        heads.put(next, "guest");
        return next;
      },
    );
  }

  /** Inspect the durable snapshot before replacement or export.
   * @returns {Promise<CareerHead | undefined>} One previous committed workspace, if present.
   * @example await storage.previous()
   */
  async previous(): Promise<CareerHead | undefined> {
    return this.transaction(["previous"], "readonly", async (tx) =>
      requestResult(tx.objectStore("previous").get("guest")),
    );
  }

  /** Prune eligible completed receipts without touching pending requests or unresolved drafts.
   * @param days Completed-record retention in days, default 30.
   * @param count Maximum completed records, default 1,000.
   * @returns {Promise<void>} Completed cleanup; protected operations remain regardless of age/count.
   * @example await storage.pruneCompleted()
   */
  async pruneCompleted(days = 30, count = 1000): Promise<void> {
    await this.transaction(
      ["operations", "drafts"],
      "readwrite",
      async (tx) => {
        const drafts = await requestResult<CareerDraft[]>(
          tx.objectStore("drafts").getAll(),
        );
        const protectedIds = new Set(
          drafts.map((draft) => draft.operationId).filter(Boolean),
        );
        const operations = tx.objectStore("operations");
        const all = await requestResult<Operation[]>(operations.getAll());
        const eligible = all
          .filter(
            (item) =>
              item.completedAt &&
              !item.awaitingAcknowledgment &&
              !protectedIds.has(item.request.id),
          )
          .sort((a, b) => b.completedAt! - a.completedAt!);
        eligible.forEach((item, index) => {
          if (
            index >= count ||
            item.completedAt! < Date.now() - days * 86_400_000
          )
            operations.delete(item.request.id);
        });
      },
    );
  }
}

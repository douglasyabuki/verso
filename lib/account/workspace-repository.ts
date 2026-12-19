import "server-only";

import { createHash, randomUUID } from "node:crypto";

import { getPrisma } from "@/lib/account/prisma";
import { savedOutputFingerprint } from "@/lib/account/saved-output";
import {
  commitScopeRequest,
  type CommittedHead,
  replaceHead,
  resetHead,
  scopeFingerprint,
} from "@/lib/career/commit";
import { createCareerDocument, validateDocument } from "@/lib/career/model";
import {
  decideRecordOperation,
  recordDigest,
  type RecordOperationRequest,
  type RecordOperationResult,
  type RecordReceipt,
} from "@/lib/career/record-deletion";
import type { Prisma } from "@/lib/generated/prisma/client";
import type {
  AccountErrorCode,
  AccountOperationKind,
  AccountOperationStatus,
  AccountReplaceRequest,
  AccountResetCancelRequest,
  AccountResetCancelResponse,
  AccountResetRequest,
  AccountSaveRequest,
  AccountSaveResponse,
  AccountWorkspaceUnchanged,
  AutomaticReleaseAuthorization,
} from "@/types-and-constants/account";
import { ACCOUNT_SYNC } from "@/types-and-constants/account";
import type { CareerDocument } from "@/types-and-constants/career";

type Transaction = Prisma.TransactionClient;

export const TRANSACTION = { maxWait: 10_000, timeout: 20_000 };

/** Typed account storage failure mapped to an HTTP status by the API layer. */
export class AccountStoreError extends Error {
  constructor(
    readonly code: AccountErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "AccountStoreError";
  }
}

/** Hash immutable request content for receipt comparison without storing payloads.
 * @param value Canonical request text.
 * @returns {string} Hex SHA-256 digest.
 * @example requestHash(request.fingerprint)
 */
export function requestHash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/** Lock one user's row so this user's account writes serialize; reads after the lock see committed writers.
 * @param tx Interactive transaction.
 * @param userId Session-derived owner.
 * @returns Completion; throws `unauthorized` when the user no longer exists.
 * @example await lockOwner(tx, userId)
 */
export async function lockOwner(
  tx: Transaction,
  userId: string,
): Promise<void> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "user" WHERE id = ${userId} FOR UPDATE`;
  if (rows.length === 0)
    throw new AccountStoreError("unauthorized", "Account not found.");
}

function toHead(row: {
  workspaceId: string;
  revision: number;
  generation: number;
  document: unknown;
}): CommittedHead {
  return {
    workspaceId: row.workspaceId,
    revision: row.revision,
    generation: row.generation,
    document: row.document as CareerDocument,
  };
}

const json = (document: CareerDocument) =>
  document as unknown as Prisma.InputJsonValue;

/** Load the owner's committed workspace, creating a clean schema-2 workspace on first access.
 * @param userId Session-derived owner.
 * @returns {Promise<CommittedHead>} Committed head; one read when it exists.
 * @example const head = await loadAccountWorkspace(userId)
 */
export async function loadAccountWorkspace(
  userId: string,
): Promise<CommittedHead> {
  const prisma = getPrisma();
  const existing = await prisma.accountWorkspace.findUnique({
    where: { userId },
  });
  if (existing) return toHead(existing);
  return prisma.$transaction(async (tx) => {
    await lockOwner(tx, userId);
    const current = await tx.accountWorkspace.findUnique({
      where: { userId },
    });
    if (current) return toHead(current);
    const created = await tx.accountWorkspace.create({
      data: {
        userId,
        workspaceId: randomUUID(),
        revision: 0,
        generation: 0,
        document: json(validateDocument(createCareerDocument())),
      },
    });
    return toHead(created);
  }, TRANSACTION);
}

/** Conditionally load the owner's workspace for a freshness check.
 * One read: when the known identity is current, only identity is returned (no document transfer).
 * @param userId Session-derived owner.
 * @param known Client's committed head identity.
 * @returns Unchanged identity, or the current committed head (created on first access).
 * @example await checkAccountWorkspace(userId, { workspaceId, revision: 4, generation: 0 })
 */
export async function checkAccountWorkspace(
  userId: string,
  known: Pick<CommittedHead, "workspaceId" | "revision" | "generation">,
): Promise<CommittedHead | AccountWorkspaceUnchanged> {
  const row = await getPrisma().accountWorkspace.findUnique({
    where: { userId },
  });
  if (!row) return loadAccountWorkspace(userId);
  if (
    row.workspaceId === known.workspaceId &&
    row.revision === known.revision &&
    row.generation === known.generation
  )
    return {
      unchanged: true,
      workspaceId: row.workspaceId,
      revision: row.revision,
      generation: row.generation,
    };
  return toHead(row);
}

/** Read the single retained previous workspace.
 * @param userId Session-derived owner.
 * @returns Previous committed head, or undefined.
 * @example await loadPreviousAccountWorkspace(userId)
 */
export async function loadPreviousAccountWorkspace(
  userId: string,
): Promise<CommittedHead | undefined> {
  const row = await getPrisma().accountPreviousWorkspace.findUnique({
    where: { userId },
  });
  return row ? toHead(row) : undefined;
}

/** Atomically commit one prepared scope Save with an idempotent receipt.
 * The server rechecks the scope baseline and generation; unrelated changes never conflict.
 * @param userId Session-derived owner; never taken from the request.
 * @param request Immutable request plus the client's known revision.
 * @returns New or replayed head identity; includes the document only when the client's known revision is stale.
 * @example await commitAccountSave(userId, request)
 */
export async function commitAccountSave(
  userId: string,
  request: AccountSaveRequest,
): Promise<AccountSaveResponse> {
  if (scopeFingerprint(request) !== request.fingerprint)
    throw new AccountStoreError(
      "invalid",
      "Save request fingerprint differs from its immutable content.",
    );
  const hash = requestHash(request.fingerprint);
  return getPrisma().$transaction(async (tx) => {
    await lockOwner(tx, userId);
    const receipt = await tx.accountOperation.findFirst({
      where: {
        userId,
        operationId: { in: [request.id, recordMarkerId(request.id)] },
      },
    });
    const row = await tx.accountWorkspace.findUnique({ where: { userId } });
    if (!row)
      throw new AccountStoreError(
        "replaced",
        "Account workspace is not initialized. Reload it before saving.",
      );
    const head = toHead(row);
    if (receipt) {
      if (receipt.kind !== "save" || receipt.requestHash !== hash)
        throw new AccountStoreError(
          "operation_mismatch",
          "Operation identity cannot be reused with changed content.",
        );
      return {
        workspaceId: head.workspaceId,
        revision: receipt.resultRevision,
        generation: receipt.resultGeneration,
        replayed: true,
        automaticRelease: releaseAuthorization(receipt),
        ...(head.revision === receipt.resultRevision &&
        request.knownRevision + 1 === receipt.resultRevision
          ? {}
          : { document: head.document }),
      };
    }
    try {
      head.document = validateDocument(row.document);
    } catch {
      throw new AccountStoreError(
        "conflict",
        "Your saved workspace is in an unsupported format.",
      );
    }
    const decision = commitScopeRequest(head, request);
    if (!decision.ok)
      throw new AccountStoreError(decision.reason, decision.message);
    const next = decision.head;
    const resumeId = request.automaticResumeId;
    const link = resumeId
      ? await tx.publicLink.findUnique({
          where: { userId_resumeId: { userId, resumeId } },
          select: { autoRelease: true },
        })
      : null;
    const fingerprint =
      resumeId && link?.autoRelease
        ? await savedOutputFingerprint(next.document, resumeId)
        : null;
    const now = new Date();
    const prune =
      !row.operationsPrunedAt ||
      now.getTime() - row.operationsPrunedAt.getTime() >=
        ACCOUNT_SYNC.pruneEveryMs;
    await tx.accountWorkspace.update({
      where: { userId },
      data: {
        revision: next.revision,
        document: json(next.document),
        ...(prune ? { operationsPrunedAt: now } : {}),
      },
    });
    const committed = await tx.accountOperation.create({
      data: {
        userId,
        operationId: request.id,
        kind: "save",
        requestHash: hash,
        resultRevision: next.revision,
        resultGeneration: next.generation,
        ...(fingerprint
          ? {
              authorizedWorkspaceId: next.workspaceId,
              authorizedResumeId: resumeId,
              authorizedFingerprint: fingerprint,
            }
          : {}),
      },
    });
    // Receipt retention runs at most daily inside an existing Save transaction,
    // keeping the read path free of writes.
    if (prune) await pruneOperations(tx, userId, now);
    return {
      workspaceId: next.workspaceId,
      revision: next.revision,
      generation: next.generation,
      replayed: false,
      automaticRelease: releaseAuthorization(committed),
      ...(request.knownRevision === head.revision
        ? {}
        : { document: next.document }),
    };
  }, TRANSACTION);
}

/** Atomically replace, import into, or roll back the reviewed workspace revision.
 * The outgoing head becomes the one previous workspace; failure changes neither.
 * @param userId Session-derived owner.
 * @param request Reviewed identity, stable operation ID, and incoming document (absent for rollback).
 * @returns {Promise<CommittedHead>} Newly committed head with incremented generation, or the replayed current head.
 * @example await replaceAccountWorkspace(userId, { operationId, kind: "import", reviewed, document })
 */
export async function replaceAccountWorkspace(
  userId: string,
  request: AccountReplaceRequest,
): Promise<CommittedHead> {
  if ((request.kind === "rollback") !== (request.document === undefined))
    throw new AccountStoreError(
      "invalid",
      "Rollback takes no document; replacement and import require one.",
    );
  const incoming =
    request.document === undefined
      ? undefined
      : validateDocument(request.document);
  const hash = requestHash(
    JSON.stringify([request.kind, request.reviewed, request.document ?? null]),
  );
  return getPrisma().$transaction(async (tx) => {
    await lockOwner(tx, userId);
    const receipt = await tx.accountOperation.findUnique({
      where: {
        userId_operationId: { userId, operationId: request.operationId },
      },
    });
    const row = await tx.accountWorkspace.findUnique({ where: { userId } });
    if (!row)
      throw new AccountStoreError(
        "conflict",
        "Account workspace changed since review. Review it again.",
      );
    const current = toHead(row);
    if (receipt) {
      if (receipt.kind !== request.kind || receipt.requestHash !== hash)
        throw new AccountStoreError(
          "operation_mismatch",
          "Operation identity cannot be reused with changed content.",
        );
      return current;
    }
    let document = incoming;
    if (!document) {
      const previous = await tx.accountPreviousWorkspace.findUnique({
        where: { userId },
      });
      if (!previous)
        throw new AccountStoreError(
          "not_found",
          "No previous workspace is available.",
        );
      document = validateDocument(previous.document);
    }
    const decision = replaceHead(current, request.reviewed, document);
    if (!decision.ok)
      throw new AccountStoreError(decision.reason, decision.message);
    const next = decision.head;
    const outgoing = {
      workspaceId: current.workspaceId,
      revision: current.revision,
      generation: current.generation,
      document: json(current.document),
    };
    await tx.accountPreviousWorkspace.upsert({
      where: { userId },
      create: { userId, ...outgoing },
      update: outgoing,
    });
    await tx.accountWorkspace.update({
      where: { userId },
      data: {
        revision: next.revision,
        generation: next.generation,
        document: json(next.document),
      },
    });
    await tx.accountOperation.create({
      data: {
        userId,
        operationId: request.operationId,
        kind: request.kind,
        requestHash: hash,
        resultRevision: next.revision,
        resultGeneration: next.generation,
      },
    });
    return next;
  }, TRANSACTION);
}

/** Hash the immutable content of one deletion attempt.
 * @param reviewed Reviewed workspace identity and revision.
 * @returns {string} Hex SHA-256 shared by the deletion and its cancellation.
 * @example resetRequestHash({ workspaceId, revision: 3, generation: 0 })
 */
export function resetRequestHash(
  reviewed: AccountResetCancelRequest["reviewed"],
): string {
  return requestHash(
    JSON.stringify([
      "reset",
      reviewed.workspaceId,
      reviewed.revision,
      reviewed.generation,
    ]),
  );
}

/** Permanently delete the reviewed workspace's data and adopt a fresh schema-2 workspace in one transaction.
 * Removes committed content, the previous workspace, every receipt, and every public link
 * with its releases; keeps the user, sessions, and sign-in methods. Serialized with Saves,
 * replacements, releases, and cancellation under the owner lock.
 * @param userId Session-derived owner.
 * @param request Stable operation ID and the reviewed identity the user confirmed.
 * @returns {Promise<CommittedHead>} Fresh head (new workspace ID, revision and generation + 1), or the current head when this operation already committed. Throws `conflict` when the workspace changed since review, `deletion_cancelled` after cancellation, and `operation_mismatch` for a reused ID.
 * @example await resetAccountWorkspace(userId, { operationId, reviewed, confirmation: "DELETE" })
 */
export async function resetAccountWorkspace(
  userId: string,
  request: AccountResetRequest,
): Promise<CommittedHead> {
  const hash = resetRequestHash(request.reviewed);
  const document = validateDocument(createCareerDocument());
  return getPrisma().$transaction(async (tx) => {
    await lockOwner(tx, userId);
    const receipt = await tx.accountOperation.findUnique({
      where: {
        userId_operationId: { userId, operationId: request.operationId },
      },
    });
    if (receipt && receipt.requestHash === hash) {
      if (receipt.kind === "reset-cancelled")
        throw new AccountStoreError(
          "deletion_cancelled",
          "This deletion was cancelled. Your workspace was not deleted.",
        );
      if (receipt.kind === "reset") {
        const row = await tx.accountWorkspace.findUnique({ where: { userId } });
        if (row) return toHead(row);
      }
    }
    if (receipt)
      throw new AccountStoreError(
        "operation_mismatch",
        "Operation identity cannot be reused with changed content.",
      );
    const row = await tx.accountWorkspace.findUnique({ where: { userId } });
    if (!row)
      throw new AccountStoreError(
        "conflict",
        "Account workspace changed since review. Review it again.",
      );
    const decision = resetHead(
      toHead(row),
      request.reviewed,
      document,
      randomUUID(),
    );
    if (!decision.ok)
      throw new AccountStoreError(decision.reason, decision.message);
    const next = decision.head;
    // Links cascade to their releases; the explicit release delete keeps the
    // contract independent of that cascade.
    await tx.publicLink.deleteMany({ where: { userId } });
    await tx.publicRelease.deleteMany({ where: { userId } });
    await tx.accountPreviousWorkspace.deleteMany({ where: { userId } });
    await tx.accountOperation.deleteMany({ where: { userId } });
    await tx.accountWorkspace.update({
      where: { userId },
      data: {
        workspaceId: next.workspaceId,
        revision: next.revision,
        generation: next.generation,
        document: json(next.document),
        operationsPrunedAt: null,
      },
    });
    await tx.accountOperation.create({
      data: {
        userId,
        operationId: request.operationId,
        kind: "reset",
        requestHash: hash,
        resultRevision: next.revision,
        resultGeneration: next.generation,
      },
    });
    return next;
  }, TRANSACTION);
}

/** Cancel one deletion attempt whose outcome is unknown, or report that it already committed.
 * Runs under the owner lock, so exactly one of this cancellation and the original request wins.
 * @param userId Session-derived owner.
 * @param request Operation ID and reviewed identity of the attempt.
 * @returns {Promise<AccountResetCancelResponse>} `deleted: true` with the current head when the attempt committed; otherwise `deleted: false` after recording a tombstone that the attempt can never pass.
 * @example await cancelAccountWorkspaceReset(userId, { operationId, reviewed })
 */
export async function cancelAccountWorkspaceReset(
  userId: string,
  request: AccountResetCancelRequest,
): Promise<AccountResetCancelResponse> {
  const hash = resetRequestHash(request.reviewed);
  return getPrisma().$transaction(async (tx) => {
    await lockOwner(tx, userId);
    const receipt = await tx.accountOperation.findUnique({
      where: {
        userId_operationId: { userId, operationId: request.operationId },
      },
    });
    if (receipt) {
      if (receipt.requestHash !== hash)
        throw new AccountStoreError(
          "operation_mismatch",
          "Operation identity cannot be reused with changed content.",
        );
      if (receipt.kind === "reset-cancelled") return { deleted: false };
      if (receipt.kind === "reset") {
        const row = await tx.accountWorkspace.findUnique({ where: { userId } });
        if (row) return { deleted: true, head: toHead(row) };
      }
      throw new AccountStoreError(
        "operation_mismatch",
        "Operation identity cannot be reused with changed content.",
      );
    }
    const row = await tx.accountWorkspace.findUnique({ where: { userId } });
    await tx.accountOperation.create({
      data: {
        userId,
        operationId: request.operationId,
        kind: "reset-cancelled",
        requestHash: hash,
        resultRevision: row?.revision ?? 0,
        resultGeneration: row?.generation ?? 0,
      },
    });
    return { deleted: false };
  }, TRANSACTION);
}

/** Report whether an operation committed, so an interrupted client can resolve it without replay.
 * @param userId Session-derived owner.
 * @param operationId Client operation ID.
 * @returns Recorded receipt, or `unknown` when none is retained (never proof of failure).
 * @example await accountOperationStatus(userId, id)
 */
export async function accountOperationStatus(
  userId: string,
  operationId: string,
): Promise<AccountOperationStatus> {
  const operations = getPrisma().accountOperation;
  const receipt =
    (await operations.findUnique({
      where: { userId_operationId: { userId, operationId } },
    })) ??
    (await operations.findUnique({
      where: {
        userId_operationId: {
          userId,
          operationId: recordMarkerId(operationId),
        },
      },
    }));
  if (!receipt) return { status: "unknown" };
  return {
    status: "committed",
    kind: receipt.kind as AccountOperationKind,
    requestHash: receipt.requestHash,
    automaticRelease: releaseAuthorization(receipt),
    result: {
      revision: receipt.resultRevision,
      generation: receipt.resultGeneration,
    },
  };
}

const recordMarkerId = (operationId: string) => `career-record/${operationId}`;

/** Commit, retry, or retire an immutable career record operation under the owner lock.
 * @param userId Verified account owner.
 * @param request Reviewed operation parameters.
 * @param mode First dispatch, explicit retry, or permanent retirement of an unresolved identity.
 * @returns Confirmed outcome and current committed head.
 * @example await commitAccountRecordOperation(userId, request, "retry")
 */
export async function commitAccountRecordOperation(
  userId: string,
  request: RecordOperationRequest,
  mode: "first" | "retry" | "retire",
): Promise<RecordOperationResult> {
  const hash = await recordDigest(request);
  return getPrisma().$transaction(async (tx) => {
    await lockOwner(tx, userId);
    const operations = tx.accountOperation;
    const find = (operationId: string) =>
      operations.findUnique({
        where: { userId_operationId: { userId, operationId } },
      });
    const markerId = recordMarkerId(request.operationId);
    const marker = await find(markerId);
    const existing = marker ?? (await find(request.operationId));
    if (
      existing &&
      (existing.requestHash !== hash ||
        (existing.kind !== request.kind &&
          existing.kind !== "record-cancelled"))
    )
      throw new AccountStoreError(
        "operation_mismatch",
        "This operation ID belongs to a different request.",
      );
    if (existing?.kind === "record-cancelled" && mode !== "retire")
      throw new AccountStoreError(
        "deletion_cancelled",
        "This operation was retired. Review the current record again.",
      );
    const row = await tx.accountWorkspace.findUnique({ where: { userId } });
    if (!row)
      throw new AccountStoreError("replaced", "Reload the current workspace.");
    const head = toHead(row);
    if (existing)
      return {
        status:
          existing.kind === "record-cancelled" ? "cancelled" : "committed",
        head,
      };
    if (mode === "retire") {
      await operations.create({
        data: {
          userId,
          operationId: markerId,
          kind: "record-cancelled",
          requestHash: hash,
          authorizedWorkspaceId: request.workspaceId,
          resultRevision: head.revision,
          resultGeneration: request.generation,
        },
      });
      return { status: "cancelled", head };
    }
    head.document = validateDocument(row.document);
    let original: RecordReceipt | undefined;
    if (request.kind !== "record-delete") {
      const deletion = await find(recordMarkerId(request.deletionId));
      if (
        deletion?.kind === "record-delete" &&
        deletion.authorizedWorkspaceId === request.workspaceId &&
        deletion.resultGeneration === request.generation
      )
        original = {
          kind: deletion.kind,
          revision: deletion.resultRevision,
          requestHash: deletion.requestHash,
          inverseHash: deletion.authorizedFingerprint ?? undefined,
        };
    }
    const decision = await decideRecordOperation(
      head,
      request,
      mode === "retry",
      original,
    );
    if (!decision)
      throw new AccountStoreError(
        "conflict",
        "The saved workspace changed. Review the record again.",
      );
    const next = decision.head;
    await tx.accountWorkspace.update({
      where: { userId },
      data: { document: json(next.document), revision: next.revision },
    });
    const receipt = {
      userId,
      kind: request.kind,
      requestHash: hash,
      authorizedWorkspaceId: request.workspaceId,
      authorizedFingerprint: decision.inverseHash,
      resultRevision: next.revision,
      resultGeneration: next.generation,
    };
    await operations.createMany({
      data: [
        { ...receipt, operationId: request.operationId },
        { ...receipt, operationId: markerId },
      ],
    });
    return { status: "committed", head: next };
  }, TRANSACTION);
}

/** Restore the authorization issued by a Save from its immutable receipt fields.
 * @param receipt The owner's committed operation receipt.
 * @returns {AutomaticReleaseAuthorization | undefined} The original authorization, if issued.
 * @example releaseAuthorization(receipt)?.fingerprint
 */
function releaseAuthorization(
  receipt: Prisma.AccountOperationGetPayload<object>,
): AutomaticReleaseAuthorization | undefined {
  const { authorizedWorkspaceId, authorizedResumeId, authorizedFingerprint } =
    receipt;
  if (
    receipt.kind !== "save" ||
    !authorizedWorkspaceId ||
    !authorizedResumeId ||
    !authorizedFingerprint
  )
    return undefined;
  return {
    workspaceId: authorizedWorkspaceId,
    resumeId: authorizedResumeId,
    fingerprint: authorizedFingerprint,
    saveOperationId: receipt.operationId,
    revision: receipt.resultRevision,
    generation: receipt.resultGeneration,
  };
}

/** Prune the owner's oldest receipts beyond the retention policy.
 * Clients keep their own pending requests; a pruned receipt makes a retry "unknown", never replayed.
 * @param tx Prisma client or interactive transaction.
 * @param userId Session-derived owner.
 * @param now Reference time.
 * @param days Retention days, default 30.
 * @param count Maximum retained receipts, default 1,000.
 * @returns {Promise<number>} Number of receipts removed.
 */
async function pruneOperations(
  tx: Transaction,
  userId: string,
  now: Date,
  days = 30,
  count = 1000,
): Promise<number> {
  const cutoff = new Date(now.getTime() - days * 86_400_000);
  const keep = await tx.accountOperation.findMany({
    where: {
      userId,
      createdAt: { gte: cutoff },
      automaticOutcome: null,
      NOT: { operationId: { startsWith: "career-record/" } },
    },
    orderBy: { createdAt: "desc" },
    take: count,
    select: { operationId: true },
  });
  // Cancellation tombstones are never pruned: removing one could let a delayed
  // deletion request with that operation ID commit after the user kept the workspace.
  const removed = await tx.accountOperation.deleteMany({
    where: {
      userId,
      kind: { not: "reset-cancelled" },
      automaticOutcome: null,
      operationId: { notIn: keep.map((item) => item.operationId) },
      NOT: { operationId: { startsWith: "career-record/" } },
    },
  });
  return removed.count;
}

/** Prune the owner's oldest receipts immediately, outside the daily Save-time schedule.
 * Clients keep their own pending requests; a pruned receipt makes a retry "unknown", never replayed.
 * @param userId Session-derived owner.
 * @param days Retention days, default 30.
 * @param count Maximum retained receipts, default 1,000.
 * @returns {Promise<number>} Number of receipts removed.
 * @example await pruneAccountOperations(userId)
 */
export async function pruneAccountOperations(
  userId: string,
  days = 30,
  count = 1000,
): Promise<number> {
  return pruneOperations(getPrisma(), userId, new Date(), days, count);
}

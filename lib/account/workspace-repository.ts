import "server-only";

import { createHash, randomUUID } from "node:crypto";

import { getPrisma } from "@/lib/account/prisma";
import {
  discardDeletions,
  expireDeletions,
  readResumeRecords,
} from "@/lib/account/resume-bundles";
import {
  deleteExchanges,
  endReviewLinks,
  purgeAgentReviews,
  purgeCareerExchanges,
  purgeReviewLinks,
} from "@/lib/account/review-link-cleanup";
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
import {
  legacyLinkImpact,
  removedResumes,
  RESUME_REVIEW_REQUIRED,
} from "@/lib/career/resume-deletion";
import {
  archiveProblem,
  reviewIds,
  sameCollections,
} from "@/lib/career/version-backup";
import { resumeStarts } from "@/lib/career/versions";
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
} from "@/types-and-constants/account";
import { ACCOUNT_SYNC } from "@/types-and-constants/account";
import type { CareerDocument } from "@/types-and-constants/career";
import type {
  CollectionReview,
  VersionArchiveEntry,
} from "@/types-and-constants/versions";

type Transaction = Prisma.TransactionClient;

export const TRANSACTION = { maxWait: 10_000, timeout: 20_000 };

export const COLLECTIONS_CHANGED =
  "Private versions changed since review. Review the workspace again.";
export const STAGE_CHANGED =
  "This import is no longer staged. Review the workspace again.";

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

/** Convert a stored workspace row to a committed head.
 * @param row Active or previous workspace row.
 * @returns {CommittedHead} Head with the stored document, not yet validated.
 * @example toHead(await tx.accountWorkspace.findUnique({ where: { userId } }))
 */
export function toHead(row: {
  collectionId: string;
  workspaceId: string;
  revision: number;
  generation: number;
  document: unknown;
}): CommittedHead {
  return {
    collectionId: row.collectionId,
    workspaceId: row.workspaceId,
    revision: row.revision,
    generation: row.generation,
    document: row.document as CareerDocument,
  };
}

/** Type a validated document for a Prisma JSON column.
 * @param document Validated document.
 * @returns The same value.
 * @example json(next.document)
 */
export const json = (document: CareerDocument) =>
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
    for (const id of removedResumes(head.document, next.document)) {
      const { versions, links } = await readResumeRecords(
        tx,
        userId,
        row.collectionId,
        id,
      );
      const { latest, pinned } = legacyLinkImpact(head, id, links);
      if (versions.length || latest.length || pinned.length)
        throw new AccountStoreError("review_required", RESUME_REVIEW_REQUIRED);
    }
    const now = new Date();
    const prune =
      !row.operationsPrunedAt ||
      now.getTime() - row.operationsPrunedAt.getTime() >=
        ACCOUNT_SYNC.pruneEveryMs;
    await tx.accountWorkspace.update({
      where: { userId },
      data: {
        revision: next.revision,
        resumeStarts: resumeStarts(
          row.resumeStarts as Record<string, number>,
          head.document,
          next,
        ),
        document: json(next.document),
        ...(prune ? { operationsPrunedAt: now } : {}),
      },
    });
    await endReviewLinks(tx, userId, head.document, next.document);
    // Automatic publication ended at the legacy cutover, so a Save authorizes no upload.
    await tx.accountOperation.create({
      data: {
        userId,
        operationId: request.id,
        kind: "save",
        requestHash: hash,
        resultRevision: next.revision,
        resultGeneration: next.generation,
      },
    });
    // Receipt retention runs at most daily inside an existing Save transaction,
    // keeping the read path free of writes.
    if (prune) {
      await pruneOperations(tx, userId, now);
      await expireDeletions(tx, userId, now);
      await purgeReviewLinks(tx, now);
      await purgeAgentReviews(tx, now);
      await purgeCareerExchanges(tx, now);
    }
    return {
      workspaceId: next.workspaceId,
      revision: next.revision,
      generation: next.generation,
      replayed: false,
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
  if (request.staged && !incoming)
    throw new AccountStoreError(
      "invalid",
      "Only a replacement can adopt staged versions.",
    );
  const hash = requestHash(
    JSON.stringify([
      request.kind,
      request.reviewed,
      request.document ?? null,
      ...(request.staged || request.collections
        ? [request.staged ?? null, request.collections ?? null]
        : []),
    ]),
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
    const previous = await tx.accountPreviousWorkspace.findUnique({
      where: { userId },
    });
    let document = incoming;
    if (!document) {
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
    if (
      request.collections &&
      !sameCollections(
        request.collections,
        await collectionReview(tx, userId, row, previous),
      )
    )
      throw new AccountStoreError("conflict", COLLECTIONS_CHANGED);
    const stage = await tx.versionImport.findUnique({ where: { userId } });
    const next = {
      ...decision.head,
      collectionId: request.staged
        ? await adoptStage(tx, userId, stage, request.staged, document)
        : incoming
          ? randomUUID()
          : previous!.collectionId,
    };
    // Any other staged import ends with this generation.
    if (stage) {
      if (stage.collectionId !== next.collectionId)
        await tx.resumeVersion.deleteMany({
          where: { userId, collectionId: stage.collectionId },
        });
      await tx.versionImport.delete({ where: { userId } });
    }
    if (incoming && previous) {
      const where = { userId, collectionId: previous.collectionId };
      await tx.resumeVersion.deleteMany({ where });
      await tx.versionReceipt.deleteMany({ where });
    }
    // Review links and everything exchanged with AI apps belong to the outgoing workspace.
    await tx.reviewLink.deleteMany({ where: { userId } });
    await deleteExchanges(tx, userId);
    // Deletion history ends with its generation. Releases stored without a
    // collection can still be attributed while their generation is active.
    await discardDeletions(tx, userId);
    await tx.publicRelease.updateMany({
      where: {
        userId,
        collectionId: null,
        workspaceId: current.workspaceId,
        generation: current.generation,
      },
      data: { collectionId: row.collectionId },
    });
    const outgoing = {
      collectionId: row.collectionId,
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
        collectionId: next.collectionId,
        resumeStarts: {},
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

/** Read the versions and shares a replacement review counts, in review order.
 * @param tx Transaction holding the owner lock.
 * @param userId Owner.
 * @param active Active workspace row.
 * @param previous Previous workspace row, if kept.
 * @returns {Promise<Required<CollectionReview>>} Sorted version and share IDs per slot.
 * @example await collectionReview(tx, userId, row, previous)
 */
export async function collectionReview(
  tx: Transaction,
  userId: string,
  active: { collectionId: string },
  previous: { collectionId: string } | null,
): Promise<Required<CollectionReview>> {
  const shares = await tx.versionShare.findMany({
    where: {
      userId,
      collectionId: {
        in: previous
          ? [active.collectionId, previous.collectionId]
          : [active.collectionId],
      },
    },
    select: { id: true, collectionId: true },
  });
  const slot = (collectionId: string) =>
    shares
      .filter((share) => share.collectionId === collectionId)
      .map(({ id }) => id)
      .sort();
  return {
    active: await collectionIds(tx, userId, active.collectionId),
    previous: previous
      ? await collectionIds(tx, userId, previous.collectionId)
      : null,
    shares: {
      active: slot(active.collectionId),
      previous: previous ? slot(previous.collectionId) : [],
    },
  };
}

/** Read one collection's version IDs in review order.
 * @param tx Transaction holding the owner lock.
 * @param userId Owner.
 * @param collectionId Active, previous, or staged collection.
 * @returns {Promise<string[]>} Sorted version IDs.
 * @example await collectionIds(tx, userId, row.collectionId)
 */
export async function collectionIds(
  tx: Transaction,
  userId: string,
  collectionId: string,
): Promise<string[]> {
  return reviewIds(
    await tx.resumeVersion.findMany({
      where: { userId, collectionId },
      select: { versionId: true },
    }),
  );
}

/** Verify that the reviewed staged collection is complete and fits the incoming workspace.
 * @param tx Transaction holding the owner lock.
 * @param userId Owner.
 * @param stage The account's current stage, if any.
 * @param staged Stage the replacement names.
 * @param document Validated incoming document.
 * @returns {Promise<string>} The staged collection ID to adopt. Throws `conflict` for a replaced or incomplete stage and `invalid` for versions that do not fit the workspace.
 * @example await adoptStage(tx, userId, stage, request.staged, document)
 */
async function adoptStage(
  tx: Transaction,
  userId: string,
  stage: {
    collectionId: string;
    manifestHash: string;
    manifest: unknown;
  } | null,
  staged: NonNullable<AccountReplaceRequest["staged"]>,
  document: CareerDocument,
): Promise<string> {
  if (
    stage?.collectionId !== staged.collectionId ||
    stage.manifestHash !== staged.manifestHash
  )
    throw new AccountStoreError("conflict", STAGE_CHANGED);
  const manifest = stage.manifest as VersionArchiveEntry[];
  const problem = archiveProblem(document, manifest);
  if (problem) throw new AccountStoreError("invalid", problem);
  const rows = await tx.resumeVersion.findMany({
    where: { userId, collectionId: stage.collectionId },
    select: {
      versionId: true,
      resumeId: true,
      snapshotSha256: true,
      pdfSha256: true,
      pdfBaseFilename: true,
      capturedAt: true,
      pdf: { select: { versionId: true } },
    },
  });
  const stored = new Map(rows.map((row) => [row.versionId, row]));
  if (
    rows.length !== manifest.length ||
    manifest.some((entry) => {
      const row = stored.get(entry.versionId);
      return (
        !row?.pdf ||
        row.resumeId !== entry.resumeId ||
        row.snapshotSha256 !== entry.snapshotSha256 ||
        row.pdfSha256 !== entry.pdfSha256 ||
        row.pdfBaseFilename !== (entry.pdfBaseFilename ?? null) ||
        row.capturedAt.getTime() !== new Date(entry.capturedAt).getTime()
      );
    })
  )
    throw new AccountStoreError(
      "conflict",
      "Some versions have not finished uploading. Try again.",
    );
  return stage.collectionId;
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
 * Removes committed content, the previous workspace, every receipt, every review link, and
 * every public link with its releases; keeps the user, sessions, and sign-in methods. Serialized with Saves,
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
    const next = { ...decision.head, collectionId: randomUUID() };
    await tx.resumeVersion.deleteMany({ where: { userId } });
    await tx.versionImport.deleteMany({ where: { userId } });
    await tx.resumeDeletion.deleteMany({ where: { userId } });
    await tx.versionReceipt.deleteMany({ where: { userId } });
    // Links cascade to their releases; the explicit release delete keeps the
    // contract independent of that cascade.
    await tx.publicLink.deleteMany({ where: { userId } });
    await tx.publicRelease.deleteMany({ where: { userId } });
    await tx.reviewLink.deleteMany({ where: { userId } });
    await deleteExchanges(tx, userId);
    await tx.accountPreviousWorkspace.deleteMany({ where: { userId } });
    await tx.accountOperation.deleteMany({ where: { userId } });
    await tx.accountWorkspace.update({
      where: { userId },
      data: {
        collectionId: next.collectionId,
        resumeStarts: {},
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
    result: {
      revision: receipt.resultRevision,
      generation: receipt.resultGeneration,
    },
  };
}

/** Name the permanent receipt of a career record or resume operation.
 * @param operationId Client operation ID.
 * @returns {string} Receipt ID that retention never prunes.
 * @example recordMarkerId(request.operationId)
 */
export const recordMarkerId = (operationId: string) =>
  `career-record/${operationId}`;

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
    await endReviewLinks(tx, userId, head.document, next.document);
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

import "server-only";

import { getPrisma } from "@/lib/account/prisma";
import {
  deletedCollection,
  discardDeletions,
  expireDeletions,
  readResumeRecords,
} from "@/lib/account/resume-bundles";
import { endReviewLinks } from "@/lib/account/review-link-cleanup";
import {
  AccountStoreError,
  json,
  lockOwner,
  recordMarkerId,
  toHead,
  TRANSACTION,
} from "@/lib/account/workspace-repository";
import type { CommittedHead } from "@/lib/career/commit";
import { validateDocument } from "@/lib/career/model";
import {
  CAREER_HISTORY_BYTES,
  recordDigest,
} from "@/lib/career/record-deletion";
import {
  decideResumeDeletion,
  decideResumeRestore,
  RESUME_BUNDLE_EXPIRED,
  RESUME_REVIEW_STALE,
  type ResumeDeleteRequest,
  type ResumeOperationRequest,
  type ResumeOperationResult,
  type ResumeRestoreRequest,
  type ResumeReview,
  reviewResumeDeletion,
  scopeResumeId,
} from "@/lib/career/resume-deletion";
import { resumeStarts } from "@/lib/career/versions";
import type { Prisma } from "@/lib/generated/prisma/client";

type Transaction = Prisma.TransactionClient;

/** Read the owner's workspace with its resume start revisions.
 * @param tx Transaction holding the owner lock.
 * @param userId Verified owner.
 * @returns Validated head and starts. Throws `replaced` without a workspace and `conflict` for an unsupported format.
 * @example const { head, starts } = await readWorkspace(tx, userId)
 */
async function readWorkspace(tx: Transaction, userId: string) {
  const row = await tx.accountWorkspace.findUnique({ where: { userId } });
  if (!row)
    throw new AccountStoreError("replaced", "Reload the current workspace.");
  const head = toHead(row);
  try {
    head.document = validateDocument(row.document);
  } catch {
    throw new AccountStoreError(
      "conflict",
      "Your saved workspace is in an unsupported format.",
    );
  }
  return {
    head: head as CommittedHead & { collectionId: string },
    starts: row.resumeStarts as Record<string, number>,
  };
}

/** Review the versions and public URLs one resume deletion affects.
 * @param userId Verified owner.
 * @param scope `resume/<id>`.
 * @returns {Promise<ResumeReview>} Exact impact and the request that confirms it. Throws `not_found` when the resume is missing.
 * @example await reviewAccountResumeDeletion(userId, "resume/application")
 */
export async function reviewAccountResumeDeletion(
  userId: string,
  scope: string,
): Promise<ResumeReview> {
  return getPrisma().$transaction(async (tx) => {
    await lockOwner(tx, userId);
    const { head } = await readWorkspace(tx, userId);
    const { versions, links } = await readResumeRecords(
      tx,
      userId,
      head.collectionId,
      scopeResumeId(scope),
    );
    const review = await reviewResumeDeletion(head, scope, versions, links);
    if (!review)
      throw new AccountStoreError("not_found", "This resume no longer exists.");
    const { impact, request } = review;
    return { impact, request };
  }, TRANSACTION);
}

/** Store the next head and the resume lifetimes that fence delayed requests,
 * and end review links of anything it removes.
 * @param tx Transaction holding the owner lock.
 * @param userId Verified owner.
 * @param starts Current start revisions.
 * @param head Current head.
 * @param next Decided head.
 * @returns Completion.
 * @example await writeHead(tx, userId, starts, head, next)
 */
async function writeHead(
  tx: Transaction,
  userId: string,
  starts: Record<string, number>,
  head: CommittedHead,
  next: CommittedHead,
) {
  await tx.accountWorkspace.update({
    where: { userId },
    data: {
      revision: next.revision,
      document: json(next.document),
      resumeStarts: resumeStarts(starts, head.document, next),
    },
  });
  await endReviewLinks(tx, userId, head.document, next.document);
}

/** Remove a reviewed resume with its versions, their shares and eligible links.
 * @param tx Transaction holding the owner lock.
 * @param userId Verified owner.
 * @param request Confirmed request.
 * @returns Next head and whether the versions stay available for Undo. Throws `conflict` when any reviewed record changed.
 * @example await removeResume(tx, userId, request)
 */
async function removeResume(
  tx: Transaction,
  userId: string,
  request: ResumeDeleteRequest,
): Promise<{ head: CommittedHead; retained: boolean }> {
  const { head, starts } = await readWorkspace(tx, userId);
  const { collectionId } = head;
  const { operationId: deletionId, scope } = request;
  const resumeId = scopeResumeId(scope);
  const { versions, links } = await readResumeRecords(
    tx,
    userId,
    collectionId,
    resumeId,
  );
  const decision = await decideResumeDeletion(
    head,
    request,
    starts,
    versions,
    links,
  );
  if (!decision) throw new AccountStoreError("conflict", RESUME_REVIEW_STALE);
  const { impact } = decision;
  const retained = impact.undo && impact.versions.length > 0;
  // Shares end with the deletion; Undo restores the versions unshared.
  if (impact.shares.length)
    await tx.versionShare.deleteMany({
      where: { userId, id: { in: impact.shares } },
    });
  if (impact.versions.length) {
    const where = { userId, collectionId, resumeId };
    if (retained) {
      await expireDeletions(
        tx,
        userId,
        new Date(),
        CAREER_HISTORY_BYTES - impact.bytes,
      );
      await tx.resumeVersion.updateMany({
        where,
        data: { collectionId: deletedCollection(deletionId) },
      });
      await tx.resumeDeletion.create({
        data: {
          userId,
          deletionId,
          workspaceId: head.workspaceId,
          collectionId,
          generation: head.generation,
          scope,
          value: decision.value as Prisma.InputJsonValue,
          bytes: impact.bytes,
        },
      });
    } else await tx.resumeVersion.deleteMany({ where });
  }
  const kept = new Set(impact.kept);
  const eligible = links.filter(
    ({ id, releases }) =>
      !kept.has(id) && releases.some(({ revokedAt }) => !revokedAt),
  );
  if (eligible.length)
    await tx.publicLink.deleteMany({
      where: { userId, id: { in: eligible.map(({ id }) => id) } },
    });
  await writeHead(tx, userId, starts, head, decision.head);
  return { head: decision.head, retained };
}

/** Restore a deleted resume with its private versions. Revoked URLs stay revoked.
 * @param tx Transaction holding the owner lock.
 * @param userId Verified owner.
 * @param request Restore request.
 * @returns Next head; nothing stays retained. Throws `not_found` after retirement, `quota_exceeded` or `conflict`.
 * @example await restoreResume(tx, userId, request)
 */
async function restoreResume(
  tx: Transaction,
  userId: string,
  request: ResumeRestoreRequest,
): Promise<{ head: CommittedHead; retained: boolean }> {
  const { head, starts } = await readWorkspace(tx, userId);
  const { collectionId } = head;
  const { deletionId } = request;
  const key = { userId_deletionId: { userId, deletionId } };
  const bundle = await tx.resumeDeletion.findUnique({ where: key });
  if (
    !bundle ||
    bundle.scope !== request.scope ||
    bundle.workspaceId !== request.workspaceId ||
    bundle.collectionId !== request.collectionId ||
    bundle.generation !== request.generation
  )
    throw new AccountStoreError("not_found", RESUME_BUNDLE_EXPIRED);
  const select = {
    versionId: true,
    resumeId: true,
    snapshotBytes: true,
    pdfBytes: true,
    details: { select: { bytes: true } },
  } as const;
  const read = async (collectionId: string) =>
    (
      await tx.resumeVersion.findMany({
        where: { userId, collectionId },
        select,
      })
    ).map(({ details, ...row }) => ({ ...row, detailsBytes: details?.bytes }));
  const parked = { userId, collectionId: deletedCollection(deletionId) };
  const next = decideResumeRestore(
    head,
    request,
    bundle.value,
    await read(parked.collectionId),
    await read(collectionId),
  );
  if (typeof next === "string") throw new AccountStoreError("conflict", next);
  await tx.resumeVersion.updateMany({ where: parked, data: { collectionId } });
  await tx.resumeDeletion.delete({ where: key });
  await writeHead(tx, userId, starts, head, next);
  return { head: next, retained: false };
}

/** Commit or retire one resume deletion or restoration under the owner lock.
 * Repeating a committed request returns its receipt without another mutation.
 * @param userId Verified owner.
 * @param request Immutable request.
 * @param mode Commit, or permanently retire an unresolved request.
 * @returns {Promise<ResumeOperationResult>} Durable outcome and the current head.
 * @example await accountResumeOperation(userId, request, "commit")
 */
export async function accountResumeOperation(
  userId: string,
  request: ResumeOperationRequest,
  mode: "commit" | "retire",
): Promise<ResumeOperationResult> {
  const requestHash = await recordDigest(request);
  return getPrisma().$transaction(async (tx) => {
    await lockOwner(tx, userId);
    const operationId = recordMarkerId(request.operationId);
    const receipt = await tx.accountOperation.findFirst({
      where: {
        userId,
        operationId: { in: [operationId, request.operationId] },
      },
    });
    if (receipt && receipt.requestHash !== requestHash)
      throw new AccountStoreError(
        "operation_mismatch",
        "This operation ID belongs to a different request.",
      );
    const cancelled = receipt?.kind === "record-cancelled";
    if (cancelled && mode === "commit")
      throw new AccountStoreError(
        "deletion_cancelled",
        "This operation was retired. Review the resume again.",
      );
    if (receipt) {
      const { head } = await readWorkspace(tx, userId);
      const retained = await tx.resumeDeletion.count({
        where: { userId, deletionId: request.operationId },
      });
      return {
        status: cancelled ? "cancelled" : "committed",
        head,
        retained: retained > 0,
      };
    }
    const { head, retained } =
      mode === "retire"
        ? { head: (await readWorkspace(tx, userId)).head, retained: false }
        : request.kind === "resume-delete"
          ? await removeResume(tx, userId, request)
          : await restoreResume(tx, userId, request);
    await tx.accountOperation.create({
      data: {
        userId,
        operationId,
        kind: mode === "retire" ? "record-cancelled" : request.kind,
        requestHash,
        authorizedWorkspaceId: request.workspaceId,
        resultRevision: head.revision,
        resultGeneration: head.generation,
      },
    });
    return {
      status: mode === "retire" ? "cancelled" : "committed",
      head,
      retained,
    };
  }, TRANSACTION);
}

/** Retire deleted versions whose Undo entries are gone.
 * @param userId Verified owner.
 * @param deletionIds Deletions no history entry references.
 * @returns Completion; unknown IDs are ignored.
 * @example await discardAccountDeletions(userId, [deletionId])
 */
export async function discardAccountDeletions(
  userId: string,
  deletionIds: string[],
): Promise<void> {
  await getPrisma().$transaction(async (tx) => {
    await lockOwner(tx, userId);
    await discardDeletions(tx, userId, deletionIds);
  }, TRANSACTION);
}

import "server-only";

import type { LegacyLink } from "@/lib/career/resume-deletion";
import type { Prisma } from "@/lib/generated/prisma/client";

type Transaction = Prisma.TransactionClient;

/** Inactive collections that hold the private versions of deleted resumes. */
const DELETED_PREFIX = "deleted/";

/** Days a deleted resume's private versions stay available for Undo. */
const RETENTION_DAYS = 7;

/** Name the inactive collection that holds one deletion's private versions.
 * @param deletionId Confirmed deletion.
 * @returns {string} Collection ID no client can select.
 * @example deletedCollection(id) // "deleted/<id>"
 */
export function deletedCollection(deletionId: string): string {
  return DELETED_PREFIX + deletionId;
}

/** Read the private versions and public links one resume deletion affects.
 * @param tx Transaction holding the owner lock.
 * @param userId Verified owner.
 * @param collectionId Active collection.
 * @param resumeId Resume being deleted.
 * @returns Version metadata with any share, and links with every release, without PDF bytes.
 * @example await readResumeRecords(tx, userId, collectionId, "application")
 */
export async function readResumeRecords(
  tx: Transaction,
  userId: string,
  collectionId: string,
  resumeId: string,
) {
  const versions = await tx.resumeVersion.findMany({
    where: { userId, collectionId, resumeId },
    select: {
      versionId: true,
      resumeId: true,
      snapshotBytes: true,
      pdfBytes: true,
      share: { select: { id: true } },
    },
  });
  const links: LegacyLink[] = await tx.publicLink.findMany({
    where: { userId, resumeId },
    select: {
      id: true,
      resumeId: true,
      latestReleaseId: true,
      releases: {
        select: {
          id: true,
          resumeId: true,
          workspaceId: true,
          generation: true,
          collectionId: true,
          revokedAt: true,
        },
      },
    },
  });
  return { versions, links };
}

/** Permanently remove deleted resumes and their private versions.
 * @param tx Transaction holding the owner lock.
 * @param userId Verified owner.
 * @param deletionIds Deletions to remove, or undefined for all of the owner's.
 * @returns Completion.
 * @example await discardDeletions(tx, userId, [deletionId])
 */
export async function discardDeletions(
  tx: Transaction,
  userId: string,
  deletionIds?: string[],
): Promise<void> {
  if (deletionIds && !deletionIds.length) return;
  await tx.resumeVersion.deleteMany({
    where: {
      userId,
      collectionId: deletionIds
        ? { in: deletionIds.map(deletedCollection) }
        : { startsWith: DELETED_PREFIX },
    },
  });
  await tx.resumeDeletion.deleteMany({
    where: {
      userId,
      ...(deletionIds ? { deletionId: { in: deletionIds } } : {}),
    },
  });
}

/** Remove deletions past the retention period, then the oldest beyond a byte budget.
 * @param tx Transaction holding the owner lock.
 * @param userId Verified owner.
 * @param now Reference time.
 * @param budget Bytes that may stay retained; omitted applies retention only.
 * @returns Completion.
 * @example await expireDeletions(tx, userId, new Date(), CAREER_HISTORY_BYTES - bytes)
 */
export async function expireDeletions(
  tx: Transaction,
  userId: string,
  now: Date,
  budget = Infinity,
): Promise<void> {
  const retained = await tx.resumeDeletion.findMany({
    where: { userId },
    select: { deletionId: true, bytes: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  });
  const cutoff = now.getTime() - RETENTION_DAYS * 86_400_000;
  let bytes = 0;
  const expired = retained.filter((item) => {
    bytes += item.bytes;
    return bytes > budget || item.createdAt.getTime() < cutoff;
  });
  await discardDeletions(
    tx,
    userId,
    expired.map(({ deletionId }) => deletionId),
  );
}

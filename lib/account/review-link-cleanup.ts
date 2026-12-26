import "server-only";

import { removedResumes } from "@/lib/career/resume-deletion";
import { removedRecords } from "@/lib/career/resume-review";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { CareerDocument } from "@/types-and-constants/career";

/** Expired packages removed at once, so cleanup never dominates the request running it. */
const PURGE_BATCH = 100;

/** End every review link containing something one commit permanently removes.
 * Runs in the committing transaction. Undo restores records, never links.
 * @param tx Transaction holding the owner lock.
 * @param userId Verified owner.
 * @param before Saved document.
 * @param after Document being committed.
 * @returns Completion; no statement runs when no resume, section or entry was removed.
 * @example await endReviewLinks(tx, userId, head.document, next.document)
 */
export async function endReviewLinks(
  tx: Prisma.TransactionClient,
  userId: string,
  before: CareerDocument,
  after: CareerDocument,
): Promise<void> {
  const resumes = removedResumes(before, after);
  const records = removedRecords(before, after);
  if (!resumes.length && !records.length) return;
  await tx.reviewLink.deleteMany({
    where: {
      userId,
      OR: [{ resumeId: { in: resumes } }, { records: { hasSome: records } }],
    },
  });
}

/** Delete one batch of expired packages across all accounts.
 * Expired links already return 404; this frees their storage. Rows another
 * transaction is deleting are skipped, so concurrent cleanups never wait.
 * @param tx Current transaction.
 * @param now Reference time.
 * @returns {Promise<number>} Number of packages deleted.
 * @example await purgeReviewLinks(tx, new Date())
 */
export async function purgeReviewLinks(
  tx: Prisma.TransactionClient,
  now: Date,
): Promise<number> {
  return tx.$executeRaw`
    DELETE FROM "review_link" WHERE "id" IN (
      SELECT "id" FROM "review_link"
      WHERE "expiresAt" <= ${now.toISOString()}::timestamptz AT TIME ZONE 'UTC'
      ORDER BY "expiresAt"
      LIMIT ${PURGE_BATCH}
      FOR UPDATE SKIP LOCKED
    )`;
}

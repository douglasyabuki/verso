import "server-only";

import { getPrisma } from "@/lib/account/prisma";
import { removedResumes } from "@/lib/career/resume-deletion";
import { removedRecords } from "@/lib/career/resume-review";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { CareerDocument } from "@/types-and-constants/career";

/** Expired packages removed at once, so cleanup never dominates the request running it. */
const PURGE_BATCH = 100;

/** End every review link, sent review, and Career details share containing something one commit permanently removes.
 * Suggestions quote the review, so they are deleted with it. Career details
 * suggestions stay; the ones for a deleted record become unavailable in Verso.
 * Runs in the committing transaction. Undo restores records, never links or reviews.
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
  const where = {
    userId,
    OR: [{ resumeId: { in: resumes } }, { records: { hasSome: records } }],
  };
  await tx.reviewLink.deleteMany({ where });
  await tx.agentReview.deleteMany({ where });
  if (records.length)
    await tx.careerShare.deleteMany({
      where: { userId, records: { hasSome: records } },
    });
}

/** Delete everything one owner exchanged with connected apps.
 * @param tx Transaction holding the owner lock.
 * @param userId Verified owner.
 * @returns {Promise<void>} Completion; connections themselves stay.
 * @example await deleteExchanges(tx, userId)
 */
export async function deleteExchanges(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<void> {
  await tx.agentReview.deleteMany({ where: { userId } });
  await tx.careerShare.deleteMany({ where: { userId } });
  await tx.careerProposal.deleteMany({ where: { userId } });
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

/** Delete one batch of finished connector reviews, and page images no app can read.
 * @param tx Current transaction.
 * @param now Reference time.
 * @returns {Promise<number>} Number of rows deleted.
 * @example await purgeAgentReviews(tx, new Date())
 */
export async function purgeAgentReviews(
  tx: Prisma.TransactionClient,
  now: Date,
): Promise<number> {
  const at = now.toISOString();
  const reviews = await tx.$executeRaw`
    DELETE FROM "agent_review" WHERE "id" IN (
      SELECT "id" FROM "agent_review"
      WHERE "keepUntil" <= ${at}::timestamptz AT TIME ZONE 'UTC'
      ORDER BY "keepUntil"
      LIMIT ${PURGE_BATCH}
      FOR UPDATE SKIP LOCKED
    )`;
  const pages = await tx.$executeRaw`
    DELETE FROM "agent_review_page" WHERE ("agentReviewId", "number") IN (
      SELECT p."agentReviewId", p."number" FROM "agent_review_page" p
      JOIN "agent_review" r ON r."id" = p."agentReviewId"
      WHERE r."expiresAt" <= ${at}::timestamptz AT TIME ZONE 'UTC'
      LIMIT ${PURGE_BATCH}
      FOR UPDATE OF p SKIP LOCKED
    )`;
  return reviews + pages;
}

/** Delete one batch of expired Career details shares and suggestions.
 * @param tx Current transaction.
 * @param now Reference time.
 * @returns {Promise<number>} Number of rows deleted.
 * @example await purgeCareerExchanges(tx, new Date())
 */
export async function purgeCareerExchanges(
  tx: Prisma.TransactionClient,
  now: Date,
): Promise<number> {
  const at = now.toISOString();
  const shares = await tx.$executeRaw`
    DELETE FROM "career_share" WHERE "id" IN (
      SELECT "id" FROM "career_share"
      WHERE "expiresAt" <= ${at}::timestamptz AT TIME ZONE 'UTC'
      ORDER BY "expiresAt"
      LIMIT ${PURGE_BATCH}
      FOR UPDATE SKIP LOCKED
    )`;
  const proposals = await tx.$executeRaw`
    DELETE FROM "career_proposal" WHERE "id" IN (
      SELECT "id" FROM "career_proposal"
      WHERE "keepUntil" <= ${at}::timestamptz AT TIME ZONE 'UTC'
      ORDER BY "keepUntil"
      LIMIT ${PURGE_BATCH}
      FOR UPDATE SKIP LOCKED
    )`;
  return shares + proposals;
}

/** Longest one scheduled cleanup keeps starting batches. */
const PURGE_MS = 40_000;

/** Delete everything expired in small batches: review links, connector reviews, Career details exchanges,
 * connector tokens, and usage counts of apps that are no longer connected.
 * @param now Reference time.
 * @returns Rows deleted per kind, and whether the next run has to continue.
 * @example await purgeExpired(new Date())
 */
export async function purgeExpired(now: Date) {
  const prisma = getPrisma();
  const stopAt = Date.now() + PURGE_MS;
  let complete = true;
  const drain = async (batch: () => Promise<number>) => {
    let total = 0;
    for (;;) {
      if (Date.now() > stopAt) {
        complete = false;
        return total;
      }
      const deleted = await batch();
      total += deleted;
      if (!deleted) return total;
    }
  };
  const links = await drain(() =>
    prisma.$transaction((tx) => purgeReviewLinks(tx, now)),
  );
  const reviews = await drain(() =>
    prisma.$transaction((tx) => purgeAgentReviews(tx, now)),
  );
  const career = await drain(() =>
    prisma.$transaction((tx) => purgeCareerExchanges(tx, now)),
  );
  const at = now.toISOString();
  const access = await drain(
    () => prisma.$executeRaw`
      DELETE FROM "oauth_access_token" WHERE "id" IN (
        SELECT "id" FROM "oauth_access_token"
        WHERE "expiresAt" <= ${at}::timestamptz AT TIME ZONE 'UTC'
        LIMIT ${PURGE_BATCH} FOR UPDATE SKIP LOCKED)`,
  );
  const refresh = await drain(
    () => prisma.$executeRaw`
      DELETE FROM "oauth_refresh_token" WHERE "id" IN (
        SELECT "id" FROM "oauth_refresh_token"
        WHERE "expiresAt" <= ${at}::timestamptz AT TIME ZONE 'UTC'
        LIMIT ${PURGE_BATCH} FOR UPDATE SKIP LOCKED)`,
  );
  const assertions = await drain(
    () => prisma.$executeRaw`
      DELETE FROM "oauth_client_assertion" WHERE "id" IN (
        SELECT "id" FROM "oauth_client_assertion"
        WHERE "expiresAt" <= ${at}::timestamptz AT TIME ZONE 'UTC'
        LIMIT ${PURGE_BATCH} FOR UPDATE SKIP LOCKED)`,
  );
  // Counts outlive a disconnect by two days, so reconnecting never resets them.
  const usage = await drain(
    () => prisma.$executeRaw`
      DELETE FROM "agent_usage" WHERE ("userId", "clientId") IN (
        SELECT u."userId", u."clientId" FROM "agent_usage" u
        WHERE u."lastUsedAt" <= ${at}::timestamptz AT TIME ZONE 'UTC' - INTERVAL '2 days'
          AND NOT EXISTS (
            SELECT 1 FROM "oauth_consent" c
            WHERE c."userId" = u."userId" AND c."clientId" = u."clientId")
        LIMIT ${PURGE_BATCH} FOR UPDATE SKIP LOCKED)`,
  );
  return {
    links,
    reviews,
    career,
    tokens: access + refresh + assertions,
    usage,
    complete,
  };
}

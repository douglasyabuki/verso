import "server-only";

import { createHash } from "node:crypto";

import { savedOutputFingerprint } from "@/lib/account/saved-output";
import { AccountStoreError } from "@/lib/account/workspace-repository";
import { parseOriginalReview } from "@/lib/career/content-review";
import { validateDocument } from "@/lib/career/model";
import {
  exportedReferences,
  recordKey,
  reviewRecords,
  reviewRecordsExist,
} from "@/lib/career/resume-review";
import {
  parseReviewUpload,
  sameReviewExport,
} from "@/lib/career/review-upload";
import { currentVersionScope } from "@/lib/career/versions";
import type { Prisma } from "@/lib/generated/prisma/client";
import type { ResumeReviewExport } from "@/types-and-constants/resume-review";

/** Receipts outlive their packages so a late retry learns that its package ended. */
const RECEIPT_DAYS = 30;

/** Saved identity every review package names. */
type PackageIdentity = {
  operationId: string;
  collectionId: string;
  workspaceId: string;
  generation: number;
  revision: number;
  resumeId: string;
  reviewSha256: string;
};

/** Hash bytes for comparison with a declared digest.
 * @param value Bytes.
 * @returns {string} Lowercase hexadecimal SHA-256.
 * @example sha256(files.review)
 */
export const sha256 = (value: Uint8Array | string): string =>
  createHash("sha256").update(value).digest("hex");

/** Validate uploaded review JSON without the saved workspace.
 * @param request Declared identity and digest.
 * @param bytes Uploaded JSON.
 * @param visual Whether the package has a PDF or its page images.
 * @returns The export and its exact text; throws `invalid`.
 * @example const { review, text } = readReviewJson(request, bytes, true)
 */
export function readReviewJson(
  request: PackageIdentity,
  bytes: Uint8Array,
  visual: boolean,
): { review: ResumeReviewExport; text: string } {
  const invalid = (message: string) =>
    new AccountStoreError("invalid", message);
  if (sha256(bytes) !== request.reviewSha256)
    throw invalid("The files differ from the reviewed files.");
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    throw invalid("The review JSON is malformed.");
  }
  const review = parseReviewUpload(text);
  // The importer must accept every shared file, or its proposal is unusable.
  if (!review || typeof parseOriginalReview(text) === "string")
    throw invalid("The review JSON is malformed.");
  if (
    review.resume.id !== request.resumeId ||
    review.resume.revision !== request.revision ||
    review.review.pdfAvailable !== visual
  )
    throw invalid("The review JSON does not match the request.");
  return { review, text };
}

/** Check a package against the saved workspace under the owner lock.
 * At the current revision the JSON must equal the server's own export and the
 * claimed render fingerprint must match. An older revision is no longer stored,
 * so only its structure, identity and surviving records are checked.
 * @param tx Transaction holding the owner lock.
 * @param userId Session-derived owner.
 * @param request Reviewed identity.
 * @param review Validated export.
 * @param fingerprint Claimed saved output, when the package shows one.
 * @param changed Message for a workspace that no longer matches.
 * @returns {Promise<string[]>} Keys of the sections and entries in the JSON; throws `conflict`.
 * @example await checkSavedReview(tx, userId, request, review, undefined, CHANGED)
 */
export async function checkSavedReview(
  tx: Prisma.TransactionClient,
  userId: string,
  request: PackageIdentity,
  review: ResumeReviewExport,
  fingerprint: string | undefined,
  changed: string,
): Promise<string[]> {
  const conflict = new AccountStoreError("conflict", changed);
  const row = await tx.accountWorkspace.findUnique({ where: { userId } });
  if (!row) throw conflict;
  const document = validateDocument(row.document);
  const references = exportedReferences(review);
  if (
    !currentVersionScope(
      { ...row, document },
      request,
      row.resumeStarts as Record<string, number>,
    ) ||
    !reviewRecordsExist(reviewRecords(document), references)
  )
    throw conflict;
  if (
    row.revision === request.revision &&
    (!sameReviewExport(document, review) ||
      (fingerprint !== undefined &&
        (await savedOutputFingerprint(document, request.resumeId)) !==
          fingerprint))
  )
    throw conflict;
  return [...new Set(references.map(recordKey))];
}

/** Find out whether an operation already ran.
 * @param tx Transaction holding the owner lock.
 * @param userId Session-derived owner.
 * @param operationId Stable operation ID.
 * @param hash Hash of the complete request.
 * @returns {Promise<boolean>} True for a retry of the same request; throws `operation_mismatch` when the ID names another one.
 * @example if (await packageReplayed(tx, userId, operationId, hash)) return current
 */
export async function packageReplayed(
  tx: Prisma.TransactionClient,
  userId: string,
  operationId: string,
  hash: string,
): Promise<boolean> {
  const receipt = await tx.versionReceipt.findUnique({
    where: { userId_operationId: { userId, operationId } },
  });
  if (receipt && receipt.requestHash !== hash)
    throw new AccountStoreError(
      "operation_mismatch",
      "This operation already identifies another request.",
    );
  return receipt !== null;
}

/** Record that a package was stored, so a retry never stores it twice.
 * @param tx Transaction storing the package.
 * @param userId Session-derived owner.
 * @param request Operation and collection.
 * @param hash Hash of the complete request.
 * @param now Commit time.
 * @returns {Promise<void>} Completion.
 * @example await recordPackage(tx, userId, request, hash, now)
 */
export async function recordPackage(
  tx: Prisma.TransactionClient,
  userId: string,
  {
    operationId,
    collectionId,
  }: Pick<PackageIdentity, "operationId" | "collectionId">,
  hash: string,
  now: Date,
): Promise<void> {
  await tx.versionReceipt.create({
    data: {
      userId,
      operationId,
      collectionId,
      requestHash: hash,
      expiresAt: new Date(now.getTime() + RECEIPT_DAYS * 86_400_000),
    },
  });
}

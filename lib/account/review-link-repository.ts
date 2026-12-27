import "server-only";

import { createHash, randomBytes, randomUUID } from "node:crypto";

import { getPrisma } from "@/lib/account/prisma";
import { readReleaseList } from "@/lib/account/release-repository";
import { purgeReviewLinks } from "@/lib/account/review-link-cleanup";
import { savedOutputFingerprint } from "@/lib/account/saved-output";
import {
  AccountStoreError,
  lockOwner,
  requestHash,
  TRANSACTION,
} from "@/lib/account/workspace-repository";
import { parseOriginalReview } from "@/lib/career/content-review";
import { validateDocument } from "@/lib/career/model";
import { canonicalJson } from "@/lib/career/output";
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
import { currentVersionScope, hasPdfMarkers } from "@/lib/career/versions";
import {
  type ReleaseList,
  REVIEW_LINK_LIMITS,
  type ReviewLinkRequest,
  type ReviewLinkResponse,
} from "@/types-and-constants/releases";

/** Receipts outlive their links so a late retry learns that its link ended. */
const RECEIPT_DAYS = 30;

const CHANGED =
  "The saved workspace no longer matches this review. Reopen the review and create the link again.";

const sha256 = (value: Uint8Array) =>
  createHash("sha256").update(value).digest("hex");

/** Files of one review package exactly as the customer would download them. */
export type ReviewFiles = {
  review: Uint8Array<ArrayBuffer>;
  pdf?: Uint8Array<ArrayBuffer>;
};

/** Validate a package without the saved workspace.
 * @param request Declared identity and digests.
 * @param files Uploaded bytes.
 * @returns The export and its exact text; throws `invalid` or `payload_too_large`.
 * @example const { review, text } = checkPackage(request, files)
 */
function checkPackage(request: ReviewLinkRequest, files: ReviewFiles) {
  const { pdf } = files;
  const invalid = (message: string) =>
    new AccountStoreError("invalid", message);
  if (
    files.review.byteLength + (pdf?.byteLength ?? 0) >
    REVIEW_LINK_LIMITS.packageBytes
  )
    throw new AccountStoreError(
      "payload_too_large",
      "These files are too large for a review link. Download them and attach them to your AI.",
    );
  if (
    sha256(files.review) !== request.reviewSha256 ||
    (pdf && sha256(pdf)) !== request.pdf?.sha256
  )
    throw invalid("The files differ from the reviewed files.");
  if (pdf && !hasPdfMarkers(pdf)) throw invalid("The saved file is not a PDF.");
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      files.review,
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
    review.review.pdfAvailable !== Boolean(pdf)
  )
    throw invalid("The review JSON does not match the request.");
  return { review, text };
}

/** Share one review package through a new link that expires after 24 hours.
 * At the current revision the JSON must equal the server's own export and the
 * claimed render fingerprint must match. An older revision is no longer stored,
 * so only its structure, identity and surviving records are checked. The PDF is
 * never rendered or parsed.
 * @param userId Session-derived owner.
 * @param request Reviewed identity, digests and stable operation ID.
 * @param files Exact files prepared by the review dialog.
 * @returns {Promise<ReviewLinkResponse>} The updated list with the created or replayed link; `linkId` is null when a replayed link expired or was revoked. Throws `invalid`, `payload_too_large`, `conflict`, `quota_exceeded` or `operation_mismatch` without storing the package.
 * @example await createReviewLink(userId, request, { review, pdf })
 */
export async function createReviewLink(
  userId: string,
  request: ReviewLinkRequest,
  files: ReviewFiles,
): Promise<ReviewLinkResponse> {
  const { operationId, collectionId, resumeId, revision } = request;
  const { review, text } = checkPackage(request, files);
  const hash = requestHash(canonicalJson(["review-link", request]));
  return getPrisma().$transaction(async (tx) => {
    await lockOwner(tx, userId);
    const now = new Date();
    const receipt = await tx.versionReceipt.findUnique({
      where: { userId_operationId: { userId, operationId } },
    });
    if (receipt) {
      if (receipt.requestHash !== hash)
        throw new AccountStoreError(
          "operation_mismatch",
          "This operation already identifies another request.",
        );
      // An expired row can await cleanup, so its presence alone proves nothing.
      const link = await tx.reviewLink.findFirst({
        where: { userId, operationId, expiresAt: { gt: now } },
        select: { id: true },
      });
      return {
        list: await readReleaseList(tx, userId),
        linkId: link?.id ?? null,
        replayed: true,
      };
    }
    const row = await tx.accountWorkspace.findUnique({ where: { userId } });
    if (!row) throw new AccountStoreError("conflict", CHANGED);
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
      throw new AccountStoreError("conflict", CHANGED);
    if (
      row.revision === revision &&
      (!sameReviewExport(document, review) ||
        (request.pdf &&
          (await savedOutputFingerprint(document, resumeId)) !==
            request.pdf.fingerprint))
    )
      throw new AccountStoreError("conflict", CHANGED);
    await purgeReviewLinks(tx, now);
    if (
      (await tx.reviewLink.count({
        where: { userId, expiresAt: { gt: now } },
      })) >= REVIEW_LINK_LIMITS.links
    )
      throw new AccountStoreError(
        "quota_exceeded",
        `You can have at most ${REVIEW_LINK_LIMITS.links} active review links. Revoke one in Settings › Public PDFs to create another.`,
      );
    const linkId = randomUUID();
    await tx.reviewLink.create({
      data: {
        id: linkId,
        userId,
        token: randomBytes(32).toString("base64url"),
        operationId,
        resumeId,
        resumeName: review.resume.name,
        revision,
        records: [...new Set(references.map(recordKey))],
        review: text,
        reviewSha256: request.reviewSha256,
        reviewBytes: files.review.byteLength,
        pdf: files.pdf,
        pdfSha256: request.pdf?.sha256,
        pdfBytes: files.pdf?.byteLength,
        createdAt: now,
        expiresAt: new Date(
          now.getTime() + REVIEW_LINK_LIMITS.hours * 3_600_000,
        ),
      },
      select: { id: true },
    });
    await tx.versionReceipt.create({
      data: {
        userId,
        operationId,
        collectionId,
        requestHash: hash,
        expiresAt: new Date(now.getTime() + RECEIPT_DAYS * 86_400_000),
      },
    });
    return {
      list: await readReleaseList(tx, userId),
      linkId,
      replayed: false,
    };
  }, TRANSACTION);
}

/** Revoke one review link, deleting its files. All its URLs return 404 from the next request.
 * @param userId Session-derived owner.
 * @param linkId Link identity.
 * @returns {Promise<ReleaseList>} Updated list, also when the link had already ended.
 * @example await revokeReviewLink(userId, link.id)
 */
export async function revokeReviewLink(
  userId: string,
  linkId: string,
): Promise<ReleaseList> {
  return getPrisma().$transaction(async (tx) => {
    await lockOwner(tx, userId);
    await tx.reviewLink.deleteMany({ where: { userId, id: linkId } });
    return readReleaseList(tx, userId);
  }, TRANSACTION);
}

/** Build the condition every anonymous read shares.
 * @param token Link token from the URL.
 * @returns Filter matching only an unexpired link.
 * @example await getPrisma().reviewLink.findFirst({ where: active(token) })
 */
const active = (token: string) => ({ token, expiresAt: { gt: new Date() } });

/** Describe one active package anonymously, without reading its files.
 * @param token Link token from the URL.
 * @returns Revision, expiry, sizes and digests, or null when unknown, expired or revoked.
 * @example await readReviewPackage(token)
 */
export async function readReviewPackage(token: string) {
  return getPrisma().reviewLink.findFirst({
    where: active(token),
    select: {
      revision: true,
      expiresAt: true,
      reviewBytes: true,
      reviewSha256: true,
      pdfBytes: true,
      pdfSha256: true,
    },
  });
}

/** Read one file of an active package anonymously in a single query.
 * @param token Link token from the URL.
 * @param part Requested file.
 * @returns {Promise<{ bytes: Uint8Array; sha256: string } | null>} Stored bytes and digest, or null when the link ended or has no PDF.
 * @example await readReviewFile(token, "pdf")
 */
export async function readReviewFile(
  token: string,
  part: "review" | "pdf",
): Promise<{ bytes: Uint8Array; sha256: string } | null> {
  if (part === "review") {
    const row = await getPrisma().reviewLink.findFirst({
      where: active(token),
      select: { review: true, reviewSha256: true },
    });
    return (
      row && {
        bytes: new TextEncoder().encode(row.review),
        sha256: row.reviewSha256,
      }
    );
  }
  const row = await getPrisma().reviewLink.findFirst({
    where: active(token),
    select: { pdf: true, pdfSha256: true },
  });
  return row?.pdf && row.pdfSha256
    ? { bytes: row.pdf, sha256: row.pdfSha256 }
    : null;
}

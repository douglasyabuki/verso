import "server-only";

import { randomBytes, randomUUID } from "node:crypto";

import { getPrisma } from "@/lib/account/prisma";
import { readReleaseList } from "@/lib/account/release-repository";
import {
  AccountStoreError,
  lockOwner,
  requestHash,
  TRANSACTION,
} from "@/lib/account/workspace-repository";
import { canonicalJson } from "@/lib/career/output";
import {
  type ReleaseList,
  type ShareVersionRequest,
  type ShareVersionResponse,
  VERSION_SHARE_LIMIT,
} from "@/types-and-constants/releases";

/** Create the one public URL of a stored version PDF in the active workspace.
 * Under the owner lock: replay a matching receipt, require the version in the
 * active collection without a live share, enforce the account share quota, and
 * store the share with its receipt. The share references the stored PDF; no
 * bytes are copied.
 * @param userId Session-derived owner.
 * @param request Reviewed version and stable operation ID.
 * @returns {Promise<ShareVersionResponse>} The updated list with the created or replayed share; `shareId` is null when that share was revoked since. Throws `conflict`, `not_found`, `quota_exceeded` or `operation_mismatch` without writes.
 * @example await shareAccountVersion(userId, { operationId, collectionId, versionId })
 */
export async function shareAccountVersion(
  userId: string,
  request: ShareVersionRequest,
): Promise<ShareVersionResponse> {
  const { operationId, collectionId, versionId } = request;
  const hash = requestHash(canonicalJson(["share", collectionId, versionId]));
  return getPrisma().$transaction(async (tx) => {
    await lockOwner(tx, userId);
    const receipt = await tx.versionReceipt.findUnique({
      where: { userId_operationId: { userId, operationId } },
    });
    if (receipt) {
      if (receipt.requestHash !== hash)
        throw new AccountStoreError(
          "operation_mismatch",
          "This operation already identifies another request.",
        );
      const share = await tx.versionShare.findUnique({
        where: { userId_operationId: { userId, operationId } },
        select: { id: true },
      });
      return {
        list: await readReleaseList(tx, userId),
        shareId: share?.id ?? null,
        replayed: true,
      };
    }
    const head = await tx.accountWorkspace.findUnique({
      where: { userId },
      select: { collectionId: true },
    });
    if (head?.collectionId !== collectionId)
      throw new AccountStoreError(
        "conflict",
        "Your workspace was replaced. Reload its versions and share again.",
      );
    const version = await tx.resumeVersion.findUnique({
      where: {
        userId_collectionId_versionId: { userId, collectionId, versionId },
      },
      select: { share: { select: { id: true } } },
    });
    if (!version)
      throw new AccountStoreError(
        "not_found",
        "This version no longer exists.",
      );
    if (version.share)
      throw new AccountStoreError(
        "conflict",
        "This version already has a public link. Copy it from the version's menu.",
      );
    if (
      (await tx.versionShare.count({ where: { userId } })) >=
      VERSION_SHARE_LIMIT
    )
      throw new AccountStoreError(
        "quota_exceeded",
        `You can share at most ${VERSION_SHARE_LIMIT} versions at a time. Stop sharing another version in Settings › Public PDFs to share this one.`,
      );
    const shareId = randomUUID();
    await tx.versionShare.create({
      data: {
        id: shareId,
        userId,
        token: randomBytes(32).toString("base64url"),
        collectionId,
        versionId,
        operationId,
      },
    });
    await tx.versionReceipt.create({
      data: { userId, operationId, collectionId, requestHash: hash },
    });
    return {
      list: await readReleaseList(tx, userId),
      shareId,
      replayed: false,
    };
  }, TRANSACTION);
}

/** Revoke one version share. Its URL returns 404 from the next request; the version stays private.
 * @param userId Session-derived owner.
 * @param shareId Share identity.
 * @returns {Promise<ReleaseList>} Updated list, also when the share was already revoked.
 * @example await revokeAccountVersionShare(userId, share.id)
 */
export async function revokeAccountVersionShare(
  userId: string,
  shareId: string,
): Promise<ReleaseList> {
  return getPrisma().$transaction(async (tx) => {
    await lockOwner(tx, userId);
    await tx.versionShare.deleteMany({ where: { userId, id: shareId } });
    return readReleaseList(tx, userId);
  }, TRANSACTION);
}

/** Read one shared version PDF anonymously in a single query.
 * @param token Share token from the URL.
 * @returns The original PDF bytes and digest, or null when unknown or revoked.
 * @example await readSharedVersionPdf(token)
 */
export async function readSharedVersionPdf(
  token: string,
): Promise<{ pdf: Uint8Array; pdfSha256: string } | null> {
  const rows = await getPrisma().$queryRaw<
    { pdf: Uint8Array; pdfSha256: string }[]
  >`
    SELECT p."pdf", v."pdfSha256"
    FROM "version_share" s
    JOIN "resume_version" v ON v."userId" = s."userId"
      AND v."collectionId" = s."collectionId" AND v."versionId" = s."versionId"
    JOIN "version_pdf" p ON p."userId" = s."userId"
      AND p."collectionId" = s."collectionId" AND p."versionId" = s."versionId"
    WHERE s."token" = ${token}
    LIMIT 1`;
  const row = rows[0];
  return row
    ? { pdf: new Uint8Array(row.pdf), pdfSha256: row.pdfSha256 }
    : null;
}

/** Count one public GET and retrieve its PDF in the same statement.
 * @param token Share token from the URL.
 * @returns {Promise<{ pdf: Uint8Array; pdfSha256: string } | null>} The PDF and digest, or null when the share or PDF is absent.
 * @example await recordSharedVersionView(token)
 */
export async function recordSharedVersionView(
  token: string,
): Promise<{ pdf: Uint8Array; pdfSha256: string } | null> {
  const [row] = await getPrisma().$queryRaw<
    { pdf: Uint8Array; pdfSha256: string }[]
  >`
    UPDATE "version_share" s
      SET "viewCount" = s."viewCount" + 1
    FROM "resume_version" v
    JOIN "version_pdf" p USING ("userId", "collectionId", "versionId")
    WHERE s."token" = ${token}
      AND v."userId" = s."userId"
      AND v."collectionId" = s."collectionId"
      AND v."versionId" = s."versionId"
    RETURNING p."pdf", v."pdfSha256"`;
  return row ?? null;
}

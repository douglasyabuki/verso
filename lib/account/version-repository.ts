import "server-only";

import { getPrisma } from "@/lib/account/prisma";
import { createVersionDetails } from "@/lib/account/version-details-repository";
import {
  AccountStoreError,
  lockOwner,
  requestHash,
  TRANSACTION,
} from "@/lib/account/workspace-repository";
import { validateDocument } from "@/lib/career/model";
import { canonicalJson, sha256Hex } from "@/lib/career/output";
import {
  capturedVersionDetails,
  VERSION_SCOPE_CHANGED,
  versionDetailsBytes,
} from "@/lib/career/version-details";
import {
  currentVersionScope,
  freezeResume,
  sameReview,
  VERSION_CHANGED,
  VERSION_PDF_LIMIT,
  VERSION_RENDERER,
  versionDigests,
  versionLimit,
  VersionPayloadError,
} from "@/lib/career/versions";
import {
  VERSION_LIMITS,
  type VersionDeleteRequest,
  type VersionReceipt,
  type VersionRequest,
} from "@/types-and-constants/versions";

/** Serialize uploads, receipt checks and retirement against Saves and replacement.
 * @param userId Verified account.
 * @param request Reviewed identity and digests, never client content.
 * @param action Original PDF, receipt lookup or terminal cancellation.
 * @returns {Promise<VersionReceipt>} Durable outcome or unknown for a missing receipt. Retired requests can never upload.
 * @example await accountVersionOperation(userId,request,"check")
 */
export async function accountVersionOperation(
  userId: string,
  request: VersionRequest,
  action: Uint8Array | "check" | "retire",
): Promise<VersionReceipt> {
  const { operationId, collectionId, resumeId, title, ...identity } = request;
  const hash = requestHash(canonicalJson(request));
  if (typeof action !== "string") {
    if (action.byteLength > VERSION_LIMITS.pdfBytes)
      throw new AccountStoreError("payload_too_large", VERSION_PDF_LIMIT);
    if ((await sha256Hex(action)) !== request.pdfSha256)
      throw new AccountStoreError(
        "invalid",
        "The PDF differs from the reviewed bytes.",
      );
  }
  return getPrisma().$transaction(async (tx) => {
    await lockOwner(tx, userId);
    const receipt = await tx.versionReceipt.findUnique({
      where: { userId_operationId: { userId, operationId } },
    });
    if (receipt) {
      if (receipt.requestHash !== hash)
        throw new AccountStoreError(
          "operation_mismatch",
          "This operation already identifies another version request.",
        );
      return { status: receipt.retired ? "retired" : "committed" };
    }
    if (action === "check") return { status: "unknown" };
    const row = await tx.accountWorkspace.findUnique({ where: { userId } });
    const data = { userId, operationId, collectionId, requestHash: hash };
    if (action === "retire") {
      // A past generation can no longer commit even when its collection returns.
      if (
        row?.collectionId === collectionId &&
        row.workspaceId === request.workspaceId &&
        row.generation === request.generation
      )
        await tx.versionReceipt.create({ data: { ...data, retired: true } });
      return { status: "retired" };
    }
    if (!row) throw new AccountStoreError("conflict", VERSION_CHANGED);
    let frozen, digests;
    try {
      const document = validateDocument(row.document);
      if (
        !currentVersionScope(
          { ...row, document },
          request,
          row.resumeStarts as Record<string, number>,
        )
      )
        throw new Error(VERSION_CHANGED);
      frozen = freezeResume(document, resumeId);
      digests = await versionDigests(frozen, action, request.fingerprint);
      if (
        digests.snapshotSha256 !== request.snapshotSha256 ||
        !sameReview(frozen, { ...request, snapshot: frozen.snapshot })
      )
        throw new Error(VERSION_CHANGED);
    } catch (error) {
      if (error instanceof VersionPayloadError)
        throw new AccountStoreError(error.code, error.message);
      throw new AccountStoreError("conflict", VERSION_CHANGED);
    }
    const existing = await tx.resumeVersion.findMany({
      where: { userId, collectionId },
      select: {
        resumeId: true,
        pdfBytes: true,
        snapshotBytes: true,
        details: { select: { bytes: true } },
      },
    });
    const details =
      title === undefined ? undefined : capturedVersionDetails(title);
    const limit = versionLimit(
      existing.map(({ details, ...row }) => ({
        ...row,
        detailsBytes: details?.bytes,
      })),
      { resumeId, ...digests, detailsBytes: versionDetailsBytes(details) },
    );
    if (limit) throw new AccountStoreError("quota_exceeded", limit);
    const key = { userId, collectionId, versionId: operationId };
    await tx.resumeVersion.create({
      data: {
        ...key,
        ...identity,
        ...digests,
        resumeId,
        pdfBaseFilename: frozen.pdfBaseFilename,
        rendererId: VERSION_RENDERER,
        snapshot: JSON.parse(frozen.snapshot),
      },
    });
    await tx.versionPdf.create({
      data: { ...key, pdf: Uint8Array.from(action) },
    });
    if (details) await createVersionDetails(tx, key, details);
    await tx.versionReceipt.create({ data });
    return { status: "committed" };
  }, TRANSACTION);
}

/** Permanently delete one private version, keeping its receipt so a late upload cannot recreate it.
 * @param userId Verified account.
 * @param request Version and the resume lifetime it was listed in.
 * @returns Completion, also when the version is already gone. Throws `conflict` after replacement or a later restoration.
 * @example await deleteAccountVersion(userId, request)
 */
export async function deleteAccountVersion(
  userId: string,
  request: VersionDeleteRequest,
): Promise<void> {
  const { collectionId, resumeId, versionId } = request;
  await getPrisma().$transaction(async (tx) => {
    await lockOwner(tx, userId);
    const row = await tx.accountWorkspace.findUnique({ where: { userId } });
    if (
      !row ||
      !currentVersionScope(
        { ...row, document: validateDocument(row.document) },
        request,
        row.resumeStarts as Record<string, number>,
      )
    )
      throw new AccountStoreError("conflict", VERSION_SCOPE_CHANGED);
    await tx.resumeVersion.deleteMany({
      where: { userId, collectionId, resumeId, versionId },
    });
  }, TRANSACTION);
}

/** Read active metadata or one private payload under a consistent owner lock.
 * @param userId Verified account.
 * @param item Optional collection-bound selection.
 * @returns Newest-first metadata with titles and note counts, one frozen snapshot, or raw bytes. Inactive and foreign keys are missing.
 * @example await readAccountVersions(userId)
 */
export async function readAccountVersions(
  userId: string,
  item?: { collectionId: string; versionId: string; part: "pdf" | "snapshot" },
) {
  return getPrisma().$transaction(async (tx) => {
    await lockOwner(tx, userId);
    const head = await tx.accountWorkspace.findUnique({
      where: { userId },
      select: { collectionId: true },
    });
    const missing = new AccountStoreError("not_found", "Version unavailable.");
    if (!head || (item && item.collectionId !== head.collectionId))
      throw missing;
    const { collectionId } = head;
    if (!item) {
      const rows = await tx.resumeVersion.findMany({
        where: { userId, collectionId },
        omit: { userId: true, snapshot: true },
        include: {
          details: {
            select: { title: true, titleRevision: true, revision: true },
          },
          _count: { select: { notes: true } },
        },
        orderBy: [{ capturedAt: "desc" }, { versionId: "desc" }],
      });
      return rows.map(({ details, _count, pdfBaseFilename, ...row }) => ({
        ...row,
        ...(pdfBaseFilename !== null && { pdfBaseFilename }),
        title: details?.title ?? null,
        titleRevision: details?.titleRevision ?? 0,
        detailRevision: details?.revision ?? 0,
        noteCount: _count.notes,
      }));
    }
    const where = {
      userId_collectionId_versionId: {
        userId,
        collectionId,
        versionId: item.versionId,
      },
    };
    const value =
      item.part === "pdf"
        ? (await tx.versionPdf.findUnique({ where, select: { pdf: true } }))
            ?.pdf
        : (
            await tx.resumeVersion.findUnique({
              where,
              select: { snapshot: true },
            })
          )?.snapshot;
    if (!value) throw missing;
    return value;
  }, TRANSACTION);
}

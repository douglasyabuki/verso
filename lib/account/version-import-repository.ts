import "server-only";

import { getPrisma } from "@/lib/account/prisma";
import { createVersionDetails } from "@/lib/account/version-details-repository";
import {
  AccountStoreError,
  collectionReview,
  lockOwner,
  requestHash,
  STAGE_CHANGED,
  TRANSACTION,
} from "@/lib/account/workspace-repository";
import { canonicalJson } from "@/lib/career/output";
import {
  archiveProblem,
  versionPartProblem,
} from "@/lib/career/version-backup";
import type {
  AccountCollections,
  AccountStagedParts,
} from "@/types-and-constants/account";
import type { VersionArchiveEntry } from "@/types-and-constants/versions";

/** Hash a staged manifest so the replacement names exactly what was reviewed.
 * @param versions Manifest in package order.
 * @returns {string} Hex SHA-256 of its canonical JSON.
 * @example stageManifestHash(versions)
 */
export function stageManifestHash(versions: VersionArchiveEntry[]): string {
  return requestHash(canonicalJson(versions));
}

/** Read the committed identity with active version metadata, previous version IDs and share IDs under one lock.
 * @param userId Verified account.
 * @returns {Promise<AccountCollections>} Consistent export manifest and replacement review counts.
 * @example await readAccountCollections(userId)
 */
export async function readAccountCollections(
  userId: string,
): Promise<AccountCollections> {
  return getPrisma().$transaction(async (tx) => {
    await lockOwner(tx, userId);
    const head = await tx.accountWorkspace.findUnique({ where: { userId } });
    if (!head)
      throw new AccountStoreError("not_found", "No account workspace yet.");
    const previous = await tx.accountPreviousWorkspace.findUnique({
      where: { userId },
      select: { collectionId: true },
    });
    const active = await tx.resumeVersion.findMany({
      where: { userId, collectionId: head.collectionId },
      omit: { userId: true, snapshot: true },
      include: { details: { select: { revision: true } } },
      orderBy: [{ capturedAt: "desc" }, { versionId: "desc" }],
    });
    const review = await collectionReview(tx, userId, head, previous);
    return {
      workspaceId: head.workspaceId,
      revision: head.revision,
      generation: head.generation,
      collectionId: head.collectionId,
      active: active.map(({ details, pdfBaseFilename, ...row }) => ({
        ...row,
        ...(pdfBaseFilename !== null && { pdfBaseFilename }),
        capturedAt: row.capturedAt.toISOString(),
        detailRevision: details?.revision ?? 0,
      })) satisfies AccountCollections["active"],
      previous: review.previous,
      shares: review.shares,
    };
  }, TRANSACTION);
}

/** Start or resume the account's one staged import.
 * Starting a different stage discards the older one and its uploaded parts.
 * @param userId Verified account.
 * @param collectionId Fresh collection ID chosen for this import.
 * @param versions Manifest of the versions to upload.
 * @returns {Promise<AccountStagedParts>} Version IDs whose snapshot or PDF is already stored. Throws `invalid` for an over-limit manifest, `operation_mismatch` when the ID names another manifest and `conflict` when it is in use.
 * @example await stageAccountImport(userId, collectionId, versions)
 */
export async function stageAccountImport(
  userId: string,
  collectionId: string,
  versions: VersionArchiveEntry[],
): Promise<AccountStagedParts> {
  const problem = archiveProblem(undefined, versions);
  if (problem) throw new AccountStoreError("invalid", problem);
  const manifestHash = stageManifestHash(versions);
  return getPrisma().$transaction(async (tx) => {
    await lockOwner(tx, userId);
    const stage = await tx.versionImport.findUnique({ where: { userId } });
    if (stage?.collectionId === collectionId) {
      if (stage.manifestHash !== manifestHash)
        throw new AccountStoreError(
          "operation_mismatch",
          "This import identity belongs to other versions.",
        );
    } else {
      const head = await tx.accountWorkspace.findUnique({ where: { userId } });
      const previous = await tx.accountPreviousWorkspace.findUnique({
        where: { userId },
      });
      if (
        head?.collectionId === collectionId ||
        previous?.collectionId === collectionId ||
        (await tx.resumeVersion.count({ where: { userId, collectionId } }))
      )
        throw new AccountStoreError("conflict", STAGE_CHANGED);
      if (stage)
        await tx.resumeVersion.deleteMany({
          where: { userId, collectionId: stage.collectionId },
        });
      await tx.versionImport.upsert({
        where: { userId },
        create: { userId, collectionId, manifestHash, manifest: versions },
        update: { collectionId, manifestHash, manifest: versions },
      });
    }
    const rows = await tx.resumeVersion.findMany({
      where: { userId, collectionId },
      select: { versionId: true, pdf: { select: { versionId: true } } },
    });
    return {
      snapshot: rows.map(({ versionId }) => versionId),
      pdf: rows.flatMap(({ pdf }) => (pdf ? [pdf.versionId] : [])),
    };
  }, TRANSACTION);
}

/** Store one checked artifact of a staged version; repeating an upload is safe.
 * The snapshot creates the private row with its title and notes, so it must precede the PDF.
 * @param userId Verified account.
 * @param collectionId Staged collection.
 * @param versionId Version within the manifest.
 * @param part Canonical snapshot text or original PDF.
 * @param bytes Uploaded bytes.
 * @returns Completion. Throws `conflict` after the stage was replaced or adopted, `not_found` for a version outside it and `invalid` for bytes that differ from the manifest.
 * @example await uploadStagedPart(userId, collectionId, versionId, "pdf", bytes)
 */
export async function uploadStagedPart(
  userId: string,
  collectionId: string,
  versionId: string,
  part: "snapshot" | "pdf",
  bytes: Uint8Array<ArrayBuffer>,
): Promise<void> {
  const prisma = getPrisma();
  const read = await prisma.versionImport.findUnique({ where: { userId } });
  if (read?.collectionId !== collectionId)
    throw new AccountStoreError("conflict", STAGE_CHANGED);
  const entry = (read.manifest as VersionArchiveEntry[]).find(
    (item) => item.versionId === versionId,
  );
  if (!entry)
    throw new AccountStoreError("not_found", "This version is not staged.");
  const problem = await versionPartProblem(entry, part, bytes);
  if (problem) throw new AccountStoreError("invalid", problem);
  await prisma.$transaction(async (tx) => {
    await lockOwner(tx, userId);
    const stage = await tx.versionImport.findUnique({ where: { userId } });
    if (
      stage?.collectionId !== collectionId ||
      stage.manifestHash !== read.manifestHash
    )
      throw new AccountStoreError("conflict", STAGE_CHANGED);
    const key = { userId, collectionId, versionId };
    const row = await tx.resumeVersion.findUnique({
      where: { userId_collectionId_versionId: key },
      select: { pdf: { select: { versionId: true } } },
    });
    if (part === "snapshot") {
      if (row) return;
      const { capturedAt, details, ...metadata } = entry;
      await tx.resumeVersion.create({
        data: {
          ...metadata,
          ...key,
          capturedAt: new Date(capturedAt),
          snapshot: JSON.parse(new TextDecoder().decode(bytes)),
        },
      });
      if (details) await createVersionDetails(tx, key, details);
      return;
    }
    if (!row)
      throw new AccountStoreError(
        "conflict",
        "Upload the version snapshot before its PDF.",
      );
    if (!row.pdf) await tx.versionPdf.create({ data: { ...key, pdf: bytes } });
  }, TRANSACTION);
}

/** Discard the account's staged import after the review closed without adopting it.
 * @param userId Verified account.
 * @param collectionId Staged collection to discard; another stage is left alone.
 * @returns Completion, also when nothing is staged.
 * @example await discardAccountImport(userId, collectionId)
 */
export async function discardAccountImport(
  userId: string,
  collectionId: string,
): Promise<void> {
  await getPrisma().$transaction(async (tx) => {
    await lockOwner(tx, userId);
    const stage = await tx.versionImport.findUnique({ where: { userId } });
    if (stage?.collectionId !== collectionId) return;
    await tx.resumeVersion.deleteMany({ where: { userId, collectionId } });
    await tx.versionImport.delete({ where: { userId } });
  }, TRANSACTION);
}

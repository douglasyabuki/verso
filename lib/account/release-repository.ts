import "server-only";

import { createHash } from "node:crypto";

import { getPrisma } from "@/lib/account/prisma";
import {
  AccountStoreError,
  lockOwner,
  requestHash,
  TRANSACTION,
} from "@/lib/account/workspace-repository";
import { canonicalJson } from "@/lib/career/output";
import { legacyProvenance } from "@/lib/career/resume-deletion";
import type { Prisma } from "@/lib/generated/prisma/client";
import {
  type CreateReleaseResponse,
  LEGACY_RELEASES_FROZEN,
  type PublicLinkSummary,
  type ReleaseAction,
  type ReleaseList,
  type ReleaseRequestMetadata,
} from "@/types-and-constants/releases";

type Transaction = Prisma.TransactionClient;

const sha256 = (value: string | Uint8Array) =>
  createHash("sha256").update(value).digest("hex");

const releaseSelect = {
  id: true,
  number: true,
  resumeId: true,
  revision: true,
  generation: true,
  fingerprint: true,
  locale: true,
  templateId: true,
  runtimeId: true,
  settingsSha256: true,
  sourceSha256: true,
  pdfSha256: true,
  bytes: true,
  fileName: true,
  revokedAt: true,
  createdAt: true,
} as const;

/** Read the owner's legacy links, version shares, active review links and usage.
 * @param db Transaction holding the owner lock, or the client for a plain read.
 * @param userId Session-derived owner.
 * @returns {Promise<ReleaseList>} Links with provenance and release metadata, and shares with their workspace slot; never PDF bytes.
 * @example await readReleaseList(tx, userId)
 */
export async function readReleaseList(
  db: Transaction | ReturnType<typeof getPrisma>,
  userId: string,
): Promise<ReleaseList> {
  const heads = { collectionId: true, workspaceId: true, generation: true };
  const active = await db.accountWorkspace.findUnique({
    where: { userId },
    select: heads,
  });
  const previous = await db.accountPreviousWorkspace.findUnique({
    where: { userId },
    select: heads,
  });
  const links = await db.publicLink.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
    include: {
      releases: {
        select: { ...releaseSelect, workspaceId: true, collectionId: true },
        orderBy: { number: "desc" },
      },
    },
  });
  const shares = await db.versionShare.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
    include: { version: { select: { resumeId: true, capturedAt: true } } },
  });
  const reviewLinks = await db.reviewLink.findMany({
    where: { userId, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      token: true,
      resumeId: true,
      resumeName: true,
      revision: true,
      pdfBytes: true,
      reviewBytes: true,
      createdAt: true,
      expiresAt: true,
    },
  });
  const summaries: PublicLinkSummary[] = links.map((link) => ({
    id: link.id,
    token: link.token,
    resumeId: link.resumeId,
    resumeName: link.resumeName,
    latestReleaseId: link.latestReleaseId,
    provenance: legacyProvenance(link, active, previous),
    createdAt: link.createdAt.toISOString(),
    releases: link.releases.map((release) => ({
      id: release.id,
      number: release.number,
      resumeId: release.resumeId,
      revision: release.revision,
      generation: release.generation,
      fingerprint: release.fingerprint,
      locale: release.locale,
      templateId: release.templateId,
      runtimeId: release.runtimeId,
      settingsSha256: release.settingsSha256,
      sourceSha256: release.sourceSha256,
      pdfSha256: release.pdfSha256,
      bytes: release.bytes,
      fileName: release.fileName,
      revokedAt: release.revokedAt?.toISOString() ?? null,
      createdAt: release.createdAt.toISOString(),
    })),
  }));
  return {
    links: summaries,
    shares: shares.map((share) => ({
      id: share.id,
      token: share.token,
      collectionId: share.collectionId,
      versionId: share.versionId,
      viewCount: share.viewCount,
      resumeId: share.version.resumeId,
      capturedAt: share.version.capturedAt.toISOString(),
      slot: share.collectionId === active?.collectionId ? "active" : "previous",
      createdAt: share.createdAt.toISOString(),
    })),
    reviewLinks: reviewLinks.map((link) => ({
      ...link,
      createdAt: link.createdAt.toISOString(),
      expiresAt: link.expiresAt.toISOString(),
    })),
    usage: {
      links: summaries.length,
      bytes: summaries.reduce(
        (total, link) =>
          total +
          link.releases.reduce((sum, release) => sum + release.bytes, 0),
        0,
      ),
      shares: shares.length,
    },
  };
}

/** List the owner's legacy links, version shares, release metadata (never bytes), and quota usage.
 * @param userId Session-derived owner.
 * @returns {Promise<ReleaseList>} One read of links with their releases.
 * @example accountJson(await listReleases(userId))
 */
export async function listReleases(userId: string): Promise<ReleaseList> {
  return getPrisma().$transaction(async (tx) => {
    await lockOwner(tx, userId);
    return readReleaseList(tx, userId);
  }, TRANSACTION);
}

/** Replay a legacy release that committed before the cutover; refuse every new one.
 * Under the owner lock, a matching receipt (a stored release or a consumed Save
 * authorization) returns its recorded outcome, so a client that lost the answer
 * learns what happened. Anything else, including a stale tab's upload, is refused
 * without writes.
 * @param userId Session-derived owner.
 * @param metadata Validated release metadata.
 * @param pdf Uploaded PDF bytes, hashed to match the recorded request.
 * @returns {Promise<CreateReleaseResponse>} The replayed release. Throws `operation_mismatch` for a reused ID with other content and `conflict` for a new release.
 * @example await createRelease(userId, metadata, bytes)
 */
export async function createRelease(
  userId: string,
  metadata: ReleaseRequestMetadata,
  pdf: Uint8Array,
): Promise<CreateReleaseResponse> {
  const pdfSha256 = sha256(pdf);
  const hash = requestHash(canonicalJson({ ...metadata, pdfSha256 }));
  return getPrisma().$transaction(async (tx) => {
    await lockOwner(tx, userId);
    // Both paths shared an upload ID namespace. A consumed Save keeps its outcome
    // after release history is deleted, so consult it before stored releases.
    const [recorded] = await tx.$queryRaw<
      {
        linkId: string;
        releaseId: string;
        requestHash: string;
        unchanged: boolean;
      }[]
    >`
      SELECT "automaticLinkId" AS "linkId", "automaticReleaseId" AS "releaseId",
             "automaticRequestHash" AS "requestHash", "automaticOutcome" = 'unchanged' AS unchanged
      FROM account_operation
      WHERE "userId" = ${userId} AND "automaticUploadId" = ${metadata.operationId}
      UNION ALL
      SELECT "linkId", id, "requestHash", false FROM public_release
      WHERE "userId" = ${userId} AND "operationId" = ${metadata.operationId}
      LIMIT 1`;
    if (!recorded)
      throw new AccountStoreError("conflict", LEGACY_RELEASES_FROZEN);
    if (recorded.requestHash !== hash)
      throw new AccountStoreError(
        "operation_mismatch",
        "This release ID was already used for a different release.",
      );
    return {
      list: await readReleaseList(tx, userId),
      linkId: recorded.linkId,
      releaseId: recorded.releaseId,
      replayed: true,
      unchanged: recorded.unchanged,
    };
  }, TRANSACTION);
}

async function ownedLink(tx: Transaction, userId: string, linkId: string) {
  const link = await tx.publicLink.findFirst({ where: { id: linkId, userId } });
  if (!link)
    throw new AccountStoreError("not_found", "This public link was not found.");
  return link;
}

async function ownedRelease(
  tx: Transaction,
  userId: string,
  releaseId: string,
) {
  const release = await tx.publicRelease.findFirst({
    where: { id: releaseId, userId },
    select: { id: true, linkId: true, revokedAt: true },
  });
  if (!release)
    throw new AccountStoreError("not_found", "This release was not found.");
  return release;
}

const notLatest = (
  link: { latestReleaseId: string | null },
  releaseId: string,
  verb: string,
) => {
  if (link.latestReleaseId === releaseId)
    throw new AccountStoreError(
      "conflict",
      `This release is the link's latest PDF. Revoke the whole link to ${verb} it.`,
    );
};

/** Refuse link changes: legacy latest pointers and automatic publishing are frozen.
 * @param userId Session-derived owner.
 * @param linkId Link identity.
 * @returns {Promise<ReleaseList>} Never; throws `not_found` for a foreign link and `conflict` otherwise.
 * @example await updateLink(userId, link.id)
 */
export async function updateLink(
  userId: string,
  linkId: string,
): Promise<ReleaseList> {
  return getPrisma().$transaction(async (tx) => {
    await lockOwner(tx, userId);
    await ownedLink(tx, userId, linkId);
    throw new AccountStoreError("conflict", LEGACY_RELEASES_FROZEN);
  }, TRANSACTION);
}

/** Revoke a link: delete it and every release so all of its URLs stop working and storage is freed.
 * @param userId Session-derived owner.
 * @param linkId Link identity.
 * @returns {Promise<ReleaseList>} Updated list.
 * @example await revokeLink(userId, link.id)
 */
export async function revokeLink(
  userId: string,
  linkId: string,
): Promise<ReleaseList> {
  return getPrisma().$transaction(async (tx) => {
    await lockOwner(tx, userId);
    const link = await ownedLink(tx, userId, linkId);
    await tx.publicLink.delete({ where: { id: link.id } });
    return readReleaseList(tx, userId);
  }, TRANSACTION);
}

/** Revoke one pinned release. The current latest cannot be revoked, and a revoked legacy release stays revoked.
 * @param userId Session-derived owner.
 * @param releaseId Release identity.
 * @param action Validated action.
 * @returns {Promise<ReleaseList>} Updated list.
 * @example await updateRelease(userId, release.id, { action: "revoke" })
 */
export async function updateRelease(
  userId: string,
  releaseId: string,
  action: ReleaseAction,
): Promise<ReleaseList> {
  return getPrisma().$transaction(async (tx) => {
    await lockOwner(tx, userId);
    const release = await ownedRelease(tx, userId, releaseId);
    if (action.action === "restore")
      throw new AccountStoreError("conflict", LEGACY_RELEASES_FROZEN);
    notLatest(
      await ownedLink(tx, userId, release.linkId),
      release.id,
      "revoke",
    );
    if (!release.revokedAt)
      await tx.publicRelease.update({
        where: { id: release.id },
        data: { revokedAt: new Date() },
      });
    return readReleaseList(tx, userId);
  }, TRANSACTION);
}

/** Permanently delete one release and its bytes. The current latest cannot be deleted.
 * @param userId Session-derived owner.
 * @param releaseId Release identity.
 * @returns {Promise<ReleaseList>} Updated list.
 * @example await deleteRelease(userId, release.id)
 */
export async function deleteRelease(
  userId: string,
  releaseId: string,
): Promise<ReleaseList> {
  return getPrisma().$transaction(async (tx) => {
    await lockOwner(tx, userId);
    const release = await ownedRelease(tx, userId, releaseId);
    notLatest(
      await ownedLink(tx, userId, release.linkId),
      release.id,
      "delete",
    );
    await tx.publicRelease.delete({ where: { id: release.id } });
    return readReleaseList(tx, userId);
  }, TRANSACTION);
}

/** Publicly served release artifact. */
export type PublicPdf = {
  pdf: Uint8Array;
  fileName: string;
  pdfSha256: string;
};

/** Read one public PDF anonymously in a single query.
 * @param token Link token from the URL.
 * @param number Pinned release number, or undefined for the link's latest.
 * @returns PDF and public metadata, or null when unknown, revoked, deleted, or without a latest release.
 * @example await readPublicPdf(token, 3)
 */
export async function readPublicPdf(
  token: string,
  number?: number,
): Promise<PublicPdf | null> {
  type Row = { pdf: Uint8Array; fileName: string; pdfSha256: string };
  const prisma = getPrisma();
  const rows =
    number === undefined
      ? await prisma.$queryRaw<Row[]>`
          SELECT r."pdf", r."fileName", r."pdfSha256"
          FROM "public_link" l
          JOIN "public_release" r ON r."id" = l."latestReleaseId"
          WHERE l."token" = ${token} AND r."revokedAt" IS NULL
          LIMIT 1`
      : await prisma.$queryRaw<Row[]>`
          SELECT r."pdf", r."fileName", r."pdfSha256"
          FROM "public_link" l
          JOIN "public_release" r ON r."linkId" = l."id"
          WHERE l."token" = ${token} AND r."number" = ${number}
            AND r."revokedAt" IS NULL
          LIMIT 1`;
  const row = rows[0];
  return row
    ? {
        pdf: new Uint8Array(row.pdf),
        fileName: row.fileName,
        pdfSha256: row.pdfSha256,
      }
    : null;
}

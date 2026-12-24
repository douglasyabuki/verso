import "server-only";

import { getPrisma } from "@/lib/account/prisma";
import {
  AccountStoreError,
  lockOwner,
  requestHash,
  TRANSACTION,
} from "@/lib/account/workspace-repository";
import { validateDocument } from "@/lib/career/model";
import { canonicalJson } from "@/lib/career/output";
import {
  applyVersionDetailChange,
  checkVersionDetailsBudget,
  VERSION_SCOPE_CHANGED,
  VERSION_UNAVAILABLE,
  VersionDetailError,
  versionDetailsBytes,
} from "@/lib/career/version-details";
import { currentVersionScope } from "@/lib/career/versions";
import type { Prisma } from "@/lib/generated/prisma/client";
import type {
  VersionDetailRequest,
  VersionDetails,
  VersionMetadata,
} from "@/types-and-constants/versions";

type Transaction = Prisma.TransactionClient;

type VersionKey = { userId: string; collectionId: string; versionId: string };

/** Days a title or note change can be retried with the same operation ID. */
const RECEIPT_DAYS = 30;

const stored = {
  details: { select: { revision: true, title: true, titleRevision: true } },
  notes: {
    omit: { userId: true, collectionId: true, versionId: true },
    orderBy: [{ createdAt: "desc" }, { noteId: "desc" }],
  },
} satisfies Prisma.ResumeVersionSelect;

/** Convert stored rows to portable details, omitting empty optional fields.
 * @param row Version with its details and notes.
 * @returns {VersionDetails} Details with notes newest first.
 * @example toDetails(row)
 */
function toDetails({
  details,
  notes,
}: Prisma.ResumeVersionGetPayload<{ select: typeof stored }>): VersionDetails {
  return {
    ...(details ?? { revision: 0, title: null, titleRevision: 0 }),
    notes: notes.map(({ organization, role, usedOn, ...note }) => ({
      noteId: note.noteId,
      body: note.body,
      ...(organization === null ? {} : { organization }),
      ...(role === null ? {} : { role }),
      ...(usedOn === null ? {} : { usedOn }),
      createdAt: note.createdAt.toISOString(),
      updatedAt: note.updatedAt.toISOString(),
      revision: note.revision,
    })),
  };
}

/** Store the details of a version created in the same transaction.
 * @param tx Transaction holding the owner lock.
 * @param key New version.
 * @param details Captured or imported details.
 * @returns Completion.
 * @example await createVersionDetails(tx, key, capturedVersionDetails(title))
 */
export async function createVersionDetails(
  tx: Transaction,
  key: VersionKey,
  details: VersionDetails,
): Promise<void> {
  const { notes, ...title } = details;
  await tx.versionDetail.create({
    data: { ...key, ...title, bytes: versionDetailsBytes(details) },
  });
  if (notes.length)
    await tx.versionNote.createMany({
      data: notes.map((note) => ({ ...key, ...note })),
    });
}

/** Read one version of the active collection.
 * @param tx Transaction holding the owner lock.
 * @param key Owned version.
 * @param resumeId Resume it must belong to, when reviewed.
 * @returns {Promise<VersionDetails>} Its details. Throws `not_found` when the version is missing.
 * @example await findDetails(tx, key)
 */
async function findDetails(
  tx: Transaction,
  key: VersionKey,
  resumeId?: string,
): Promise<VersionDetails> {
  const row = await tx.resumeVersion.findUnique({
    where: { userId_collectionId_versionId: key, resumeId },
    select: stored,
  });
  if (!row) throw new AccountStoreError("not_found", VERSION_UNAVAILABLE);
  return toDetails(row);
}

/** Read one active version's private title and notes.
 * @param userId Verified account.
 * @param version Collection-bound selection.
 * @returns {Promise<VersionDetails>} Details with notes newest first. Inactive and foreign keys are `not_found`.
 * @example await readAccountVersionDetails(userId, version)
 */
export async function readAccountVersionDetails(
  userId: string,
  {
    collectionId,
    versionId,
  }: Pick<VersionMetadata, "collectionId" | "versionId">,
): Promise<VersionDetails> {
  return getPrisma().$transaction(async (tx) => {
    await lockOwner(tx, userId);
    const head = await tx.accountWorkspace.findUnique({
      where: { userId },
      select: { collectionId: true },
    });
    if (head?.collectionId !== collectionId)
      throw new AccountStoreError("not_found", VERSION_UNAVAILABLE);
    return findDetails(tx, { userId, collectionId, versionId });
  }, TRANSACTION);
}

/** Commit one title or note change with its receipt under the owner lock.
 * It writes only the private details: the capture, its PDF and any share stay as they are.
 * @param userId Verified account.
 * @param request Immutable request; repeating it returns the current details without another change.
 * @returns {Promise<VersionDetails>} Stored details. Throws `conflict` for a competing edit or a replaced workspace, `not_found` for a missing version, `quota_exceeded` and `operation_mismatch`.
 * @example await changeAccountVersionDetails(userId, request)
 */
export async function changeAccountVersionDetails(
  userId: string,
  request: VersionDetailRequest,
): Promise<VersionDetails> {
  const { operationId, collectionId, versionId, resumeId, change } = request;
  const hash = requestHash(canonicalJson(request));
  const key = { userId, collectionId, versionId };
  return getPrisma().$transaction(async (tx) => {
    await lockOwner(tx, userId);
    const receipt = await tx.versionReceipt.findUnique({
      where: { userId_operationId: { userId, operationId } },
    });
    if (receipt && receipt.requestHash !== hash)
      throw new AccountStoreError(
        "operation_mismatch",
        "This operation already identifies another version request.",
      );
    if (receipt) return findDetails(tx, key, resumeId);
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
    const details = await findDetails(tx, key, resumeId);
    const now = new Date();
    let next: VersionDetails;
    try {
      next = applyVersionDetailChange(details, change, now.toISOString());
      const others = await tx.versionDetail.aggregate({
        where: { userId, collectionId, versionId: { not: versionId } },
        _sum: { bytes: true },
      });
      checkVersionDetailsBudget(others._sum.bytes ?? 0, details, next);
    } catch (error) {
      if (error instanceof VersionDetailError)
        throw new AccountStoreError(error.code, error.message);
      throw error;
    }
    if (next !== details) {
      const { revision, title, titleRevision } = next;
      const data = {
        revision,
        title,
        titleRevision,
        bytes: versionDetailsBytes(next),
      };
      await tx.versionDetail.upsert({
        where: { userId_collectionId_versionId: key },
        create: { ...key, ...data },
        update: data,
      });
      if (change.kind !== "rename") {
        const { noteId } = change;
        const note = next.notes.find((item) => item.noteId === noteId);
        const where = { ...key, noteId };
        // An omitted optional field clears its column.
        const values = note && {
          body: note.body,
          organization: note.organization ?? null,
          role: note.role ?? null,
          usedOn: note.usedOn ?? null,
          updatedAt: note.updatedAt,
          revision: note.revision,
        };
        if (!values) await tx.versionNote.deleteMany({ where });
        else if (change.kind === "note-add")
          await tx.versionNote.create({
            data: { ...where, ...values, createdAt: note.createdAt },
          });
        else await tx.versionNote.updateMany({ where, data: values });
      }
    }
    await tx.versionReceipt.deleteMany({
      where: { userId, expiresAt: { lt: now } },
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
    return next;
  }, TRANSACTION);
}

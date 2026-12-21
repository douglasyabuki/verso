import { z } from "zod";

import { applyCommitted, type CommittedHead } from "@/lib/career/commit";
import { readScope } from "@/lib/career/model";
import {
  CAREER_HISTORY_BYTES,
  recordDigest,
  recordOperationText,
} from "@/lib/career/record-deletion";
import { currentVersionScope, versionLimit } from "@/lib/career/versions";
import type { CareerDocument } from "@/types-and-constants/career";
import type { LegacyProvenance } from "@/types-and-constants/releases";
import type { VersionMetadata } from "@/types-and-constants/versions";

const transactionSchema = z.strictObject({
  operationId: z.uuid(),
  workspaceId: z.string().min(1).max(200),
  collectionId: z.uuid(),
  generation: z.number().int().nonnegative(),
  revision: z.number().int().nonnegative(),
  scope: z.string().regex(/^(resume|starter-create)\/[A-Za-z0-9_-]{1,120}$/),
});

export const resumeDeleteSchema = transactionSchema.extend({
  kind: z.literal("resume-delete"),
  review: z.string().regex(/^[a-f0-9]{64}$/),
});

export const resumeRestoreSchema = transactionSchema.extend({
  kind: z.literal("resume-restore"),
  deletionId: z.uuid(),
});

export const resumeOperationSchema = z.union([
  resumeDeleteSchema,
  resumeRestoreSchema,
]);

export type ResumeDeleteRequest = z.infer<typeof resumeDeleteSchema>;
export type ResumeRestoreRequest = z.infer<typeof resumeRestoreSchema>;
export type ResumeOperationRequest = z.infer<typeof resumeOperationSchema>;

/** Exact records one confirmed resume deletion affects. Lists are sorted IDs. */
export type ResumeImpact = {
  name: string;
  versions: string[];
  /** Version shares whose URL stops working. */
  shares: string[];
  /** Public links whose latest URL stops working. */
  latest: string[];
  /** Releases whose pinned URL stops working. */
  pinned: string[];
  /** Public links for this resume ID that stay live. */
  kept: string[];
  /** Size of the resume and its private versions. */
  bytes: number;
  /** Whether the complete bundle fits the history budget. */
  undo: boolean;
};

export type ResumeReview = {
  impact: ResumeImpact;
  request: Omit<ResumeDeleteRequest, "operationId">;
};

export type ResumeOperationResult = {
  status: "committed" | "cancelled";
  head: CommittedHead;
  /** The deleted private versions are retained for Undo. */
  retained: boolean;
};

/** Public link provenance needed to decide whether a deletion may revoke it. */
export type LegacyLink = {
  id: string;
  resumeId: string;
  latestReleaseId: string | null;
  releases: {
    id: string;
    resumeId: string;
    workspaceId: string;
    generation: number;
    collectionId: string | null;
    revokedAt: Date | null;
  }[];
};

type StoredVersion = Pick<
  VersionMetadata,
  "versionId" | "resumeId" | "snapshotBytes" | "pdfBytes"
> & { share?: { id: string } | null };

/** A retained workspace that vouches for releases published while it was committed. */
export type ProvenanceHead = Pick<
  CommittedHead,
  "workspaceId" | "generation"
> & { collectionId: string };

type LegacyRelease = LegacyLink["releases"][number];

export const RESUME_REVIEW_REQUIRED =
  "This resume has private versions or public URLs. Review its deletion before continuing.";
export const RESUME_REVIEW_STALE =
  "The resume, its versions or its public URLs changed. Review the deletion again.";
export const RESUME_RESTORE_STALE =
  "The saved workspace changed, so this resume can no longer be restored.";
export const RESUME_BUNDLE_EXPIRED =
  "The deleted private versions are no longer available, so this resume cannot be restored.";

/** Read the resume ID from a deletion scope.
 * @param scope Validated `resume/<id>` or `starter-create/<id>` scope.
 * @returns {string} Resume ID.
 * @example scopeResumeId("resume/application") // "application"
 */
export function scopeResumeId(scope: string): string {
  return scope.slice(scope.indexOf("/") + 1);
}

/** Find resumes an edit removes, so an unreviewed Save cannot orphan their versions.
 * @param before Saved document.
 * @param after Proposed document.
 * @returns {string[]} IDs present before and absent after.
 * @example removedResumes(head.document, next.document)
 */
export function removedResumes(
  before: CareerDocument,
  after: CareerDocument,
): string[] {
  const kept = new Set(after.resumes.map(({ id }) => id));
  return before.resumes.map(({ id }) => id).filter((id) => !kept.has(id));
}

/** Name the collection that verifiably owns one legacy release.
 * @param release Release with its recorded provenance.
 * @param heads Retained workspaces whose generation can attribute an unrecorded release.
 * @returns {string | null} Recorded collection, or that of the retained workspace committed at publication; null when unverified.
 * @example releaseCollection(release, [active])
 */
export function releaseCollection(
  release: LegacyRelease,
  heads: ProvenanceHead[],
): string | null {
  return (
    release.collectionId ??
    heads.find(
      (head) =>
        head.workspaceId === release.workspaceId &&
        head.generation === release.generation,
    )?.collectionId ??
    null
  );
}

/** Classify a legacy link by the collections of every PDF it still serves.
 * @param link Link with every release.
 * @param active Active workspace.
 * @param previous Previous workspace, if kept.
 * @returns {LegacyProvenance} Status shown in Settings › Public PDFs.
 * @example legacyProvenance(link, active, null) // "current"
 */
export function legacyProvenance(
  link: LegacyLink,
  active: ProvenanceHead | null,
  previous: ProvenanceHead | null,
): LegacyProvenance {
  const live = link.releases.filter(({ revokedAt }) => !revokedAt);
  if (!live.length) return "none";
  const heads = [active, previous].filter((head) => head !== null);
  const owners = new Set(
    live.map((release) => releaseCollection(release, heads)),
  );
  if (owners.has(null)) return "unverified";
  if (owners.size > 1) return "mixed";
  const [owner] = owners;
  if (owner === active?.collectionId) return "current";
  return owner === previous?.collectionId ? "previous" : "gone";
}

/** Split a resume's public links into URLs to revoke and links that stay live.
 * A whole link is eligible only when every PDF it serves is verified to belong
 * to this collection and resume.
 * @param head Active workspace.
 * @param resumeId Resume being deleted.
 * @param links Owner's links with every release.
 * @returns {Pick<ResumeImpact, "latest" | "pinned" | "kept">} Sorted link and release IDs. Links serving no PDF are omitted.
 * @example legacyLinkImpact(head, "application", links)
 */
export function legacyLinkImpact(
  head: CommittedHead,
  resumeId: string,
  links: LegacyLink[],
): Pick<ResumeImpact, "latest" | "pinned" | "kept"> {
  const latest: string[] = [];
  const pinned: string[] = [];
  const kept: string[] = [];
  const active = head.collectionId
    ? [{ ...head, collectionId: head.collectionId }]
    : [];
  for (const link of links) {
    const live = link.releases.filter(({ revokedAt }) => !revokedAt);
    if (link.resumeId !== resumeId || !live.length) continue;
    const verified = live.every(
      (release) =>
        release.resumeId === resumeId &&
        releaseCollection(release, active) === head.collectionId,
    );
    if (!verified) {
      kept.push(link.id);
      continue;
    }
    if (live.some(({ id }) => id === link.latestReleaseId))
      latest.push(link.id);
    pinned.push(...live.map(({ id }) => id));
  }
  return { latest: latest.sort(), pinned: pinned.sort(), kept: kept.sort() };
}

/** Describe the exact records a resume deletion would remove, and bind them to a digest.
 * @param head Current committed workspace.
 * @param scope `resume/<id>`, or `starter-create/<id>` when undoing a starter creation.
 * @param versions Private versions in the active collection.
 * @param links Owner's public links.
 * @returns Review with the removed value, or null when the resume is missing.
 * @example await reviewResumeDeletion(head, "resume/application", versions, [])
 */
export async function reviewResumeDeletion(
  head: CommittedHead,
  scope: string,
  versions: StoredVersion[],
  links: LegacyLink[],
): Promise<(ResumeReview & { value: unknown }) | null> {
  const resumeId = scopeResumeId(scope);
  const resume = head.document.resumes.find(({ id }) => id === resumeId);
  if (!resume) return null;
  const value = readScope(head.document, scope);
  const owned = versions.filter((version) => version.resumeId === resumeId);
  const bytes = owned.reduce(
    (sum, version) => sum + version.snapshotBytes + version.pdfBytes,
    new TextEncoder().encode(recordOperationText(value)).byteLength,
  );
  const impact: ResumeImpact = {
    name: resume.name,
    versions: owned.map(({ versionId }) => versionId).sort(),
    shares: owned.flatMap(({ share }) => (share ? [share.id] : [])).sort(),
    ...legacyLinkImpact(head, resumeId, links),
    bytes,
    undo: bytes <= CAREER_HISTORY_BYTES,
  };
  return {
    value,
    impact,
    request: {
      kind: "resume-delete",
      workspaceId: head.workspaceId,
      collectionId: head.collectionId!,
      generation: head.generation,
      revision: head.revision,
      scope,
      review: await recordDigest([value, impact]),
    },
  };
}

/** Recheck a confirmed deletion against authoritative records. Unrelated Saves never conflict.
 * @param head Head read under the write boundary.
 * @param request Confirmed request.
 * @param starts Start revision of each active resume.
 * @param versions Private versions in the active collection.
 * @param links Owner's public links.
 * @returns Next head, impact and removed value, or null when fresh confirmation is required.
 * @example await decideResumeDeletion(head, request, starts, versions, links)
 */
export async function decideResumeDeletion<H extends CommittedHead>(
  head: H,
  request: ResumeDeleteRequest,
  starts: Record<string, number>,
  versions: StoredVersion[],
  links: LegacyLink[],
): Promise<{ head: H; impact: ResumeImpact; value: unknown } | null> {
  const { scope, review } = request;
  if (
    !currentVersionScope(
      head,
      { ...request, resumeId: scopeResumeId(scope) },
      starts,
    )
  )
    return null;
  const current = await reviewResumeDeletion(head, scope, versions, links);
  if (current?.request.review !== review) return null;
  const { impact, value } = current;
  return { head: applyCommitted(head, scope, null), impact, value };
}

/** Restore a deleted resume only into its original workspace and version limits.
 * @param head Head read under the write boundary.
 * @param request Restore request.
 * @param value Retained resume, or starter creation.
 * @param versions Private versions being restored.
 * @param existing Private versions in the active collection.
 * @returns {H | string} Next head, or the reason the bundle stays deleted.
 * @example decideResumeRestore(head, request, bundle.value, parked, active)
 */
export function decideResumeRestore<H extends CommittedHead>(
  head: H,
  request: ResumeRestoreRequest,
  value: unknown,
  versions: StoredVersion[],
  existing: StoredVersion[],
): H | string {
  if (
    head.workspaceId !== request.workspaceId ||
    head.collectionId !== request.collectionId ||
    head.generation !== request.generation ||
    head.revision < request.revision ||
    readScope(head.document, request.scope) !== null
  )
    return RESUME_RESTORE_STALE;
  const stored = [...existing];
  for (const version of versions) {
    const limit = versionLimit(stored, version);
    if (limit) return limit;
    stored.push(version);
  }
  try {
    return applyCommitted(head, request.scope, value);
  } catch {
    return RESUME_RESTORE_STALE;
  }
}

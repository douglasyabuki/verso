import { z } from "zod";

import { validateDocument } from "@/lib/career/model";
import { canonicalJson, sha256Hex } from "@/lib/career/output";
import { pdfBaseSchema } from "@/lib/career/pdf-filename";
import {
  versionDetailsBytes,
  versionDetailsSchema,
} from "@/lib/career/version-details";
import {
  hasPdfMarkers,
  versionLimit,
  type VersionUsage,
} from "@/lib/career/versions";
import {
  CAREER_TEMPLATE,
  type CareerDocument,
  mib,
} from "@/types-and-constants/career";
import {
  type CollectionReview,
  VERSION_BACKUP_BYTES,
  VERSION_LIMITS,
  type VersionArchiveEntry,
} from "@/types-and-constants/versions";

export const BACKUP_FORMAT = "verso.backup";

export const BACKUP_FILENAME = "verso-backup-with-versions.json";

/** One packaged version whose payloads match its metadata. */
export type ArchivedVersion = {
  metadata: VersionArchiveEntry;
  snapshot: string;
  pdf: Uint8Array;
};

const digest = z.string().regex(/^[a-f0-9]{64}$/);

const archiveShape = {
  versionId: z.uuid(),
  resumeId: z.string().min(1).max(200),
  workspaceId: z.string().min(1).max(200),
  generation: z.number().int().nonnegative(),
  revision: z.number().int().nonnegative(),
  capturedAt: z.iso.datetime(),
  rendererId: z.string().min(1).max(500),
  fingerprint: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  snapshotSha256: digest,
  pdfSha256: digest,
  snapshotBytes: z.number().int().positive().max(VERSION_LIMITS.snapshotBytes),
  pdfBytes: z.number().int().positive().max(VERSION_LIMITS.pdfBytes),
  details: versionDetailsSchema.optional(),
  /** Can differ from the resume's current filename; absent in older backups. */
  pdfBaseFilename: pdfBaseSchema.optional(),
};

/** Strict metadata of one packaged or staged version, with its private details. */
export const versionArchiveSchema: z.ZodType<VersionArchiveEntry> =
  z.strictObject(archiveShape);

const backupSchema = z.strictObject({
  format: z.literal(BACKUP_FORMAT),
  schemaVersion: z.literal(1),
  template: z.literal(CAREER_TEMPLATE),
  exportedAt: z.iso.datetime(),
  workspaceId: z.string().min(1).max(120),
  document: z.unknown(),
  versions: z
    .array(
      z.strictObject({
        ...archiveShape,
        snapshot: z.unknown(),
        pdf: z.string(),
      }),
    )
    .max(VERSION_LIMITS.perCollection),
});

/** Encode bytes as standard base64 without building one large argument list.
 * @param bytes Original bytes.
 * @returns {string} Padded base64 text.
 * @example toBase64(new Uint8Array([1, 2])) // "AQI="
 */
export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
}

/** Decode strict, padded base64.
 * @param text Base64 text from a package.
 * @returns {Uint8Array | undefined} Decoded bytes, or undefined for malformed text.
 * @example fromBase64("AQI=") // Uint8Array [1, 2]
 */
export function fromBase64(text: string): Uint8Array | undefined {
  if (text.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) return;
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++)
    bytes[index] = binary.charCodeAt(index);
  return bytes;
}

/** Check one stored or uploaded artifact against its immutable metadata.
 * @param entry Packaged or staged metadata.
 * @param part Which artifact the bytes hold.
 * @param bytes Canonical UTF-8 snapshot text or original PDF bytes.
 * @returns {Promise<string | undefined>} A rejection reason, or undefined when the bytes match exactly.
 * @example await versionPartProblem(entry, "pdf", bytes)
 */
export async function versionPartProblem(
  entry: VersionArchiveEntry,
  part: "snapshot" | "pdf",
  bytes: Uint8Array,
): Promise<string | undefined> {
  const expected = part === "pdf" ? entry.pdfBytes : entry.snapshotBytes;
  if (bytes.byteLength !== expected)
    return `A version ${part === "pdf" ? "PDF" : "snapshot"} has the wrong size.`;
  if (part === "pdf" && !hasPdfMarkers(bytes))
    return "A version PDF is not a PDF.";
  if (
    (await sha256Hex(bytes)) !==
    (part === "pdf" ? entry.pdfSha256 : entry.snapshotSha256)
  )
    return `A version ${part === "pdf" ? "PDF" : "snapshot"} does not match its digest.`;
  if (part === "snapshot") {
    let value: unknown;
    const text = new TextDecoder().decode(bytes);
    try {
      value = JSON.parse(text);
    } catch {
      return "A version snapshot is not JSON.";
    }
    if (
      canonicalJson(value) !== text ||
      (value as { resumeId?: unknown } | null)?.resumeId !== entry.resumeId
    )
      return "A version snapshot does not belong to its resume.";
  }
}

/** Check identities, resume associations and collection limits of packaged versions.
 * @param document Validated incoming workspace, or undefined to skip resume associations while staging.
 * @param entries Version metadata in package order.
 * @returns {string | undefined} A rejection reason, or undefined when the set can be adopted as one collection.
 * @example archiveProblem(document, entries)
 */
export function archiveProblem(
  document: CareerDocument | undefined,
  entries: VersionArchiveEntry[],
): string | undefined {
  const resumes = document && new Set(document.resumes.map(({ id }) => id));
  const ids = new Set<string>();
  const accepted: VersionUsage[] = [];
  for (const entry of entries) {
    if (ids.has(entry.versionId)) return "A version appears twice.";
    ids.add(entry.versionId);
    if (resumes && !resumes.has(entry.resumeId))
      return "A version belongs to a resume that is not in the workspace.";
    const usage = {
      ...entry,
      detailsBytes: versionDetailsBytes(entry.details),
    };
    const limit = versionLimit(accepted, usage);
    if (limit) return limit;
    accepted.push(usage);
  }
}

/** Serialize a consistent workspace and collection as bounded string parts.
 * Snapshots stay canonical JSON values and PDFs are base64, so nothing is escaped twice.
 * @param workspaceId Exported workspace identity.
 * @param document Committed document.
 * @param versions Active versions with their original payloads.
 * @param exportedAt Export time.
 * @returns {Promise<{ parts: string[]; bytes: number }>} Parts to join into one file and its UTF-8 size. Throws when a payload no longer matches its metadata or the file exceeds 72 MiB.
 * @example const { parts } = await backupParts(head.workspaceId, head.document, versions)
 */
export async function backupParts(
  workspaceId: string,
  document: CareerDocument,
  versions: ArchivedVersion[],
  exportedAt = new Date().toISOString(),
): Promise<{ parts: string[]; bytes: number }> {
  const problem = archiveProblem(
    document,
    versions.map(({ metadata }) => metadata),
  );
  if (problem) throw new Error(problem);
  const encoder = new TextEncoder();
  const header = JSON.stringify({
    format: BACKUP_FORMAT,
    schemaVersion: 1,
    template: CAREER_TEMPLATE,
    exportedAt,
    workspaceId,
    document,
  });
  const parts = [`${header.slice(0, -1)},"versions":[`];
  let bytes = encoder.encode(parts[0]).byteLength + 2;
  for (const [index, { metadata, snapshot, pdf }] of versions.entries()) {
    const text = encoder.encode(snapshot);
    const failure =
      (await versionPartProblem(metadata, "snapshot", text)) ??
      (await versionPartProblem(metadata, "pdf", pdf));
    if (failure) throw new Error(`${failure} Nothing was downloaded.`);
    const head = `${index ? "," : ""}${JSON.stringify(metadata).slice(0, -1)},"snapshot":`;
    const tail = `,"pdf":"${toBase64(pdf)}"}`;
    parts.push(head, snapshot, tail);
    bytes += encoder.encode(head).byteLength + text.byteLength + tail.length;
  }
  parts.push("]}");
  if (bytes > VERSION_BACKUP_BYTES)
    throw new Error(
      `The backup with versions exceeds ${mib(VERSION_BACKUP_BYTES)}. Nothing was downloaded.`,
    );
  return { parts, bytes };
}

/** Validate a parsed Backup with versions before any review or storage write.
 * @param value Parsed JSON.
 * @param bytes UTF-8 size of the source file.
 * @returns Validated envelope with decoded versions. Throws on any format, size, association or digest problem.
 * @example await parseBackup(JSON.parse(text), file.size)
 */
export async function parseBackup(value: unknown, bytes: number) {
  if (bytes > VERSION_BACKUP_BYTES)
    throw new Error(
      `A backup with versions is limited to ${mib(VERSION_BACKUP_BYTES)}. Nothing was imported.`,
    );
  const { versions, document, ...envelope } = backupSchema.parse(value);
  const validated = validateDocument(document);
  const decoded: ArchivedVersion[] = [];
  const encoder = new TextEncoder();
  for (const { snapshot, pdf, ...metadata } of versions) {
    const text = canonicalJson(snapshot);
    const pdfBytes = fromBase64(pdf);
    const failure = pdfBytes
      ? ((await versionPartProblem(
          metadata,
          "snapshot",
          encoder.encode(text),
        )) ?? (await versionPartProblem(metadata, "pdf", pdfBytes)))
      : "A version PDF is not valid base64.";
    if (failure) throw new Error(`${failure} Nothing was imported.`);
    decoded.push({ metadata, snapshot: text, pdf: pdfBytes! });
  }
  const problem = archiveProblem(
    validated,
    decoded.map(({ metadata }) => metadata),
  );
  if (problem) throw new Error(`${problem} Nothing was imported.`);
  return { ...envelope, document: validated, versions: decoded };
}

/** Sort version IDs into the form a review records.
 * @param rows Versions of one collection.
 * @returns {string[]} Sorted version IDs.
 * @example reviewIds(versions)
 */
export function reviewIds(rows: { versionId: string }[]): string[] {
  return rows.map(({ versionId }) => versionId).sort();
}

/** Compare the collections a review showed with the current ones.
 * A review without share lists counted no shares (guests never have any).
 * @param reviewed Version and share IDs the review counted.
 * @param current Version and share IDs read inside the committing transaction.
 * @returns {boolean} True when the active and previous versions and shares are unchanged.
 * @example sameCollections(review.collections, current)
 */
export function sameCollections(
  reviewed: CollectionReview,
  current: CollectionReview,
): boolean {
  const counted = ({ active, previous, shares }: CollectionReview) => ({
    active,
    previous,
    shares: shares ?? { active: [], previous: [] },
  });
  return canonicalJson(counted(reviewed)) === canonicalJson(counted(current));
}

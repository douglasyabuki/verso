import type { CommittedHead } from "@/lib/career/commit";
import {
  canonicalJson,
  outputFingerprint,
  sha256Hex,
} from "@/lib/career/output";
import { automaticPdfBase, resumePdfBase } from "@/lib/career/pdf-filename";
import { resolveResumeOutput } from "@/lib/career/render-input";
import {
  buildResumeComparison,
  type ComparisonRow,
  type FrozenGroup,
} from "@/lib/career/resume-comparison";
import { effectiveResume, requiredHeadingIds } from "@/lib/career/resumes";
import rendererLock from "@/tools/compiler-proof/renderer/assets.lock.json";
import {
  CAREER_TEMPLATE,
  type CareerDocument,
  type CareerResume,
} from "@/types-and-constants/career";
import {
  VERSION_DETAIL_LIMITS,
  VERSION_LIMITS,
  type VersionMetadata,
  type VersionScope,
} from "@/types-and-constants/versions";

/** A rejected version payload with a safe, actionable error for the capture dialog. */
export class VersionPayloadError extends Error {
  constructor(
    readonly code: "payload_too_large" | "invalid",
    message: string,
  ) {
    super(message);
  }
}

/** Frozen resume content stored with one private version. */
export type VersionSnapshot = {
  format: 1;
  resumeId: string;
  name: string;
  input: { language: string; name?: string };
  groups: FrozenGroup[];
};

export const VERSION_CHANGED =
  "The saved resume changed. Review it again before creating a version.";
export const VERSION_BLOCKED =
  "Open Issues in the PDF preview and fix the listed fields before creating a version.";
export const VERSION_EMPTY =
  "Select content in Content & order before creating a version.";
export const VERSION_PDF_LIMIT = "The private version PDF exceeds 4 MiB.";
export const VERSION_RENDERER = `${rendererLock.version}; core ${rendererLock.core["core.bundle"].sha256.slice(0, 16)}; engine ${rendererLock.core["engine.mjs"].sha256.slice(0, 16)}`;

/** Keep a bounded start revision for each currently present resume, including restorations.
 * @param starts Previous generation-local starts.
 * @param before Saved document before the edit.
 * @param after Next committed head.
 * @returns {Record<string, number>} Minimum acceptable review revision by resume ID.
 * @example resumeStarts({}, head.document, next)
 */
export function resumeStarts(
  starts: Record<string, number>,
  before: CareerDocument,
  after: CommittedHead,
) {
  const existing = new Set(before.resumes.map(({ id }) => id));
  return Object.fromEntries(
    after.document.resumes.map(({ id }) => [
      id,
      existing.has(id)
        ? Object.hasOwn(starts, id)
          ? starts[id]
          : 0
        : after.revision,
    ]),
  );
}

/** Check identity independently of unrelated Saves.
 * @param head Current authoritative head.
 * @param request Original review.
 * @param starts Start revision of each active resume.
 * @returns {boolean} True only in the reviewed collection, generation and resume lifetime.
 * @example currentVersionScope(head, request, {})
 */
export function currentVersionScope(
  head: CommittedHead,
  request: VersionScope,
  starts: Record<string, number>,
) {
  return (
    head.workspaceId === request.workspaceId &&
    head.collectionId === request.collectionId &&
    head.generation === request.generation &&
    head.revision >= request.revision &&
    (!Object.hasOwn(starts, request.resumeId) ||
      request.revision >= starts[request.resumeId]) &&
    head.document.resumes.some(({ id }) => id === request.resumeId)
  );
}

/** Reduce comparison cells to the selected side, excluding unused Career details.
 * @param rows Rows for a group or entry.
 * @returns Single-sided included rows with original labels, stable IDs and sources.
 * @example visibleRows(group.rows)
 */
function visibleRows(rows: ComparisonRow[]) {
  return rows
    .filter((row) => row.cells[0].included !== false)
    .map(({ id, label, kind, cells }) => ({ id, label, kind, ...cells[0] }));
}

/** Identifies the current saved resume as one side of a version comparison. */
export const CURRENT_SAVED = "current";

/** Group the content a resume prints, as a frozen version stores it.
 * Works for resumes that are not ready for PDF output, so current content can
 * be compared with a version.
 * @param document Saved content.
 * @param resume Resume in that document.
 * @returns {FrozenGroup[]} Included rows by section and entry, without unused Career details.
 * @example buildVersionComparison(snapshot.groups, frozenGroups(head.document, resume))
 */
export function frozenGroups(
  document: CareerDocument,
  resume: CareerResume,
): FrozenGroup[] {
  return buildResumeComparison(document, [resume, resume])
    .map((group) => ({
      ...group,
      rows: visibleRows(group.rows),
      entries: group.entries
        .map((entry) => ({ ...entry, rows: visibleRows(entry.rows) }))
        .filter((entry) => entry.rows.length),
    }))
    .filter((group) => group.rows.length || group.entries.length) as
    // Spreading a cell keeps each row's fields but widens its kind union.
    FrozenGroup[];
}

/** Resolve a revision-independent snapshot, including visible rich text and effective settings.
 * @param document Acknowledged content.
 * @param resumeId Reviewed resume.
 * @returns Canonical frozen JSON, inputs for verifying the worker fingerprint, and the filename base captured beside the snapshot. Throws on missing or blocked content.
 * @example freezeResume(head.document, resumeId)
 */
export function freezeResume(document: CareerDocument, resumeId: string) {
  const resume = document.resumes.find((item) => item.id === resumeId);
  if (!resume) throw new Error(VERSION_CHANGED);
  if (!hasSelectedContent(document, resume)) throw new Error(VERSION_EMPTY);
  const { input, packs, headings, provenance } = resolveResumeOutput(
    document,
    resumeId,
    null,
  );
  if (!input) throw new Error(VERSION_BLOCKED);
  const groups = frozenGroups(document, resume);
  const snapshot = canonicalJson({
    format: 1,
    resumeId,
    name: resume.name,
    template: CAREER_TEMPLATE,
    layout: resume.layout,
    input,
    headings,
    provenance,
    groups,
  });
  return {
    snapshot,
    input,
    packs,
    pdfBaseFilename: resumePdfBase(document, resume),
  };
}

/** Check that a frozen resume is still the one a request reviewed.
 * @param frozen Resume frozen from the authoritative document.
 * @param reviewed Reviewed snapshot text, and its filename base unless the request predates filenames.
 * @returns {boolean} True when the content and any requested base are unchanged.
 * @example sameReview(freezeResume(head.document, id), reviewed)
 */
export function sameReview(
  frozen: Pick<ReturnType<typeof freezeResume>, "snapshot" | "pdfBaseFilename">,
  reviewed: { snapshot: string; pdfBaseFilename?: string },
): boolean {
  return (
    frozen.snapshot === reviewed.snapshot &&
    (reviewed.pdfBaseFilename === undefined ||
      frozen.pdfBaseFilename === reviewed.pdfBaseFilename)
  );
}

/** Name a version captured before filenames were stored.
 * @param snapshot Its frozen content.
 * @returns {string} Automatic base from the frozen profile and resume names, or "Resume".
 * @example snapshotPdfBase(snapshot) // "Ana-Souza-Application"
 */
export function snapshotPdfBase(
  snapshot: Partial<Pick<VersionSnapshot, "name" | "input">>,
): string {
  return automaticPdfBase(snapshot.input?.name ?? "", snapshot.name ?? "");
}

/** Whether the saved resume prints a summary or a section with entries, so a version is more than its name and contact details. */
function hasSelectedContent(document: CareerDocument, resume: CareerResume) {
  return (
    requiredHeadingIds(document, effectiveResume(document, resume)).length > 0
  );
}

/** Explain why the saved resume cannot become a version yet, before any PDF work starts.
 * @param document Committed workspace (versions capture saved content only).
 * @param resumeId Resume to capture.
 * @returns {string | null} The blocking reason, or null when capture may start.
 * @example versionBlocker(head.document, resume.id) // VERSION_EMPTY with nothing selected
 */
export function versionBlocker(
  document: CareerDocument,
  resumeId: string,
): string | null {
  const resume = document.resumes.find((item) => item.id === resumeId);
  if (!resume) return VERSION_CHANGED;
  if (!hasSelectedContent(document, resume)) return VERSION_EMPTY;
  return resolveResumeOutput(document, resumeId, null).ready
    ? null
    : VERSION_BLOCKED;
}

/** Validate the shared container markers without imposing a public release quota.
 * @param pdf Original saved bytes.
 * @returns {boolean} True for a PDF header and trailing EOF marker.
 * @example hasPdfMarkers(bytes)
 */
export function hasPdfMarkers(pdf: Uint8Array) {
  return (
    pdf.byteLength >= 16 &&
    String.fromCharCode(...pdf.subarray(0, 5)) === "%PDF-" &&
    String.fromCharCode(...pdf.subarray(-1024)).includes("%%EOF")
  );
}

/** Bind the reviewed content and original bytes to the installed renderer.
 * @param frozen Resolved review.
 * @param pdf Saved worker bytes.
 * @param fingerprint Claimed renderer output.
 * @returns Hashes and byte counts for the immutable request and quotas.
 * @example await versionDigests(frozen, bytes, output.tag.fingerprint)
 */
export async function versionDigests(
  frozen: ReturnType<typeof freezeResume>,
  pdf: Uint8Array,
  fingerprint: string,
) {
  const snapshotBytes = new TextEncoder().encode(frozen.snapshot).byteLength;
  if (snapshotBytes > VERSION_LIMITS.snapshotBytes)
    throw new VersionPayloadError(
      "payload_too_large",
      "The frozen snapshot exceeds 4 MiB.",
    );
  if (pdf.byteLength > VERSION_LIMITS.pdfBytes)
    throw new VersionPayloadError("payload_too_large", VERSION_PDF_LIMIT);
  if (!hasPdfMarkers(pdf))
    throw new VersionPayloadError("invalid", "The saved file is not a PDF.");
  if (
    (await outputFingerprint(frozen.input, frozen.packs, rendererLock)) !==
    fingerprint
  )
    throw new Error(VERSION_CHANGED);
  return {
    snapshotBytes,
    pdfBytes: pdf.byteLength,
    snapshotSha256: await sha256Hex(frozen.snapshot),
    pdfSha256: await sha256Hex(pdf),
  };
}

/** Choose the versions a comparison opens with, older on the left.
 * @param versions One resume's versions, newest first.
 * @param versionId Version that opened the comparison.
 * @returns {readonly [string, string] | null} The version with its nearest older one, or with the newest other when none is older. Null when it is missing or alone.
 * @example comparisonPair(versions, versions[0].versionId)
 */
export function comparisonPair(
  versions: Pick<VersionMetadata, "versionId">[],
  versionId: string,
): readonly [string, string] | null {
  const index = versions.findIndex((item) => item.versionId === versionId);
  if (index < 0 || versions.length < 2) return null;
  const older = versions[index + 1];
  return older
    ? [older.versionId, versionId]
    : [versionId, versions[0].versionId];
}

/** What one version adds to its collection's limits. */
export type VersionUsage = Pick<
  VersionMetadata,
  "resumeId" | "snapshotBytes" | "pdfBytes"
> & {
  /** Size of its private title and notes; omitted when it has none. */
  detailsBytes?: number;
};

/** Check private collection capacity inside the committing transaction.
 * @param existing Metadata for this collection only, with the size of any titles and notes.
 * @param next Proposed version usage.
 * @returns {string | undefined} Applicable limit message or undefined if the write fits.
 * @example versionLimit(existing, next)
 */
export function versionLimit(existing: VersionUsage[], next: VersionUsage) {
  if (
    existing.filter((row) => row.resumeId === next.resumeId).length >=
    VERSION_LIMITS.perResume
  )
    return "This resume has reached the limit of 20 private versions.";
  if (existing.length >= VERSION_LIMITS.perCollection)
    return "This collection has reached the limit of 100 private versions.";
  if (
    existing.reduce(
      (sum, row) => sum + row.pdfBytes + row.snapshotBytes,
      next.pdfBytes + next.snapshotBytes,
    ) > VERSION_LIMITS.collectionBytes
  )
    return "This collection would exceed 50 MiB of private versions.";
  if (
    next.detailsBytes &&
    existing.reduce(
      (sum, row) => sum + (row.detailsBytes ?? 0),
      next.detailsBytes,
    ) > VERSION_DETAIL_LIMITS.collectionBytes
  )
    return "This collection would exceed 512 KiB of version titles and notes.";
}

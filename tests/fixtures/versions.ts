import { canonicalJson, sha256Hex } from "@/lib/career/output";
import type { ArchivedVersion } from "@/lib/career/version-backup";
import { freezeResume } from "@/lib/career/versions";
import { previewPdf } from "@/tests/fixtures/pdf";
import type { CareerDocument } from "@/types-and-constants/career";

/** Build a packaged version whose metadata matches its payloads.
 * @param document Workspace containing the resume.
 * @param resumeId Resume the version belongs to.
 * @param options Custom PDF bytes or a padded synthetic snapshot instead of the frozen resume.
 * @returns {Promise<ArchivedVersion>} Version with a fresh ID and exact digests.
 * @example await archivedVersion(document, resume.id)
 */
export async function archivedVersion(
  document: CareerDocument,
  resumeId: string,
  options: {
    pdf?: Uint8Array;
    padding?: number;
    pdfBaseFilename?: string;
  } = {},
): Promise<ArchivedVersion> {
  const snapshot =
    options.padding === undefined
      ? freezeResume(document, resumeId).snapshot
      : canonicalJson({ resumeId, padding: "x".repeat(options.padding) });
  const pdf = options.pdf ?? previewPdf();
  return {
    snapshot,
    pdf,
    metadata: {
      versionId: crypto.randomUUID(),
      resumeId,
      workspaceId: "source-workspace",
      generation: 3,
      revision: 7,
      capturedAt: new Date(Date.UTC(2026, 11, 1)).toISOString(),
      rendererId: "renderer",
      fingerprint: `sha256:${"a".repeat(64)}`,
      snapshotSha256: await sha256Hex(snapshot),
      pdfSha256: await sha256Hex(pdf),
      snapshotBytes: new TextEncoder().encode(snapshot).byteLength,
      pdfBytes: pdf.byteLength,
      ...(options.pdfBaseFilename && {
        pdfBaseFilename: options.pdfBaseFilename,
      }),
    },
  };
}

/** Synthetic PDF bytes of an exact size with valid container markers.
 * @param size Total bytes, at least 16.
 * @param fill Byte repeated between the markers.
 * @returns {Uint8Array} Bytes starting with `%PDF-` and ending with `%%EOF`.
 * @example sizedPdf(1024)
 */
export function sizedPdf(size: number, fill = 0x41): Uint8Array {
  const bytes = new Uint8Array(size).fill(fill);
  bytes.set(new TextEncoder().encode("%PDF-1.7\n"));
  bytes.set(new TextEncoder().encode("%%EOF"), size - 5);
  return bytes;
}

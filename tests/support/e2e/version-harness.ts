import { outputFingerprint, sha256Hex } from "@/lib/career/output";
import { freezeResume } from "@/lib/career/versions";
import type { CareerHead } from "@/stores/career/persistence";
import { archivedVersion } from "@/tests/fixtures/versions";
import rendererLock from "@/tools/compiler-proof/renderer/assets.lock.json";
import type {
  IncomingVersion,
  PreparedVersion,
} from "@/types-and-constants/versions";

export { showcaseWorkspace } from "@/tests/fixtures/showcase";

/** PDF bytes of an exact size with random, incompressible content.
 * @param size Total bytes.
 * @returns {Uint8Array} Bytes with PDF header and end-of-file markers.
 * @example randomPdf(2 * 1024 * 1024)
 */
export function randomPdf(size: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(size);
  for (let offset = 0; offset < size; offset += 65_536)
    crypto.getRandomValues(bytes.subarray(offset, offset + 65_536));
  bytes.set(new TextEncoder().encode("%PDF-1.7\n"));
  bytes.set(new TextEncoder().encode("\n%%EOF"), size - 6);
  return bytes;
}

/** Prepare a guest capture of a ready resume from its committed head.
 * @param head Committed guest head.
 * @param resumeId Ready resume.
 * @param bytes PDF to store.
 * @returns {Promise<PreparedVersion>} Request bound to the installed renderer.
 * @example await storage.captureVersion(await prepareGuestVersion(head, id, randomPdf(4096)))
 */
export async function prepareGuestVersion(
  head: CareerHead,
  resumeId: string,
  bytes: Uint8Array<ArrayBuffer>,
): Promise<PreparedVersion> {
  const { workspaceId, generation, revision, collectionId, document } = head;
  const { input, packs, snapshot } = freezeResume(document, resumeId);
  if (!input) throw new Error("The resume is not ready.");
  return {
    snapshot,
    pdf: new Blob([bytes], { type: "application/pdf" }),
    request: {
      operationId: crypto.randomUUID(),
      workspaceId,
      generation,
      revision,
      collectionId: collectionId!,
      resumeId,
      pdfSha256: await sha256Hex(bytes),
      snapshotSha256: await sha256Hex(snapshot),
      fingerprint: await outputFingerprint(input, packs, rendererLock),
    },
  };
}

/** A packaged version as a backup import passes it to replacement.
 * @param document Incoming workspace with the resume.
 * @param resumeId Resume the version belongs to.
 * @param bytes PDF to package.
 * @returns {Promise<IncomingVersion>} Version with exact digests.
 * @example await incomingVersion(document, id, randomPdf(4096))
 */
export async function incomingVersion(
  document: CareerHead["document"],
  resumeId: string,
  bytes: Uint8Array<ArrayBuffer>,
): Promise<IncomingVersion> {
  const version = await archivedVersion(document, resumeId, { pdf: bytes });
  return { ...version, pdf: new Blob([bytes], { type: "application/pdf" }) };
}

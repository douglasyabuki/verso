import { createHash, randomBytes, randomUUID } from "node:crypto";

import { listReleases } from "@/lib/account/release-repository";
import { accountVersionOperation } from "@/lib/account/version-repository";
import {
  loadAccountWorkspace,
  requestHash,
} from "@/lib/account/workspace-repository";
import { createCareerDocument, validateDocument } from "@/lib/career/model";
import {
  canonicalJson,
  fingerprintDescription,
  sha256Hex,
} from "@/lib/career/output";
import { resolveResumeOutput } from "@/lib/career/render-input";
import { freezeResume } from "@/lib/career/versions";
import { previewPdf } from "@/tests/fixtures/pdf";
import type { TestDatabase } from "@/tests/support/db/database";
import rendererLock from "@/tools/compiler-proof/renderer/assets.lock.json";
import type { CareerDocument } from "@/types-and-constants/career";
import type {
  CreateReleaseResponse,
  ReleaseRequestMetadata,
} from "@/types-and-constants/releases";
import type { VersionRequest } from "@/types-and-constants/versions";

/** Build a validated workspace whose resume is ready for output.
 * @param fullName Full-name wording rendered in the PDF.
 * @returns {CareerDocument} Document with resume `resume` in en-US.
 * @example const document = readyDocument("Ana Souza")
 */
export function readyDocument(fullName = "Ana Souza"): CareerDocument {
  const document = createCareerDocument();
  const name = document.profile.fields.find(
    (field) => field.key === "fullName",
  )!;
  name.wording["en-US"] = fullName;
  // A version needs printed content beyond the name and contact details.
  document.summary.wording["en-US"] = "Platform engineer.";
  document.resumes.push({
    id: "resume",
    name: "Application",
    language: "en-US",
    template: "yabuki-reference@2.0.0",
    selection: [],
    overrides: {},
    layout: { ...document.defaults },
  });
  return validateDocument(document);
}

/** Seed one committed account workspace directly.
 * @param database Isolated test database.
 * @param userId Owner.
 * @param document Committed document.
 * @param revision Committed revision.
 * @returns Workspace identity.
 * @example const head = await seedWorkspace(database, user, readyDocument())
 */
export async function seedWorkspace(
  database: Pick<TestDatabase, "prisma">,
  userId: string,
  document: CareerDocument = readyDocument(),
  revision = 1,
) {
  const workspaceId = randomUUID();
  await database.prisma.accountWorkspace.upsert({
    where: { userId },
    create: { userId, workspaceId, revision, generation: 0, document },
    update: { workspaceId, revision, generation: 0, document },
  });
  return { workspaceId, revision, generation: 0, document };
}

/** The fingerprint the server computes for resume `resume`, synchronously.
 * @param document Committed document whose resume is ready.
 * @returns {string} "sha256:" and the digest, as `outputFingerprint` returns.
 */
export function serverFingerprint(document: CareerDocument): string {
  const resolved = resolveResumeOutput(document, "resume", 1);
  if (!resolved.input) throw new Error("The resume is not ready.");
  return `sha256:${createHash("sha256")
    .update(
      fingerprintDescription(resolved.input, resolved.packs, rendererLock),
    )
    .digest("hex")}`;
}

/** Build release metadata matching a committed head's rendered output.
 * @param head Seeded workspace.
 * @param overrides Field replacements.
 * @returns {ReleaseRequestMetadata} Metadata with a fresh operation ID.
 * @example await createRelease(user, releaseMetadata(head), pdf())
 */
export function releaseMetadata(
  head: {
    workspaceId: string;
    revision: number;
    generation: number;
    document: CareerDocument;
  },
  overrides: Partial<ReleaseRequestMetadata> = {},
): ReleaseRequestMetadata {
  return {
    operationId: randomUUID(),
    resumeId: "resume",
    workspaceId: head.workspaceId,
    revision: head.revision,
    generation: head.generation,
    fingerprint: serverFingerprint(head.document),
    templateId: "yabuki-reference@2.0.0",
    advance: true,
    automatic: false,
    ...overrides,
  };
}

/** Distinct small PDF bytes for one release.
 * @param title Embedded title making bytes distinct.
 * @returns {Uint8Array} Valid PDF bytes.
 * @example pdf("first")
 */
export const pdf = (title = "Release fixture") => previewPdf(title);

/** Store one legacy release as the application did before the cutover.
 * New legacy releases are refused, so tests seed the rows that existing
 * accounts already hold: the link on first release, the immutable release with
 * its receipt hash and the publishing collection, and the latest pointer.
 * @param database Isolated test database.
 * @param userId Owner with a committed workspace.
 * @param metadata Release metadata, as `releaseMetadata` builds it.
 * @param bytes PDF bytes.
 * @returns {Promise<Omit<CreateReleaseResponse, "unchanged">>} Owner's list with the stored link and release.
 * @example await publishLegacy(database, user, releaseMetadata(head), pdf("one"))
 */
export async function publishLegacy(
  database: Pick<TestDatabase, "prisma">,
  userId: string,
  metadata: ReleaseRequestMetadata,
  bytes: Uint8Array = pdf(),
): Promise<Omit<CreateReleaseResponse, "unchanged">> {
  const { prisma } = database;
  const workspace = await prisma.accountWorkspace.findUniqueOrThrow({
    where: { userId },
  });
  const pdfSha256 = createHash("sha256").update(bytes).digest("hex");
  const link =
    (await prisma.publicLink.findUnique({
      where: { userId_resumeId: { userId, resumeId: metadata.resumeId } },
    })) ??
    (await prisma.publicLink.create({
      data: {
        id: randomUUID(),
        userId,
        token: randomBytes(32).toString("base64url"),
        resumeId: metadata.resumeId,
        resumeName: "Application",
      },
    }));
  const releaseId = randomUUID();
  await prisma.publicRelease.create({
    data: {
      id: releaseId,
      linkId: link.id,
      userId,
      number: link.nextNumber,
      operationId: metadata.operationId,
      requestHash: requestHash(canonicalJson({ ...metadata, pdfSha256 })),
      resumeId: metadata.resumeId,
      workspaceId: metadata.workspaceId,
      revision: metadata.revision,
      generation: metadata.generation,
      collectionId: workspace.collectionId,
      fingerprint: metadata.fingerprint,
      sourceSha256: metadata.fingerprint.slice("sha256:".length),
      locale: "en-US",
      templateId: metadata.templateId,
      runtimeId: "legacy",
      settingsSha256: "0".repeat(64),
      pdfSha256,
      bytes: bytes.byteLength,
      fileName: `resume-en-us-v${link.nextNumber}.pdf`,
      pdf: Uint8Array.from(bytes),
    },
  });
  await prisma.publicLink.update({
    where: { id: link.id },
    data: {
      nextNumber: link.nextNumber + 1,
      ...(metadata.advance ? { latestReleaseId: releaseId } : {}),
    },
  });
  return {
    list: await listReleases(userId),
    linkId: link.id,
    releaseId,
    replayed: false,
  };
}

/** Capture one private version of resume `resume` from the committed account workspace.
 * @param userId Owner with a ready committed workspace.
 * @param bytes PDF bytes to store.
 * @returns {Promise<VersionRequest>} The committed request; its operation ID is the version ID.
 * @example const { collectionId, operationId: versionId } = await captureVersion(user, pdf("one"))
 */
export async function captureVersion(
  userId: string,
  bytes: Uint8Array = pdf(),
): Promise<VersionRequest> {
  const head = await loadAccountWorkspace(userId);
  const request: VersionRequest = {
    operationId: randomUUID(),
    collectionId: head.collectionId!,
    resumeId: "resume",
    workspaceId: head.workspaceId,
    revision: head.revision,
    generation: head.generation,
    snapshotSha256: await sha256Hex(
      freezeResume(head.document, "resume").snapshot,
    ),
    pdfSha256: await sha256Hex(bytes),
    fingerprint: serverFingerprint(head.document),
  };
  await accountVersionOperation(userId, request, bytes);
  return request;
}

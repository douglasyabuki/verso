import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

import { afterAll, beforeAll, expect, it } from "vitest";

import {
  createRelease,
  deleteRelease,
  listReleases,
  readPublicPdf,
  revokeLink,
  updateLink,
  updateRelease,
} from "@/lib/account/release-repository";
import {
  commitAccountSave,
  loadAccountWorkspace,
  replaceAccountWorkspace,
  requestHash,
} from "@/lib/account/workspace-repository";
import { scopeFingerprint } from "@/lib/career/commit";
import { canonicalJson } from "@/lib/career/output";
import {
  createUser,
  startTestDatabase,
  type TestDatabase,
} from "@/tests/support/db/database";
import {
  pdf,
  publishLegacy,
  readyDocument,
  releaseMetadata,
  seedWorkspace,
} from "@/tests/support/db/releases";
import { LEGACY_RELEASES_FROZEN } from "@/types-and-constants/releases";

let database: TestDatabase;

beforeAll(async () => {
  database = await startTestDatabase();
});

afterAll(async () => {
  await database?.close();
});

async function owner() {
  const user = await createUser(database.prisma, randomUUID());
  return { user, head: await seedWorkspace(database, user) };
}

it("refuses new legacy releases, even ready current output, and replays committed receipts", async () => {
  const { user, head } = await owner();
  const metadata = releaseMetadata(head);
  const stored = await publishLegacy(database, user, metadata, pdf("one"));
  const replay = await createRelease(user, metadata, pdf("one"));
  expect(replay).toMatchObject({
    linkId: stored.linkId,
    releaseId: stored.releaseId,
    replayed: true,
    unchanged: false,
  });
  await expect(
    createRelease(user, metadata, pdf("other")),
  ).rejects.toMatchObject({ code: "operation_mismatch" });
  await expect(
    createRelease(user, releaseMetadata(head), pdf("new")),
  ).rejects.toMatchObject({
    code: "conflict",
    message: LEGACY_RELEASES_FROZEN,
  });
  // A Save whose automatic upload was consumed keeps its recorded outcome.
  const uploadId = randomUUID();
  const automatic = {
    ...releaseMetadata(head),
    operationId: uploadId,
    automatic: true,
    saveOperationId: randomUUID(),
  };
  const hash = requestHash(
    canonicalJson({
      ...automatic,
      pdfSha256: createHash("sha256").update(pdf("one")).digest("hex"),
    }),
  );
  await database.prisma.accountOperation.create({
    data: {
      userId: user,
      operationId: automatic.saveOperationId,
      kind: "save",
      requestHash: "save",
      resultRevision: head.revision,
      resultGeneration: head.generation,
      automaticOutcome: "unchanged",
      automaticUploadId: uploadId,
      automaticRequestHash: hash,
      automaticLinkId: stored.linkId,
      automaticReleaseId: stored.releaseId,
    },
  });
  expect(await createRelease(user, automatic, pdf("one"))).toMatchObject({
    releaseId: stored.releaseId,
    replayed: true,
    unchanged: true,
  });
  const list = await listReleases(user);
  expect(list.links[0].releases).toHaveLength(1);
  expect((await readPublicPdf(list.links[0].token))?.pdf).toEqual(pdf("one"));
});

it("freezes latest pointers and automatic publishing, but keeps revoke, delete and revoke link", async () => {
  const { user, head } = await owner();
  const one = await publishLegacy(
    database,
    user,
    releaseMetadata(head),
    pdf("one"),
  );
  const two = await publishLegacy(
    database,
    user,
    releaseMetadata(head, { advance: false }),
    pdf("two"),
  );
  const three = await publishLegacy(
    database,
    user,
    releaseMetadata(head, { advance: false }),
    pdf("three"),
  );
  const link = three.list.links[0];
  await expect(updateLink(user, link.id)).rejects.toMatchObject({
    code: "conflict",
    message: LEGACY_RELEASES_FROZEN,
  });
  await expect(
    updateRelease(user, one.releaseId, { action: "revoke" }),
  ).rejects.toMatchObject({ code: "conflict" });
  await expect(deleteRelease(user, one.releaseId)).rejects.toMatchObject({
    code: "conflict",
  });
  await updateRelease(user, two.releaseId, { action: "revoke" });
  expect(await readPublicPdf(link.token, 2)).toBeNull();
  await expect(
    updateRelease(user, two.releaseId, { action: "restore" }),
  ).rejects.toMatchObject({ code: "conflict" });
  expect(await readPublicPdf(link.token, 2)).toBeNull();
  const deleted = await deleteRelease(user, three.releaseId);
  expect(deleted.links[0].releases.map(({ number }) => number)).toEqual([2, 1]);
  expect((await readPublicPdf(link.token))?.pdf).toEqual(pdf("one"));
  expect(await revokeLink(user, link.id)).toMatchObject({
    links: [],
    usage: { links: 0, bytes: 0 },
  });
  expect(await readPublicPdf(link.token)).toBeNull();
  expect(await readPublicPdf(link.token, 1)).toBeNull();
});

it("stops automatic publishing on Save and at the cutover migration", async () => {
  const { user, head } = await owner();
  const { linkId } = await publishLegacy(database, user, releaseMetadata(head));
  await database.prisma.publicLink.update({
    where: { id: linkId },
    data: { autoRelease: true },
  });
  const current = await loadAccountWorkspace(user);
  const baseline = current.document.summary;
  const change = {
    id: randomUUID(),
    workspaceId: current.workspaceId,
    generation: current.generation,
    scope: "summary",
    baseline,
    values: { ...baseline, wording: { "en-US": "Changed summary" } },
    // A stale tab may still name a resume it used to publish automatically.
    automaticResumeId: "resume",
  };
  const saved = await commitAccountSave(user, {
    ...change,
    knownRevision: current.revision,
    fingerprint: scopeFingerprint(change),
  });
  expect(saved).not.toHaveProperty("automaticRelease");
  const receipt = await database.prisma.accountOperation.findUniqueOrThrow({
    where: { userId_operationId: { userId: user, operationId: change.id } },
  });
  expect(receipt.authorizedFingerprint).toBeNull();
  const migration = await readFile(
    "prisma/migrations/20261220000005_legacy_release_cutover/migration.sql",
    "utf8",
  );
  await database.prisma.$executeRawUnsafe(migration);
  expect(
    (
      await database.prisma.publicLink.findUniqueOrThrow({
        where: { id: linkId },
      })
    ).autoRelease,
  ).toBe(false);
});

it("marks each legacy link with the workspace that verifiably owns every PDF it serves", async () => {
  const { user, head } = await owner();
  const current = await publishLegacy(database, user, releaseMetadata(head));
  const other = await seedWorkspace(database, user, readyDocument());
  // Releases from a workspace generation that is no longer kept.
  await database.prisma.publicRelease.updateMany({
    where: { linkId: current.linkId },
    data: { collectionId: randomUUID() },
  });
  expect((await listReleases(user)).links[0].provenance).toBe("gone");
  await database.prisma.publicRelease.updateMany({
    where: { linkId: current.linkId },
    data: { collectionId: null, workspaceId: randomUUID() },
  });
  expect((await listReleases(user)).links[0].provenance).toBe("unverified");
  // Unrecorded releases from the committed generation are attributed to it.
  await database.prisma.publicRelease.updateMany({
    where: { linkId: current.linkId },
    data: { workspaceId: other.workspaceId },
  });
  expect((await listReleases(user)).links[0].provenance).toBe("current");
  const mixed = await publishLegacy(
    database,
    user,
    releaseMetadata(other, { advance: false }),
  );
  await database.prisma.publicRelease.update({
    where: { id: mixed.releaseId },
    data: { collectionId: randomUUID() },
  });
  expect((await listReleases(user)).links[0].provenance).toBe("mixed");
  await updateRelease(user, mixed.releaseId, { action: "revoke" });
  expect((await listReleases(user)).links[0].provenance).toBe("current");
  // Replacement records the outgoing collection, which then serves as previous.
  const workspace = await loadAccountWorkspace(user);
  await replaceAccountWorkspace(user, {
    operationId: randomUUID(),
    kind: "replace",
    reviewed: workspace,
    document: readyDocument("Other"),
  });
  expect((await listReleases(user)).links[0].provenance).toBe("previous");
});

it("isolates owners: another account cannot list, change, or delete legacy releases", async () => {
  const a = await owner();
  const b = await owner();
  const release = await publishLegacy(
    database,
    a.user,
    releaseMetadata(a.head),
  );
  const link = release.list.links[0];
  expect((await listReleases(b.user)).links).toEqual([]);
  await expect(updateLink(b.user, link.id)).rejects.toMatchObject({
    code: "not_found",
  });
  await expect(revokeLink(b.user, link.id)).rejects.toMatchObject({
    code: "not_found",
  });
  await expect(
    updateRelease(b.user, release.releaseId, { action: "revoke" }),
  ).rejects.toMatchObject({ code: "not_found" });
  await expect(deleteRelease(b.user, release.releaseId)).rejects.toMatchObject({
    code: "not_found",
  });
  expect((await listReleases(a.user)).links[0].releases).toHaveLength(1);
});

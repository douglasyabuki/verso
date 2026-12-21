import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, expect, it } from "vitest";

import { listReleases } from "@/lib/account/release-repository";
import {
  accountResumeOperation,
  reviewAccountResumeDeletion,
} from "@/lib/account/resume-deletion-repository";
import {
  readAccountCollections,
  stageAccountImport,
  stageManifestHash,
  uploadStagedPart,
} from "@/lib/account/version-import-repository";
import {
  deleteAccountVersion,
  readAccountVersions,
} from "@/lib/account/version-repository";
import {
  readSharedVersionPdf,
  shareAccountVersion,
} from "@/lib/account/version-share-repository";
import {
  loadAccountWorkspace,
  replaceAccountWorkspace,
  resetAccountWorkspace,
} from "@/lib/account/workspace-repository";
import { reviewIds } from "@/lib/career/version-backup";
import { archivedVersion, sizedPdf } from "@/tests/fixtures/versions";
import {
  createUser,
  queueBehindOwner,
  startTestDatabase,
  type TestDatabase,
} from "@/tests/support/db/database";
import {
  captureVersion,
  pdf,
  readyDocument,
  seedWorkspace,
} from "@/tests/support/db/releases";
import { WORKSPACE_DELETION } from "@/types-and-constants/account";
import type { VersionRequest } from "@/types-and-constants/versions";

// Each case queues two writers behind the owner's row lock on real PostgreSQL
// (VERSO_TEST_POSTGRES_URL), so the second commits against the first's result.
// On PGlite the same operations run in sequence.
let database: TestDatabase;

beforeAll(async () => {
  database = await startTestDatabase();
});

afterAll(async () => {
  await database?.close();
});

async function owner() {
  const user = await createUser(database.prisma, randomUUID());
  await seedWorkspace(database, user);
  return user;
}

const share = (user: string, version: VersionRequest) => () =>
  shareAccountVersion(user, {
    operationId: randomUUID(),
    collectionId: version.collectionId,
    versionId: version.operationId,
  });

const served = async (token: string) =>
  (await readSharedVersionPdf(token))?.pdf ?? null;

const rejected = (code: string) => ({
  status: "rejected",
  reason: expect.objectContaining({ code }),
});

/** Review a resume deletion now and return its commit to run later. */
async function reviewedDeletion(user: string) {
  const { request } = await reviewAccountResumeDeletion(user, "resume/resume");
  return () =>
    accountResumeOperation(
      user,
      { ...request, operationId: randomUUID() },
      "commit",
    );
}

/** Review a replacement or Undo of the current pair now and return its commit. */
async function reviewedReplacement(user: string, kind: "replace" | "rollback") {
  const reviewed = await loadAccountWorkspace(user);
  const review = await readAccountCollections(user);
  const collections = {
    active: reviewIds(review.active),
    previous: review.previous,
    shares: review.shares,
  };
  return () =>
    replaceAccountWorkspace(user, {
      operationId: randomUUID(),
      reviewed,
      collections,
      ...(kind === "replace"
        ? { kind, document: readyDocument("Replacement") }
        : { kind }),
    });
}

it("lets a resume deletion that queued first make a later share of its version fail", async () => {
  const user = await owner();
  const version = await captureVersion(user, pdf("deleted"));
  const [deleted, shared] = await queueBehindOwner(database, user, [
    await reviewedDeletion(user),
    share(user, version),
  ]);
  expect(deleted.status).toBe("fulfilled");
  expect(shared).toMatchObject(rejected("not_found"));
  expect(
    await database.prisma.versionShare.count({ where: { userId: user } }),
  ).toBe(0);
});

it("makes a reviewed resume deletion stale when a share of its version commits first", async () => {
  const user = await owner();
  const version = await captureVersion(user, pdf("shared first"));
  const [shared, deleted] = await queueBehindOwner(database, user, [
    share(user, version),
    await reviewedDeletion(user),
  ]);
  expect(shared.status).toBe("fulfilled");
  expect(deleted).toMatchObject(rejected("conflict"));
  const [link] = (await listReleases(user)).shares;
  expect(await served(link.token)).toEqual(pdf("shared first"));
  expect((await loadAccountWorkspace(user)).document.resumes).toHaveLength(1);
});

it("refuses to share a version that Delete version removed while the share waited", async () => {
  const user = await owner();
  const version = await captureVersion(user, pdf("gone"));
  const [deleted, shared] = await queueBehindOwner(database, user, [
    () =>
      deleteAccountVersion(user, {
        ...version,
        versionId: version.operationId,
      }),
    share(user, version),
  ]);
  expect(deleted.status).toBe("fulfilled");
  expect(shared).toMatchObject(rejected("not_found"));
});

it("lets Undo win over a replacement reviewed from the same pair, keeping its share live", async () => {
  const user = await owner();
  const version = await captureVersion(user, pdf("restored"));
  const [link] = (await share(user, version)()).list.shares;
  await (
    await reviewedReplacement(user, "replace")
  )();
  const [undone, replaced] = await queueBehindOwner(database, user, [
    await reviewedReplacement(user, "rollback"),
    await reviewedReplacement(user, "replace"),
  ]);
  expect(undone.status).toBe("fulfilled");
  expect(replaced).toMatchObject(rejected("conflict"));
  expect((await loadAccountWorkspace(user)).collectionId).toBe(
    version.collectionId,
  );
  expect(await served(link.token)).toEqual(pdf("restored"));
  expect((await listReleases(user)).shares.map(({ slot }) => slot)).toEqual([
    "active",
  ]);
});

it("lets a replacement win over Undo reviewed from the same pair, revoking the discarded share", async () => {
  const user = await owner();
  const version = await captureVersion(user, pdf("discarded"));
  const [link] = (await share(user, version)()).list.shares;
  await (
    await reviewedReplacement(user, "replace")
  )();
  const [replaced, undone] = await queueBehindOwner(database, user, [
    await reviewedReplacement(user, "replace"),
    await reviewedReplacement(user, "rollback"),
  ]);
  expect(replaced.status).toBe("fulfilled");
  expect(undone).toMatchObject(rejected("conflict"));
  expect(await served(link.token)).toBeNull();
  expect(
    await database.prisma.resumeVersion.count({ where: { userId: user } }),
  ).toBe(0);
});

/** Stage a two-version import completely and return its adopting replacement. */
async function stagedImport(user: string) {
  const document = readyDocument("Imported");
  const versions = [
    await archivedVersion(document, "resume"),
    await archivedVersion(document, "resume", { pdf: sizedPdf(4096) }),
  ];
  const collectionId = randomUUID();
  const manifest = versions.map(({ metadata }) => metadata);
  await stageAccountImport(user, collectionId, manifest);
  const upload = (index: number, part: "snapshot" | "pdf") =>
    uploadStagedPart(
      user,
      collectionId,
      versions[index].metadata.versionId,
      part,
      part === "pdf"
        ? Uint8Array.from(versions[index].pdf)
        : new TextEncoder().encode(versions[index].snapshot),
    );
  await upload(0, "snapshot");
  await upload(0, "pdf");
  await upload(1, "snapshot");
  const reviewed = await loadAccountWorkspace(user);
  return {
    versions,
    collectionId,
    finish: () => upload(1, "pdf"),
    adopt: () =>
      replaceAccountWorkspace(user, {
        operationId: randomUUID(),
        kind: "replace",
        reviewed,
        document,
        staged: { collectionId, manifestHash: stageManifestHash(manifest) },
        collections: { active: [], previous: null },
      }),
    reset: () =>
      resetAccountWorkspace(user, {
        operationId: randomUUID(),
        reviewed,
        confirmation: WORKSPACE_DELETION.confirmation,
      }),
  };
}

it("lets workspace deletion that queued first discard an import still uploading and refuse its adoption", async () => {
  const user = await owner();
  const imported = await stagedImport(user);
  const [reset, uploaded, adopted] = await queueBehindOwner(database, user, [
    imported.reset,
    imported.finish,
    imported.adopt,
  ]);
  expect(reset.status).toBe("fulfilled");
  expect(uploaded).toMatchObject(rejected("conflict"));
  expect(adopted).toMatchObject(rejected("conflict"));
  expect(
    await database.prisma.versionImport.count({ where: { userId: user } }),
  ).toBe(0);
  expect(
    await database.prisma.resumeVersion.count({ where: { userId: user } }),
  ).toBe(0);
  expect((await loadAccountWorkspace(user)).document.resumes).toEqual([]);
});

it("lets an import adopted first make a workspace deletion reviewed before it stale", async () => {
  const user = await owner();
  const imported = await stagedImport(user);
  await imported.finish();
  const [adopted, reset] = await queueBehindOwner(database, user, [
    imported.adopt,
    imported.reset,
  ]);
  expect(adopted.status).toBe("fulfilled");
  expect(reset).toMatchObject(rejected("conflict"));
  const head = await loadAccountWorkspace(user);
  expect(head.collectionId).toBe(imported.collectionId);
  for (const { metadata, pdf: bytes } of imported.versions)
    expect(
      await readAccountVersions(user, {
        collectionId: imported.collectionId,
        versionId: metadata.versionId,
        part: "pdf",
      }),
    ).toEqual(Uint8Array.from(bytes));
});

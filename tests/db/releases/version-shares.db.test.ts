import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, expect, it } from "vitest";

import { listReleases } from "@/lib/account/release-repository";
import {
  accountResumeOperation,
  reviewAccountResumeDeletion,
} from "@/lib/account/resume-deletion-repository";
import { readAccountCollections } from "@/lib/account/version-import-repository";
import { deleteAccountVersion } from "@/lib/account/version-repository";
import {
  readSharedVersionPdf,
  revokeAccountVersionShare,
  shareAccountVersion,
} from "@/lib/account/version-share-repository";
import {
  loadAccountWorkspace,
  replaceAccountWorkspace,
  resetAccountWorkspace,
} from "@/lib/account/workspace-repository";
import { reviewIds } from "@/lib/career/version-backup";
import {
  createUser,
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
import { VERSION_SHARE_LIMIT } from "@/types-and-constants/releases";
import type { VersionRequest } from "@/types-and-constants/versions";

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

const shareRequest = (version: VersionRequest) => ({
  operationId: randomUUID(),
  collectionId: version.collectionId,
  versionId: version.operationId,
});

async function share(user: string, version: VersionRequest) {
  const result = await shareAccountVersion(user, shareRequest(version));
  const created = result.list.shares.find(({ id }) => id === result.shareId)!;
  return { ...result, token: created.token, id: created.id };
}

const served = async (token: string) =>
  (await readSharedVersionPdf(token))?.pdf ?? null;

/** Replace the active workspace after reading the review it confirms. */
async function replace(user: string) {
  const reviewed = await loadAccountWorkspace(user);
  const collections = await readAccountCollections(user);
  return replaceAccountWorkspace(user, {
    operationId: randomUUID(),
    kind: "replace",
    reviewed,
    document: readyDocument(),
    collections: {
      active: reviewIds(collections.active),
      previous: collections.previous,
      shares: collections.shares,
    },
  });
}

it("shares one stored version at one URL with its original bytes and replays a lost response", async () => {
  const user = await owner();
  const version = await captureVersion(user, pdf("original"));
  const request = shareRequest(version);
  const created = await shareAccountVersion(user, request);
  expect(created).toMatchObject({ replayed: false });
  const [summary] = created.list.shares;
  expect(summary).toMatchObject({
    id: created.shareId,
    collectionId: version.collectionId,
    versionId: version.operationId,
    resumeId: "resume",
    slot: "active",
  });
  expect(summary.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(await served(summary.token)).toEqual(pdf("original"));
  expect(created.list.usage.shares).toBe(1);

  expect(await shareAccountVersion(user, request)).toMatchObject({
    shareId: created.shareId,
    replayed: true,
  });
  await expect(
    shareAccountVersion(user, { ...request, operationId: randomUUID() }),
  ).rejects.toMatchObject({ code: "conflict" });
  const other = await captureVersion(user, pdf("other"));
  await expect(
    shareAccountVersion(user, { ...request, versionId: other.operationId }),
  ).rejects.toMatchObject({ code: "operation_mismatch" });
  await expect(
    shareAccountVersion(user, {
      ...shareRequest(other),
      versionId: randomUUID(),
    }),
  ).rejects.toMatchObject({ code: "not_found" });
  await expect(
    shareAccountVersion(user, {
      ...shareRequest(other),
      collectionId: randomUUID(),
    }),
  ).rejects.toMatchObject({ code: "conflict" });

  // Another owner can neither see nor revoke it.
  const stranger = await owner();
  expect((await listReleases(stranger)).shares).toEqual([]);
  await revokeAccountVersionShare(stranger, summary.id);
  expect(await served(summary.token)).toEqual(pdf("original"));

  const revoked = await revokeAccountVersionShare(user, summary.id);
  expect(revoked.shares).toEqual([]);
  expect(await served(summary.token)).toBeNull();
  // A late retry learns its share was revoked and creates nothing.
  expect(await shareAccountVersion(user, request)).toMatchObject({
    shareId: null,
    replayed: true,
  });
  const again = await share(user, version);
  expect(again.token).not.toBe(summary.token);
  expect(await served(summary.token)).toBeNull();
  expect(await served(again.token)).toEqual(pdf("original"));
});

it("limits live version shares per account across the active and previous workspaces", async () => {
  const user = await owner();
  const shared = [];
  for (let index = 0; index < VERSION_SHARE_LIMIT; index++)
    shared.push(
      await share(user, await captureVersion(user, pdf(`v${index}`))),
    );
  const extra = await captureVersion(user, pdf("extra"));
  await expect(share(user, extra)).rejects.toMatchObject({
    code: "quota_exceeded",
  });
  await replace(user);
  const list = await listReleases(user);
  expect(list.shares.every(({ slot }) => slot === "previous")).toBe(true);
  const active = await captureVersion(user, pdf("active"));
  await expect(share(user, active)).rejects.toMatchObject({
    code: "quota_exceeded",
  });
  await revokeAccountVersionShare(user, shared[0].id);
  expect((await share(user, active)).list.usage.shares).toBe(
    VERSION_SHARE_LIMIT,
  );
});

it("keeps shares live in the previous workspace, follows Undo replacement, and revokes a discarded collection", async () => {
  const user = await owner();
  const version = await captureVersion(user, pdf("kept"));
  const first = await share(user, version);
  const collections = await readAccountCollections(user);
  expect(collections.shares).toEqual({ active: [first.id], previous: [] });

  // A share created after the review makes the confirmation stale.
  const stale = {
    operationId: randomUUID(),
    kind: "replace" as const,
    reviewed: await loadAccountWorkspace(user),
    document: readyDocument(),
    collections: {
      active: reviewIds(collections.active),
      previous: collections.previous,
      shares: collections.shares,
    },
  };
  const later = await share(user, await captureVersion(user, pdf("later")));
  stale.collections.active = reviewIds(
    (await readAccountCollections(user)).active,
  );
  await expect(replaceAccountWorkspace(user, stale)).rejects.toMatchObject({
    code: "conflict",
  });

  await replace(user);
  expect((await readAccountCollections(user)).shares).toEqual({
    active: [],
    previous: [first.id, later.id].sort(),
  });
  expect(await served(first.token)).toEqual(pdf("kept"));
  expect((await listReleases(user)).shares.map(({ slot }) => slot)).toEqual([
    "previous",
    "previous",
  ]);

  const head = await loadAccountWorkspace(user);
  const rollbackReview = await readAccountCollections(user);
  await replaceAccountWorkspace(user, {
    operationId: randomUUID(),
    kind: "rollback",
    reviewed: head,
    collections: {
      active: reviewIds(rollbackReview.active),
      previous: rollbackReview.previous,
      shares: rollbackReview.shares,
    },
  });
  expect((await loadAccountWorkspace(user)).collectionId).toBe(
    version.collectionId,
  );
  expect((await listReleases(user)).shares.map(({ slot }) => slot)).toEqual([
    "active",
    "active",
  ]);
  expect(await served(first.token)).toEqual(pdf("kept"));

  // Two replacements: the second discards the shared collection.
  await replace(user);
  await replace(user);
  expect(await served(first.token)).toBeNull();
  expect(await served(later.token)).toBeNull();
  expect((await listReleases(user)).shares).toEqual([]);
});

it("revokes shares with Delete version, Delete resume and workspace deletion, and restores versions unshared", async () => {
  const user = await owner();
  const single = await captureVersion(user, pdf("single"));
  const singleShare = await share(user, single);
  await deleteAccountVersion(user, {
    ...single,
    versionId: single.operationId,
  });
  expect(await served(singleShare.token)).toBeNull();

  const shared = await captureVersion(user, pdf("shared"));
  await captureVersion(user, pdf("private"));
  const link = await share(user, shared);
  const { impact, request } = await reviewAccountResumeDeletion(
    user,
    "resume/resume",
  );
  expect(impact.shares).toEqual([link.id]);
  expect(impact.versions).toHaveLength(2);
  // Moving a shared version out of its collection is refused by the schema.
  await expect(
    database.prisma.resumeVersion.updateMany({
      where: { userId: user, versionId: shared.operationId },
      data: { collectionId: randomUUID() },
    }),
  ).rejects.toThrow();
  const deleted = await accountResumeOperation(
    user,
    { ...request, operationId: randomUUID() },
    "commit",
  );
  expect(deleted.retained).toBe(true);
  expect(await served(link.token)).toBeNull();
  expect((await listReleases(user)).shares).toEqual([]);

  const head = deleted.head;
  const deletionId = (
    await database.prisma.resumeDeletion.findFirstOrThrow({
      where: { userId: user },
    })
  ).deletionId;
  await accountResumeOperation(
    user,
    {
      kind: "resume-restore",
      operationId: randomUUID(),
      deletionId,
      workspaceId: head.workspaceId,
      collectionId: head.collectionId!,
      generation: head.generation,
      revision: head.revision,
      scope: "resume/resume",
    },
    "commit",
  );
  expect((await readAccountCollections(user)).active).toHaveLength(2);
  expect((await listReleases(user)).shares).toEqual([]);
  const fresh = await share(user, shared);
  expect(fresh.token).not.toBe(link.token);
  expect(await served(link.token)).toBeNull();

  await resetAccountWorkspace(user, {
    operationId: randomUUID(),
    reviewed: await loadAccountWorkspace(user),
    confirmation: WORKSPACE_DELETION.confirmation,
  });
  expect(await served(fresh.token)).toBeNull();
  expect(
    await database.prisma.versionShare.count({ where: { userId: user } }),
  ).toBe(0);
});

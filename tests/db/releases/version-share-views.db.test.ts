import { randomBytes, randomUUID } from "node:crypto";

import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { serveSharedVersionPdf } from "@/lib/account/public-pdf";
import { listReleases } from "@/lib/account/release-repository";
import {
  revokeAccountVersionShare,
  shareAccountVersion,
} from "@/lib/account/version-share-repository";
import { loadAccountWorkspace } from "@/lib/account/workspace-repository";
import { sha256Hex } from "@/lib/career/output";
import { freezeResume, VERSION_RENDERER } from "@/lib/career/versions";
import {
  createUser,
  startTestDatabase,
  type TestDatabase,
} from "@/tests/support/db/database";
import {
  captureVersion,
  pdf,
  seedWorkspace,
  serverFingerprint,
} from "@/tests/support/db/releases";
import type { VersionRequest } from "@/types-and-constants/versions";

let database: TestDatabase;
let existingOwner: string;
let existingVersion: Pick<VersionRequest, "collectionId" | "operationId">;
const existingToken = randomBytes(32).toString("base64url");
const existingShareId = randomUUID();
const existingPdf = pdf("Already shared");

beforeAll(async () => {
  vi.stubEnv("DATABASE_URL", "postgresql://isolated-test-database");
  vi.stubEnv("BETTER_AUTH_URL", "http://localhost:3000");
  vi.stubEnv("BETTER_AUTH_SECRET", "isolated-version-views-test-secret");
  vi.stubEnv("GITHUB_CLIENT_ID", "test-client");
  vi.stubEnv("GITHUB_CLIENT_SECRET", "test-secret");
  database = await startTestDatabase({
    before: "20261221000001_version_share_views",
  });
  existingOwner = await createUser(database.prisma, randomUUID());
  await seedWorkspace(database, existingOwner);
  // Later columns do not exist yet, so insert this older capture without reading them back.
  const { document, workspaceId, revision, generation, collectionId } =
    await loadAccountWorkspace(existingOwner);
  existingVersion = {
    collectionId: collectionId!,
    operationId: randomUUID(),
  };
  const key = {
    userId: existingOwner,
    collectionId: existingVersion.collectionId,
    versionId: existingVersion.operationId,
  };
  const { snapshot } = freezeResume(document, "resume");
  await database.prisma.resumeVersion.create({
    data: {
      ...key,
      workspaceId,
      revision,
      generation,
      resumeId: "resume",
      rendererId: VERSION_RENDERER,
      fingerprint: serverFingerprint(document),
      snapshotSha256: await sha256Hex(snapshot),
      pdfSha256: await sha256Hex(existingPdf),
      snapshotBytes: new TextEncoder().encode(snapshot).byteLength,
      pdfBytes: existingPdf.byteLength,
      snapshot: JSON.parse(snapshot),
    },
    select: { versionId: true },
  });
  await database.prisma.versionPdf.create({
    data: { ...key, pdf: Uint8Array.from(existingPdf) },
  });
  await database.prisma.$executeRaw`
    INSERT INTO "version_share" ("id", "userId", "token", "collectionId", "versionId", "operationId")
    VALUES (${existingShareId}, ${existingOwner}, ${existingToken},
      ${existingVersion.collectionId}, ${existingVersion.operationId}, ${randomUUID()})`;
  await database.migrate();
});

afterAll(async () => {
  await database?.close();
  vi.unstubAllEnvs();
});

it("starts existing links at zero and counts only GETs that serve their stored PDF", async () => {
  expect((await listReleases(existingOwner)).shares).toMatchObject([
    { id: existingShareId, token: existingToken, viewCount: 0 },
  ]);

  const head = await serveSharedVersionPdf(existingToken, "HEAD");
  expect(head.status).toBe(200);
  expect(head.body).toBeNull();
  expect(head.headers.get("content-length")).toBe(
    String(existingPdf.byteLength),
  );
  for (const token of ["malformed", randomBytes(32).toString("base64url")]) {
    expect((await serveSharedVersionPdf(token, "GET")).status).toBe(404);
  }
  expect((await listReleases(existingOwner)).shares[0].viewCount).toBe(0);

  for (const expected of [1, 2]) {
    const response = await serveSharedVersionPdf(existingToken, "GET");
    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(existingPdf);
    expect((await listReleases(existingOwner)).shares[0].viewCount).toBe(
      expected,
    );
  }

  await revokeAccountVersionShare(existingOwner, existingShareId);
  expect((await serveSharedVersionPdf(existingToken, "GET")).status).toBe(404);
  const reshared = await shareAccountVersion(existingOwner, {
    operationId: randomUUID(),
    collectionId: existingVersion.collectionId,
    versionId: existingVersion.operationId,
  });
  const [share] = reshared.list.shares;
  expect(share.token).not.toBe(existingToken);
  expect(share.viewCount).toBe(0);
  expect((await serveSharedVersionPdf(existingToken, "GET")).status).toBe(404);
  expect((await listReleases(existingOwner)).shares[0].viewCount).toBe(0);

  await database.prisma.versionPdf.delete({
    where: {
      userId_collectionId_versionId: {
        userId: existingOwner,
        collectionId: existingVersion.collectionId,
        versionId: existingVersion.operationId,
      },
    },
  });
  expect((await serveSharedVersionPdf(share.token, "GET")).status).toBe(404);
  expect((await listReleases(existingOwner)).shares[0].viewCount).toBe(0);
});

it("keeps an increment for each simultaneous public request", async () => {
  const owner = await createUser(database.prisma, randomUUID());
  await seedWorkspace(database, owner);
  const version = await captureVersion(owner);
  const {
    list: {
      shares: [share],
    },
  } = await shareAccountVersion(owner, {
    operationId: randomUUID(),
    collectionId: version.collectionId,
    versionId: version.operationId,
  });

  const { control, lockWaiters } = database;
  if (control) {
    await control.query("BEGIN");
    await control.query(
      'SELECT id FROM "version_share" WHERE id = $1 FOR UPDATE',
      [share.id],
    );
  }
  const requests = Promise.all(
    Array.from({ length: 3 }, () => serveSharedVersionPdf(share.token, "GET")),
  );
  try {
    if (lockWaiters) await expect.poll(lockWaiters).toBeGreaterThanOrEqual(3);
  } finally {
    await control?.query("ROLLBACK");
  }
  expect((await requests).map((response) => response.status)).toEqual([
    200, 200, 200,
  ]);
  expect((await listReleases(owner)).shares[0].viewCount).toBe(3);
});

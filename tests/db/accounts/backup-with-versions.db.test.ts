import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { GET as collectionsRoute } from "@/app/api/account/workspace/collections/route";
import { DELETE as discardRoute } from "@/app/api/account/workspace/imports/[collectionId]/route";
import { PUT as uploadRoute } from "@/app/api/account/workspace/imports/[collectionId]/versions/[versionId]/route";
import { POST as stageRoute } from "@/app/api/account/workspace/imports/route";
import { stageManifestHash } from "@/lib/account/version-import-repository";
import { readAccountVersions } from "@/lib/account/version-repository";
import {
  loadAccountWorkspace,
  replaceAccountWorkspace,
  resetAccountWorkspace,
} from "@/lib/account/workspace-repository";
import type { CommittedHead } from "@/lib/career/commit";
import type { ArchivedVersion } from "@/lib/career/version-backup";
import { archivedVersion, sizedPdf } from "@/tests/fixtures/versions";
import {
  createSession,
  createUser,
  startTestDatabase,
  type TestDatabase,
} from "@/tests/support/db/database";
import { readyDocument, seedWorkspace } from "@/tests/support/db/releases";
import {
  ACCOUNT_SESSION_HEADER,
  type AccountCollections,
  WORKSPACE_DELETION,
} from "@/types-and-constants/account";

let database: TestDatabase;
const origin = "http://localhost:3000";
beforeAll(async () => {
  vi.stubEnv("DATABASE_URL", "postgresql://isolated-test-database");
  vi.stubEnv("BETTER_AUTH_URL", origin);
  vi.stubEnv(
    "BETTER_AUTH_SECRET",
    "isolated-account-api-secret-with-at-least-32-chars",
  );
  vi.stubEnv("GITHUB_CLIENT_ID", "test-client");
  vi.stubEnv("GITHUB_CLIENT_SECRET", "test-secret");
  database = await startTestDatabase();
});
afterAll(async () => {
  await database?.close();
  vi.unstubAllEnvs();
});

async function owner() {
  const id = await createUser(database.prisma, randomUUID());
  const { cookie, sessionId } = await createSession(database.prisma, id);
  await seedWorkspace(database, id);
  const headers = { cookie, [ACCOUNT_SESSION_HEADER]: sessionId, origin };
  const call = (path: string, method: string, body?: BodyInit) =>
    new Request(origin + path, { method, headers, body });
  const api = {
    collections: async () =>
      (await (
        await collectionsRoute(
          call("/api/account/workspace/collections", "GET"),
        )
      ).json()) as AccountCollections,
    stage: (collectionId: string, versions: ArchivedVersion[]) =>
      stageRoute(
        call(
          "/api/account/workspace/imports",
          "POST",
          JSON.stringify({
            collectionId,
            versions: versions.map(({ metadata }) => metadata),
          }),
        ),
      ),
    upload: (
      collectionId: string,
      { metadata, snapshot, pdf }: ArchivedVersion,
      part: "snapshot" | "pdf",
      body: BodyInit = part === "pdf" ? Uint8Array.from(pdf) : snapshot,
    ) =>
      uploadRoute(
        call(
          `/api/account/workspace/imports/${collectionId}/versions/${metadata.versionId}?part=${part}`,
          "PUT",
          body,
        ),
        {
          params: Promise.resolve({
            collectionId,
            versionId: metadata.versionId,
          }),
        },
      ),
    discard: (collectionId: string) =>
      discardRoute(
        call(`/api/account/workspace/imports/${collectionId}`, "DELETE"),
        { params: Promise.resolve({ collectionId }) },
      ),
  };
  const document = readyDocument("Imported Name");
  const versions = [
    // Differs from the incoming resume's filename; the other predates filenames.
    await archivedVersion(document, "resume", {
      pdfBaseFilename: "Sent to Acme",
    }),
    await archivedVersion(document, "resume", { pdf: sizedPdf(4096) }),
  ];
  const stageAll = async (collectionId = randomUUID()) => {
    expect((await api.stage(collectionId, versions)).status).toBe(200);
    for (const version of versions)
      for (const part of ["snapshot", "pdf"] as const)
        expect((await api.upload(collectionId, version, part)).status).toBe(
          200,
        );
    return {
      collectionId,
      manifestHash: stageManifestHash(versions.map(({ metadata }) => metadata)),
    };
  };
  return { id, api, document, versions, stageAll };
}

const ids = (versions: { versionId: string }[]) =>
  versions.map(({ versionId }) => versionId).sort();

it("adopts a staged collection with exact payloads, keeps the outgoing pair and swaps both on Undo", async () => {
  const { id, api, document, versions, stageAll } = await owner();
  const other = await owner();
  const head = await loadAccountWorkspace(id);
  const staged = await stageAll();
  // Another account cannot write into or discard this stage.
  expect(
    (await other.api.upload(staged.collectionId, versions[0], "pdf")).status,
  ).toBe(409);
  await other.api.discard(staged.collectionId);
  const replaced = await replaceAccountWorkspace(id, {
    operationId: randomUUID(),
    kind: "replace",
    reviewed: head,
    document,
    staged,
    collections: { active: [], previous: null },
  });
  expect(replaced.collectionId).toBe(staged.collectionId);
  const listed = await api.collections();
  expect(ids(listed.active)).toEqual(ids(versions.map((v) => v.metadata)));
  expect(listed.previous).toEqual([]);
  for (const { metadata, pdf, snapshot } of versions) {
    const row = listed.active.find(
      ({ versionId }) => versionId === metadata.versionId,
    )!;
    expect(row).toMatchObject({
      ...metadata,
      collectionId: replaced.collectionId,
    });
    expect(row.pdfBaseFilename).toBe(metadata.pdfBaseFilename);
    expect(
      await readAccountVersions(id, {
        collectionId: replaced.collectionId!,
        versionId: metadata.versionId,
        part: "pdf",
      }),
    ).toEqual(Uint8Array.from(pdf));
    expect(
      await readAccountVersions(id, {
        collectionId: replaced.collectionId!,
        versionId: metadata.versionId,
        part: "snapshot",
      }),
    ).toEqual(JSON.parse(snapshot));
  }
  expect(
    await database.prisma.versionImport.count({ where: { userId: id } }),
  ).toBe(0);
  const restored = await replaceAccountWorkspace(id, {
    operationId: randomUUID(),
    kind: "rollback",
    reviewed: replaced,
    collections: {
      active: listed.active.map(({ versionId }) => versionId).sort(),
      previous: [],
    },
  });
  expect(restored.collectionId).toBe(head.collectionId);
  expect(await api.collections()).toMatchObject({
    active: [],
    previous: ids(versions.map((v) => v.metadata)),
  });
  // Importing the same package again uses a fresh collection with the same version IDs.
  const second = await stageAll();
  const again = await replaceAccountWorkspace(id, {
    operationId: randomUUID(),
    kind: "replace",
    reviewed: restored,
    document,
    staged: second,
  });
  expect(again.collectionId).toBe(second.collectionId);
  expect(ids((await api.collections()).active)).toEqual(
    ids(versions.map((v) => v.metadata)),
  );
  // The superseded copy (the first import) is gone; the outgoing workspace is previous.
  expect(
    await database.prisma.resumeVersion.count({
      where: { userId: id, collectionId: staged.collectionId },
    }),
  ).toBe(0);
});

it("rejects stale reviews, incomplete or altered uploads and superseded stages without changing either pair", async () => {
  const { id, api, document, versions, stageAll } = await owner();
  const head = await loadAccountWorkspace(id);
  const unchanged = async () => {
    const current = await loadAccountWorkspace(id);
    expect(current).toEqual(head);
    expect(
      await database.prisma.accountPreviousWorkspace.count({
        where: { userId: id },
      }),
    ).toBe(0);
  };
  const replace = (extra: object) =>
    replaceAccountWorkspace(id, {
      operationId: randomUUID(),
      kind: "replace",
      reviewed: head as CommittedHead,
      document,
      ...extra,
    });
  const collectionId = randomUUID();
  expect((await api.stage(collectionId, versions)).status).toBe(200);
  expect(
    (
      await api.upload(
        collectionId,
        versions[0],
        "pdf",
        Uint8Array.from(versions[0].pdf),
      )
    ).status,
  ).toBe(409);
  expect(
    (await api.upload(collectionId, versions[0], "snapshot", "{}")).status,
  ).toBe(400);
  await api.upload(collectionId, versions[0], "snapshot");
  const altered = Uint8Array.from(versions[0].pdf);
  altered[20] ^= 1;
  expect(
    (await api.upload(collectionId, versions[0], "pdf", altered)).status,
  ).toBe(400);
  const manifestHash = stageManifestHash(versions.map((v) => v.metadata));
  await expect(
    replace({ staged: { collectionId, manifestHash } }),
  ).rejects.toMatchObject({ code: "conflict" });
  await unchanged();
  // The same identity cannot name different versions.
  expect((await api.stage(collectionId, versions.slice(1))).status).toBe(409);
  // A newer stage supersedes and removes the older one.
  const staged = await stageAll();
  expect(
    await database.prisma.resumeVersion.count({
      where: { userId: id, collectionId },
    }),
  ).toBe(0);
  await expect(
    replace({ staged: { collectionId, manifestHash } }),
  ).rejects.toMatchObject({ code: "conflict" });
  await expect(
    replace({
      staged,
      collections: { active: [randomUUID()], previous: null },
    }),
  ).rejects.toMatchObject({ code: "conflict" });
  await expect(
    replace({ staged, document: readyDocument("Other") }),
  ).resolves.toMatchObject({ collectionId: staged.collectionId });
  // Reset discards any later stage with everything else.
  const late = await stageAll();
  const current = await loadAccountWorkspace(id);
  await resetAccountWorkspace(id, {
    operationId: randomUUID(),
    reviewed: current,
    confirmation: WORKSPACE_DELETION.confirmation,
  });
  expect(
    await database.prisma.versionImport.count({ where: { userId: id } }),
  ).toBe(0);
  await expect(
    replaceAccountWorkspace(id, {
      operationId: randomUUID(),
      kind: "replace",
      reviewed: await loadAccountWorkspace(id),
      document,
      staged: late,
    }),
  ).rejects.toMatchObject({ code: "conflict" });
});

it("rejects staged versions for a resume the incoming workspace lacks", async () => {
  const { id, document, stageAll } = await owner();
  const head = await loadAccountWorkspace(id);
  const staged = await stageAll();
  await expect(
    replaceAccountWorkspace(id, {
      operationId: randomUUID(),
      kind: "import",
      reviewed: head,
      document: { ...document, resumes: [] },
      staged,
    }),
  ).rejects.toMatchObject({ code: "invalid" });
  expect(await loadAccountWorkspace(id)).toEqual(head);
});

it("rejects invalid filenames and staged rows that differ from their manifest", async () => {
  const { id, api, document, versions, stageAll } = await owner();
  const head = await loadAccountWorkspace(id);
  const [version] = versions;
  const invalid = {
    ...version,
    metadata: { ...version.metadata, pdfBaseFilename: "Ana.pdf" },
  };
  expect((await api.stage(randomUUID(), [invalid])).status).toBe(400);
  const { versionId } = version.metadata;
  for (const data of [
    { pdfBaseFilename: "Other" },
    { pdfBaseFilename: null },
    { capturedAt: new Date(0) },
  ]) {
    const staged = await stageAll();
    await database.prisma.resumeVersion.updateMany({
      where: { userId: id, collectionId: staged.collectionId, versionId },
      data,
    });
    await expect(
      replaceAccountWorkspace(id, {
        operationId: randomUUID(),
        kind: "replace",
        reviewed: head,
        document,
        staged,
      }),
    ).rejects.toMatchObject({ code: "conflict" });
  }
  expect(await loadAccountWorkspace(id)).toEqual(head);
});

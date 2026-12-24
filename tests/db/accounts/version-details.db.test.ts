import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, expect, it, vi } from "vitest";

import {
  GET,
  POST,
} from "@/app/api/account/versions/[versionId]/details/route";
import {
  accountResumeOperation,
  reviewAccountResumeDeletion,
} from "@/lib/account/resume-deletion-repository";
import {
  changeAccountVersionDetails,
  readAccountVersionDetails,
} from "@/lib/account/version-details-repository";
import {
  readAccountCollections,
  stageAccountImport,
  stageManifestHash,
  uploadStagedPart,
} from "@/lib/account/version-import-repository";
import {
  accountVersionOperation,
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
} from "@/lib/account/workspace-repository";
import { sha256Hex } from "@/lib/career/output";
import {
  applyVersionDetailChange,
  emptyVersionDetails,
} from "@/lib/career/version-details";
import { freezeResume } from "@/lib/career/versions";
import { archivedVersion } from "@/tests/fixtures/versions";
import {
  createSession,
  createUser,
  queueBehindOwner,
  startTestDatabase,
  type TestDatabase,
} from "@/tests/support/db/database";
import {
  pdf,
  seedWorkspace,
  serverFingerprint,
} from "@/tests/support/db/releases";
import { ACCOUNT_SESSION_HEADER } from "@/types-and-constants/account";
import type {
  VersionDetailChange,
  VersionDetailRequest,
  VersionListItem,
  VersionRequest,
} from "@/types-and-constants/versions";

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
  const head = await loadAccountWorkspace(id);
  const { document, workspaceId, revision, generation } = head;
  const scope = {
    collectionId: head.collectionId!,
    resumeId: "resume",
    workspaceId,
    revision,
    generation,
  };
  const capture = async (title?: string) => {
    const request: VersionRequest = {
      ...scope,
      operationId: randomUUID(),
      snapshotSha256: await sha256Hex(
        freezeResume(document, "resume").snapshot,
      ),
      pdfSha256: await sha256Hex(pdf()),
      fingerprint: serverFingerprint(document),
      ...(title === undefined ? {} : { title }),
    };
    await accountVersionOperation(id, request, pdf());
    return request;
  };
  const change = (
    versionId: string,
    change: VersionDetailChange,
  ): VersionDetailRequest => ({
    ...scope,
    versionId,
    operationId: randomUUID(),
    change,
  });
  const headers = { cookie, [ACCOUNT_SESSION_HEADER]: sessionId, origin };
  const send = (
    { versionId, ...body }: VersionDetailRequest,
    extra: Record<string, string> = {},
  ) =>
    POST(
      new Request(`${origin}/api/account/versions/${versionId}/details`, {
        method: "POST",
        headers: { ...headers, ...extra },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ versionId }) },
    );
  const read = (versionId: string) =>
    GET(
      new Request(
        `${origin}/api/account/versions/${versionId}/details?collectionId=${scope.collectionId}`,
        { headers },
      ),
      { params: Promise.resolve({ versionId }) },
    );
  const list = async () =>
    (await readAccountVersions(id)) as unknown as VersionListItem[];
  return { id, head, scope, capture, change, send, read, list };
}

const note = (body: string, noteId = randomUUID()): VersionDetailChange => ({
  kind: "note-add",
  noteId,
  note: { body, organization: "Acme", usedOn: "2026-12-05" },
});

it("stores the title with its capture receipt and scopes every change to the verified owner", async () => {
  const { id, capture, change, send, read, list } = await owner();
  const other = await owner();
  const request = await capture("Designer · Dec 23");
  const { operationId: versionId } = request;
  expect(await list()).toMatchObject([
    { title: "Designer · Dec 23", titleRevision: 1, noteCount: 0 },
  ]);
  // The title is part of the receipt: another title is another request.
  await expect(
    accountVersionOperation(id, { ...request, title: "Other" }, "check"),
  ).rejects.toMatchObject({ code: "operation_mismatch" });
  expect(await accountVersionOperation(id, request, pdf())).toEqual({
    status: "committed",
  });

  const add = change(versionId, note("Sent"));
  expect((await send(add, { origin: "https://other.test" })).status).toBe(403);
  expect((await send(add, { [ACCOUNT_SESSION_HEADER]: "wrong" })).status).toBe(
    403,
  );
  expect((await other.send(add)).status).toBe(409);
  expect((await other.read(versionId)).status).toBe(404);
  expect(
    (
      await send(
        change(versionId, { kind: "rename", title: " x ", revision: 1 }),
      )
    ).status,
  ).toBe(400);
  const response = await send(add);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const stored = await response.json();
  expect(stored.notes).toMatchObject([
    { body: "Sent", organization: "Acme", usedOn: "2026-12-05", revision: 1 },
  ]);
  expect(stored.notes[0]).not.toHaveProperty("role");
  expect(await (await read(versionId)).json()).toEqual(stored);
  const [row] = await list();
  expect(row).toMatchObject({ noteCount: 1, detailRevision: 2 });
  expect(JSON.stringify(row)).not.toContain("Sent");
});

it("replays an unanswered change once, even after later edits and deletion", async () => {
  const { id, capture, change, list } = await owner();
  const { operationId: versionId } = await capture("Title");
  const noteId = randomUUID();
  const add = change(versionId, note("First", noteId));
  await changeAccountVersionDetails(id, add);
  const edit = change(versionId, {
    kind: "note-edit",
    noteId,
    revision: 1,
    note: { body: "Second" },
  });
  const edited = await changeAccountVersionDetails(id, edit);
  expect(edited.notes).toEqual([
    expect.objectContaining({ body: "Second", revision: 2 }),
  ]);
  expect(edited.notes[0]).not.toHaveProperty("organization");
  expect(await changeAccountVersionDetails(id, add)).toEqual(edited);
  expect(await changeAccountVersionDetails(id, edit)).toEqual(edited);
  await expect(
    changeAccountVersionDetails(id, { ...edit, change: add.change }),
  ).rejects.toMatchObject({ code: "operation_mismatch" });
  await changeAccountVersionDetails(
    id,
    change(versionId, { kind: "note-delete", noteId, revision: 2 }),
  );
  // A delayed copy of the first request cannot bring the note back.
  expect((await changeAccountVersionDetails(id, add)).notes).toEqual([]);
  expect((await list())[0].noteCount).toBe(0);
});

it("serializes concurrent edits: different notes both commit, the same note conflicts", async () => {
  const { id, capture, change } = await owner();
  const { operationId: versionId } = await capture("Title");
  const [a, b] = [randomUUID(), randomUUID()];
  for (const noteId of [a, b])
    await changeAccountVersionDetails(
      id,
      change(versionId, note("Old", noteId)),
    );
  const edit = (noteId: string, body: string) =>
    changeAccountVersionDetails(
      id,
      change(versionId, {
        kind: "note-edit",
        noteId,
        revision: 1,
        note: { body },
      }),
    );
  const results = await queueBehindOwner(database, id, [
    () => edit(a, "A"),
    () => edit(b, "B"),
    () => edit(a, "Late"),
    () =>
      changeAccountVersionDetails(
        id,
        change(versionId, { kind: "rename", title: "New", revision: 1 }),
      ),
  ]);
  expect(results.map(({ status }) => status)).toEqual([
    "fulfilled",
    "fulfilled",
    "rejected",
    "fulfilled",
  ]);
  expect(results[2]).toMatchObject({ reason: { code: "conflict" } });
  const details = await readAccountVersionDetails(id, {
    collectionId: change(versionId, note("")).collectionId,
    versionId,
  });
  expect(details.title).toBe("New");
  expect(details.notes.map(({ body }) => body).sort()).toEqual(["A", "B"]);
});

it("keeps the capture, its PDF and its public response exact through title and note changes", async () => {
  const { id, head, capture, change, list } = await owner();
  const { operationId: versionId, collectionId } = await capture("Title");
  const key = { collectionId, versionId };
  const { list: shares } = await shareAccountVersion(id, {
    operationId: randomUUID(),
    ...key,
  });
  const frozen = async () => {
    const [{ title, titleRevision, noteCount, detailRevision, ...metadata }] =
      await list();
    void [title, titleRevision, noteCount, detailRevision];
    return {
      metadata,
      snapshot: await readAccountVersions(id, { ...key, part: "snapshot" }),
      pdf: await readAccountVersions(id, { ...key, part: "pdf" }),
      served: (await readSharedVersionPdf(shares.shares[0].token))?.pdf,
      head: await loadAccountWorkspace(id),
    };
  };
  const before = await frozen();
  await changeAccountVersionDetails(
    id,
    change(versionId, { kind: "rename", title: "Renamed", revision: 1 }),
  );
  await changeAccountVersionDetails(id, change(versionId, note("Private")));
  expect(await frozen()).toEqual(before);
  expect(before.head).toEqual(head);
});

it("carries details through resume deletion, Undo and replacement, and deletes them with the version", async () => {
  const { id, head, scope, capture, change, list } = await owner();
  const { operationId: versionId } = await capture("Kept");
  const add = change(versionId, note("Kept note"));
  const details = await changeAccountVersionDetails(id, add);
  const { request } = await reviewAccountResumeDeletion(id, "resume/resume");
  const deletionId = randomUUID();
  const { head: deleted } = await accountResumeOperation(
    id,
    { ...request, operationId: deletionId },
    "commit",
  );
  // A change reviewed before the deletion cannot reach the hidden version.
  await expect(
    changeAccountVersionDetails(id, change(versionId, note("Late"))),
  ).rejects.toMatchObject({ code: "conflict" });
  const { head: restored } = await accountResumeOperation(
    id,
    {
      kind: "resume-restore",
      operationId: randomUUID(),
      deletionId,
      workspaceId: request.workspaceId,
      collectionId: request.collectionId,
      generation: request.generation,
      revision: deleted.revision,
      scope: request.scope,
    },
    "commit",
  );
  const key = { collectionId: scope.collectionId, versionId };
  expect(await readAccountVersionDetails(id, key)).toEqual(details);

  // A full copy, as an import stages it, adopts the same title and notes.
  const version = await archivedVersion(head.document, "resume");
  version.metadata.details = details;
  const stage = randomUUID();
  await stageAccountImport(id, stage, [version.metadata]);
  const bytes = (value: Uint8Array) => Uint8Array.from(value);
  const upload = (part: "snapshot" | "pdf", value: Uint8Array) =>
    uploadStagedPart(id, stage, version.metadata.versionId, part, bytes(value));
  await upload("snapshot", new TextEncoder().encode(version.snapshot));
  await upload("pdf", version.pdf);
  const replaced = await replaceAccountWorkspace(id, {
    operationId: randomUUID(),
    kind: "replace",
    reviewed: restored,
    document: head.document,
    staged: {
      collectionId: stage,
      manifestHash: stageManifestHash([version.metadata]),
    },
  });
  expect(
    await readAccountVersionDetails(id, {
      collectionId: stage,
      versionId: version.metadata.versionId,
    }),
  ).toEqual(details);
  await expect(readAccountVersionDetails(id, key)).rejects.toMatchObject({
    code: "not_found",
  });
  const back = await replaceAccountWorkspace(id, {
    operationId: randomUUID(),
    kind: "rollback",
    reviewed: replaced,
  });
  expect(await readAccountVersionDetails(id, key)).toEqual(details);
  expect((await list())[0]).toMatchObject({ title: "Kept", noteCount: 1 });

  await deleteAccountVersion(id, {
    ...key,
    resumeId: "resume",
    workspaceId: back.workspaceId,
    generation: back.generation,
    revision: back.revision,
  });
  const where = { userId: id, ...key };
  expect(await database.prisma.versionDetail.count({ where })).toBe(0);
  expect(await database.prisma.versionNote.count({ where })).toBe(0);
});

it("enforces the collection budget across versions and refuses an import above it", async () => {
  const { id, head, capture, change } = await owner();
  const versions = [
    (await capture("One")).operationId,
    (await capture("Two")).operationId,
    // Captured before titles existed: no details row until its first change.
    (await capture()).operationId,
  ];
  // Six UTF-8 bytes of JSON per character reach the budget in 22 notes.
  const body = String.fromCharCode(1).repeat(3_999) + "x";
  let stored = 0;
  const add = (index: number) =>
    changeAccountVersionDetails(id, change(versions[index % 3], note(body)));
  await expect(
    (async () => {
      for (; stored < 40; stored++) await add(stored);
    })(),
  ).rejects.toMatchObject({ code: "quota_exceeded" });
  expect(stored).toBe(21);
  const sum = await database.prisma.versionDetail.aggregate({
    where: { userId: id },
    _sum: { bytes: true },
  });
  expect(sum._sum.bytes).toBeLessThanOrEqual(512 * 1024);

  const version = await archivedVersion(head.document, "resume");
  let details = emptyVersionDetails();
  for (let index = 0; index < 22; index++)
    details = applyVersionDetailChange(
      details,
      note(body),
      new Date(index).toISOString(),
    );
  await expect(
    stageAccountImport(id, randomUUID(), [{ ...version.metadata, details }]),
  ).rejects.toMatchObject({ code: "invalid" });
});

it("reports a new detail revision to an account export and prunes only expired change receipts", async () => {
  const { id, capture, change } = await owner();
  const captured = await capture("Title");
  const { operationId: versionId } = captured;
  const revision = async () =>
    (await readAccountCollections(id)).active[0].detailRevision;
  expect(await revision()).toBe(1);
  const first = change(versionId, note("During export"));
  await changeAccountVersionDetails(id, first);
  expect(await revision()).toBe(2);
  await database.prisma.versionReceipt.update({
    where: {
      userId_operationId: { userId: id, operationId: first.operationId },
    },
    data: { expiresAt: new Date(0) },
  });
  const second = change(versionId, note("Later"));
  await changeAccountVersionDetails(id, second);
  const receipts = await database.prisma.versionReceipt.findMany({
    where: { userId: id },
    select: { operationId: true },
  });
  expect(receipts.map(({ operationId }) => operationId).sort()).toEqual(
    [captured.operationId, second.operationId].sort(),
  );
});

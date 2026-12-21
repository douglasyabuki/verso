import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { DELETE as deleteVersion } from "@/app/api/account/versions/[versionId]/route";
import {
  DELETE,
  GET,
  PATCH,
  POST,
} from "@/app/api/account/workspace/resumes/route";
import { readPublicPdf, revokeLink } from "@/lib/account/release-repository";
import {
  accountResumeOperation,
  reviewAccountResumeDeletion,
} from "@/lib/account/resume-deletion-repository";
import {
  accountVersionOperation,
  readAccountVersions,
} from "@/lib/account/version-repository";
import {
  commitAccountSave,
  loadAccountWorkspace,
  replaceAccountWorkspace,
  resetAccountWorkspace,
} from "@/lib/account/workspace-repository";
import { scopeFingerprint } from "@/lib/career/commit";
import { sha256Hex } from "@/lib/career/output";
import type {
  ResumeDeleteRequest,
  ResumeRestoreRequest,
} from "@/lib/career/resume-deletion";
import { freezeResume } from "@/lib/career/versions";
import {
  createSession,
  createUser,
  startTestDatabase,
  type TestDatabase,
} from "@/tests/support/db/database";
import {
  pdf,
  publishLegacy,
  releaseMetadata,
  seedWorkspace,
  serverFingerprint,
} from "@/tests/support/db/releases";
import {
  ACCOUNT_SESSION_HEADER,
  WORKSPACE_DELETION,
} from "@/types-and-constants/account";

const ORIGIN = "http://localhost:3000";
const scope = "resume/resume";
let database: TestDatabase;

beforeAll(async () => {
  vi.stubEnv("DATABASE_URL", "postgresql://isolated-test-database");
  vi.stubEnv("BETTER_AUTH_URL", ORIGIN);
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
  await seedWorkspace(database, id);
  const load = () => loadAccountWorkspace(id);
  const capture = async (title: string) => {
    const head = await load();
    const bytes = pdf(title);
    const request = {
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
    await accountVersionOperation(id, request, bytes);
    return request;
  };
  const publish = async (title: string) => {
    const { list, linkId } = await publishLegacy(
      database,
      id,
      releaseMetadata(await load()),
      pdf(title),
    );
    return list.links.find((link) => link.id === linkId)!;
  };
  const save = async (target: string, baseline: unknown, values: unknown) => {
    const { workspaceId, generation, revision } = await load();
    const change = {
      id: randomUUID(),
      workspaceId,
      generation,
      scope: target,
      baseline,
      values,
    };
    return commitAccountSave(id, {
      ...change,
      knownRevision: revision,
      fingerprint: scopeFingerprint(change),
    });
  };
  const review = async () => {
    const result = await reviewAccountResumeDeletion(id, scope);
    const request: ResumeDeleteRequest = {
      ...result.request,
      operationId: randomUUID(),
    };
    return { ...result, request };
  };
  const restore = async (deletionId: string): Promise<ResumeRestoreRequest> => {
    const head = await load();
    return {
      kind: "resume-restore",
      operationId: randomUUID(),
      deletionId,
      workspaceId: head.workspaceId,
      collectionId: head.collectionId!,
      generation: head.generation,
      revision: head.revision,
      scope,
    };
  };
  const versions = async () =>
    (await readAccountVersions(id)) as { versionId: string }[];
  return { id, load, capture, publish, save, review, restore, versions };
}

it("requires renewed confirmation for a same-count change, then deletes and restores the exact bundle", async () => {
  const user = await owner();
  const first = await user.capture("first");
  await user.capture("second");
  const link = await user.publish("public");
  const stale = await user.review();
  expect(stale.impact).toMatchObject({
    name: "Application",
    latest: [link.id],
    kept: [],
    undo: true,
  });
  expect(stale.impact.versions).toHaveLength(2);
  expect(stale.impact.pinned).toHaveLength(1);

  const session = await createSession(database.prisma, user.id);
  const removal = await deleteVersion(
    new Request(`${ORIGIN}/api/account/versions/${first.operationId}`, {
      method: "DELETE",
      headers: {
        cookie: session.cookie,
        [ACCOUNT_SESSION_HEADER]: session.sessionId,
        origin: ORIGIN,
      },
      body: JSON.stringify({
        collectionId: first.collectionId,
        workspaceId: first.workspaceId,
        generation: first.generation,
        revision: first.revision,
        resumeId: first.resumeId,
      }),
    }),
    { params: Promise.resolve({ versionId: first.operationId }) },
  );
  expect(removal.status).toBe(200);
  await user.capture("third");
  await expect(
    accountResumeOperation(user.id, stale.request, "commit"),
  ).rejects.toMatchObject({ code: "conflict" });
  expect(await user.versions()).toHaveLength(2);
  expect(await readPublicPdf(link.token)).not.toBeNull();

  const listed = await user.versions();
  const { request, impact } = await user.review();
  const before = await user.load();
  // An unrelated Save between review and confirmation does not conflict.
  await user.save("summary", before.document.summary, {
    ...before.document.summary,
    wording: { "en-US": "Later" },
  });
  const pending = {
    ...first,
    operationId: randomUUID(),
    revision: before.revision,
  };
  const deleted = await accountResumeOperation(user.id, request, "commit");
  expect(deleted).toMatchObject({ status: "committed", retained: true });
  expect(deleted.head.document.resumes).toEqual([]);
  expect(await user.versions()).toEqual([]);
  expect(await readPublicPdf(link.token)).toBeNull();
  expect(await readPublicPdf(link.token, 1)).toBeNull();

  const retry = await accountResumeOperation(user.id, request, "commit");
  expect(retry.head.revision).toBe(deleted.head.revision);
  await expect(
    accountResumeOperation(
      user.id,
      { ...request, review: "0".repeat(64) },
      "commit",
    ),
  ).rejects.toMatchObject({ code: "operation_mismatch" });

  const undo = await user.restore(request.operationId);
  const restored = await accountResumeOperation(user.id, undo, "commit");
  expect(restored.head.document.resumes).toEqual(before.document.resumes);
  expect(restored.head.document.summary.wording["en-US"]).toBe("Later");
  expect(await user.versions()).toEqual(listed);
  const bytes = await readAccountVersions(user.id, {
    collectionId: before.collectionId!,
    versionId: impact.versions[0],
    part: "pdf",
  });
  expect([pdf("second"), pdf("third")]).toContainEqual(
    new Uint8Array(bytes as Uint8Array),
  );
  expect(await readPublicPdf(link.token)).toBeNull();
  expect(await readPublicPdf(link.token, 1)).toBeNull();

  // A capture and a deletion prepared for the earlier lifetime stay fenced.
  await expect(
    accountVersionOperation(user.id, pending, pdf("first")),
  ).rejects.toMatchObject({ code: "conflict" });
  await expect(
    accountResumeOperation(
      user.id,
      { ...request, operationId: randomUUID() },
      "commit",
    ),
  ).rejects.toMatchObject({ code: "conflict" });
});

it("derives the owner from the session and never commits a retired request", async () => {
  const user = await owner();
  await user.capture("private");
  const { request } = await user.review();
  const client = async (id: string, headers: Record<string, string> = {}) => {
    const { cookie, sessionId } = await createSession(database.prisma, id);
    return (
      method: "GET" | "POST" | "PATCH" | "DELETE",
      body?: unknown,
      query = "",
    ) =>
      ({ GET, POST, PATCH, DELETE })[method](
        new Request(`${ORIGIN}/api/account/workspace/resumes${query}`, {
          method,
          headers: {
            cookie,
            [ACCOUNT_SESSION_HEADER]: sessionId,
            origin: ORIGIN,
            ...headers,
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        }),
      );
  };
  const other = await owner();
  const stranger = await client(other.id);
  const foreign = await client(user.id, { origin: "https://other.test" });
  const send = await client(user.id);
  const reviewed = await stranger("GET", undefined, `?scope=${scope}`);
  expect((await reviewed.json()).impact.versions).toEqual([]);
  expect((await send("GET", undefined, "?scope=summary")).status).toBe(400);
  expect((await stranger("POST", request)).status).toBe(409);
  expect((await foreign("POST", request)).status).toBe(403);
  expect(await user.versions()).toHaveLength(1);

  expect(await (await send("DELETE", request)).json()).toMatchObject({
    status: "cancelled",
  });
  const late = await send("POST", request);
  expect(late.status).toBe(409);
  expect(await late.json()).toMatchObject({ code: "deletion_cancelled" });
  expect(await user.versions()).toHaveLength(1);

  const { request: fresh } = await user.review();
  expect((await send("POST", fresh)).status).toBe(200);
  await stranger("PATCH", { deletionIds: [fresh.operationId] });
  expect(
    await database.prisma.resumeVersion.count({ where: { userId: user.id } }),
  ).toBe(1);
  expect(
    (await send("PATCH", { deletionIds: [fresh.operationId] })).status,
  ).toBe(200);
  expect(
    await database.prisma.versionPdf.count({ where: { userId: user.id } }),
  ).toBe(0);
  await expect(
    accountResumeOperation(
      user.id,
      await user.restore(fresh.operationId),
      "commit",
    ),
  ).rejects.toMatchObject({ code: "not_found" });
  expect((await user.load()).document.resumes).toEqual([]);
});

it("requires a review when an ordinary Save would orphan versions or public URLs", async () => {
  const user = await owner();
  const [resume] = (await user.load()).document.resumes;
  const link = await user.publish("public");
  await expect(user.save(scope, resume, null)).rejects.toMatchObject({
    code: "review_required",
  });
  const { request } = await user.review();
  await accountResumeOperation(user.id, request, "commit");
  expect(await readPublicPdf(link.token)).toBeNull();

  // Nothing is affected once the links are gone, so an ordinary Undo and Redo apply.
  await user.save(scope, null, resume);
  await user.save(scope, resume, null);
  expect((await user.load()).document.resumes).toEqual([]);
});

it("revokes an imported resume's old URLs only from the workspace that published them", async () => {
  const user = await owner();
  const original = await user.load();
  await user.publish("pinned");
  const link = await user.publish("latest");
  const exact = async () => {
    expect((await readPublicPdf(link.token))?.pdf).toEqual(pdf("latest"));
    expect((await readPublicPdf(link.token, 1))?.pdf).toEqual(pdf("pinned"));
  };
  const imported = await replaceAccountWorkspace(user.id, {
    operationId: randomUUID(),
    reviewed: original,
    document: original.document,
    kind: "import",
  });
  expect(imported.collectionId).not.toBe(original.collectionId);
  const copy = await user.review();
  expect(copy.impact).toMatchObject({
    latest: [],
    pinned: [],
    kept: [link.id],
  });
  await accountResumeOperation(user.id, copy.request, "commit");
  await exact();

  await replaceAccountWorkspace(user.id, {
    operationId: randomUUID(),
    reviewed: await user.load(),
    kind: "rollback",
  });
  await user.capture("kept");
  const { request, impact } = await user.review();
  expect(impact.latest).toEqual([link.id]);
  expect([...impact.pinned].sort()).toEqual(
    link.releases.map(({ id }) => id).sort(),
  );
  await accountResumeOperation(user.id, request, "commit");
  expect(await readPublicPdf(link.token)).toBeNull();
  await accountResumeOperation(
    user.id,
    await user.restore(request.operationId),
    "commit",
  );
  expect(await user.versions()).toHaveLength(1);
  expect(await readPublicPdf(link.token)).toBeNull();
  expect(await readPublicPdf(link.token, 1)).toBeNull();
  expect(await readPublicPdf(link.token, 2)).toBeNull();
});

it("keeps a link serving two collections live through Delete resume in either one", async () => {
  const user = await owner();
  const original = await user.load();
  await user.publish("first collection");
  await replaceAccountWorkspace(user.id, {
    operationId: randomUUID(),
    reviewed: original,
    document: original.document,
    kind: "import",
  });
  const link = await user.publish("second collection");
  const live = async () => {
    expect((await readPublicPdf(link.token))?.pdf).toEqual(
      pdf("second collection"),
    );
    expect((await readPublicPdf(link.token, 1))?.pdf).toEqual(
      pdf("first collection"),
    );
  };
  for (const collection of ["second", "first"]) {
    const { request, impact } = await user.review();
    expect(impact, collection).toMatchObject({
      latest: [],
      pinned: [],
      kept: [link.id],
    });
    await accountResumeOperation(user.id, request, "commit");
    await live();
    // Undo the import, so the next pass deletes the resume from the first collection.
    if (collection === "second")
      await replaceAccountWorkspace(user.id, {
        operationId: randomUUID(),
        reviewed: await user.load(),
        kind: "rollback",
      });
  }
  await revokeLink(user.id, link.id);
  expect(await readPublicPdf(link.token)).toBeNull();
  expect(await readPublicPdf(link.token, 1)).toBeNull();
});

it("keeps links that serve another collection or cannot be attributed", async () => {
  const mixed = await owner();
  const original = await mixed.load();
  await mixed.publish("first collection");
  await replaceAccountWorkspace(mixed.id, {
    operationId: randomUUID(),
    reviewed: original,
    document: original.document,
    kind: "import",
  });
  const unverified = await owner();
  const links = [
    {
      user: mixed,
      link: await mixed.publish("second collection"),
      latest: "second collection",
      first: "first collection",
    },
    {
      user: unverified,
      link: await unverified.publish("unverified"),
      latest: "unverified",
      first: "unverified",
    },
  ];
  await database.prisma.publicRelease.updateMany({
    where: { linkId: links[1].link.id },
    data: { collectionId: null, workspaceId: randomUUID() },
  });
  for (const { user, link, latest, first } of links) {
    const { request, impact } = await user.review();
    expect(impact).toMatchObject({ latest: [], pinned: [], kept: [link.id] });
    await accountResumeOperation(user.id, request, "commit");
    expect((await readPublicPdf(link.token))?.pdf).toEqual(pdf(latest));
    expect((await readPublicPdf(link.token, 1))?.pdf).toEqual(pdf(first));
    // Settings can still revoke a link that deletion leaves live.
    await revokeLink(user.id, link.id);
    expect(await readPublicPdf(link.token)).toBeNull();
  }
});

it("clears retained deletions with the workspace and attributes existing releases on migration", async () => {
  const user = await owner();
  await user.capture("private");
  const link = await user.publish("public");
  const { collectionId } = await user.load();
  const collection = () =>
    database.prisma.publicRelease.findFirstOrThrow({
      where: { linkId: link.id },
      select: { collectionId: true },
    });
  await database.prisma.publicRelease.updateMany({
    where: { linkId: link.id },
    data: { collectionId: null },
  });
  const migration = await readFile(
    "prisma/migrations/20261220000002_resume_deletion/migration.sql",
    "utf8",
  );
  const backfill = migration
    .split(";")
    .filter((statement) => /^UPDATE /m.test(statement));
  expect(backfill.length).toBeGreaterThan(0);
  for (const statement of backfill)
    await database.prisma.$executeRawUnsafe(statement);
  expect((await collection()).collectionId).toBe(collectionId);

  const { request } = await user.review();
  await accountResumeOperation(user.id, request, "commit");
  await resetAccountWorkspace(user.id, {
    operationId: randomUUID(),
    reviewed: await user.load(),
    confirmation: WORKSPACE_DELETION.confirmation,
  });
  const where = { userId: user.id };
  expect(await database.prisma.resumeDeletion.count({ where })).toBe(0);
  expect(await database.prisma.versionPdf.count({ where })).toBe(0);
});

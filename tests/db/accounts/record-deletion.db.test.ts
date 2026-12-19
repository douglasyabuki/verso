import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, expect, it, vi } from "vitest";

import {
  DELETE,
  PATCH,
  POST,
} from "@/app/api/account/workspace/operations/route";
import { servePublicPdf } from "@/lib/account/public-pdf";
import { createRelease } from "@/lib/account/release-repository";
import {
  accountOperationStatus,
  commitAccountSave,
  loadAccountWorkspace,
  pruneAccountOperations,
} from "@/lib/account/workspace-repository";
import { type CommittedHead, scopeFingerprint } from "@/lib/career/commit";
import { readScope } from "@/lib/career/model";
import {
  type RecordDeleteRequest,
  recordDigest,
  type RecordHistoryRequest,
  reviewRecordDeletion,
} from "@/lib/career/record-deletion";
import {
  createSession,
  createUser,
  startTestDatabase,
  type TestDatabase,
} from "@/tests/support/db/database";
import {
  pdf,
  releaseMetadata,
  seedWorkspace,
} from "@/tests/support/db/releases";
import {
  ACCOUNT_SESSION_HEADER,
  type AccountSaveRequest,
} from "@/types-and-constants/account";

const origin = "http://localhost:3000";
let database: TestDatabase;

beforeAll(async () => {
  vi.stubEnv("DATABASE_URL", "postgresql://isolated-test-database");
  vi.stubEnv("BETTER_AUTH_URL", origin);
  vi.stubEnv(
    "BETTER_AUTH_SECRET",
    "isolated-record-delete-secret-with-32-plus-chars",
  );
  vi.stubEnv("GITHUB_CLIENT_ID", "test-client");
  vi.stubEnv("GITHUB_CLIENT_SECRET", "test-secret");
  database = await startTestDatabase();
});

afterAll(async () => {
  await database?.close();
  vi.unstubAllEnvs();
});

async function owner(published = false) {
  const id = await createUser(database.prisma, randomUUID());
  const { cookie, sessionId } = await createSession(database.prisma, id);
  const head = published
    ? await seedWorkspace(database, id)
    : await loadAccountWorkspace(id);
  const target = { kind: "section", id: head.document.sections[0].id } as const;
  const review = (await reviewRecordDeletion(head, target, randomUUID()))!;
  const send = (
    method: "POST" | "PATCH" | "DELETE",
    body: RecordDeleteRequest | RecordHistoryRequest = review.request,
  ) =>
    ({ POST, PATCH, DELETE })[method](
      new Request(`${origin}/api/account/workspace/operations`, {
        method,
        body: JSON.stringify(body),
        headers: { origin, cookie, [ACCOUNT_SESSION_HEADER]: sessionId },
      }),
    );
  return { id, head, target, ...review, send };
}

function summarySave(head: CommittedHead): AccountSaveRequest {
  const baseline = head.document.summary;
  const body = {
    workspaceId: head.workspaceId,
    generation: head.generation,
    scope: "summary",
    baseline,
    values: { ...baseline, wording: { "en-US": "Concurrent unrelated Save" } },
  };
  return {
    ...body,
    id: randomUUID(),
    fingerprint: scopeFingerprint(body),
    knownRevision: head.revision,
  };
}

it("replays Delete after Undo and full receipt pruning while the compact marker still protects it", async () => {
  const { id, request, send, head, target, inverse } = await owner(true);
  const release = await createRelease(
    id,
    releaseMetadata(head),
    pdf("retained"),
  );
  const token = release.list.links[0].token;
  expect((await send("POST")).status).toBe(200);
  const removed = await loadAccountWorkspace(id);
  expect(removed.document.sections.some(({ id }) => id === target.id)).toBe(
    false,
  );
  const undo = {
    kind: "record-undo",
    operationId: randomUUID(),
    deletionId: request.operationId,
    target,
    inverse,
    workspaceId: head.workspaceId,
    revision: removed.revision,
    generation: head.generation,
  } satisfies RecordHistoryRequest;
  expect((await send("POST", undo)).status).toBe(200);
  const restored = await loadAccountWorkspace(id);
  expect(restored.document).toEqual(head.document);
  expect(await pruneAccountOperations(id, 0, 0)).toBeGreaterThan(0);
  expect(
    await database.prisma.accountOperation.findUnique({
      where: {
        userId_operationId: { userId: id, operationId: request.operationId },
      },
    }),
  ).toBeNull();
  expect(await accountOperationStatus(id, request.operationId)).toMatchObject({
    status: "committed",
    kind: "record-delete",
    requestHash: await recordDigest(request),
  });
  expect((await send("POST")).status).toBe(200);
  expect((await send("PATCH")).status).toBe(200);
  expect(await loadAccountWorkspace(id)).toEqual(restored);
  expect((await servePublicPdf(token)).status).toBe(200);
});

it("rejects a deliberately missing-marker retry on an advanced head, then fences delayed delivery after retirement", async () => {
  const { id, head, request, send, target } = await owner();
  // Replay fixture: simulate an unknown attempt with its full receipt and compact marker both unavailable.
  expect((await send("POST")).status).toBe(200);
  await database.prisma.$transaction(async (tx) => {
    await tx.accountOperation.deleteMany({
      where: {
        userId: id,
        operationId: {
          in: [request.operationId, `career-record/${request.operationId}`],
        },
      },
    });
    await tx.accountWorkspace.update({
      where: { userId: id },
      data: {
        document: JSON.parse(JSON.stringify(head.document)),
        revision: { increment: 1 },
      },
    });
  });
  const advanced = await loadAccountWorkspace(id);
  expect(readScope(advanced.document, `section/${target.id}`)).toBeDefined();
  expect(await accountOperationStatus(id, request.operationId)).toEqual({
    status: "unknown",
  });
  expect((await send("PATCH")).status).toBe(409);
  expect(await loadAccountWorkspace(id)).toEqual(advanced);
  expect(await (await send("DELETE")).json()).toMatchObject({
    status: "cancelled",
  });
  await pruneAccountOperations(id, 0, 0);
  for (const method of ["POST", "PATCH"] as const) {
    const response = await send(method);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "deletion_cancelled" });
  }
  expect(await loadAccountWorkspace(id)).toEqual(advanced);
});

it("commits the same review over an unrelated Save but rejects a changed target", async () => {
  const valid = await owner();
  await commitAccountSave(valid.id, summarySave(valid.head));
  expect((await valid.send("POST")).status).toBe(200);
  expect(
    (await loadAccountWorkspace(valid.id)).document.summary.wording,
  ).toEqual({ "en-US": "Concurrent unrelated Save" });

  const stale = await owner();
  const baseline = readScope(stale.head.document, `section/${stale.target.id}`);
  const body = {
    ...summarySave(stale.head),
    scope: `section/${stale.target.id}`,
    baseline,
    values: { ...(baseline as object), name: "Renamed while reviewing" },
  };
  await commitAccountSave(stale.id, {
    ...body,
    fingerprint: scopeFingerprint(body),
  });
  expect((await stale.send("POST")).status).toBe(409);
});

it.skipIf(!process.env.VERSO_TEST_POSTGRES_URL)(
  "rechecks the retry fence after a racing Save releases the PostgreSQL owner lock",
  async () => {
    const { id, head, send, target } = await owner();
    const control = database.control!;
    const waiting = () =>
      expect.poll(
        async () => {
          await control.query("SELECT pg_stat_clear_snapshot()");
          const locks = await control.query(
            "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'",
          );
          return locks.rows[0].n;
        },
        { timeout: 6000 },
      );
    await control.query("BEGIN");
    await control.query('SELECT id FROM "user" WHERE id = $1 FOR UPDATE', [id]);
    let save;
    let retry;
    try {
      save = commitAccountSave(id, summarySave(head));
      await waiting().toBe(1);
      retry = send("PATCH");
      await waiting().toBe(2);
    } finally {
      await control.query("ROLLBACK");
      await save;
    }
    expect((await retry)?.status).toBe(409);
    const advanced = await loadAccountWorkspace(id);
    expect(advanced.revision).toBe(head.revision + 1);
    expect(advanced.document.sections.some(({ id }) => id === target.id)).toBe(
      true,
    );
    expect(await (await send("DELETE")).json()).toMatchObject({
      status: "cancelled",
    });
    await pruneAccountOperations(id, 0, 0);
    expect((await send("POST")).status).toBe(409);
    expect((await send("PATCH")).status).toBe(409);
    expect(await loadAccountWorkspace(id)).toEqual(advanced);
  },
);

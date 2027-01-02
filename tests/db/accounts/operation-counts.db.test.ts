import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { GET as listReleases } from "@/app/api/account/releases/route";
import {
  GET as readDetails,
  POST as changeDetails,
} from "@/app/api/account/versions/[versionId]/details/route";
import { GET as listVersions } from "@/app/api/account/versions/route";
import { DELETE as stopSharing } from "@/app/api/account/versions/shares/[shareId]/route";
import { POST as share } from "@/app/api/account/versions/shares/route";
import { POST as save } from "@/app/api/account/workspace/operations/route";
import { POST as reset } from "@/app/api/account/workspace/reset/route";
import { GET as workspace } from "@/app/api/account/workspace/route";
import { GET as pinnedPdf } from "@/app/pdf/[token]/[number]/route";
import { GET as latestPdf } from "@/app/pdf/[token]/route";
import { GET as sharedPdf } from "@/app/pdf/v/[token]/route";
import { type CommittedHead, scopeFingerprint } from "@/lib/career/commit";
import { readScope } from "@/lib/career/model";
import {
  createSession,
  createUser,
  startTestDatabase,
  type TestDatabase,
} from "@/tests/support/db/database";
import {
  captureVersion,
  pdf,
  publishLegacy,
  releaseMetadata,
  seedWorkspace,
} from "@/tests/support/db/releases";
import { ACCOUNT_SESSION_HEADER } from "@/types-and-constants/account";
import type { ShareVersionResponse } from "@/types-and-constants/releases";

vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => {},
}));

const ORIGIN = "http://localhost:3000";

let database: TestDatabase;

beforeAll(async () => {
  vi.stubEnv("DATABASE_URL", "postgresql://isolated-test-database");
  vi.stubEnv("BETTER_AUTH_URL", ORIGIN);
  vi.stubEnv(
    "BETTER_AUTH_SECRET",
    "isolated-operation-count-secret-with-32-chars",
  );
  vi.stubEnv("GITHUB_CLIENT_ID", "test-client");
  vi.stubEnv("GITHUB_CLIENT_SECRET", "test-secret");
  database = await startTestDatabase();
});

afterAll(async () => {
  await database?.close();
  vi.unstubAllEnvs();
});

/** Count Prisma-issued SQL statements by kind. Transaction control is not
 * reported as a query event by the driver adapter. */
function summarize(queries: string[]) {
  const kinds = queries
    .map((query) => query.trim().split(/\s+/)[0].toUpperCase())
    .filter((kind) => !["BEGIN", "COMMIT", "ROLLBACK"].includes(kind));
  return {
    total: kinds.length,
    reads: kinds.filter((kind) => kind === "SELECT").length,
    writes: kinds.filter((kind) => kind !== "SELECT").length,
  };
}

// These counts are measurements recorded as regression bounds. One HTTP request
// is not one billable operation; reverify billing against the selected plan.
it("records database statements for session checks, loads, Saves, and retries", async () => {
  const userId = await createUser(database.prisma, randomUUID());
  const client = await createSession(database.prisma, userId);
  const headers = {
    cookie: client.cookie,
    [ACCOUNT_SESSION_HEADER]: client.sessionId,
  };
  const get = () =>
    workspace(new Request(`${ORIGIN}/api/account/workspace`, { headers }));

  database.queries.take();
  const head = (await (await get()).json()) as CommittedHead;
  const firstLoad = summarize(database.queries.take());

  await get();
  const load = summarize(database.queries.take());

  const check = (known: CommittedHead) =>
    workspace(
      new Request(
        `${ORIGIN}/api/account/workspace?${new URLSearchParams({
          workspaceId: known.workspaceId,
          revision: String(known.revision),
          generation: String(known.generation),
        })}`,
        { headers },
      ),
    );
  expect(await (await check(head)).json()).toMatchObject({ unchanged: true });
  const unchangedCheck = summarize(database.queries.take());

  const baseline = [...(readScope(head.document, "sections") as string[])];
  const content = {
    workspaceId: head.workspaceId,
    generation: head.generation,
    scope: "sections",
    baseline,
    values: [...baseline].reverse(),
  };
  const body = {
    id: randomUUID(),
    ...content,
    fingerprint: scopeFingerprint(content),
    knownRevision: head.revision,
  };
  const post = () =>
    save(
      new Request(`${ORIGIN}/api/account/workspace/operations`, {
        method: "POST",
        headers: { ...headers, origin: ORIGIN },
        body: JSON.stringify(body),
      }),
    );
  // The first Save also runs the daily receipt pruning inside its transaction.
  expect((await post()).status).toBe(200);
  const commitWithPrune = summarize(database.queries.take());
  expect((await post()).status).toBe(200);
  const replay = summarize(database.queries.take());

  const changed = (await (await check(head)).json()) as CommittedHead;
  expect(changed.revision).toBe(head.revision + 1);
  const changedCheck = summarize(database.queries.take());

  const nextBaseline = [
    ...(readScope(changed.document, "sections") as string[]),
  ];
  const nextContent = {
    workspaceId: changed.workspaceId,
    generation: changed.generation,
    scope: "sections",
    baseline: nextBaseline,
    values: [...nextBaseline].reverse(),
  };
  const nextResponse = await save(
    new Request(`${ORIGIN}/api/account/workspace/operations`, {
      method: "POST",
      headers: { ...headers, origin: ORIGIN },
      body: JSON.stringify({
        id: randomUUID(),
        ...nextContent,
        fingerprint: scopeFingerprint(nextContent),
        knownRevision: changed.revision,
      }),
    }),
  );
  expect(nextResponse.status).toBe(200);
  const commit = summarize(database.queries.take());

  const report = {
    firstLoad,
    load,
    unchangedCheck,
    changedCheck,
    commit,
    commitWithPrune,
    replay,
  };
  console.info("Account database statements", JSON.stringify(report));
  // Each request includes the session lookup (database sessions, no cookie cache).
  expect(load.writes).toBe(0);
  expect(unchangedCheck.writes).toBe(0);
  expect(changedCheck.writes).toBe(0);
  // A freshness check is the session lookup plus one workspace read.
  expect(unchangedCheck.total).toBeLessThanOrEqual(load.total);
  expect(load.total).toBeLessThanOrEqual(4);
  expect(commit.writes).toBe(2);
  expect(commit.total).toBeLessThanOrEqual(8);
  // Pruning also deletes finished connector reviews, their unreadable page images, and
  // expired Career details shares and suggestions.
  expect(commitWithPrune.total).toBeLessThanOrEqual(15);
  expect(replay.writes).toBe(0);
});

it("records database statements for version shares, lists, revocation, and public downloads", async () => {
  const userId = await createUser(database.prisma, randomUUID());
  const client = await createSession(database.prisma, userId);
  const head = await seedWorkspace(database, userId);
  const headers = {
    cookie: client.cookie,
    [ACCOUNT_SESSION_HEADER]: client.sessionId,
  };
  const legacy = await publishLegacy(
    database,
    userId,
    releaseMetadata(head),
    pdf("legacy"),
  );
  const { collectionId, operationId: versionId } = await captureVersion(
    userId,
    pdf("version"),
  );
  // The session's first request refreshes it; measure the share separately.
  await listReleases(
    new Request(`${ORIGIN}/api/account/releases`, { headers }),
  );
  database.queries.take();
  const shared = (await (
    await share(
      new Request(`${ORIGIN}/api/account/versions/shares`, {
        method: "POST",
        headers: { ...headers, origin: ORIGIN },
        body: JSON.stringify({
          operationId: randomUUID(),
          collectionId,
          versionId,
        }),
      }),
    )
  ).json()) as ShareVersionResponse;
  const create = summarize(database.queries.take());

  await listReleases(
    new Request(`${ORIGIN}/api/account/releases`, { headers }),
  );
  const list = summarize(database.queries.take());

  const token = shared.list.shares[0].token;
  const anonymous = new Request(`${ORIGIN}/pdf/v/${token}`);
  expect(
    (await sharedPdf(anonymous, { params: Promise.resolve({ token }) })).status,
  ).toBe(200);
  const shareDownload = summarize(database.queries.take());
  const link = legacy.list.links[0];
  expect(
    (
      await latestPdf(anonymous, {
        params: Promise.resolve({ token: link.token }),
      })
    ).status,
  ).toBe(200);
  const latestDownload = summarize(database.queries.take());
  expect(
    (
      await pinnedPdf(anonymous, {
        params: Promise.resolve({ token: link.token, number: "1" }),
      })
    ).status,
  ).toBe(200);
  const pinnedDownload = summarize(database.queries.take());

  const shareId = shared.shareId!;
  expect(
    (
      await stopSharing(
        new Request(`${ORIGIN}/api/account/versions/shares/${shareId}`, {
          method: "DELETE",
          headers: { ...headers, origin: ORIGIN },
        }),
        { params: Promise.resolve({ shareId }) },
      )
    ).status,
  ).toBe(200);
  const revoke = summarize(database.queries.take());

  const report = {
    create,
    list,
    revoke,
    shareDownload,
    latestDownload,
    pinnedDownload,
  };
  console.info("Public PDF database statements", JSON.stringify(report));
  // Public downloads never touch sessions. A version GET counts and serves in one statement.
  expect(shareDownload).toEqual({ total: 1, reads: 0, writes: 1 });
  expect(latestDownload).toEqual({ total: 1, reads: 1, writes: 0 });
  expect(pinnedDownload).toEqual({ total: 1, reads: 1, writes: 0 });
  expect(list.writes).toBe(0);
  expect(list.total).toBeLessThanOrEqual(10);
  // The share and its receipt; reads include the session, owner lock, checks and returned list.
  expect(create.writes).toBe(2);
  expect(create.total).toBeLessThanOrEqual(17);
  expect(revoke.writes).toBe(1);
  expect(revoke.total).toBeLessThanOrEqual(11);
});

it("records database statements for version lists, notes and replayed note changes", async () => {
  const userId = await createUser(database.prisma, randomUUID());
  const client = await createSession(database.prisma, userId);
  await seedWorkspace(database, userId);
  const { operationId: versionId, ...captured } = await captureVersion(userId);
  const { collectionId, workspaceId, generation, revision, resumeId } =
    captured;
  const headers = {
    cookie: client.cookie,
    [ACCOUNT_SESSION_HEADER]: client.sessionId,
    origin: ORIGIN,
  };
  const context = { params: Promise.resolve({ versionId }) };
  const path = `${ORIGIN}/api/account/versions/${versionId}/details`;
  const read = () =>
    readDetails(
      new Request(`${path}?collectionId=${collectionId}`, { headers }),
      context,
    );
  const measure = async (send: () => Promise<Response>) => {
    database.queries.take();
    expect((await send()).status).toBe(200);
    return summarize(database.queries.take());
  };
  const body = JSON.stringify({
    operationId: randomUUID(),
    collectionId,
    workspaceId,
    generation,
    revision,
    resumeId,
    change: {
      kind: "note-add",
      noteId: randomUUID(),
      note: { body: "Sent" },
    },
  });
  const change = () =>
    changeDetails(
      new Request(path, { method: "POST", headers, body }),
      context,
    );
  // The session's first request refreshes it.
  await read();
  const report = {
    list: await measure(() =>
      listVersions(new Request(`${ORIGIN}/api/account/versions`, { headers })),
    ),
    read: await measure(read),
    change: await measure(change),
    replay: await measure(change),
  };
  console.info("Version detail database statements", JSON.stringify(report));
  expect(report.list.writes).toBe(0);
  expect(report.list.total).toBeLessThanOrEqual(6);
  expect(report.read.writes).toBe(0);
  expect(report.read.total).toBeLessThanOrEqual(7);
  // Title row, note, receipt, and expired receipts.
  expect(report.change.writes).toBeLessThanOrEqual(4);
  expect(report.change.total).toBeLessThanOrEqual(13);
  expect(report.replay.writes).toBe(0);
});

it("records database statements for workspace data deletion and its replay", async () => {
  const userId = await createUser(database.prisma, randomUUID());
  const client = await createSession(database.prisma, userId);
  const head = await seedWorkspace(database, userId);
  const body = {
    operationId: randomUUID(),
    reviewed: {
      workspaceId: head.workspaceId,
      revision: head.revision,
      generation: head.generation,
    },
    confirmation: "DELETE",
  };
  const send = () =>
    reset(
      new Request(`${ORIGIN}/api/account/workspace/reset`, {
        method: "POST",
        headers: {
          cookie: client.cookie,
          [ACCOUNT_SESSION_HEADER]: client.sessionId,
          origin: ORIGIN,
        },
        body: JSON.stringify(body),
      }),
    );
  // The session's first request refreshes it; measure deletion separately.
  await workspace(
    new Request(`${ORIGIN}/api/account/workspace`, {
      headers: {
        cookie: client.cookie,
        [ACCOUNT_SESSION_HEADER]: client.sessionId,
      },
    }),
  );
  database.queries.take();
  expect((await send()).status).toBe(200);
  const deletion = summarize(database.queries.take());
  expect((await send()).status).toBe(200);
  const replay = summarize(database.queries.take());
  console.info(
    "Workspace deletion statements",
    JSON.stringify({ deletion, replay }),
  );
  // Twelve deletes (links, releases, review links, connector reviews, Career details
  // shares and suggestions, private versions with cascading PDFs, the
  // staged import, deletions, version receipts, previous workspace and
  // operations), one update and one insert.
  expect(deletion.writes).toBe(14);
  expect(deletion.total).toBeLessThanOrEqual(19);
  expect(replay.writes).toBe(0);
});

import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { DELETE, GET, PATCH, POST } from "@/app/api/account/versions/route";
import {
  accountResumeOperation,
  reviewAccountResumeDeletion,
} from "@/lib/account/resume-deletion-repository";
import {
  accountVersionOperation,
  readAccountVersions,
} from "@/lib/account/version-repository";
import {
  readSharedVersionPdf,
  shareAccountVersion,
} from "@/lib/account/version-share-repository";
import {
  commitAccountSave,
  loadAccountWorkspace,
  replaceAccountWorkspace,
  resetAccountWorkspace,
} from "@/lib/account/workspace-repository";
import { scopeFingerprint } from "@/lib/career/commit";
import { sha256Hex } from "@/lib/career/output";
import { freezeResume } from "@/lib/career/versions";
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
import rendererLock from "@/tools/compiler-proof/renderer/assets.lock.json";
import {
  ACCOUNT_SESSION_HEADER,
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
  const head = await loadAccountWorkspace(id);
  const { document, collectionId, workspaceId, revision, generation } = head;
  const request = {
    operationId: randomUUID(),
    collectionId: collectionId!,
    resumeId: "resume",
    workspaceId,
    revision,
    generation,
    snapshotSha256: await sha256Hex(freezeResume(document, "resume").snapshot),
    pdfSha256: await sha256Hex(pdf()),
    fingerprint: serverFingerprint(document),
  };
  const send = (
    method: "GET" | "POST" | "PATCH" | "DELETE",
    metadata = request,
    query = "",
    headers: Record<string, string> = {},
  ) => {
    const form = new FormData();
    form.set("metadata", JSON.stringify(metadata));
    form.set("pdf", new Blob([Uint8Array.from(pdf())]));
    return { GET, POST, PATCH, DELETE }[method](
      new Request(origin + "/api/account/versions" + query, {
        method,
        headers: {
          cookie,
          [ACCOUNT_SESSION_HEADER]: sessionId,
          origin,
          ...headers,
        },
        body:
          method === "GET"
            ? undefined
            : method === "POST"
              ? form
              : JSON.stringify(metadata),
      }),
    );
  };
  const save = (scope: string, baseline: unknown, values: unknown) => {
    const change = {
      id: randomUUID(),
      workspaceId,
      generation,
      scope,
      baseline,
      values,
    };
    return commitAccountSave(id, {
      ...change,
      knownRevision: revision,
      fingerprint: scopeFingerprint(change),
    });
  };
  return { id, head, request, send, save };
}

it("scopes receipts, active metadata and original payloads to the verified account", async () => {
  const { send, request, head, id } = await owner();
  const other = await owner();
  expect(
    (await send("POST", request, "", { origin: "https://other.test" })).status,
  ).toBe(403);
  expect(
    (await send("POST", request, "", { [ACCOUNT_SESSION_HEADER]: "wrong" }))
      .status,
  ).toBe(403);
  expect((await other.send("POST", request)).status).toBe(409);
  expect(await (await send("POST")).json()).toEqual({ status: "committed" });
  expect(await (await send("PATCH")).json()).toEqual({ status: "committed" });
  expect((await send("POST")).status).toBe(200);
  expect((await send("POST", { ...request, revision: 0 })).status).toBe(409);
  const list = await (await send("GET")).json();
  expect(list).toHaveLength(1);
  expect(list[0]).not.toHaveProperty("snapshot");
  expect(list[0]).not.toHaveProperty("pdf");
  const query =
    "?collectionId=" +
    head.collectionId +
    "&versionId=" +
    request.operationId +
    "&part=";
  expect((await other.send("GET", request, query + "pdf")).status).toBe(404);
  const bytes = await send("GET", request, query + "pdf");
  expect(bytes.headers.get("cache-control")).toBe("no-store");
  expect(new Uint8Array(await bytes.arrayBuffer())).toEqual(pdf());
  expect(
    await (await send("GET", request, query + "snapshot")).json(),
  ).toMatchObject({
    input: { name: "Ana Souza" },
    template: "yabuki-reference@2.0.0",
  });
  const replaced = await replaceAccountWorkspace(id, {
    operationId: randomUUID(),
    reviewed: head,
    document: head.document,
    kind: "replace",
  });
  expect(await (await send("GET")).json()).toEqual([]);
  expect((await send("GET", request, query + "pdf")).status).toBe(404);
  const restored = await replaceAccountWorkspace(id, {
    operationId: randomUUID(),
    reviewed: replaced,
    kind: "rollback",
  });
  expect(restored.collectionId).toBe(head.collectionId);
  expect(await (await send("GET")).json()).toEqual(list);
  await resetAccountWorkspace(id, {
    operationId: randomUUID(),
    reviewed: restored,
    confirmation: WORKSPACE_DELETION.confirmation,
  });
  expect(
    await database.prisma.versionPdf.count({ where: { userId: id } }),
  ).toBe(0);
});

it("checks the server snapshot and renderer, accepts unrelated Saves and fences delete then restore", async () => {
  const { id, head, save, send, request } = await owner();
  expect(
    (await send("POST", { ...request, snapshotSha256: "0".repeat(64) })).status,
  ).toBe(409);
  expect(
    (
      await send("POST", {
        ...request,
        fingerprint: "sha256:" + "0".repeat(64),
      })
    ).status,
  ).toBe(409);
  const resume = head.document.resumes[0];
  await save("resume/other", null, { ...resume, id: "other" });
  expect((await send("POST")).status).toBe(200);
  const { request: reviewed } = await reviewAccountResumeDeletion(
    id,
    "resume/resume",
  );
  const deletionId = randomUUID();
  const { head: deleted } = await accountResumeOperation(
    id,
    { ...reviewed, operationId: deletionId },
    "commit",
  );
  await accountResumeOperation(
    id,
    {
      kind: "resume-restore",
      operationId: randomUUID(),
      deletionId,
      workspaceId: reviewed.workspaceId,
      collectionId: reviewed.collectionId,
      generation: reviewed.generation,
      revision: deleted.revision,
      scope: reviewed.scope,
    },
    "commit",
  );
  expect(
    (await send("POST", { ...request, operationId: randomUUID() })).status,
  ).toBe(409);
  expect(await (await send("GET")).json()).toHaveLength(1);
});

it("retires an unknown upload without letting its late request create a version", async () => {
  const { send } = await owner();
  expect(await (await send("PATCH")).json()).toEqual({ status: "unknown" });
  expect(await (await send("DELETE")).json()).toEqual({ status: "retired" });
  expect(await (await send("POST")).json()).toEqual({ status: "retired" });
  expect(await (await send("GET")).json()).toEqual([]);
});

it("rechecks capture behind a concurrent resume deletion", async () => {
  const { id, head, save, request } = await owner();
  const [removed, captured] = await queueBehindOwner(database, id, [
    () => save("resume/resume", head.document.resumes[0], null),
    () => accountVersionOperation(id, request, pdf()),
  ]);
  expect(removed.status).toBe("fulfilled");
  expect(captured).toMatchObject({
    status: "rejected",
    reason: { code: "conflict" },
  });
  expect(
    await database.prisma.versionReceipt.count({ where: { userId: id } }),
  ).toBe(0);
});

it("keeps a stored version and its share exact through a Career details Save and a renderer update", async () => {
  const { id, head, request, save } = await owner();
  await accountVersionOperation(id, request, pdf());
  const key = {
    collectionId: request.collectionId,
    versionId: request.operationId,
  };
  const shared = await shareAccountVersion(id, {
    operationId: randomUUID(),
    ...key,
  });
  const token = shared.list.shares[0].token;
  const stored = async () => ({
    list: await readAccountVersions(id),
    snapshot: await readAccountVersions(id, { ...key, part: "snapshot" }),
    pdf: await readAccountVersions(id, { ...key, part: "pdf" }),
    served: (await readSharedVersionPdf(token))?.pdf,
  });
  const before = await stored();
  expect(before.served).toEqual(pdf());

  // A Save that changes rendered Career details leaves the frozen copy alone.
  const profile = structuredClone(head.document.profile);
  profile.fields.find(({ key }) => key === "fullName")!.wording["en-US"] =
    "Ana Renamed";
  await save("profile", head.document.profile, profile);
  expect(await stored()).toEqual(before);
  expect(before.snapshot).toMatchObject({ input: { name: "Ana Souza" } });

  // A deployment with another renderer refuses captures fingerprinted for the
  // old one, and stored versions keep their renderer, bytes and share.
  const current = await loadAccountWorkspace(id);
  const prepared = {
    ...request,
    operationId: randomUUID(),
    revision: current.revision,
    snapshotSha256: await sha256Hex(
      freezeResume(current.document, "resume").snapshot,
    ),
    fingerprint: serverFingerprint(current.document),
  };
  const bundle = rendererLock.core["core.bundle"];
  const original = bundle.sha256;
  bundle.sha256 = "f".repeat(64);
  try {
    await expect(
      accountVersionOperation(id, prepared, pdf()),
    ).rejects.toMatchObject({ code: "conflict" });
    expect(await stored()).toEqual(before);
  } finally {
    bundle.sha256 = original;
  }
  // The same request commits under the renderer it was prepared for.
  expect(await accountVersionOperation(id, prepared, pdf())).toEqual({
    status: "committed",
  });
});

it("captures the authoritative filename and keeps it through later Saves", async () => {
  const { id, head, save, send, request } = await owner();
  const scope = "resume-details/resume";
  const details = {
    name: "Application",
    color: "indigo",
    hanForms: "automatic",
  };
  const custom = { ...details, pdfFilename: { mode: "custom", base: "Acme" } };
  const reviewed = { ...request, pdfBaseFilename: "Ana-Souza-Application" };
  expect(
    (await send("POST", { ...reviewed, pdfBaseFilename: "a/b" } as never))
      .status,
  ).toBe(400);
  expect((await send("POST", reviewed)).status).toBe(200);
  await save(scope, details, custom);
  const saved = await loadAccountWorkspace(id);
  expect(saved.document.resumes[0].pdfFilename).toEqual(custom.pdfFilename);
  // The receipt still answers the same request; another base is another request.
  expect(await (await send("POST", reviewed)).json()).toEqual({
    status: "committed",
  });
  expect((await send("POST", request)).status).toBe(409);
  const next = { ...reviewed, operationId: randomUUID() };
  expect((await send("POST", next)).status).toBe(409);
  // Requests prepared before filenames existed derive the committed one.
  const older = { ...request, operationId: randomUUID() };
  expect((await send("POST", older)).status).toBe(200);
  const bases = async () =>
    Object.fromEntries(
      (
        (await (await send("GET")).json()) as {
          versionId: string;
          pdfBaseFilename?: string;
        }[]
      ).map((row) => [row.versionId, row.pdfBaseFilename]),
    );
  expect(await bases()).toEqual({
    [request.operationId]: "Ana-Souza-Application",
    [older.operationId]: "Acme",
  });
  // A version stored before the migration has no base to list.
  await database.prisma.resumeVersion.updateMany({
    where: { userId: id, versionId: older.operationId },
    data: { pdfBaseFilename: null },
  });
  expect(Object.keys(await bases())).toHaveLength(2);
  expect((await bases())[older.operationId]).toBeUndefined();
  expect(head.document.resumes[0]).not.toHaveProperty("pdfFilename");
});

it("rechecks the filename behind a concurrent Save", async () => {
  const { id, save, request } = await owner();
  const details = {
    name: "Application",
    color: "indigo",
    hanForms: "automatic",
  };
  const [saved, captured] = await queueBehindOwner(database, id, [
    () =>
      save("resume-details/resume", details, {
        ...details,
        pdfFilename: { mode: "custom", base: "Acme" },
      }),
    () =>
      accountVersionOperation(
        id,
        { ...request, pdfBaseFilename: "Ana-Souza-Application" },
        pdf(),
      ),
  ]);
  expect(saved.status).toBe("fulfilled");
  expect(captured).toMatchObject({
    status: "rejected",
    reason: { code: "conflict" },
  });
});

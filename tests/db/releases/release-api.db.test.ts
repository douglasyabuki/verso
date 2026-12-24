import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, expect, it, vi } from "vitest";

import {
  DELETE as deleteRelease,
  PATCH as patchRelease,
} from "@/app/api/account/releases/[releaseId]/route";
import {
  DELETE as revokeLink,
  PATCH as patchLink,
} from "@/app/api/account/releases/links/[linkId]/route";
import { GET as list, POST as upload } from "@/app/api/account/releases/route";
import { DELETE as stopSharing } from "@/app/api/account/versions/shares/[shareId]/route";
import { POST as share } from "@/app/api/account/versions/shares/route";
import { GET as pinned } from "@/app/pdf/[token]/[number]/route";
import { GET as latest } from "@/app/pdf/[token]/route";
import { GET as shared, HEAD as sharedHead } from "@/app/pdf/v/[token]/route";
import {
  commitAccountSave,
  loadAccountWorkspace,
} from "@/lib/account/workspace-repository";
import { scopeFingerprint } from "@/lib/career/commit";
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
import type {
  CreateReleaseResponse,
  ReleaseList,
  ReleaseRequestMetadata,
  ShareVersionResponse,
} from "@/types-and-constants/releases";
import { RELEASE_LIMITS } from "@/types-and-constants/releases";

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

type Client = { sessionId: string; cookie: string; userId: string };

async function signIn(): Promise<Client> {
  const userId = await createUser(database.prisma, randomUUID());
  return { userId, ...(await createSession(database.prisma, userId)) };
}

function auth(client: Client, mutation = true): Record<string, string> {
  return {
    cookie: client.cookie,
    [ACCOUNT_SESSION_HEADER]: client.sessionId,
    ...(mutation ? { origin: ORIGIN } : {}),
  };
}

function uploadRequest(
  client: Client,
  metadata: ReleaseRequestMetadata | Record<string, unknown>,
  bytes: Uint8Array = pdf(),
  headers: Record<string, string> = {},
): Request {
  const form = new FormData();
  form.set("metadata", JSON.stringify(metadata));
  form.set(
    "pdf",
    new Blob([Uint8Array.from(bytes)], { type: "application/pdf" }),
  );
  return new Request(`${ORIGIN}/api/account/releases`, {
    method: "POST",
    headers: { ...auth(client), ...headers },
    body: form,
  });
}

function jsonRequest(
  client: Client,
  path: string,
  method: string,
  body?: unknown,
): Request {
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers: { ...auth(client), "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const params = <T>(value: T) => ({ params: Promise.resolve(value) });

const sharedGet = (token: string) =>
  shared(new Request(`${ORIGIN}/pdf/v/${token}`), params({ token }));

async function publicGet(token: string, number?: number) {
  const request = new Request(`${ORIGIN}/pdf/${token}`);
  return number === undefined
    ? latest(request, params({ token }))
    : pinned(request, params({ token, number: String(number) }));
}

it("shares a version through the routes and serves its original bytes as resume.pdf", async () => {
  const client = await signIn();
  await seedWorkspace(database, client.userId);
  const version = await captureVersion(client.userId, pdf("shared bytes"));
  const body = {
    operationId: randomUUID(),
    collectionId: version.collectionId,
    versionId: version.operationId,
  };
  const path = "/api/account/versions/shares";
  const response = await share(jsonRequest(client, path, "POST", body));
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const created = (await response.json()) as ShareVersionResponse;
  expect(JSON.stringify(created)).not.toContain('"pdf"');
  const [{ token, id }] = created.list.shares;

  const served = await sharedGet(token);
  expect(served.status).toBe(200);
  expect(served.headers.get("content-type")).toBe("application/pdf");
  expect(served.headers.get("cache-control")).toBe("no-store");
  expect(served.headers.get("x-content-type-options")).toBe("nosniff");
  expect(served.headers.get("x-robots-tag")).toContain("noindex");
  expect(served.headers.get("referrer-policy")).toBe("no-referrer");
  expect(served.headers.get("content-disposition")).toBe(
    "inline; filename=\"resume.pdf\"; filename*=UTF-8''resume.pdf",
  );
  expect(served.headers.get("etag")).toBe(`"${version.pdfSha256}"`);
  expect(new Uint8Array(await served.arrayBuffer())).toEqual(
    pdf("shared bytes"),
  );

  // Private filename settings never reach the public link.
  const current = await loadAccountWorkspace(client.userId);
  const scope = "resume-details/resume";
  const baseline = readScope(current.document, scope);
  const change = {
    id: randomUUID(),
    workspaceId: current.workspaceId,
    generation: current.generation,
    scope,
    baseline,
    values: {
      ...(baseline as object),
      pdfFilename: { mode: "custom", base: "Private name" },
      appendVersionCaptureDate: true,
    },
  };
  await commitAccountSave(client.userId, {
    ...change,
    knownRevision: current.revision,
    fingerprint: scopeFingerprint(change),
  });
  const renamed = await loadAccountWorkspace(client.userId);
  expect(renamed.document.resumes[0].appendVersionCaptureDate).toBe(true);
  const probe = await sharedHead(
    new Request(`${ORIGIN}/pdf/v/${token}`, { method: "HEAD" }),
    params({ token }),
  );
  expect(probe.body).toBeNull();
  const again = await sharedGet(token);
  for (const response of [probe, again]) {
    expect(response.status).toBe(200);
    expect(response.headers.get("content-disposition")).toBe(
      "inline; filename=\"resume.pdf\"; filename*=UTF-8''resume.pdf",
    );
  }
  expect(new Uint8Array(await again.arrayBuffer())).toEqual(
    pdf("shared bytes"),
  );

  const other = await signIn();
  await seedWorkspace(database, other.userId);
  expect((await share(jsonRequest(other, path, "POST", body))).status).toBe(
    409,
  );
  expect(
    (await share(jsonRequest(client, path, "POST", { ...body, extra: true })))
      .status,
  ).toBe(400);
  expect(
    (
      await share(
        new Request(`${ORIGIN}${path}`, {
          method: "POST",
          headers: { ...auth(client), origin: "https://evil.example" },
          body: JSON.stringify(body),
        }),
      )
    ).status,
  ).toBe(403);
  const sharePath = `${path}/${id}`;
  expect(
    (
      await stopSharing(
        jsonRequest(client, `${path}/x`, "DELETE"),
        params({ shareId: "x" }),
      )
    ).status,
  ).toBe(400);
  await stopSharing(
    jsonRequest(other, sharePath, "DELETE"),
    params({ shareId: id }),
  );
  expect((await sharedGet(token)).status).toBe(200);
  const stopped = await stopSharing(
    jsonRequest(client, sharePath, "DELETE"),
    params({ shareId: id }),
  );
  expect(((await stopped.json()) as ReleaseList).shares).toEqual([]);
  const statuses = [
    (await sharedGet(token)).status,
    (await sharedGet("A".repeat(43))).status,
    (await sharedGet("short")).status,
  ];
  expect(statuses).toEqual([404, 404, 404]);
});

it("refuses new legacy uploads and frozen link changes but keeps revocation through the routes", async () => {
  const client = await signIn();
  const head = await seedWorkspace(database, client.userId);
  const metadata = releaseMetadata(head);
  const anonymous = new Request(`${ORIGIN}/api/account/releases`, {
    headers: {},
  });
  expect((await list(anonymous)).status).toBe(401);
  const refused = await upload(uploadRequest(client, metadata, pdf("new")));
  expect(refused.status).toBe(409);
  const oversized = await upload(
    uploadRequest(
      client,
      metadata,
      new Uint8Array(RELEASE_LIMITS.pdfBytes + 70_000),
    ),
  );
  expect(oversized.status).toBe(413);

  const one = await publishLegacy(
    database,
    client.userId,
    metadata,
    pdf("one"),
  );
  const replayed = await upload(uploadRequest(client, metadata, pdf("one")));
  expect(replayed.status).toBe(200);
  expect(((await replayed.json()) as CreateReleaseResponse).releaseId).toBe(
    one.releaseId,
  );
  const two = await publishLegacy(
    database,
    client.userId,
    releaseMetadata(head, { advance: false }),
    pdf("two"),
  );
  const link = two.list.links[0];
  const linkPath = `/api/account/releases/links/${link.id}`;
  const frozen = await patchLink(
    jsonRequest(client, linkPath, "PATCH", {
      action: "set-latest",
      releaseId: two.releaseId,
    }),
    params({ linkId: link.id }),
  );
  expect(frozen.status).toBe(409);
  const other = await signIn();
  const foreign = await patchLink(
    jsonRequest(other, linkPath, "PATCH", {
      action: "auto-release",
      enabled: false,
    }),
    params({ linkId: link.id }),
  );
  expect(foreign.status).toBe(404);

  const releasePath = `/api/account/releases/${two.releaseId}`;
  expect(
    (
      await patchRelease(
        jsonRequest(client, releasePath, "PATCH", { action: "revoke" }),
        params({ releaseId: two.releaseId }),
      )
    ).status,
  ).toBe(200);
  const revoked = await publicGet(link.token, 2);
  expect(revoked.status).toBe(404);
  expect(revoked.headers.get("cache-control")).toBe("no-store");
  expect(
    (
      await patchRelease(
        jsonRequest(client, releasePath, "PATCH", { action: "restore" }),
        params({ releaseId: two.releaseId }),
      )
    ).status,
  ).toBe(409);
  const deletedLatest = await deleteRelease(
    jsonRequest(client, `/api/account/releases/${one.releaseId}`, "DELETE"),
    params({ releaseId: one.releaseId }),
  );
  expect(await deletedLatest.json()).toMatchObject({ code: "conflict" });
  expect(
    (
      await deleteRelease(
        jsonRequest(client, releasePath, "DELETE"),
        params({ releaseId: two.releaseId }),
      )
    ).status,
  ).toBe(200);
  const latestServed = await publicGet(link.token);
  expect(latestServed.headers.get("content-disposition")).toContain(
    'inline; filename="resume-en-us-v1.pdf"',
  );
  expect(new Uint8Array(await latestServed.arrayBuffer())).toEqual(pdf("one"));
  expect(
    (
      await pinned(
        new Request(`${ORIGIN}/pdf`),
        params({ token: link.token, number: "0" }),
      )
    ).status,
  ).toBe(404);
  expect(
    (
      await revokeLink(
        jsonRequest(client, linkPath, "DELETE"),
        params({ linkId: link.id }),
      )
    ).status,
  ).toBe(200);
  expect((await publicGet(link.token)).status).toBe(404);
  expect((await publicGet(link.token, 1)).status).toBe(404);
});

it("serves no public PDFs when accounts are disabled", async () => {
  const client = await signIn();
  const head = await seedWorkspace(database, client.userId);
  const legacy = await publishLegacy(
    database,
    client.userId,
    releaseMetadata(head),
  );
  const version = await captureVersion(client.userId);
  const created = (await (
    await share(
      jsonRequest(client, "/api/account/versions/shares", "POST", {
        operationId: randomUUID(),
        collectionId: version.collectionId,
        versionId: version.operationId,
      }),
    )
  ).json()) as ShareVersionResponse;
  vi.stubEnv("BETTER_AUTH_SECRET", "");
  try {
    expect((await publicGet(legacy.list.links[0].token)).status).toBe(404);
    expect((await sharedGet(created.list.shares[0].token)).status).toBe(404);
  } finally {
    vi.stubEnv(
      "BETTER_AUTH_SECRET",
      "isolated-account-api-secret-with-at-least-32-chars",
    );
  }
});

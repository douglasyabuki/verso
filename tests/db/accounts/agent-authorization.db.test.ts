import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  sign,
} from "node:crypto";

import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { GET as discover } from "@/app/.well-known/[...path]/route";
import { GET, POST } from "@/app/api/auth/[...all]/route";
import { POST as mcp } from "@/app/api/mcp/route";
import { readAgentRequest } from "@/lib/account/agent-request";
import {
  readAgentConnections,
  sendAgentReview,
} from "@/lib/account/agent-review-repository";
import { authOptions, getAuth } from "@/lib/account/auth";
import {
  largeReviewDocument,
  prepareReview,
} from "@/tests/support/db/agent-reviews";
import {
  createSession,
  createUser,
  startTestDatabase,
  type TestDatabase,
} from "@/tests/support/db/database";
import { seedWorkspace } from "@/tests/support/db/releases";
import { AGENT_REVIEW_LIMITS } from "@/types-and-constants/agent-review";
import { REVIEW_AREAS } from "@/types-and-constants/resume-review";

const ORIGIN = "http://localhost:3000";
const CLIENT = "https://agent.example/client.json";
const REDIRECT = "http://localhost/callback";
const documents: Record<string, object> = {
  [CLIENT]: {
    client_id: CLIENT,
    client_name: "Example Agent",
    redirect_uris: [REDIRECT],
    token_endpoint_auth_method: "none",
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    application_type: "native",
  },
};

vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => {},
}));
// Only the network boundary is replaced; the plugin still validates the document.
vi.mock("@better-auth/cimd/node", () => ({
  fetchClientMetadataResource: async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    return documents[url]
      ? Response.json(documents[url])
      : new Response(null, { status: 404 });
  },
}));

let database: TestDatabase;

beforeAll(async () => {
  vi.stubEnv("DATABASE_URL", "postgresql://isolated-test-database");
  vi.stubEnv("BETTER_AUTH_URL", ORIGIN);
  vi.stubEnv(
    "BETTER_AUTH_SECRET",
    "isolated-agent-authorization-secret-32-chars",
  );
  vi.stubEnv("GITHUB_CLIENT_ID", "test-client");
  vi.stubEnv("GITHUB_CLIENT_SECRET", "test-secret");
  vi.stubEnv("REVIEW_CONNECTOR", "1");
  vi.stubEnv("CRON_SECRET", "isolated-cron-secret");
  database = await startTestDatabase();
});

beforeEach(async () => {
  await database.prisma.user.deleteMany();
});

afterAll(async () => {
  await database?.close();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const ALL_AREAS = "v2-7ac1d001";
const LAYOUT_ONLY = "v2-7ac1d002";

/** Save the fictional workspace and send both reviews to the app the user connected. */
async function sendReviews(userId: string) {
  await seedWorkspace(database, userId, largeReviewDocument(), 42);
  const consent = await database.prisma.oauthConsent.findFirstOrThrow({
    where: { userId },
  });
  for (const [id, areas] of [
    [ALL_AREAS, REVIEW_AREAS],
    [LAYOUT_ONLY, ["Layout"]],
  ] as const) {
    const { request, files } = await prepareReview(userId, consent.id, {
      id,
      areas,
      pages: 4,
    });
    await sendAgentReview(userId, request, files);
  }
}

const verifier = randomBytes(32).toString("base64url");

function authorizeUrl(changes: Record<string, string> = {}) {
  return `${ORIGIN}/api/auth/oauth2/authorize?${new URLSearchParams({
    response_type: "code",
    client_id: CLIENT,
    // Native agents listen on a different port each time.
    redirect_uri: "http://localhost:49152/callback",
    scope: "review:read review:propose offline_access",
    state: "agent-state",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    resource: `${ORIGIN}/api/mcp`,
    ...changes,
  })}`;
}

async function authorize(cookie = "", changes: Record<string, string> = {}) {
  const response = await GET(
    new Request(authorizeUrl(changes), {
      headers: { cookie, "sec-fetch-mode": "navigate" },
    }),
  );
  const location = response.headers.get("location");
  return { response, url: location ? new URL(location, ORIGIN) : null };
}

function post(path: string, body: object, cookie = "") {
  return POST(
    new Request(`${ORIGIN}/api/auth/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, cookie },
      body: JSON.stringify(body),
    }),
  );
}

function token(fields: Record<string, string>) {
  return POST(
    new Request(`${ORIGIN}/api/auth/oauth2/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: CLIENT,
        resource: `${ORIGIN}/api/mcp`,
        ...fields,
      }),
    }),
  );
}

async function connect(cookie: string, changes: Record<string, string> = {}) {
  const { url } = await authorize(cookie, changes);
  expect(url?.pathname).toBe("/connect");
  const consent = await post(
    "oauth2/consent",
    { accept: true, oauth_query: url!.search.slice(1) },
    cookie,
  );
  const redirect = new URL(((await consent.json()) as { url: string }).url);
  expect(redirect.origin).toBe("http://localhost:49152");
  expect(redirect.searchParams.get("state")).toBe("agent-state");
  const response = await token({
    grant_type: "authorization_code",
    code: redirect.searchParams.get("code")!,
    code_verifier: verifier,
    redirect_uri: "http://localhost:49152/callback",
  });
  expect(response.status).toBe(200);
  return (await response.json()) as {
    access_token: string;
    refresh_token: string;
  };
}

/** Send one JSON-RPC message without a session, as hosted agents do. */
async function send(
  bearer: string | null,
  method: string,
  params: object,
  headers: Record<string, string> = {},
) {
  const response = await mcp(
    new Request(`${ORIGIN}/api/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...(bearer && { authorization: `Bearer ${bearer}` }),
        ...headers,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method,
        params,
      }),
    }),
  );
  const text = await response.text();
  const json = text.startsWith("{") ? text : text.match(/^data: (\{.*)$/m)?.[1];
  return { response, result: (json ? JSON.parse(json) : {}).result };
}

type ToolResult = {
  isError?: boolean;
  content: { type: string; text?: string; data?: string }[];
};

async function call(bearer: string | null, name: string, args: object) {
  const { response, result } = await send(bearer, "tools/call", {
    name,
    arguments: args,
  });
  return { response, result: result as ToolResult | undefined };
}

/** Read every part of one review in order, following the advertised count. */
async function readReview(bearer: string, reviewId: string) {
  const { result } = await call(bearer, "list_reviews", {});
  const listed = (
    JSON.parse(result!.content[0].text!) as {
      reviewId: string;
      areas: string[];
      parts: number;
    }[]
  ).find((item) => item.reviewId === reviewId)!;
  const parts: ToolResult["content"][number][] = [];
  for (let part = 1; part <= listed.parts; part++) {
    const fetched = await call(bearer, "fetch_review", { reviewId, part });
    expect(fetched.result?.isError).toBeFalsy();
    expect(fetched.result!.content[0].text).toContain(
      part < listed.parts ? `Request part ${part + 1} next.` : "last part",
    );
    parts.push(fetched.result!.content[1]);
  }
  const beyond = await call(bearer, "fetch_review", {
    reviewId,
    part: listed.parts + 1,
  });
  expect(beyond.result?.isError).toBe(true);
  return {
    areas: listed.areas,
    instructions: parts[0].text!,
    json: parts.slice(1).flatMap(({ text }) => text ?? []),
    images: parts.flatMap(({ data }) => data ?? []),
  };
}

/** Build a proposal from the identity in the instructions' own example. */
function proposalFrom(instructions: string, edits: object[]) {
  const example = JSON.parse(
    instructions.slice(instructions.lastIndexOf("```json") + 7, -3),
  ) as object;
  return { ...example, edits, questions: [] };
}

async function user(id: string) {
  await createUser(database.prisma, id);
  return createSession(database.prisma, id);
}

it("publishes discovery for metadata-document clients only", async () => {
  const resource = await (
    await discover(
      new Request(`${ORIGIN}/.well-known/oauth-protected-resource/api/mcp`),
    )
  ).json();
  expect(resource).toMatchObject({
    resource: `${ORIGIN}/api/mcp`,
    authorization_servers: [`${ORIGIN}/api/auth`],
    scopes_supported: [
      "review:read",
      "review:propose",
      "career:read",
      "career:propose",
    ],
  });
  const server = await (
    await discover(
      new Request(`${ORIGIN}/.well-known/oauth-authorization-server/api/auth`),
    )
  ).json();
  expect(server).toMatchObject({
    issuer: `${ORIGIN}/api/auth`,
    client_id_metadata_document_supported: true,
    code_challenge_methods_supported: ["S256"],
  });
  expect(server.token_endpoint_auth_methods_supported).toContain("none");
  expect(server.scopes_supported).toContain("offline_access");
  expect(server.registration_endpoint).toBeUndefined();
  expect(
    (await post("oauth2/register", { redirect_uris: [REDIRECT] })).ok,
  ).toBe(false);
});

it("connects an approved agent and stops it as soon as consent is removed", async () => {
  const { cookie } = await user("owner");
  const { url } = await authorize(cookie);
  const headers = new Headers({ cookie });
  expect(await readAgentRequest(url!.search.slice(1), headers)).toMatchObject({
    email: "owner@example.test",
    agent: {
      name: "Example Agent",
      clientHost: "agent.example",
      redirectHost: "localhost:49152",
      local: true,
      scopes: ["review:read", "review:propose"],
    },
  });
  expect(
    await readAgentRequest(
      url!.search.slice(1).replace("review%3Apropose", "review%3Aread"),
      headers,
    ),
  ).toBeNull();

  const tokens = await connect(cookie);
  await sendReviews("owner");
  const first = await call(tokens.access_token, "fetch_review", {
    reviewId: ALL_AREAS,
  });
  expect(first.response.status).toBe(200);
  const wrong = await call(tokens.access_token, "fetch_review", {
    reviewId: "other",
  });
  expect(wrong.result?.isError).toBe(true);

  await database.prisma.oauthConsent.deleteMany({ where: { userId: "owner" } });
  const stopped = await call(tokens.access_token, "fetch_review", {
    reviewId: ALL_AREAS,
  });
  expect(stopped.response.status).toBe(401);
  expect(stopped.response.headers.get("www-authenticate")).toContain(
    "/.well-known/oauth-protected-resource/api/mcp",
  );
});

// Copies of the documents Claude and ChatGPT published on 2026-12-27.
const hosted = [
  {
    client_id: "https://claude.ai/oauth/mcp-oauth-client-metadata",
    client_name: "Claude",
    client_uri: "https://claude.ai",
    redirect_uris: ["https://claude.ai/api/mcp/auth_callback"],
    grant_types: [
      "authorization_code",
      "refresh_token",
      "urn:ietf:params:oauth:grant-type:jwt-bearer",
    ],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  },
  {
    client_id: "https://chatgpt.com/oauth/client.json",
    client_uri: "https://chatgpt.com/",
    client_ip_ranges_uri: "https://openai.com/chatgpt-connectors-oauth.json",
    redirect_uris: ["https://chatgpt.com/connector_platform_oauth_redirect"],
    client_name: "ChatGPT",
    token_endpoint_auth_method: "private_key_jwt",
    token_endpoint_auth_methods_supported: ["none", "private_key_jwt"],
    grant_types: [
      "authorization_code",
      "refresh_token",
      "urn:ietf:params:oauth:grant-type:jwt-bearer",
    ],
    response_types: ["code"],
    token_endpoint_auth_signing_alg: "RS256",
    jwks_uri: "https://chatgpt.com/oauth/jwks.json",
  },
];

it.each(hosted)(
  "connects $client_name with its published client document and renews access",
  async (client) => {
    const { cookie } = await user("hosted");
    documents[client.client_id] = client;
    const { publicKey, privateKey } = generateKeyPairSync("rsa", {
      modulusLength: 2048,
    });
    if (client.jwks_uri)
      documents[client.jwks_uri] = {
        keys: [
          { ...publicKey.export({ format: "jwk" }), kid: "k", alg: "RS256" },
        ],
      };
    const credentials = (): Record<string, string> => {
      if (!client.jwks_uri) return {};
      const now = Math.floor(Date.now() / 1000);
      const unsigned = [
        { alg: "RS256", kid: "k" },
        {
          iss: client.client_id,
          sub: client.client_id,
          aud: `${ORIGIN}/api/auth/oauth2/token`,
          jti: randomBytes(8).toString("hex"),
          iat: now,
          exp: now + 120,
        },
      ]
        .map((part) => Buffer.from(JSON.stringify(part)).toString("base64url"))
        .join(".");
      return {
        client_assertion_type:
          "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
        client_assertion: `${unsigned}.${sign("sha256", Buffer.from(unsigned), privateKey).toString("base64url")}`,
      };
    };
    const [redirect_uri] = client.redirect_uris;
    const { url } = await authorize(cookie, {
      client_id: client.client_id,
      redirect_uri,
    });
    expect(url?.pathname).toBe("/connect");
    const consent = await post(
      "oauth2/consent",
      { accept: true, oauth_query: url!.search.slice(1) },
      cookie,
    );
    const returned = new URL(((await consent.json()) as { url: string }).url);
    expect(returned.href.startsWith(redirect_uri)).toBe(true);
    // ChatGPT uses its shared client only when the issuer is returned.
    expect(returned.searchParams.get("iss")).toBe(`${ORIGIN}/api/auth`);
    const issued = await token({
      client_id: client.client_id,
      grant_type: "authorization_code",
      code: returned.searchParams.get("code")!,
      code_verifier: verifier,
      redirect_uri,
      ...credentials(),
    });
    expect(issued.status).toBe(200);
    const { refresh_token } = (await issued.json()) as {
      refresh_token: string;
    };
    const renewed = await token({
      client_id: client.client_id,
      grant_type: "refresh_token",
      refresh_token,
      ...credentials(),
    });
    expect(renewed.status).toBe(200);
    const { access_token } = (await renewed.json()) as { access_token: string };
    const { result } = await call(access_token, "list_reviews", {});
    expect(result?.isError).toBeFalsy();
    expect(result!.content[0].text).toContain("No review is waiting");
  },
);

it("serves both reviews in full and reports which edits can be staged", async () => {
  const { cookie } = await user("author");
  const { access_token } = await connect(cookie);
  expect(
    (await call(access_token, "list_reviews", {})).result!.content[0].text,
  ).toContain("Send to connected AI");
  await sendReviews("author");
  const submit = async (reviewId: string, proposal: object) =>
    (await call(access_token, "submit_proposal", { reviewId, proposal }))
      .result!;
  const margin = (before: number) => ({
    area: "Layout",
    operation: "setLayout",
    target: { settingKey: "marginLeft", unit: "mm" },
    before,
    after: 18,
    reason: "Use the page better.",
  });
  const wording = {
    area: "Wording",
    operation: "customize",
    target: {
      sectionId: "projects",
      entryId: "recipebox",
      fieldId: "recipebox_point_1",
    },
    before: "Made a website to share family recipes.",
    beforeSource: "inherited",
    after: "Built a website for sharing family recipes.",
    reason: "Leads with a stronger verb.",
  };

  const full = await readReview(access_token, ALL_AREAS);
  expect(full.areas).toEqual(["Wording", "Content & order", "Layout"]);
  expect(full.json.length).toBeGreaterThan(1);
  expect(full.json.join("").length).toBeGreaterThan(50_000);
  expect(full.json.join("")).toContain("Reduced median tracking page load");
  expect(full.images).toHaveLength(4);
  const accepted = await submit(
    ALL_AREAS,
    proposalFrom(full.instructions, [wording, margin(26), margin(99)]),
  );
  expect(accepted.isError).toBeFalsy();
  expect(accepted.content[0].text).toMatch(/received 3 edits/);
  expect(accepted.content[0].text).toContain("- Edit 3 (");

  const layout = await readReview(access_token, LAYOUT_ONLY);
  expect(layout.areas).toEqual(["Layout"]);
  expect(layout.json.join("")).not.toMatch(
    /Reduced median|jordan\.avery|Hard-working/,
  );
  const scoped = await submit(
    LAYOUT_ONLY,
    proposalFrom(layout.instructions, [margin(26), wording]),
  );
  expect(scoped.content[0].text).toMatch(/received 2 edits\. 1 can be staged/);
  expect(scoped.content[0].text).toContain("- Edit 2 (outside)");

  for (const [changes, reason] of [
    [{ schemaVersion: 1 }, "schemaVersion"],
    [{ baseRevision: 41 }, "saved revision"],
    [{ reviewId: LAYOUT_ONLY }, "review ID"],
    [{ selectionContextId: "other" }, "selection context ID"],
    [{ resumeId: "other" }, "different resume"],
  ] as const) {
    const refused = await submit(ALL_AREAS, {
      ...proposalFrom(full.instructions, []),
      ...changes,
    });
    expect(refused.isError, reason).toBe(true);
    expect(refused.content[0].text).toContain(reason);
  }
});

it("answers both 2025 and current protocol versions without a session", async () => {
  const { cookie } = await user("versions");
  const { access_token } = await connect(cookie);
  const client = { name: "agent", version: "1" };
  for (const protocolVersion of ["2025-06-18", "2025-11-25"]) {
    const { result } = await send(access_token, "initialize", {
      protocolVersion,
      capabilities: {},
      clientInfo: client,
    });
    expect(result.protocolVersion).toBe(protocolVersion);
    expect(result.instructions.length).toBeLessThanOrEqual(512);
    const listed = await send(
      access_token,
      "tools/list",
      {},
      { "mcp-protocol-version": protocolVersion },
    );
    expect(
      listed.result.tools.map((tool: { name: string }) => tool.name),
    ).toEqual([
      "list_reviews",
      "fetch_review",
      "submit_proposal",
      "get_career_guide",
      "list_career_shares",
      "fetch_career_details",
      "submit_career_proposal",
    ]);
  }
  const current = "2026-07-28";
  const { response, result } = await send(
    access_token,
    "tools/list",
    {
      _meta: {
        "io.modelcontextprotocol/protocolVersion": current,
        "io.modelcontextprotocol/clientInfo": client,
        "io.modelcontextprotocol/clientCapabilities": {},
      },
    },
    { "mcp-protocol-version": current, "mcp-method": "tools/list" },
  );
  expect(response.status).toBe(200);
  expect(result.tools).toHaveLength(7);
});

it("serves nothing and adds no auth plugins while the connector is off", async () => {
  const { cookie } = await user("off");
  const { access_token } = await connect(cookie);
  const { url } = await authorize(cookie);
  vi.stubEnv("REVIEW_CONNECTOR", "");
  try {
    const { response } = await call(access_token, "list_reviews", {});
    expect(response.status).toBe(404);
    for (const path of [
      "oauth-protected-resource/api/mcp",
      "oauth-authorization-server/api/auth",
    ])
      expect(
        (await discover(new Request(`${ORIGIN}/.well-known/${path}`))).status,
      ).toBe(404);
    expect(
      await readAgentRequest(url!.search.slice(1), new Headers({ cookie })),
    ).toBeNull();
    expect(authOptions().plugins).toEqual([]);
  } finally {
    vi.stubEnv("REVIEW_CONNECTOR", "1");
  }
});

it("rejects missing tokens, unregistered redirects, and declined consent", async () => {
  const missing = await call(null, "fetch_review", { reviewId: ALL_AREAS });
  expect(missing.response.status).toBe(401);
  expect(missing.response.headers.get("www-authenticate")).toContain(
    "resource_metadata",
  );
  const { cookie } = await user("careful");
  const elsewhere = await authorize(cookie, {
    redirect_uri: "https://evil.example/callback",
  });
  expect(elsewhere.url?.host).not.toBe("evil.example");
  const { url } = await authorize(cookie);
  const declined = await post(
    "oauth2/consent",
    { accept: false, oauth_query: url!.search.slice(1) },
    cookie,
  );
  const redirect = new URL(((await declined.json()) as { url: string }).url);
  expect(redirect.searchParams.get("error")).toBe("access_denied");
  expect(await database.prisma.oauthConsent.count()).toBe(0);
});

// Apps may request only the scopes the connector's 401 names, without offline_access.
it.each([
  "review:read review:propose offline_access",
  "review:read review:propose",
])(
  "keeps an app that requested %s connected after sign-out and renews access an hour later",
  async (scope) => {
    const { cookie } = await user("away");
    const tokens = await connect(cookie, { scope });
    await database.prisma.session.deleteMany({ where: { userId: "away" } });
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 3_700_000 });
    try {
      const expired = await call(tokens.access_token, "list_reviews", {});
      expect(expired.response.status).toBe(401);
      const renewed = await token({
        grant_type: "refresh_token",
        refresh_token: tokens.refresh_token,
      });
      expect(renewed.status).toBe(200);
      const { access_token } = (await renewed.json()) as {
        access_token: string;
      };
      expect(
        (await call(access_token, "list_reviews", {})).response.status,
      ).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  },
);

it("reports an app that can no longer renew its access until it reconnects", async () => {
  const { cookie } = await user("stale");
  const needsReconnect = async () =>
    (await readAgentConnections(database.prisma, "stale")).apps.map(
      (app) => app.needsReconnect,
    );
  await connect(cookie);
  const renewable = { userId: "stale", revoked: null };
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 3_700_000 });
  try {
    expect(await needsReconnect()).toEqual([false]);
    await database.prisma.oauthRefreshToken.updateMany({
      where: renewable,
      data: { revoked: new Date() },
    });
    expect(await needsReconnect()).toEqual([true]);
  } finally {
    vi.useRealTimers();
  }
  // The first access token still works for the rest of its hour.
  expect(await needsReconnect()).toEqual([false]);
  await database.prisma.oauthConsent.updateMany({
    where: { userId: "stale" },
    data: { updatedAt: new Date(Date.now() - 3_700_000) },
  });
  expect(await needsReconnect()).toEqual([true]);
  await database.prisma.oauthRefreshToken.updateMany({
    where: { userId: "stale" },
    data: { revoked: null, expiresAt: new Date(Date.now() - 1000) },
  });
  expect(await needsReconnect()).toEqual([true]);
  // The app asks for access again; the approval is already stored.
  const { url } = await authorize(cookie);
  expect(url?.host).toBe("localhost:49152");
  const renewed = await token({
    grant_type: "authorization_code",
    code: url!.searchParams.get("code")!,
    code_verifier: verifier,
    redirect_uri: "http://localhost:49152/callback",
  });
  expect(renewed.status).toBe(200);
  expect(await needsReconnect()).toEqual([false]);
});

it("refuses oversized and too frequent requests before running a tool", async () => {
  const { cookie } = await user("busy");
  const { access_token } = await connect(cookie);
  const large = await call(access_token, "submit_proposal", {
    padding: "x".repeat(AGENT_REVIEW_LIMITS.connectorBytes),
  });
  expect(large.response.status).toBe(413);
  await database.prisma.agentUsage.updateMany({
    where: { userId: "busy" },
    data: { dayCount: AGENT_REVIEW_LIMITS.perDay },
  });
  const limited = await call(access_token, "list_reviews", {});
  expect(limited.response.status).toBe(429);
  expect(Number(limited.response.headers.get("retry-after"))).toBeGreaterThan(
    0,
  );
});

it("limits an agent to the permissions the user granted", async () => {
  const { cookie } = await user("reader");
  const { url } = await authorize(cookie, { scope: "review:read" });
  const consent = await post(
    "oauth2/consent",
    { accept: true, oauth_query: url!.search.slice(1) },
    cookie,
  );
  const code = new URL(
    ((await consent.json()) as { url: string }).url,
  ).searchParams.get("code")!;
  const { access_token } = (await (
    await token({
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      redirect_uri: "http://localhost:49152/callback",
    })
  ).json()) as { access_token: string };
  const { result } = await call(access_token, "submit_proposal", {
    reviewId: ALL_AREAS,
    proposal: {
      format: "verso.review-proposal",
      schemaVersion: 2,
      resumeId: "resume",
      language: "en-US",
      baseRevision: 42,
      reviewId: ALL_AREAS,
      selectionContextId: "context",
      edits: [],
    },
  });
  expect(result?.isError).toBe(true);
  expect(result?.content[0].text).toContain("not allowed");
});

it("continues an agent authorization after a provider sign-in", async () => {
  await createUser(database.prisma, "returning");
  await database.prisma.user.update({
    where: { id: "returning" },
    data: { emailVerified: true },
  });
  const github = (await getAuth().$context).socialProviders.find(
    ({ id }) => id === "github",
  )!;
  vi.spyOn(github, "validateAuthorizationCode").mockResolvedValue({
    accessToken: "github-token",
  });
  vi.spyOn(github, "getUserInfo").mockResolvedValue({
    user: {
      id: "7",
      name: "Returning",
      email: "returning@example.test",
      emailVerified: true,
    },
    data: { id: 7 },
  } as never);
  const { url } = await authorize();
  expect(url?.pathname).toBe("/sign-in");
  const started = await post("sign-in/social", {
    provider: "github",
    callbackURL: "/app",
    errorCallbackURL: `/sign-in${url!.search}`,
    oauth_query: url!.search.slice(1),
  });
  expect(started.status).toBe(200);
  const state = new URL(
    ((await started.json()) as { url: string }).url,
  ).searchParams.get("state");
  const cookie = started.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  const finished = await GET(
    new Request(
      `${ORIGIN}/api/auth/callback/github?code=isolated&state=${state}`,
      { headers: { cookie, "sec-fetch-mode": "navigate" } },
    ),
  );
  expect(new URL(finished.headers.get("location")!, ORIGIN).pathname).toBe(
    "/connect",
  );
});

it("removes agent access with the account", async () => {
  const { cookie } = await user("leaving");
  await connect(cookie);
  await database.prisma.user.delete({ where: { id: "leaving" } });
  expect(await database.prisma.oauthConsent.count()).toBe(0);
  expect(await database.prisma.oauthRefreshToken.count()).toBe(0);
});

it("adds Career details only when the user selects it, also for an app that is already connected", async () => {
  const { cookie } = await user("upgrading");
  const requested =
    "review:read review:propose career:read career:propose offline_access";
  const approve = async (scope: string) => {
    const { url } = await authorize(cookie, {
      scope: requested,
      prompt: "consent",
    });
    expect(url?.pathname).toBe("/connect");
    const consent = await post(
      "oauth2/consent",
      { accept: true, scope, oauth_query: url!.search.slice(1) },
      cookie,
    );
    const code = new URL(
      ((await consent.json()) as { url: string }).url,
    ).searchParams.get("code")!;
    const response = await token({
      grant_type: "authorization_code",
      code,
      code_verifier: verifier,
      redirect_uri: "http://localhost:49152/callback",
    });
    return ((await response.json()) as { access_token: string }).access_token;
  };
  const career = async (bearer: string) =>
    (await call(bearer, "list_career_shares", {})).result?.isError ?? false;
  const first = await connect(cookie);
  expect(await career(first.access_token)).toBe(true);
  // The app asks for more, and the user keeps the default choice.
  expect(
    await career(await approve("review:read review:propose offline_access")),
  ).toBe(true);
  const upgraded = await approve(requested);
  expect(await career(upgraded)).toBe(false);
  // The earlier token gains nothing from the new approval.
  expect(await career(first.access_token)).toBe(true);
  // Withdrawing the permission applies to tokens that still carry it.
  await approve("review:read review:propose offline_access");
  expect(await career(upgraded)).toBe(true);
  const challenge = await call(null, "list_reviews", {});
  expect(challenge.response.headers.get("www-authenticate")).toContain(
    "career:read",
  );
});

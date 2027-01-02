import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

import {
  DELETE as removeProposalRoute,
  GET as suggestionsRoute,
} from "@/app/api/account/career-proposals/[proposalId]/route";
import { DELETE as removeShareRoute } from "@/app/api/account/career-shares/[shareId]/route";
import { POST as sendRoute } from "@/app/api/account/career-shares/route";
import type { AgentCaller } from "@/lib/account/agent-access";
import {
  disconnectAgent,
  readAgentConnections,
} from "@/lib/account/agent-review-repository";
import {
  agentCareerShares,
  markCareerProposalHandled,
  readCareerSuggestions,
  removeCareerProposal,
} from "@/lib/account/career-exchange";
import { sendCareerShare } from "@/lib/account/career-share-repository";
import {
  endReviewLinks,
  purgeExpired,
} from "@/lib/account/review-link-cleanup";
import {
  loadAccountWorkspace,
  replaceAccountWorkspace,
  resetAccountWorkspace,
} from "@/lib/account/workspace-repository";
import type { CareerDetailsExport } from "@/lib/career/career-share";
import {
  connectAgent,
  largeReviewDocument,
} from "@/tests/support/db/agent-reviews";
import { callTool, prepareShare } from "@/tests/support/db/career-shares";
import {
  createSession,
  createUser,
  startTestDatabase,
  type TestDatabase,
} from "@/tests/support/db/database";
import { seedWorkspace } from "@/tests/support/db/releases";
import { ACCOUNT_SESSION_HEADER } from "@/types-and-constants/account";
import {
  AGENT_SCOPES,
  CAREER_SHARE_LIMITS,
  REVIEW_SCOPES,
} from "@/types-and-constants/agent-review";

const ORIGIN = "http://localhost:3000";
const MIGRATION = "20261231000001_career_shares";

vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => {},
}));

let database: TestDatabase;

beforeAll(async () => {
  vi.stubEnv("DATABASE_URL", "postgresql://isolated-test-database");
  vi.stubEnv("BETTER_AUTH_URL", ORIGIN);
  vi.stubEnv("BETTER_AUTH_SECRET", "isolated-career-shares-secret-32-chars");
  vi.stubEnv("GITHUB_CLIENT_ID", "test-client");
  vi.stubEnv("GITHUB_CLIENT_SECRET", "test-secret");
  vi.stubEnv("REVIEW_CONNECTOR", "1");
  vi.stubEnv("CRON_SECRET", "isolated-cron-secret");
  database = await startTestDatabase({ before: MIGRATION });
  // An installation and one app from before Career details existed.
  await database.prisma.oauthResource.create({
    data: {
      id: "resource",
      identifier: `${ORIGIN}/api/mcp`,
      name: "Verso",
      allowedScopes: ["review:read", "review:propose", "offline_access"],
    },
  });
  await createUser(database.prisma, "earlier");
  for (const [id, scopes] of [
    ["full", ["review:read", "review:propose", "offline_access"]],
    ["narrow", ["review:read"]],
  ] as const)
    await database.prisma.oauthClient.create({
      data: {
        id,
        clientId: `https://${id}.example/c.json`,
        scopes: [...scopes],
      },
    });
  await database.prisma.oauthConsent.create({
    data: {
      id: "consent",
      clientId: "https://full.example/c.json",
      userId: "earlier",
      scopes: Object.keys(REVIEW_SCOPES),
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  });
  await database.migrate();
});

beforeEach(async () => {
  await database.prisma.user.deleteMany({ where: { id: { not: "earlier" } } });
  await createUser(database.prisma, "owner");
  await seedWorkspace(database, "owner", largeReviewDocument(), 42);
});

afterAll(async () => {
  await database?.close();
  vi.unstubAllEnvs();
});

const connect = (host?: string, scopes = Object.keys(AGENT_SCOPES)) =>
  connectAgent(database, "owner", host, scopes);
const connections = () => readAgentConnections(database.prisma, "owner");

const role = (handoffId: string, extra: object = {}, change: object = {}) => ({
  proposal: {
    format: "verso.career-proposal",
    schemaVersion: 1,
    handoffId,
    proposalId: "one",
    changes: [
      {
        id: "c1",
        op: "set",
        target: { profile: "city" },
        property: "wording",
        language: "en-US",
        before: null,
        after: "Lisbon",
        reason: "The user said so",
        source: "user",
        ...change,
      },
    ],
    ...extra,
  },
});

const submit = (caller: AgentCaller, args: object) =>
  callTool(caller, "submit_career_proposal", args);

it("lets existing installations ask for Career details without granting it", async () => {
  const { allowedScopes } =
    await database.prisma.oauthResource.findFirstOrThrow();
  expect(allowedScopes).toEqual([
    "review:read",
    "review:propose",
    "offline_access",
    "career:read",
    "career:propose",
  ]);
  const clients = await database.prisma.oauthClient.findMany({
    where: { id: { in: ["full", "narrow"] } },
    orderBy: { id: "asc" },
  });
  expect(clients.map(({ scopes }) => scopes)).toEqual([
    allowedScopes,
    ["review:read"],
  ]);
  const consent = await database.prisma.oauthConsent.findUniqueOrThrow({
    where: { id: "consent" },
  });
  expect(consent.scopes).toEqual(["review:read", "review:propose"]);
});

it("refuses every Career details tool to an app with resume reviews only", async () => {
  const caller = await connect("reviews.example", Object.keys(REVIEW_SCOPES));
  for (const [name, args] of [
    ["get_career_guide", {}],
    ["list_career_shares", {}],
    ["fetch_career_details", { shareId: "any" }],
    ["submit_career_proposal", role("h-1")],
  ] as const) {
    const { refused, text } = await callTool(caller, name, args);
    expect(refused).toBe(true);
    expect(text[0]).toContain("reconnect Verso");
  }
  expect((await callTool(caller, "list_reviews")).refused).toBe(false);
  await expect(
    sendCareerShare("owner", await prepareShare(caller)),
  ).rejects.toMatchObject({ code: "conflict" });
  expect(await database.prisma.careerProposal.count()).toBe(0);
});

it("sends only the chosen details, to one app of one user", async () => {
  const chosen = await connect();
  const other = await connect("other.example");
  await createUser(database.prisma, "stranger");
  await seedWorkspace(database, "stranger", largeReviewDocument(), 42);
  const stranger = await connectAgent(
    database,
    "stranger",
    "agent.example",
    Object.keys(AGENT_SCOPES),
  );
  const { document } = (await loadAccountWorkspace("owner"))!;
  const [section] = document.sections;
  const request = await prepareShare(chosen, {
    summary: false,
    sectionIds: [section.id],
    entryIds: section.entries.map(({ id }) => id),
  });
  const { sentId } = await sendCareerShare("owner", request);

  const [listed] = JSON.parse(
    (await callTool(chosen, "list_career_shares")).text[0],
  ) as { shareId: string; parts: number }[];
  expect(listed.shareId).toBe(sentId);
  const parts: string[] = [];
  for (let part = 1; part <= listed.parts; part++)
    parts.push(
      (
        await callTool(chosen, "fetch_career_details", {
          shareId: sentId,
          part,
        })
      ).text[1],
    );
  expect(parts[0]).toContain(request.handoffId);
  const json = parts
    .slice(1)
    .map((part) => JSON.parse(part) as Partial<CareerDetailsExport>);
  const entries = json.flatMap(({ sections = [] }) =>
    sections.flatMap((item) => item.entries),
  );
  expect(entries.map(({ id }) => id)).toEqual(
    section.entries.map(({ id }) => id),
  );
  const name = document.profile.fields[0].wording["en-US"];
  expect(name).toBeTruthy();
  expect(parts.join("")).not.toContain(name);
  expect(parts.join("")).toContain("notShared");

  for (const caller of [other, stranger]) {
    expect((await callTool(caller, "list_career_shares")).text[0]).toContain(
      "has not sent you any",
    );
    expect(
      await callTool(caller, "fetch_career_details", { shareId: sentId }),
    ).toEqual(
      await callTool(caller, "fetch_career_details", { shareId: "unknown" }),
    );
  }
});

it("replays a retried send and refuses changed content", async () => {
  const caller = await connect();
  const request = await prepareShare(caller);
  const first = await sendCareerShare("owner", request);
  expect(first.replayed).toBe(false);
  expect(await sendCareerShare("owner", request)).toMatchObject({
    replayed: true,
    sentId: first.sentId,
  });
  await expect(
    sendCareerShare("owner", { ...request, handoffId: "h-other" }),
  ).rejects.toMatchObject({ code: "operation_mismatch" });
  const operationId = randomUUID();
  for (const change of [
    { revision: 41 },
    { generation: 9 },
    { detailsSha256: "0".repeat(64) },
    { selection: { ...request.selection, contact: true } },
  ])
    await expect(
      sendCareerShare("owner", { ...request, operationId, ...change }),
    ).rejects.toMatchObject({ code: "conflict" });
  // Sending the same handoff again replaces the earlier share.
  const again = await sendCareerShare("owner", { ...request, operationId });
  expect(again.connections.careerShares.map(({ id }) => id)).toEqual([
    operationId,
  ]);
});

it("limits open shares", async () => {
  const caller = await connect();
  const template = await prepareShare(caller, { sectionIds: [], entryIds: [] });
  await sendCareerShare("owner", template);
  const row = await database.prisma.careerShare.findFirstOrThrow();
  await database.prisma.careerShare.createMany({
    data: Array.from(
      { length: CAREER_SHARE_LIMITS.shares - 1 },
      (_, index) => ({
        ...row,
        id: `share-${index}`,
        handoffId: `h-${index}`,
      }),
    ),
  });
  await expect(
    sendCareerShare(
      "owner",
      await prepareShare(caller, { sectionIds: [], entryIds: [] }),
    ),
  ).rejects.toMatchObject({ code: "quota_exceeded" });
});

it("accepts additions without a share and commits nothing", async () => {
  const caller = await connect();
  const guide = (await callTool(caller, "get_career_guide")).text[0];
  const handoffId = /`(h-[0-9a-f-]+)`/.exec(guide)![1];
  const { refused, text } = await submit(caller, role(handoffId));
  expect(refused).toBe(false);
  expect(JSON.parse(text[0])).toMatchObject({
    received: 1,
    additions: 1,
    changes: 0,
    version: 1,
    issues: [],
  });
  expect((await loadAccountWorkspace("owner"))!.revision).toBe(42);
  const [stored] = (await connections()).careerProposals;
  expect(stored).toMatchObject({ handoffId, changes: 1, handled: false });
  expect(
    JSON.parse((await readCareerSuggestions("owner", stored.id)).proposal),
  ).toEqual(role(handoffId).proposal);
});

it("refuses changes to details that were not shared, and says nothing about them", async () => {
  const caller = await connect();
  const { document } = (await loadAccountWorkspace("owner"))!;
  const [first, second] = document.sections.filter(
    ({ entries }) => entries.length,
  );
  const request = await prepareShare(caller, {
    sectionIds: [first.id],
    entryIds: [first.entries[0].id],
  });
  await sendCareerShare("owner", request);
  const rename = (id: string) =>
    role(
      request.handoffId,
      { workspaceId: request.workspaceId, revision: 42 },
      {
        target: { id },
        property: "name",
        language: undefined,
        before: "Guess",
        after: "New",
      },
    );
  const real = await submit(caller, rename(second.entries[0].id));
  const invented = await submit(caller, rename("invented"));
  expect(real.refused).toBe(true);
  expect(real).toEqual(invented);
  // The user withheld the city, so its presence is all the app may learn.
  const filled = await submit(caller, role(request.handoffId));
  expect(filled.refused).toBe(true);
  expect(await database.prisma.careerProposal.count()).toBe(0);
  // A shared value that was quoted wrongly is stored and reported.
  const wrong = await submit(caller, rename(first.entries[0].id));
  expect(wrong.refused).toBe(false);
  expect(JSON.parse(wrong.text[0]).issues).toMatchObject([
    { changeId: "c1", code: "before_mismatch" },
  ]);
  // Without its share, the same change needs a new one.
  await database.prisma.careerShare.deleteMany();
  expect((await submit(caller, rename(first.entries[0].id))).refused).toBe(
    true,
  );
});

it("replaces corrected versions, ignores repeats, and limits both", async () => {
  const caller = await connect();
  const send = async (after: string, proposalId = "one") => {
    const { text } = await submit(
      caller,
      role("h-1", { proposalId }, { after }),
    );
    return text[0].startsWith("{") ? JSON.parse(text[0]).version : text[0];
  };
  const both = await Promise.all([send("Lisbon"), send("Lisbon")]);
  expect(both).toEqual([1, 1]);
  expect(await send("Porto")).toBe(2);
  expect(await send("Porto")).toBe(2);
  const [stored] = (await connections()).careerProposals;
  await markCareerProposalHandled("owner", stored.id, 1);
  expect((await connections()).careerProposals[0].handled).toBe(false);
  await expect(
    removeCareerProposal("owner", stored.id, 1),
  ).rejects.toMatchObject({ code: "conflict" });
  await markCareerProposalHandled("owner", stored.id, 2);
  expect((await connections()).careerProposals[0].handled).toBe(true);

  await database.prisma.careerProposal.updateMany({
    data: { number: CAREER_SHARE_LIMITS.versions },
  });
  expect(await send("Braga")).toContain("new proposalId");
  for (let index = 1; index < CAREER_SHARE_LIMITS.proposals; index++)
    expect(await send("Braga", `p${index}`)).toBe(1);
  expect(await send("Braga", "extra")).toContain("too many");
  await markCareerProposalHandled("owner", stored.id, 10);
  expect(await send("Braga", "extra")).toBe(1);
  expect(await database.prisma.careerProposal.count()).toBe(
    CAREER_SHARE_LIMITS.proposals,
  );
});

it("ends shares on disconnect and keeps the suggestions", async () => {
  const caller = await connect();
  await sendCareerShare("owner", await prepareShare(caller));
  await submit(caller, role("h-1"));
  await disconnectAgent("owner", caller.consentId);
  expect(await agentCareerShares(caller)).toEqual([]);
  const { careerShares, careerProposals } = await connections();
  expect(careerShares).toEqual([]);
  expect(careerProposals).toHaveLength(1);
  // A request that was authorized just before the disconnect stores nothing.
  const late = await submit(caller, role("h-2"));
  expect(late.refused).toBe(true);
  expect((await connections()).careerProposals).toHaveLength(1);
});

it("ends exchanges with the records, the workspace, and time", async () => {
  const caller = await connect();
  const seed = async () => {
    await sendCareerShare("owner", await prepareShare(caller));
    await submit(caller, role(`h-${randomUUID()}`));
  };
  const counts = async () => {
    const { careerShares, careerProposals } = await connections();
    return [careerShares.length, careerProposals.length];
  };
  await seed();
  const { document, workspaceId, revision, generation } =
    (await loadAccountWorkspace("owner"))!;
  const after = structuredClone(document);
  after.sections[0].entries.pop();
  await database.prisma.$transaction((tx) =>
    endReviewLinks(tx, "owner", document, after),
  );
  expect(await counts()).toEqual([0, 1]);

  await seed();
  await replaceAccountWorkspace("owner", {
    operationId: randomUUID(),
    kind: "import",
    reviewed: { workspaceId, revision, generation },
    document,
  });
  expect(await counts()).toEqual([0, 0]);

  await seed();
  const next = (await loadAccountWorkspace("owner"))!;
  await resetAccountWorkspace("owner", {
    operationId: randomUUID(),
    reviewed: {
      workspaceId: next.workspaceId,
      revision: next.revision,
      generation: next.generation,
    },
    confirmation: "DELETE",
  });
  expect(await counts()).toEqual([0, 0]);

  await seed();
  const day = 86_400_000;
  expect((await purgeExpired(new Date(Date.now() + day + 1000))).career).toBe(
    1,
  );
  expect(await counts()).toEqual([0, 1]);
  expect((await purgeExpired(new Date(Date.now() + 8 * day))).career).toBe(1);
  expect(await counts()).toEqual([0, 0]);

  await seed();
  await database.prisma.user.delete({ where: { id: "owner" } });
  expect(await database.prisma.careerShare.count()).toBe(0);
  expect(await database.prisma.careerProposal.count()).toBe(0);
});

it("serves the owner's routes only to the signed-in owner", async () => {
  const caller = await connect();
  const { cookie, sessionId } = await createSession(database.prisma, "owner");
  await createUser(database.prisma, "stranger");
  const stranger = await createSession(database.prisma, "stranger");
  const request = (
    session: { cookie: string; sessionId: string },
    method: string,
    query = "",
    body?: object,
  ) =>
    new Request(`${ORIGIN}/api/account/career${query}`, {
      method,
      headers: {
        cookie: session.cookie,
        origin: ORIGIN,
        [ACCOUNT_SESSION_HEADER]: session.sessionId,
        "content-type": "application/json",
      },
      body: body && JSON.stringify(body),
    });
  const owner = { cookie, sessionId };
  const share = await prepareShare(caller);
  expect(
    (await sendRoute(request(owner, "POST", "", { ...share, extra: 1 })))
      .status,
  ).toBe(400);
  const sent = await sendRoute(request(owner, "POST", "", share));
  expect(sent.status).toBe(200);
  await submit(caller, role("h-1"));
  const [{ id }] = (await connections()).careerProposals;
  const context = { params: Promise.resolve({ proposalId: id }) };
  expect(
    (await suggestionsRoute(request(stranger, "GET"), context)).status,
  ).toBe(404);
  expect((await suggestionsRoute(request(owner, "GET"), context)).status).toBe(
    200,
  );
  await removeProposalRoute(
    request(stranger, "DELETE", "?proposal=1"),
    context,
  );
  await removeShareRoute(request(stranger, "DELETE"), {
    params: Promise.resolve({ shareId: share.operationId }),
  });
  expect((await connections()).careerProposals).toHaveLength(1);
  expect((await connections()).careerShares).toHaveLength(1);
  await removeProposalRoute(request(owner, "DELETE", "?proposal=1"), context);
  await removeShareRoute(request(owner, "DELETE"), {
    params: Promise.resolve({ shareId: share.operationId }),
  });
  expect((await connections()).careerProposals).toEqual([]);
  expect((await connections()).careerShares).toEqual([]);
});

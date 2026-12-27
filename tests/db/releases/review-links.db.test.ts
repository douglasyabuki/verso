import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { DELETE as revokeRoute } from "@/app/api/account/review-links/[linkId]/route";
import { POST as createRoute } from "@/app/api/account/review-links/route";
import { GET as pdfRoute } from "@/app/review/[token]/resume.pdf/route";
import { GET as jsonRoute } from "@/app/review/[token]/review.json/route";
import { GET as pageRoute } from "@/app/review/[token]/route";
import { listReleases } from "@/lib/account/release-repository";
import {
  accountResumeOperation,
  reviewAccountResumeDeletion,
} from "@/lib/account/resume-deletion-repository";
import { purgeReviewLinks } from "@/lib/account/review-link-cleanup";
import {
  createReviewLink,
  revokeReviewLink,
} from "@/lib/account/review-link-repository";
import { savedOutputFingerprint } from "@/lib/account/saved-output";
import {
  commitAccountRecordOperation,
  commitAccountSave,
  loadAccountWorkspace,
  replaceAccountWorkspace,
  resetAccountWorkspace,
} from "@/lib/account/workspace-repository";
import { scopeFingerprint } from "@/lib/career/commit";
import { createEntry, readScope } from "@/lib/career/model";
import { sha256Hex } from "@/lib/career/output";
import { reviewRecordDeletion } from "@/lib/career/record-deletion";
import {
  exportResumeReview,
  prepareResumeReview,
} from "@/lib/career/resume-review";
import { resumeReviewWorkspace } from "@/tests/fixtures/resume-review";
import {
  createSession,
  createUser,
  startTestDatabase,
  type TestDatabase,
} from "@/tests/support/db/database";
import { pdf, seedWorkspace } from "@/tests/support/db/releases";
import { ACCOUNT_SESSION_HEADER } from "@/types-and-constants/account";
import type {
  ReviewLinkRequest,
  ReviewLinkResponse,
} from "@/types-and-constants/releases";
import {
  type ResumeReviewExport,
  REVIEW_AREAS,
  type ReviewArea,
} from "@/types-and-constants/resume-review";
import { defaultSectionIcons } from "@/types-and-constants/section-icons";

vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => {},
}));

const ORIGIN = "http://localhost:3000";
const DAY = 86_400_000;
let database: TestDatabase;

beforeAll(async () => {
  vi.stubEnv("DATABASE_URL", "postgresql://isolated-test-database");
  vi.stubEnv("BETTER_AUTH_URL", ORIGIN);
  vi.stubEnv("BETTER_AUTH_SECRET", "isolated-review-link-secret-32-characters");
  vi.stubEnv("GITHUB_CLIENT_ID", "test-client");
  vi.stubEnv("GITHUB_CLIENT_SECRET", "test-secret");
  database = await startTestDatabase();
});

beforeEach(() => database.prisma.reviewLink.deleteMany());

afterAll(async () => {
  await database?.close();
  vi.unstubAllEnvs();
});

/** Alex Morgan with an unused language entry that attaches a certification. */
function workspace() {
  const { document } = resumeReviewWorkspace();
  const certifications = document.sections.find(
    ({ kind }) => kind === "certifications",
  )!;
  const certificate = { ...createEntry("certifications"), id: "toefl" };
  const spanish = {
    ...createEntry("languages"),
    id: "spanish",
    evidence: [{ id: "attached", entryId: "toefl", archived: false }],
  };
  document.sections.push({
    ...structuredClone(certifications),
    id: "languages",
    kind: "languages",
    icon: defaultSectionIcons.languages,
    name: "Languages",
    heading: { "en-US": "Languages" },
    entries: [spanish],
  });
  certifications.entries.push(certificate);
  return { document, certifications };
}

async function owner() {
  const id = await createUser(database.prisma, randomUUID());
  const { document, certifications } = workspace();
  await seedWorkspace(database, id, document, 42);
  return { id, certifications, ...(await loadAccountWorkspace(id)) };
}
type Owner = Awaited<ReturnType<typeof owner>>;

/** Prepare the files the dialog would upload for the owner's workspace. */
async function reviewPackage(
  { document, collectionId, workspaceId, generation, revision }: Owner,
  {
    selected = [] as string[],
    bytes = pdf("review") as Uint8Array<ArrayBuffer> | null,
    edit = (() => {}) as (review: ResumeReviewExport) => void,
    areas = REVIEW_AREAS.filter(
      (area) => bytes !== null || area !== "Layout",
    ) as readonly ReviewArea[],
  } = {},
) {
  const resumeId = "software_engineer";
  const json = structuredClone(
    exportResumeReview(
      prepareResumeReview(document, resumeId, revision)!,
      revision,
      "a7k3",
      new Set(selected),
      false,
      bytes !== null,
      randomUUID(),
      areas,
    ),
  );
  edit(json);
  const review = new TextEncoder().encode(JSON.stringify(json, null, 2));
  const request: ReviewLinkRequest = {
    operationId: randomUUID(),
    collectionId: collectionId!,
    workspaceId,
    generation,
    revision,
    resumeId,
    reviewSha256: await sha256Hex(review),
    ...(bytes && {
      pdf: {
        sha256: await sha256Hex(bytes),
        fingerprint: (await savedOutputFingerprint(document, resumeId))!,
      },
    }),
  };
  return { request, files: { review, ...(bytes && { pdf: bytes }) } };
}

async function share(
  account: Owner,
  options?: Parameters<typeof reviewPackage>[1],
) {
  const { request, files } = await reviewPackage(account, options);
  const { list, linkId } = await createReviewLink(account.id, request, files);
  const link = list.reviewLinks.find(({ id }) => id === linkId)!;
  return { request, files, link };
}

/** Fetch a link's three URLs as an anonymous client, without any cookie. */
async function visit(token: string) {
  const context = { params: Promise.resolve({ token }) };
  const at = (path = "") => new Request(`${ORIGIN}/review/${token}${path}`);
  return {
    page: await pageRoute(at(), context),
    json: await jsonRoute(at("/review.json"), context),
    pdf: await pdfRoute(at("/resume.pdf"), context),
  };
}

const statuses = async (token: string) =>
  Object.values(await visit(token)).map(({ status }) => status);

const bytesOf = async (response: Response) =>
  new Uint8Array(await response.arrayBuffer());

/** Commit an unrelated Save that changes reviewed wording. */
async function saveSummary(id: string) {
  const head = await loadAccountWorkspace(id);
  const baseline = head.document.summary;
  const content = {
    workspaceId: head.workspaceId,
    generation: head.generation,
    scope: "summary",
    baseline,
    values: { ...baseline, wording: { "en-US": "Newer summary" } },
  };
  await commitAccountSave(id, {
    ...content,
    id: randomUUID(),
    fingerprint: scopeFingerprint(content),
    knownRevision: head.revision,
  });
}

async function deleteEntry(id: string, entryId: string) {
  const head = await loadAccountWorkspace(id);
  const review = (await reviewRecordDeletion(
    head,
    { kind: "entry", id: entryId },
    randomUUID(),
  ))!;
  await commitAccountRecordOperation(id, review.request, "first");
  return { head, ...review };
}

it("serves the exact files anonymously and keeps them after a newer Save", async () => {
  const account = await owner();
  const { files, link } = await share(account);
  for (const step of ["created", "saved again"]) {
    const { page, json, pdf } = await visit(link.token);
    expect([step, page.status, json.status, pdf.status]).toEqual([
      step,
      200,
      200,
      200,
    ]);
    expect(await bytesOf(json)).toEqual(files.review);
    expect(await bytesOf(pdf)).toEqual(files.pdf);
    const html = await page.text();
    expect(html).toContain(`href="/review/${link.token}/review.json"`);
    expect(html).toContain(`href="/review/${link.token}/resume.pdf"`);
    expect(html).not.toMatch(/<script|Alex Morgan|Software Engineer/i);
    for (const response of [page, json, pdf]) {
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.headers.get("x-robots-tag")).toContain("noindex");
    }
    await saveSummary(account.id);
  }
  expect(Date.parse(link.expiresAt) - Date.parse(link.createdAt)).toBe(DAY);
});

it("ends every URL on expiry and revocation, and purges only expired packages", async () => {
  const account = await owner();
  const [expired, revoked, kept] = [
    await share(account),
    await share(account),
    await share(account),
  ];
  await database.prisma.reviewLink.update({
    where: { id: expired.link.id },
    data: { expiresAt: new Date(Date.now() - 1) },
  });
  expect(await statuses(expired.link.token)).toEqual([404, 404, 404]);
  await revokeReviewLink(account.id, revoked.link.id);
  expect(await statuses(revoked.link.token)).toEqual([404, 404, 404]);
  expect(await statuses("A".repeat(43))).toEqual([404, 404, 404]);
  expect(await statuses("malformed")).toEqual([404, 404, 404]);
  expect(
    (await listReleases(account.id)).reviewLinks.map(({ id }) => id),
  ).toEqual([kept.link.id]);

  // Another account's activity removes the expired bytes.
  await share(await owner());
  const rows = await database.prisma.reviewLink.findMany({
    where: { userId: account.id },
    select: { id: true },
  });
  expect(rows).toEqual([{ id: kept.link.id }]);
  expect(await statuses(kept.link.token)).toEqual([200, 200, 200]);
});

it("purges expired packages during the daily Save cleanup", async () => {
  const account = await owner();
  const { link } = await share(account);
  await database.prisma.reviewLink.update({
    where: { id: link.id },
    data: { expiresAt: new Date(Date.now() - 1) },
  });
  await saveSummary((await owner()).id);
  expect(await database.prisma.reviewLink.count()).toBe(0);
  expect(await purgeReviewLinks(database.prisma, new Date())).toBe(0);
});

it("requires the owner's own session to create, list and revoke", async () => {
  const account = await owner();
  const other = await owner();
  const session = await createSession(database.prisma, account.id);
  const foreign = await createSession(database.prisma, other.id);
  const { request, files } = await reviewPackage(account);
  const upload = (
    headers: Record<string, string>,
    metadata: unknown = request,
  ) => {
    const body = new FormData();
    body.set("metadata", JSON.stringify(metadata));
    body.set("review", new Blob([files.review]), "review.json");
    body.set("pdf", new Blob([files.pdf!]), "resume.pdf");
    return createRoute(
      new Request(`${ORIGIN}/api/account/review-links`, {
        method: "POST",
        headers,
        body,
      }),
    );
  };
  const signed = {
    origin: ORIGIN,
    cookie: session.cookie,
    [ACCOUNT_SESSION_HEADER]: session.sessionId,
  };
  expect((await upload({ origin: ORIGIN })).status).toBe(401);
  expect(
    (await upload({ ...signed, origin: "https://attacker.test" })).status,
  ).toBe(403);
  expect(
    (await upload({ ...signed, [ACCOUNT_SESSION_HEADER]: foreign.sessionId }))
      .status,
  ).toBe(403);
  // The other account cannot share this workspace's review as its own.
  expect(
    (
      await upload({
        ...signed,
        cookie: foreign.cookie,
        [ACCOUNT_SESSION_HEADER]: foreign.sessionId,
      })
    ).status,
  ).toBe(409);
  // Metadata alone can push the complete request past the limit.
  expect(
    (await upload(signed, { ...request, padding: "x".repeat(4_300_000) }))
      .status,
  ).toBe(413);
  expect((await upload(signed, { ...request, extra: 1 })).status).toBe(400);
  expect(await database.prisma.reviewLink.count()).toBe(0);

  const response = await upload(signed);
  expect(response.status).toBe(200);
  const { list, linkId } = (await response.json()) as ReviewLinkResponse;
  const [link] = list.reviewLinks;
  expect(link.id).toBe(linkId);
  expect((await listReleases(other.id)).reviewLinks).toEqual([]);

  const revoke = (headers: Record<string, string>) =>
    revokeRoute(
      new Request(`${ORIGIN}/api/account/review-links/${linkId}`, {
        method: "DELETE",
        headers,
      }),
      { params: Promise.resolve({ linkId: linkId! }) },
    );
  expect((await revoke({ origin: ORIGIN })).status).toBe(401);
  await revoke({
    origin: ORIGIN,
    cookie: foreign.cookie,
    [ACCOUNT_SESSION_HEADER]: foreign.sessionId,
  });
  expect(await statuses(link.token)).toEqual([200, 200, 200]);
  expect((await revoke(signed)).status).toBe(200);
  expect(await statuses(link.token)).toEqual([404, 404, 404]);
});

it("compares the current revision with the saved workspace and checks an older one only structurally", async () => {
  const account = await owner();
  const altered = (review: ResumeReviewExport) => {
    review.content[0].entries[0].achievements[0].shared = "Never saved";
  };
  const create = async (
    options?: Parameters<typeof reviewPackage>[1],
    change?: (request: ReviewLinkRequest) => void,
  ) => {
    const { request, files } = await reviewPackage(account, options);
    change?.(request);
    return createReviewLink(account.id, request, files);
  };
  await expect(create({ edit: altered })).rejects.toMatchObject({
    code: "conflict",
  });
  await expect(
    create({}, (request) => {
      request.pdf!.fingerprint = `sha256:${"0".repeat(64)}`;
    }),
  ).rejects.toMatchObject({ code: "conflict" });
  // The browser renderer may report issues the server cannot see.
  await create({
    bytes: null,
    edit: (review) =>
      review.readinessIssues.push({
        code: "unsupported-text",
        label: "Summary",
      }),
  });

  await saveSummary(account.id);
  expect((await create({ edit: altered })).linkId).not.toBeNull();
  await expect(
    create({
      edit: (review) => Object.assign(review.content[0], { note: "extra" }),
    }),
  ).rejects.toMatchObject({ code: "invalid" });
  await expect(
    create({
      edit: (review) => {
        review.content[0].entries[0].entryId = "never_existed";
      },
    }),
  ).rejects.toMatchObject({ code: "conflict" });
});

it("rejects files that differ from their digests, metadata or PDF choice", async () => {
  const account = await owner();
  const { request, files } = await reviewPackage(account);
  const attempts: [ReviewLinkRequest, typeof files][] = [
    [request, { ...files, pdf: pdf("other") as typeof files.pdf }],
    [request, { review: files.review }],
    [{ ...request, pdf: undefined }, { review: files.review }],
    [{ ...request, revision: 41 }, files],
    [{ ...request, resumeId: "another" }, files],
  ];
  const text = new TextEncoder().encode(
    "not a PDF, only text",
  ) as Uint8Array<ArrayBuffer>;
  attempts.push([
    { ...request, pdf: { ...request.pdf!, sha256: await sha256Hex(text) } },
    { ...files, pdf: text },
  ]);
  for (const [metadata, content] of attempts)
    await expect(
      createReviewLink(account.id, metadata, content),
    ).rejects.toMatchObject({ code: "invalid" });
  await expect(
    createReviewLink(account.id, request, {
      ...files,
      pdf: new Uint8Array(4 * 1024 * 1024),
    }),
  ).rejects.toMatchObject({ code: "payload_too_large" });
  expect(await database.prisma.reviewLink.count()).toBe(0);
});

it("shares a JSON-only review without a PDF URL", async () => {
  const { link, files } = await share(await owner(), { bytes: null });
  expect(link.pdfBytes).toBeNull();
  const { page, json, pdf } = await visit(link.token);
  expect(await bytesOf(json)).toEqual(files.review);
  expect(pdf.status).toBe(404);
  expect(await page.text()).not.toContain("resume.pdf");
});

it("replays a create only while its link is active and never revives an ended one", async () => {
  const account = await owner();
  const active = await share(account);
  const again = () =>
    createReviewLink(account.id, active.request, active.files);
  expect(await again()).toMatchObject({
    linkId: active.link.id,
    replayed: true,
  });
  await expect(
    createReviewLink(
      account.id,
      { ...active.request, revision: 41 },
      active.files,
    ),
  ).rejects.toMatchObject({ code: "invalid" });

  // Expired, but no cleanup has deleted the row yet.
  const past = new Date(Date.now() - 1);
  await database.prisma.reviewLink.update({
    where: { id: active.link.id },
    data: { expiresAt: past },
  });
  expect(await again()).toMatchObject({
    linkId: null,
    replayed: true,
    list: { reviewLinks: [] },
  });
  expect(
    await database.prisma.reviewLink.findMany({
      select: { id: true, expiresAt: true },
    }),
  ).toEqual([{ id: active.link.id, expiresAt: past }]);
  const fresh = await createReviewLink(
    account.id,
    { ...active.request, operationId: randomUUID() },
    active.files,
  );
  expect(fresh.replayed).toBe(false);
  expect(fresh.linkId).not.toBe(active.link.id);
  expect(fresh.list.reviewLinks[0].token).not.toBe(active.link.token);

  const revoked = await share(account);
  await revokeReviewLink(account.id, revoked.link.id);
  expect(
    await createReviewLink(account.id, revoked.request, revoked.files),
  ).toMatchObject({ linkId: null, replayed: true });
  expect(await statuses(revoked.link.token)).toEqual([404, 404, 404]);
});

it("allows ten active links and frees a place when one ends", async () => {
  const account = await owner();
  const links = [];
  for (let index = 0; index < 10; index++)
    links.push((await share(account, { bytes: null })).link);
  await expect(share(account)).rejects.toMatchObject({
    code: "quota_exceeded",
  });
  await revokeReviewLink(account.id, links[0].id);
  await share(account);
  expect((await listReleases(account.id)).reviewLinks).toHaveLength(10);
});

it("revokes links containing a deleted unused entry, and Undo does not restore them", async () => {
  const account = await owner();
  const project = await share(account, { selected: ["release_dashboard"] });
  const plain = await share(account);
  const { head, request, inverse } = await deleteEntry(
    account.id,
    "release_dashboard",
  );
  expect(await statuses(project.link.token)).toEqual([404, 404, 404]);
  expect(await statuses(plain.link.token)).toEqual([200, 200, 200]);

  const stale = await reviewPackage(account, {
    selected: ["release_dashboard"],
  });
  await expect(
    createReviewLink(account.id, stale.request, stale.files),
  ).rejects.toMatchObject({ code: "conflict" });

  const removed = await loadAccountWorkspace(account.id);
  await commitAccountRecordOperation(
    account.id,
    {
      kind: "record-undo",
      operationId: randomUUID(),
      deletionId: request.operationId,
      target: request.target,
      inverse,
      workspaceId: head.workspaceId,
      revision: removed.revision,
      generation: head.generation,
    },
    "first",
  );
  expect((await loadAccountWorkspace(account.id)).document).toEqual(
    head.document,
  );
  expect(await statuses(project.link.token)).toEqual([404, 404, 404]);
  expect(
    await createReviewLink(account.id, project.request, project.files),
  ).toMatchObject({ linkId: null });
});

it("revokes links containing a deleted attached certification or section", async () => {
  const account = await owner();
  const attached = await share(account, { selected: ["spanish"] });
  const plain = await share(account);
  expect(new TextDecoder().decode(attached.files.review)).toContain("toefl");
  await deleteEntry(account.id, "toefl");
  expect(await statuses(attached.link.token)).toEqual([404, 404, 404]);
  expect(await statuses(plain.link.token)).toEqual([200, 200, 200]);

  const head = await loadAccountWorkspace(account.id);
  const review = (await reviewRecordDeletion(
    head,
    { kind: "section", id: "experience" },
    randomUUID(),
  ))!;
  await commitAccountRecordOperation(account.id, review.request, "first");
  expect(await statuses(plain.link.token)).toEqual([404, 404, 404]);
});

it.each(["reviewed deletion", "ordinary Save"])(
  "revokes a resume's links after a %s",
  async (path) => {
    const account = await owner();
    const { link } = await share(account);
    const scope = "resume/software_engineer";
    if (path === "reviewed deletion") {
      const { request } = await reviewAccountResumeDeletion(account.id, scope);
      await accountResumeOperation(
        account.id,
        { ...request, operationId: randomUUID() },
        "commit",
      );
    } else {
      const content = {
        workspaceId: account.workspaceId,
        generation: account.generation,
        scope,
        baseline: readScope(account.document, scope),
        values: null,
      };
      await commitAccountSave(account.id, {
        ...content,
        id: randomUUID(),
        fingerprint: scopeFingerprint(content),
        knownRevision: account.revision,
      });
    }
    expect((await loadAccountWorkspace(account.id)).document.resumes).toEqual(
      [],
    );
    expect(await statuses(link.token)).toEqual([404, 404, 404]);
  },
);

it("ends every link on replacement, rollback, reset and account deletion", async () => {
  const account = await owner();
  const outgoing = await share(account);
  const replaced = await replaceAccountWorkspace(account.id, {
    operationId: randomUUID(),
    kind: "replace",
    reviewed: account,
    document: account.document,
  });
  expect(await statuses(outgoing.link.token)).toEqual([404, 404, 404]);
  // A delayed copy of an earlier create belongs to the replaced workspace.
  const late = await reviewPackage(account);
  await expect(
    createReviewLink(account.id, late.request, late.files),
  ).rejects.toMatchObject({ code: "conflict" });

  const second = await share({ ...account, ...replaced });
  const restored = await replaceAccountWorkspace(account.id, {
    operationId: randomUUID(),
    kind: "rollback",
    reviewed: replaced,
  });
  expect(await statuses(second.link.token)).toEqual([404, 404, 404]);
  expect(await statuses(outgoing.link.token)).toEqual([404, 404, 404]);

  const third = await share({ ...account, ...restored });
  await resetAccountWorkspace(account.id, {
    operationId: randomUUID(),
    reviewed: restored,
    confirmation: "DELETE",
  });
  expect(await statuses(third.link.token)).toEqual([404, 404, 404]);

  const leaving = await owner();
  const last = await share(leaving);
  await database.prisma.user.delete({ where: { id: leaving.id } });
  expect(await statuses(last.link.token)).toEqual([404, 404, 404]);
});

it("shares a layout-only review, rejects a widened scope, and still ends it when a printed entry is deleted", async () => {
  const account = await owner();
  const areas = ["Layout"] as const;
  const { link } = await share(account, { areas });
  const { json } = await visit(link.token);
  const served = await json.text();
  expect(served).not.toMatch(/Alex Morgan|GitHub Actions|Release dashboard/);
  expect(JSON.parse(served).review.areas).toEqual(areas);

  const attempt = async (edit: (review: ResumeReviewExport) => void) => {
    const { request, files } = await reviewPackage(account, { areas, edit });
    return createReviewLink(account.id, request, files);
  };
  await expect(
    attempt((review) => {
      review.review.areas = ["Wording", "Layout"];
    }),
  ).rejects.toMatchObject({ code: "conflict" });
  await expect(
    attempt((review) => {
      review.content[0].entries[0].fields.push({
        id: "northwind_title",
        label: "Title",
        fact: "Software Engineer",
      });
    }),
  ).rejects.toMatchObject({ code: "invalid" });

  await deleteEntry(account.id, "northwind");
  expect(await statuses(link.token)).toEqual([404, 404, 404]);
});

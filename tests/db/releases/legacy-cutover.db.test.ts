import { createHash, randomBytes, randomUUID } from "node:crypto";

import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { servePublicPdf } from "@/lib/account/public-pdf";
import {
  createRelease,
  listReleases,
  revokeLink,
} from "@/lib/account/release-repository";
import { loadAccountWorkspace } from "@/lib/account/workspace-repository";
import {
  createUser,
  startTestDatabase,
  type TestDatabase,
} from "@/tests/support/db/database";
import {
  pdf,
  readyDocument,
  releaseMetadata,
} from "@/tests/support/db/releases";
import { LEGACY_RELEASES_FROZEN } from "@/types-and-constants/releases";

// An account as it stood before private versions: legacy links with latest,
// pinned and revoked releases from the current and previous workspaces. The
// test upgrades it through every later migration and reads the same URLs.
const FIRST_NEW_MIGRATION = "20261220000001_private_versions";
const origin = "http://localhost:3000";
let database: TestDatabase;

beforeAll(async () => {
  vi.stubEnv("DATABASE_URL", "postgresql://isolated-test-database");
  vi.stubEnv("BETTER_AUTH_URL", origin);
  vi.stubEnv(
    "BETTER_AUTH_SECRET",
    "isolated-account-api-secret-with-at-least-32-chars",
  );
  vi.stubEnv("GITHUB_CLIENT_ID", "test-client");
  vi.stubEnv("GITHUB_CLIENT_SECRET", "test-secret");
  database = await startTestDatabase({ before: FIRST_NEW_MIGRATION });
});

afterAll(async () => {
  await database?.close();
  vi.unstubAllEnvs();
});

type LegacyRelease = {
  number: number;
  workspaceId: string;
  bytes: Uint8Array;
  revoked?: boolean;
};

/** Insert one link and its releases with the pre-cutover columns only. */
async function legacyLink(
  userId: string,
  resumeId: string,
  releases: LegacyRelease[],
  latest: number,
) {
  const { prisma } = database;
  const id = randomUUID();
  const token = randomBytes(32).toString("base64url");
  await prisma.$executeRaw`
    INSERT INTO "public_link" ("id","userId","token","resumeId","resumeName","autoRelease","nextNumber","updatedAt")
    VALUES (${id}, ${userId}, ${token}, ${resumeId}, 'Application', true, ${releases.length + 1}, now())`;
  let latestId: string | null = null;
  for (const release of releases) {
    const releaseId = randomUUID();
    if (release.number === latest) latestId = releaseId;
    const digest = createHash("sha256").update(release.bytes).digest("hex");
    await prisma.$executeRaw`
      INSERT INTO "public_release" ("id","linkId","userId","number","operationId","requestHash","resumeId","workspaceId","revision","generation","fingerprint","sourceSha256","locale","templateId","runtimeId","settingsSha256","pdfSha256","bytes","fileName","pdf","revokedAt")
      VALUES (${releaseId}, ${id}, ${userId}, ${release.number}, ${randomUUID()}, ${"0".repeat(64)}, ${resumeId}, ${release.workspaceId}, 1, 0, ${"sha256:" + "a".repeat(64)}, ${"a".repeat(64)}, 'en-US', 'yabuki-reference@2.0.0', 'legacy', ${"0".repeat(64)}, ${digest}, ${release.bytes.byteLength}, ${`resume-en-us-v${release.number}.pdf`}, ${Buffer.from(release.bytes)}, ${release.revoked ? new Date() : null})`;
  }
  await prisma.$executeRaw`UPDATE "public_link" SET "latestReleaseId" = ${latestId} WHERE "id" = ${id}`;
  return { id, token };
}

const read = async (response: Response) => ({
  status: response.status,
  bytes: response.ok ? new Uint8Array(await response.arrayBuffer()) : null,
});
// The /pdf/[token] and /pdf/[token]/[number] routes delegate to this handler.
const latest = async (token: string) => read(await servePublicPdf(token));
const pinned = async (token: string, number: number) =>
  read(await servePublicPdf(token, String(number)));

it("serves every legacy URL's exact bytes after the upgrade, freezes it and keeps revocation", async () => {
  const { prisma } = database;
  const user = await createUser(prisma, randomUUID());
  const current = randomUUID();
  const previous = randomUUID();
  const document = readyDocument();
  await prisma.$executeRaw`
    INSERT INTO "account_workspace" ("userId","workspaceId","revision","generation","document","updatedAt")
    VALUES (${user}, ${current}, 1, 0, ${JSON.stringify(document)}::jsonb, now())`;
  await prisma.$executeRaw`
    INSERT INTO "account_previous_workspace" ("userId","workspaceId","revision","generation","document","updatedAt")
    VALUES (${user}, ${previous}, 4, 0, ${JSON.stringify(document)}::jsonb, now())`;
  const mixed = await legacyLink(
    user,
    "resume",
    [
      { number: 1, workspaceId: previous, bytes: pdf("pinned previous") },
      { number: 2, workspaceId: current, bytes: pdf("latest current") },
      { number: 3, workspaceId: current, bytes: pdf("revoked"), revoked: true },
    ],
    2,
  );
  const unverified = await legacyLink(
    user,
    "retired",
    [{ number: 1, workspaceId: randomUUID(), bytes: pdf("unattributed") }],
    1,
  );
  const before = {
    latest: await latest(mixed.token),
    pinned: await pinned(mixed.token, 1),
    other: await latest(unverified.token),
  };
  expect(before.latest.bytes).toEqual(pdf("latest current"));

  await database.migrate();

  expect(await latest(mixed.token)).toEqual(before.latest);
  expect(await pinned(mixed.token, 1)).toEqual(before.pinned);
  expect(before.pinned.bytes).toEqual(pdf("pinned previous"));
  expect(await pinned(mixed.token, 2)).toEqual(before.latest);
  expect((await pinned(mixed.token, 3)).status).toBe(404);
  expect(await latest(unverified.token)).toEqual(before.other);
  expect(before.other.bytes).toEqual(pdf("unattributed"));

  // Automatic publishing ended; each link reports which workspace owns its PDFs.
  expect(
    await prisma.publicLink.count({
      where: { userId: user, autoRelease: true },
    }),
  ).toBe(0);
  const list = await listReleases(user);
  const provenance = (id: string) =>
    list.links.find((entry) => entry.id === id)?.provenance;
  expect(provenance(mixed.id)).toBe("mixed");
  expect(provenance(unverified.id)).toBe("unverified");

  // The upgraded workspace loads, and the frozen link refuses a new release.
  const head = await loadAccountWorkspace(user);
  expect(head.workspaceId).toBe(current);
  await expect(
    createRelease(user, releaseMetadata(head), pdf("new")),
  ).rejects.toMatchObject({
    code: "conflict",
    message: LEGACY_RELEASES_FROZEN,
  });
  expect(await latest(mixed.token)).toEqual(before.latest);

  await revokeLink(user, mixed.id);
  expect((await latest(mixed.token)).status).toBe(404);
  expect((await pinned(mixed.token, 1)).status).toBe(404);
  expect(await latest(unverified.token)).toEqual(before.other);
});

import { createHmac, randomBytes, randomUUID } from "node:crypto";

import { type BrowserContext, type Page, test } from "@playwright/test";
import { Client } from "pg";

import { accountsTestEnv } from "@/playwright.accounts.config";

let database: Client;

export function setupAccountTests() {
  test.beforeAll(async () => {
    const connectionString = process.env.ACCOUNTS_E2E_DATABASE_URL;
    if (!connectionString)
      throw new Error("Account test database did not start");
    // Playwright can run several files in one worker; closed pg clients cannot reconnect.
    database = new Client({ connectionString });
    await database.connect();
  });

  test.afterAll(async () => {
    await database?.end();
  });
}

let clientIp = 0;

/** Create a user and database session as a provider callback would, and sign the browser in.
 * Each signed-in context gets its own client IP: Better Auth rate-limits per IP and
 * only resets after a quiet window, so one shared localhost bucket would otherwise
 * exhaust across the whole suite. Next.js keeps a client-supplied X-Forwarded-For. */
async function signIn(
  context: BrowserContext,
  userId = randomUUID(),
  origin = accountsTestEnv.BETTER_AUTH_URL,
) {
  clientIp += 1;
  await context.setExtraHTTPHeaders({
    "x-forwarded-for": `10.${(process.pid >> 8) & 255}.${process.pid & 255}.${clientIp % 250}`,
  });
  await database.query(
    `INSERT INTO "user" (id, name, email, "updatedAt") VALUES ($1, $2, $3, now())
     ON CONFLICT (id) DO NOTHING`,
    [userId, `User ${userId.slice(0, 4)}`, `${userId}@example.test`],
  );
  const sessionId = randomUUID();
  const token = randomUUID();
  await database.query(
    `INSERT INTO session (id, "expiresAt", token, "userId", "updatedAt")
     VALUES ($1, now() + interval '1 day', $2, $3, now())`,
    [sessionId, token, userId],
  );
  const signature = createHmac("sha256", accountsTestEnv.BETTER_AUTH_SECRET)
    .update(token)
    .digest("base64");
  await context.addCookies([
    {
      name: "better-auth.session_token",
      value: encodeURIComponent(`${token}.${signature}`),
      url: origin,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
  return { userId, sessionId };
}

async function revision(userId: string): Promise<number | undefined> {
  const result = await database.query<{ revision: number }>(
    `SELECT revision FROM account_workspace WHERE "userId" = $1`,
    [userId],
  );
  return result.rows[0]?.revision;
}

export async function latestUrl(userId: string) {
  const result = await database.query<{ token: string }>(
    `SELECT token FROM public_link WHERE "userId" = $1`,
    [userId],
  );
  return `/pdf/${result.rows[0].token}`;
}

/** Seed a legacy link with a latest release and one numbered release, as
 * accounts published them before the cutover, owned by the active collection.
 * @param userId Owner with a committed account workspace.
 * @param resumeId Resume the link serves.
 * @param pdf PDF bytes served by both releases.
 * @returns {Promise<string>} The latest URL path.
 * @example await seedLegacyLink(userId, resume.id, bytes)
 */
export async function seedLegacyLink(
  userId: string,
  resumeId: string,
  pdf: Uint8Array,
): Promise<string> {
  const linkId = randomUUID();
  const latestId = randomUUID();
  const token = randomBytes(32).toString("base64url");
  await database.query(
    `INSERT INTO public_link (id, "userId", token, "resumeId", "resumeName", "nextNumber", "updatedAt")
     VALUES ($1, $2, $3, $4, 'Application', 3, now())`,
    [linkId, userId, token, resumeId],
  );
  for (const number of [1, 2])
    await database.query(
      `INSERT INTO public_release (id, "linkId", "userId", number, "operationId", "requestHash", "resumeId",
         "workspaceId", revision, generation, "collectionId", fingerprint, "sourceSha256", locale, "templateId",
         "runtimeId", "settingsSha256", "pdfSha256", bytes, "fileName", pdf)
       SELECT $1, $2, $3, $4, $5, 'seed', $6, w."workspaceId", w.revision, w.generation, w."collectionId",
         'sha256:seed', 'seed', 'en-US', 'seed', 'seed', 'seed', 'seed', $7, 'resume.pdf', $8
       FROM account_workspace w WHERE w."userId" = $3`,
      [
        number === 2 ? latestId : randomUUID(),
        linkId,
        userId,
        number,
        randomUUID(),
        resumeId,
        pdf.byteLength,
        Buffer.from(pdf),
      ],
    );
  await database.query(
    `UPDATE public_link SET "latestReleaseId" = $1 WHERE id = $2`,
    [latestId, linkId],
  );
  return `/pdf/${token}`;
}

export async function releaseCount(userId: string) {
  const result = await database.query<{ count: string }>(
    `SELECT count(*) FROM public_release WHERE "userId" = $1`,
    [userId],
  );
  return Number(result.rows[0].count);
}

function status(page: Page, text: string | RegExp) {
  return page.getByRole("status").filter({ hasText: text });
}

async function editFullName(page: Page, name: string) {
  await page.getByRole("button", { name: "Profile", exact: true }).click();
  await page.getByRole("textbox", { name: "Full name" }).fill(name);
}

function saveButton(page: Page, name = "Save") {
  return page
    .getByRole("region", { name: "Editing form" })
    .getByRole("button", { name, exact: true });
}
export { database, editFullName, revision, saveButton, signIn, status };

import { createHash, randomBytes, randomUUID } from "node:crypto";

import { expect, type Page } from "@playwright/test";

import { accountsTestEnv } from "@/playwright.accounts.config";
import { database, signIn } from "@/tests/support/e2e/accounts";
import { AGENT_SCOPES } from "@/types-and-constants/agent-review";

const ORIGIN = accountsTestEnv.BETTER_AUTH_URL;
/** Not HTTPS, so Verso uses the seeded client instead of fetching its document. */
const CLIENT = "http://agent.example/client.json";
const REDIRECT = "http://127.0.0.1:49152/callback";

/** Approve the fictional app on the real consent page and exchange its code. */
export async function connect(
  page: Page,
  scopes: readonly string[] = ["review:read", "review:propose"],
) {
  await database.query(
    `INSERT INTO oauth_client (id, "clientId", name, "redirectUris", "tokenEndpointAuthMethod",
       "applicationType", "grantTypes", "responseTypes", scopes, "requirePKCE", "createdAt", "updatedAt")
     VALUES ($1, $2, 'Example Agent', $3, 'none', 'native', $4, '{code}', $5, true, now(), now())
     ON CONFLICT DO NOTHING`,
    [
      randomUUID(),
      CLIENT,
      [REDIRECT],
      ["authorization_code", "refresh_token"],
      [...Object.keys(AGENT_SCOPES), "offline_access"],
    ],
  );
  // Discovery links real apps to the connector; this one needs the link seeded.
  await fetch(`${ORIGIN}/.well-known/oauth-authorization-server/api/auth`);
  await database.query(
    `INSERT INTO oauth_client_resource (id, "clientId", "resourceId", "createdAt")
     SELECT $1, $2, identifier, now() FROM oauth_resource WHERE identifier = $3`,
    [randomUUID(), CLIENT, `${ORIGIN}/api/mcp`],
  );
  const verifier = randomBytes(32).toString("base64url");
  const returned = page.waitForRequest((request) =>
    request.url().startsWith(REDIRECT),
  );
  await page.route(`${REDIRECT}**`, (route) =>
    route.fulfill({ body: "Connected" }),
  );
  await page.goto(
    `/api/auth/oauth2/authorize?${new URLSearchParams({
      response_type: "code",
      client_id: CLIENT,
      redirect_uri: REDIRECT,
      scope: [...scopes, "offline_access"].join(" "),
      state: "state",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
      resource: `${ORIGIN}/api/mcp`,
    })}`,
  );
  await expect(page.getByText("agent.example", { exact: true })).toBeVisible();
  // Career details is never selected in advance.
  const career = page.getByRole("checkbox", { name: "Career details" });
  if (scopes.some((scope) => scope.startsWith("career:"))) {
    await expect(career).not.toBeChecked();
    await career.click();
  } else await expect(career).toHaveCount(0);
  await page.getByRole("button", { name: "Allow", exact: true }).click();
  const code = new URL((await returned).url()).searchParams.get("code")!;
  const response = await fetch(`${ORIGIN}/api/auth/oauth2/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: CLIENT,
      code,
      code_verifier: verifier,
      redirect_uri: REDIRECT,
      resource: `${ORIGIN}/api/mcp`,
    }),
  });
  expect(response.status).toBe(200);
  return ((await response.json()) as { access_token: string }).access_token;
}

/** Sign in with one saved workspace and a connected app. */
export async function start(
  page: Page,
  document: unknown,
  scopes?: readonly string[],
) {
  const { userId } = await signIn(page.context());
  await database.query(
    `INSERT INTO account_workspace ("userId", "workspaceId", revision, generation, document, "updatedAt")
     VALUES ($1, $2, 1, 0, $3, now())`,
    [userId, randomUUID(), JSON.stringify(document)],
  );
  return { userId, token: await connect(page, scopes) };
}

export type Content = { type: string; text?: string; data?: string };

/** Call one connector tool as the app would. */
export async function call(token: string, name: string, args: object = {}) {
  const response = await fetch(`${ORIGIN}/api/mcp`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  const text = await response.text();
  const json = text.startsWith("{") ? text : text.match(/^data: (\{.*)$/m)?.[1];
  const result = (json ? JSON.parse(json) : {}).result as
    { isError?: boolean; content: Content[] } | undefined;
  return { status: response.status, result, content: result?.content ?? [] };
}

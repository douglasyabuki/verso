import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";

import { expect, type Page, test } from "@playwright/test";

import { accountsTestEnv } from "@/playwright.accounts.config";
import largeWorkspace from "@/tests/fixtures/large-review-workspace.json";
import { resumeReviewWorkspace } from "@/tests/fixtures/resume-review";
import {
  database,
  setupAccountTests,
  signIn,
  status,
} from "@/tests/support/e2e/accounts";
import { openAiReview, openReviewStep } from "@/tests/support/e2e/pdf-actions";
import type { ResumeReviewExport } from "@/types-and-constants/resume-review";

setupAccountTests();

const ORIGIN = accountsTestEnv.BETTER_AUTH_URL;
/** Not HTTPS, so Verso uses the seeded client instead of fetching its document. */
const CLIENT = "http://agent.example/client.json";
const REDIRECT = "http://127.0.0.1:49152/callback";
const original = "Automated deployment checks with GitHub Actions.";
const rewrites = [
  "Used GitHub Actions to automate deployment checks.",
  "Automated every deployment check with GitHub Actions.",
];

/** Approve the fictional app on the real consent page and exchange its code. */
async function connect(page: Page) {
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
      ["review:read", "review:propose", "offline_access"],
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
      scope: "review:read review:propose offline_access",
      state: "state",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
      resource: `${ORIGIN}/api/mcp`,
    })}`,
  );
  await expect(page.getByText("agent.example", { exact: true })).toBeVisible();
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
async function start(page: Page, document: unknown) {
  const { userId } = await signIn(page.context());
  await database.query(
    `INSERT INTO account_workspace ("userId", "workspaceId", revision, generation, document, "updatedAt")
     VALUES ($1, $2, 1, 0, $3, now())`,
    [userId, randomUUID(), JSON.stringify(document)],
  );
  return { userId, token: await connect(page) };
}

/** Check the images an app received and keep them for visual inspection. */
async function savePages(name: string, images: string[]) {
  await mkdir("test-results/page-images", { recursive: true });
  for (const [index, image] of images.entries()) {
    expect(image.length).toBeLessThan(100_000);
    const png = Buffer.from(image, "base64");
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    // Dense pages may fall back to the smallest whole-page size.
    expect(png.readUInt32BE(16)).toBeGreaterThanOrEqual(700);
    await writeFile(`test-results/page-images/${name}-${index + 1}.png`, png);
  }
}

type Content = { type: string; text?: string; data?: string };

/** Call one connector tool as the app would. */
async function call(token: string, name: string, args: object = {}) {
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

/** Read every part of the only waiting review. */
async function readReview(token: string) {
  const listed = JSON.parse(
    (await call(token, "list_reviews")).content[0].text!,
  ) as { reviewId: string; parts: number }[];
  expect(listed).toHaveLength(1);
  const [{ reviewId, parts }] = listed;
  const content: Content[] = [];
  for (let part = 1; part <= parts; part++) {
    const read = await call(token, "fetch_review", { reviewId, part });
    expect(read.result?.isError).toBeFalsy();
    content.push(read.content[1]);
  }
  return {
    reviewId,
    instructions: content[0].text!,
    images: content.flatMap(({ data }) => data ?? []),
  };
}

test("sends a review to a connected app, stages its answer after a reload, and stops the app on disconnect", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { document, resume } = resumeReviewWorkspace();
  const { userId, token } = await start(page, document);
  expect((await call(token, "list_reviews")).content[0].text).toContain(
    "Send to connected AI",
  );

  // Nothing leaves the browser before the confirmation.
  const sends: string[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      request.url().endsWith("/api/account/agent-reviews")
    )
      sends.push(request.url());
  });
  await page.goto(`/app/resume-overview/${resume.id}`);
  await expect(status(page, /^Saved to account · revision 1$/)).toBeVisible({
    timeout: 15_000,
  });
  const review = await openAiReview(page);
  await openReviewStep(review, "Give it to your AI");
  await review
    .getByRole("button", { name: "Send to Example Agent", exact: true })
    .click({ timeout: 45_000 });
  const confirmation = page.getByRole("alertdialog", {
    name: "Send this review to Example Agent?",
  });
  await expect(confirmation).toContainText("Example Agent (agent.example)");
  await expect(confirmation).toContainText(
    "Images of the saved pages, up to 3 tested layouts",
  );
  await expect(confirmation).toContainText("alex.morgan@example.org");
  expect(sends).toEqual([]);
  await confirmation
    .getByRole("button", { name: "Send to Example Agent", exact: true })
    .click();
  await expect(review.getByText("Sent to Example Agent.")).toBeVisible({
    timeout: 30_000,
  });
  expect(sends).toHaveLength(1);

  const { reviewId, instructions, images } = await readReview(token);
  await expect(review).toContainText(reviewId);
  expect(images.length).toBeGreaterThan(0);
  await savePages("simple", images);
  // The headings keep the color the JSON names; PNG palettes start at byte 41.
  const colors = Buffer.from(images[0], "base64")
    .subarray(41, 41 + 16 * 3)
    .toString("hex")
    .match(/.{6}/g);
  expect(colors).toContain("4d0000");

  const answer = (after: string) => {
    const example = JSON.parse(
      instructions.slice(instructions.lastIndexOf("```json") + 7, -3),
    ) as Pick<ResumeReviewExport, never>;
    return call(token, "submit_proposal", {
      reviewId,
      proposal: {
        ...example,
        questions: [],
        edits: [
          {
            area: "Wording",
            operation: "customize",
            target: {
              sectionId: "experience",
              entryId: "northwind",
              fieldId: "deployment_checks",
            },
            before: original,
            beforeSource: "custom",
            after,
            reason: "Emphasize workflow automation.",
          },
        ],
      },
    });
  };
  expect((await answer(rewrites[0])).result?.isError).toBeFalsy();

  // The suggestions need neither the original JSON nor this tab's memory.
  await page.reload();
  const openFromMenu = async () => {
    await page
      .getByRole("button", { name: "AI, suggestions ready" })
      .first()
      .click({ timeout: 20_000 });
    await page
      .getByRole("menuitem", { name: /1 suggestion from Example Agent/ })
      .click();
  };
  await openFromMenu();
  const dialog = page.getByRole("dialog", {
    name: "Review with your AI",
    exact: true,
  });
  await expect(dialog).toContainText(rewrites[0]);
  const revision = await database.query(
    `SELECT revision FROM account_workspace WHERE "userId" = $1`,
    [userId],
  );
  expect(revision.rows).toEqual([{ revision: 1 }]);

  // A newer answer never replaces what the customer is reviewing by itself.
  expect((await answer(rewrites[1])).result?.isError).toBeFalsy();
  await page.waitForTimeout(5_100);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(
    dialog.getByText("Newer suggestions from Example Agent"),
  ).toBeVisible();
  await expect(dialog).toContainText(rewrites[0]);
  await dialog.getByRole("button", { name: "Review the newer ones" }).click();
  await page
    .getByRole("alertdialog", { name: "Discard this proposal?" })
    .getByRole("button", { name: /^Discard/ })
    .click();
  await expect(dialog).toContainText(rewrites[1]);

  await dialog.getByRole("checkbox", { name: "Select suggestion" }).check();
  await dialog
    .getByRole("button", { name: "Stage selected in Wording" })
    .click();
  await expect(dialog).toBeHidden();
  await expect(status(page, /revision 1/)).toBeVisible();
  // Staging alone can still be canceled, so the mark stays until the Save.
  const marked = page.getByRole("button", { name: "AI, suggestions ready" });
  await expect(marked.first()).toBeVisible();
  const form = page.getByRole("region", { name: "Editing form" });
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(status(page, /^Saved to account · revision 2$/)).toBeVisible();
  await expect(marked).toHaveCount(0);
  const saved = await database.query<{ document: string }>(
    `SELECT document::text AS document FROM account_workspace WHERE "userId" = $1`,
    [userId],
  );
  expect(saved.rows[0].document).toContain(rewrites[1]);
  expect(saved.rows[0].document).not.toContain(rewrites[0]);

  // Settings hands over to the review dialog and leaves the focus in it.
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  const reviews = page.getByRole("region", { name: "Sent reviews" });
  await page.getByRole("button", { name: "AI", exact: true }).first().click();
  await page.getByRole("menuitem", { name: "AI settings" }).click();
  await expect(page).toHaveURL(/\/app\/settings\/ai$/);
  await reviews.getByRole("button", { name: "Review suggestions" }).click();
  await expect(dialog).toContainText(rewrites[1]);
  await expect(settings).toBeHidden();
  await expect(page).not.toHaveURL(/settings/);
  await expect
    .poll(() =>
      dialog.evaluate((node) =>
        node.contains(node.ownerDocument.activeElement),
      ),
    )
    .toBe(true);

  await page.goto("/app/settings/ai");
  const apps = page.getByRole("region", { name: "Connected AI apps" });
  await expect(apps).toContainText("Identified by agent.example");
  await expect(reviews).toContainText("Changes saved");
  await expect(reviews).toContainText("1 suggestion · kept until");
  await expect(marked).toHaveCount(0);
  await apps.getByRole("button", { name: "Disconnect Example Agent" }).click();
  await page
    .getByRole("alertdialog", { name: "Disconnect Example Agent?" })
    .getByRole("button", { name: "Disconnect", exact: true })
    .click();
  await expect(apps.getByText("No AI apps are connected.")).toBeVisible();
  expect((await call(token, "list_reviews")).status).toBe(401);
  // Received suggestions stay until the customer removes them.
  await reviews.getByRole("button", { name: "Remove", exact: true }).click();
  await page
    .getByRole("alertdialog", { name: "Remove these suggestions?" })
    .getByRole("button", { name: "Remove", exact: true })
    .click();
  await expect(reviews.getByText("No sent reviews.")).toBeVisible();
});

test("sends every page of a dense resume within the image limit", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { token } = await start(page, largeWorkspace);
  await page.goto(`/app/resume-overview/${largeWorkspace.resumes[0].id}`);
  const review = await openAiReview(page);
  await openReviewStep(review, "Give it to your AI");
  const send = page.getByRole("button", {
    name: "Send to Example Agent",
    exact: true,
  });
  await send.click({ timeout: 45_000 });
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Send to Example Agent", exact: true })
    .click();
  await expect(review.getByText("Sent to Example Agent.")).toBeVisible({
    timeout: 45_000,
  });
  const { images } = await readReview(token);
  // Four whole pages with both halves of each, then any tested layouts.
  expect(images.length).toBeGreaterThanOrEqual(12);
  expect(images.length).toBeLessThanOrEqual(18);
  await savePages("dense", images);
});

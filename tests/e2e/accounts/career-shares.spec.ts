import { expect, test } from "@playwright/test";

import { resumeReviewWorkspace } from "@/tests/fixtures/resume-review";
import {
  database,
  revision,
  saveButton,
  setupAccountTests,
  status,
} from "@/tests/support/e2e/accounts";
import { call, start } from "@/tests/support/e2e/agents";
import { AGENT_SCOPES } from "@/types-and-constants/agent-review";

setupAccountTests();

const NAME = "Manage Career details with your AI";

test("sends chosen Career details to a connected app and saves its suggestions only after review", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { document } = resumeReviewWorkspace();
  const { userId, token } = await start(
    page,
    document,
    Object.keys(AGENT_SCOPES),
  );
  const section = document.sections.find(({ entries }) => entries.length)!;
  const [entry] = section.entries;
  await page.goto("/app");
  await expect(status(page, /^Saved to account · revision 1$/)).toBeVisible({
    timeout: 15_000,
  });

  await page
    .getByRole("main")
    .getByRole("button", { name: `Actions for ${section.name}` })
    .click();
  await page.getByRole("menuitem", { name: "Manage with your AI" }).click();
  const dialog = page.getByRole("dialog", { name: NAME });
  await dialog.getByRole("button", { name: "Continue" }).click();
  await dialog.getByRole("button", { name: "Send to Example Agent" }).click();
  const confirmation = page.getByRole("alertdialog", {
    name: "Send these Career details to Example Agent?",
  });
  await expect(confirmation).toContainText("Contact details: Not shared");
  expect((await call(token, "list_career_shares")).content[0].text).toContain(
    "has not sent you any",
  );
  await confirmation
    .getByRole("button", { name: "Send to Example Agent" })
    .click();
  await expect(dialog.getByText("Sent to Example Agent.")).toBeVisible();

  const [{ shareId, parts }] = JSON.parse(
    (await call(token, "list_career_shares")).content[0].text!,
  ) as { shareId: string; parts: number }[];
  const read: string[] = [];
  for (let part = 1; part <= parts; part++)
    read.push(
      (await call(token, "fetch_career_details", { shareId, part })).content[1]
        .text!,
    );
  expect(read.join("")).toContain(entry.id);
  expect(read.join("")).not.toContain("alex.morgan@example.org");
  const { handoffId, workspaceId } = JSON.parse(read[1]) as {
    handoffId: string;
    workspaceId: string;
  };
  const submit = (text: string) =>
    call(token, "submit_career_proposal", {
      proposal: {
        format: "verso.career-proposal",
        schemaVersion: 1,
        handoffId,
        proposalId: "one",
        workspaceId,
        revision: 1,
        changes: [
          {
            id: "detail",
            op: "addItem",
            owner: { id: entry.id },
            key: "detail",
            item: { type: "detail", wording: { "en-US": text } },
            reason: "The user remembered it",
            source: "user",
          },
          {
            id: "name",
            op: "set",
            target: { id: entry.id },
            property: "name",
            before: entry.name,
            after: "Renamed entry",
            reason: "Clearer",
            source: "wording",
          },
        ],
      },
    });
  const sent = await submit("Mentored two new colleagues.");
  expect(sent.result?.isError).toBeFalsy();
  expect(JSON.parse(sent.content[0].text!)).toMatchObject({
    received: 2,
    issues: [],
  });

  // The suggestions arrive without pasting anything, and nothing is saved.
  await page.waitForTimeout(5_100);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByText("Example Agent sent suggestions")).toBeVisible();
  await dialog
    .getByRole("button", { name: /^4?\s*Review/ })
    .last()
    .click();
  await expect(dialog).toContainText("Mentored two new colleagues.");
  expect(await revision(userId)).toBe(1);

  // A correction never replaces what is on screen by itself.
  await submit("Mentored three new colleagues.");
  await page.waitForTimeout(5_100);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await dialog.getByRole("button", { name: "Review new version" }).click();
  await expect(dialog).toContainText("Mentored three new colleagues.");

  await dialog.getByRole("checkbox", { name: /Select all ready/ }).click();
  await dialog.getByRole("button", { name: /^Prepare update/ }).click();
  await expect(
    page.getByRole("heading", { name: "Career update" }),
  ).toBeVisible();
  expect(await revision(userId)).toBe(1);
  await saveButton(page).click();
  await expect(status(page, /^Saved to account · revision 2$/)).toBeVisible();
  const saved = await database.query<{ document: string }>(
    `SELECT document::text AS document FROM account_workspace WHERE "userId" = $1`,
    [userId],
  );
  expect(saved.rows[0].document).toContain("Mentored three new colleagues.");
  expect(saved.rows[0].document).not.toContain("Mentored two new colleagues.");

  await page.goto("/app/settings/ai");
  const exchanges = page.getByRole("region", { name: "Career details" });
  await expect(exchanges).toContainText("Changes saved");
  await expect(exchanges).toContainText("Can read");
  await page
    .getByRole("region", { name: "Connected AI apps" })
    .getByRole("button", { name: "Disconnect Example Agent" })
    .click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Disconnect", exact: true })
    .click();
  await expect(exchanges).not.toContainText("Can read");
  await expect(exchanges).toContainText("Changes saved");
  expect((await call(token, "list_career_shares")).status).toBe(401);
});

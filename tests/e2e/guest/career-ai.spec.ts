import { expect, test } from "@playwright/test";

import {
  capturePreviewPdfs,
  inspectLatestPreview,
} from "@/tests/support/e2e/pdf-actions";

const NAME = "Manage Career details with AI";
const source = { reason: "Listed in the resume", source: "document" };
const text = (value: string) => ({ wording: { "en-US": value } });

test("a guest fills an empty workspace with an AI and prints the first resume, without sending any of it", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await capturePreviewPdfs(page);
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET")
      requests.push(`${request.url()} ${request.postData() ?? ""}`);
  });
  await page.goto("/app");
  await page.getByRole("button", { name: "AI", exact: true }).first().click();
  await page.getByRole("menuitem", { name: "Manage Career details" }).click();
  const dialog = page.getByRole("dialog", { name: NAME });
  await dialog.getByRole("button", { name: "Copy instructions" }).click();
  const instructions = await page.evaluate(() =>
    navigator.clipboard.readText(),
  );
  const handoffId = /`(h-[0-9a-f-]+)`/.exec(instructions)![1];
  await expect(dialog.getByText("Use a connected AI")).toHaveCount(0);

  await dialog.getByRole("button", { name: "I have the suggestions" }).click();
  await dialog.getByLabel("Paste the suggestions").fill(
    JSON.stringify({
      format: "verso.career-proposal",
      schemaVersion: 1,
      handoffId,
      proposalId: "first",
      changes: [
        {
          ...source,
          id: "name",
          op: "set",
          target: { profile: "fullName" },
          property: "wording",
          language: "en-US",
          before: null,
          after: "Ana Example",
        },
        {
          ...source,
          id: "section",
          op: "addSection",
          key: "work",
          kind: "experience",
          name: "Experience",
          heading: { "en-US": "Experience" },
        },
        {
          ...source,
          id: "role",
          op: "addEntry",
          key: "northwind",
          section: { key: "work" },
          name: "Northwind",
          ongoing: true,
          fields: {
            title: text("Data Analyst"),
            organization: text("Northwind Traders"),
            start: { fact: "2022-03" },
          },
          achievements: [text("Built the weekly sales report.")],
        },
      ],
    }),
  );
  await dialog.getByRole("button", { name: "Review suggestions" }).click();
  await dialog.getByRole("checkbox", { name: /Select all ready/ }).click();
  await dialog.getByRole("button", { name: /^Prepare update/ }).click();

  // One Save commits all of it.
  await expect(
    page.getByRole("heading", { name: "Career update" }),
  ).toBeVisible();
  const status = (value: string) =>
    page.getByRole("status").filter({ hasText: value });
  await page
    .getByRole("region", { name: "Editing form" })
    .getByRole("button", { name: "Save", exact: true })
    .click();
  await expect(status("Saved locally · revision 1")).toBeVisible();

  await page.goto("/app/resumes");
  await page
    .getByRole("main")
    .getByRole("button", { name: "Create resume" })
    .first()
    .click();
  const create = page.getByRole("dialog", { name: /resume/i });
  await create.getByRole("textbox").first().fill("First resume");
  await create.getByRole("button", { name: /^Create/ }).click();
  await expect(status("revision 2")).toBeVisible();
  const form = page.getByRole("region", { name: "Editing form" });
  await form
    .getByRole("checkbox", { name: "Include Experience", exact: true })
    .click();
  await form
    .getByRole("button", { name: "Experience entries", exact: true })
    .click();
  await form.getByRole("checkbox", { name: "Include Northwind" }).click();
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(status("revision 3")).toBeVisible();
  await expect
    .poll(
      async () =>
        inspectLatestPreview(page, "Built the weekly sales report.").then(
          ({ pages }) => pages.length,
          () => 0,
        ),
      { timeout: 60_000 },
    )
    .toBe(1);
  expect(requests.join("\n")).not.toMatch(/Ana Example|Northwind|sales report/);
});

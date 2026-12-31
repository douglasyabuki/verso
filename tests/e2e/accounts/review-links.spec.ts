import { randomUUID } from "node:crypto";

import { expect, type Page, test } from "@playwright/test";

import { accountsTestEnv } from "@/playwright.accounts.config";
import {
  resumeReviewWorkspace,
  reviewTrialPosting,
} from "@/tests/fixtures/resume-review";
import {
  database,
  setupAccountTests,
  signIn,
  status,
} from "@/tests/support/e2e/accounts";
import {
  downloadReviewFile,
  downloadReviewJson,
  openAiReview,
  openProposalImport,
  openReviewStep,
} from "@/tests/support/e2e/pdf-actions";
import type { ResumeReviewExport } from "@/types-and-constants/resume-review";

setupAccountTests();

const ORIGIN = accountsTestEnv.BETTER_AUTH_URL;
const original = "Automated deployment checks with GitHub Actions.";
const rewrite = "Used GitHub Actions to automate deployment checks.";

/** Seed the fictional resume and record what the page copies and sends. */
async function start(
  page: Page,
  edit?: (
    document: ReturnType<typeof resumeReviewWorkspace>["document"],
  ) => void,
) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) =>
          sessionStorage.setItem("copied-text", text),
      },
    });
  });
  const { userId } = await signIn(page.context());
  const { document, resume } = resumeReviewWorkspace();
  edit?.(document);
  await database.query(
    `INSERT INTO account_workspace ("userId", "workspaceId", revision, generation, document, "updatedAt")
     VALUES ($1, $2, 1, 0, $3, now())`,
    [userId, randomUUID(), JSON.stringify(document)],
  );
  const creates: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/account/review-links"))
      creates.push(request.method());
  });
  await page.goto(`/app/resume-overview/${resume.id}`);
  await expect(status(page, /^Saved to account · revision 1$/)).toBeVisible({
    timeout: 15_000,
  });
  return { creates };
}

const copied = (page: Page) =>
  page.evaluate(() => sessionStorage.getItem("copied-text") ?? "");

/** Fetch without the browser's cookies, storage, or JavaScript. */
const anonymous = (url: string) => fetch(url, { credentials: "omit" });

function rewriteProposal({ resume, review }: ResumeReviewExport) {
  return {
    format: "verso.review-proposal",
    schemaVersion: 2,
    resumeId: resume.id,
    language: resume.language,
    baseRevision: resume.revision,
    reviewId: review.id,
    selectionContextId: review.selectionContextId,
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
        after: rewrite,
        reason: "Emphasize workflow automation.",
      },
    ],
  };
}

test("hands off one review by files or by link, keeps the link's files after a newer Save, and ends it on revocation", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { creates } = await start(page);
  const review = await openAiReview(page);

  // The file workflow is complete before any link exists.
  await review
    .getByRole("button", { name: /Additional Career details/ })
    .click();
  await review.getByRole("button", { name: /Projects · 0 selected/ }).click();
  await review
    .getByRole("checkbox", { name: "Release dashboard", exact: true })
    .check();
  await openReviewStep(review, "Give it to your AI");
  const pdf = await downloadReviewFile(page, review, "Download PDF");
  const jsonFile = await downloadReviewFile(page, review, "Download JSON");
  const json = JSON.parse(
    jsonFile.bytes.toString("utf8"),
  ) as ResumeReviewExport;
  await review
    .getByRole("button", { name: "Copy review instructions" })
    .click();
  await expect(review.getByText("Review instructions copied.")).toBeVisible();
  expect(await copied(page)).not.toContain("/review/");
  expect(creates).toEqual([]);

  await review
    .getByRole("button", { name: "Copy prompt with review link" })
    .click();
  const confirmation = page.getByRole("alertdialog", {
    name: "Create a review link?",
  });
  await expect(confirmation).toContainText("Anyone with the link");
  await expect(confirmation).toContainText("alex.morgan@example.org");
  await expect(confirmation).toContainText("Release dashboard");
  await expect(confirmation).not.toContainText("Private finance tracker");
  expect(creates).toEqual([]);
  await confirmation
    .getByRole("button", { name: "Create link and copy prompt" })
    .click();
  await expect(review.getByText(/^Prompt copied\./)).toBeVisible({
    timeout: 20_000,
  });
  expect(creates).toEqual(["POST"]);
  const prompt = await copied(page);
  expect(prompt).toContain("[Optional: paste the job posting here]");
  const urls = [
    ...new Set(prompt.match(new RegExp(`${ORIGIN}/review/[^\\s]+`, "g"))),
  ];
  expect(urls).toHaveLength(3);
  const [pageUrl, jsonUrl, pdfUrl] = urls;
  expect(jsonUrl).toBe(`${pageUrl}/review.json`);
  expect(pdfUrl).toBe(`${pageUrl}/resume.pdf`);

  // The browser and an anonymous client get exactly the downloaded bytes.
  const expectFiles = async () => {
    const [html, sharedJson, sharedPdf] = await Promise.all(
      urls.map(anonymous),
    );
    expect([html.status, sharedJson.status, sharedPdf.status]).toEqual([
      200, 200, 200,
    ]);
    const text = await html.text();
    expect(text).toContain("review.json");
    expect(text).not.toMatch(/<script|Alex Morgan/);
    expect(sharedPdf.headers.get("cache-control")).toBe("no-store");
    expect(
      Buffer.from(await sharedJson.arrayBuffer()).equals(jsonFile.bytes),
    ).toBe(true);
    expect(Buffer.from(await sharedPdf.arrayBuffer()).equals(pdf.bytes)).toBe(
      true,
    );
  };
  await expectFiles();
  await review.getByRole("button", { name: "Close", exact: true }).click();

  // An unrelated Save makes a newer revision.
  const form = page.getByRole("region", { name: "Editing form" });
  const save = async () => {
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await expect(
      form.getByText("No unsaved changes", { exact: true }),
    ).toBeVisible();
  };
  await page.getByRole("tab", { name: "Layout", exact: true }).click();
  await form.getByRole("textbox", { name: /Top margin/ }).fill("24");
  await save();
  await expect(status(page, /^Saved to account · revision 2$/)).toBeVisible();
  await expectFiles();

  // Paste the proposal, stage it, and Save. This tab knows the original JSON.
  const dialog = await openProposalImport(page);
  await dialog
    .getByLabel("Paste the proposal")
    .fill(JSON.stringify(rewriteProposal(json)));
  await dialog.getByRole("button", { name: "Review suggestions" }).click();
  await dialog.getByRole("checkbox", { name: "Select suggestion" }).check();
  await dialog
    .getByRole("button", { name: "Stage selected in Wording" })
    .click();
  await expect(dialog).toBeHidden();
  await expect(status(page, /revision 2/)).toBeVisible();
  await save();
  await expect(status(page, /^Saved to account · revision 3$/)).toBeVisible();
  const saved = await database.query<{ document: string }>(
    `SELECT document::text AS document FROM account_workspace WHERE document::text LIKE $1`,
    [`%${rewrite}%`],
  );
  expect(saved.rows).toHaveLength(1);
  await expectFiles();

  await page.goto("/app/settings/releases");
  const link = page.getByRole("listitem", { name: /^Review link for/ });
  await expect(link).toContainText("Revision 1 · PDF and JSON");
  await link.getByRole("button", { name: "Revoke" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: /^Revoke/ })
    .click();
  await expect(page.getByText("No active review links.")).toBeVisible();
  expect(
    (await Promise.all(urls.map(anonymous))).map(({ status }) => status),
  ).toEqual([404, 404, 404]);
});

test("shares only the JSON when the saved PDF needs attention, and expires every URL", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await start(page, (document) => {
    document.sections[0].heading["en-US"] = "";
  });
  const review = await openAiReview(page);
  await openReviewStep(review, "Give it to your AI");
  await expect(review.getByText("The saved PDF needs attention")).toBeVisible();
  const { json } = await downloadReviewJson(page, review, "Download JSON only");
  await review
    .getByRole("button", { name: "Copy prompt with review link" })
    .click();
  const confirmation = page.getByRole("alertdialog", {
    name: "Create a review link?",
  });
  await expect(confirmation).toContainText("Review JSON only");
  await confirmation
    .getByRole("button", { name: "Create link and copy prompt" })
    .click();
  await expect(review.getByText(/^Prompt copied\./)).toBeVisible({
    timeout: 20_000,
  });
  const prompt = (await copied(page)).replace(
    "[Optional: paste the job posting here]",
    reviewTrialPosting,
  );
  expect(prompt).toContain("Skip visual feedback");
  expect(prompt).not.toContain("resume.pdf");
  const pageUrl = prompt.match(new RegExp(`${ORIGIN}/review/[\\w-]+`))![0];
  const shared = await anonymous(`${pageUrl}/review.json`);
  expect(await shared.json()).toEqual(json);
  expect((await anonymous(`${pageUrl}/resume.pdf`)).status).toBe(404);

  await database.query(
    `UPDATE review_link SET "expiresAt" = now() - interval '1 second' WHERE token = $1`,
    [pageUrl.split("/").at(-1)],
  );
  for (const path of ["", "/review.json", "/resume.pdf"])
    expect((await anonymous(pageUrl + path)).status).toBe(404);

  // Copying again never revives or silently replaces an ended link.
  await review
    .getByRole("button", { name: "Copy prompt with review link" })
    .click();
  await expect(confirmation).toBeVisible();
  await expect(confirmation.getByRole("alert")).toBeVisible();
});

test("shares a layout-only review by link without the resume's text or a role request", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await start(page);
  const review = await openAiReview(page);
  for (const area of ["Wording", "Content & order"])
    await review.getByRole("checkbox", { name: area, exact: true }).uncheck();
  await review.getByRole("radio", { name: "Keep current page count" }).click();
  await openReviewStep(review, "Give it to your AI");
  await review
    .getByRole("button", { name: "Copy prompt with review link" })
    .click({ timeout: 45_000 });
  const confirmation = page.getByRole("alertdialog", {
    name: "Create a review link?",
  });
  await expect(
    confirmation.getByRole("definition").filter({ hasText: /^Layout$/ }),
  ).toBeVisible();
  await confirmation
    .getByRole("button", { name: "Create link and copy prompt" })
    .click();
  await expect(review.getByText(/^Prompt copied\./)).toBeVisible({
    timeout: 20_000,
  });
  const prompt = await copied(page);
  expect(prompt).toContain(
    "Use only these proposal operations: setLayout, addOverride, changeOverride, removeOverride, replaceArrangement.",
  );
  expect(prompt).toMatch(/The saved PDF has \d+ pages?\./);
  expect(prompt).not.toMatch(/job posting|target role/i);
  const pageUrl = prompt.match(new RegExp(`${ORIGIN}/review/[\\w-]+`))![0];
  const shared = await (await anonymous(`${pageUrl}/review.json`)).text();
  expect(JSON.parse(shared).review.areas).toEqual(["Layout"]);
  expect(shared).not.toMatch(/Alex Morgan|alex\.morgan|GitHub Actions/);
  expect((await anonymous(`${pageUrl}/resume.pdf`)).status).toBe(200);
});

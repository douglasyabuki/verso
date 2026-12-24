import { createHash, randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import { showcaseWorkspace } from "@/tests/fixtures/showcase";
import {
  database,
  seedLegacyLink,
  setupAccountTests,
  signIn,
} from "@/tests/support/e2e/accounts";
import { installHarness } from "@/tests/support/e2e/career-harness";
import { createVersion, shareVersion } from "@/tests/support/e2e/pdf-actions";

setupAccountTests();

test("checks the private capture receipt after losing the upload response and reloading", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { userId } = await signIn(page.context());
  const { document, resume } = showcaseWorkspace();
  await database.query(
    'INSERT INTO account_workspace ("userId","workspaceId",revision,generation,document,"updatedAt") VALUES ($1,$2,1,0,$3,now())',
    [userId, randomUUID(), JSON.stringify(document)],
  );
  const methods: string[] = [];
  await page.route("**/api/account/versions", async (route) => {
    const method = route.request().method();
    // The Versions view also lists versions; only capture requests are under test.
    if (method === "GET") return route.continue();
    methods.push(method);
    if (methods.length === 1) {
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      await route.abort();
    } else await route.continue();
  });
  await page.goto("/app/resume-versions/" + resume.id);
  const create = async (title: string) => {
    await page
      .getByRole("button", { name: "Create version" })
      .click({ timeout: 20000 });
    const dialog = page.getByRole("dialog", { name: "Create version" });
    await dialog.getByRole("textbox", { name: "Version title" }).fill(title);
    await dialog.getByRole("button", { name: "Create version" }).click();
  };
  await create("Original attempt");
  await expect(page.getByRole("dialog")).toContainText("unconfirmed", {
    timeout: 60000,
  });
  await page.reload();
  await create("Another title");
  await expect(page.getByText("Previous version created")).toBeVisible();
  await expect(
    page.getByRole("dialog", { name: "Create version" }),
  ).toBeHidden();
  expect(methods).toEqual(["POST", "PATCH"]);
  const rows = await database.query(
    'SELECT "versionId" FROM resume_version WHERE "userId"=$1',
    [userId],
  );
  expect(rows.rowCount).toBe(1);
  await expect(page.getByText("Original attempt")).toBeVisible();

  // A note whose response is lost is stored once, and a retry confirms it.
  let lost = true;
  await page.route("**/api/account/versions/*/details", async (route) => {
    if (!lost) return route.continue();
    lost = false;
    expect((await route.fetch()).status()).toBe(200);
    await route.abort();
  });
  await page.getByRole("button", { name: /^Add note to version/ }).click();
  const form = page.getByRole("dialog", { name: "Add note" });
  await form
    .getByRole("textbox", { name: "Note", exact: true })
    .fill("Sent by email");
  const save = form.getByRole("button", { name: "Save", exact: true });
  await save.click();
  await expect(form.getByRole("alert")).toContainText("has not confirmed");
  await save.click();
  await expect(form).toBeHidden();
  await page.reload();
  await page.getByRole("button", { name: /^1 note for version/ }).click();
  const notes = page.getByRole("dialog", { name: "Notes" });
  await expect(notes.getByRole("listitem")).toHaveCount(1);
  await expect(notes.getByRole("listitem")).toContainText("Sent by email");
});

test("reviews a resume deletion, revokes its version share and legacy URLs, and restores only its private versions unshared", async ({
  page,
  request: anonymous,
}) => {
  test.setTimeout(120_000);
  const { userId } = await signIn(page.context());
  const { document, resume } = showcaseWorkspace();
  await database.query(
    'INSERT INTO account_workspace ("userId","workspaceId",revision,generation,document,"updatedAt") VALUES ($1,$2,1,0,$3,now())',
    [userId, randomUUID(), JSON.stringify(document)],
  );
  // Wide enough to show both PDFs side by side.
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/app/resume-versions/" + resume.id);
  const dialog = (name: string) => page.getByRole("dialog", { name });
  for (let i = 0; i < 2; i++) await createVersion(page, { timeout: 60_000 });
  const rows = page
    .getByRole("list", { name: "Versions", exact: true })
    .getByRole("listitem");
  await expect(rows).toHaveCount(2);
  const preview = async () => {
    const trigger = rows
      .first()
      .getByRole("button", { name: /^Actions for version/ });
    const artifact = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return (
        url.pathname === "/api/account/versions" &&
        url.searchParams.get("part") === "pdf" &&
        response.request().method() === "GET"
      );
    });
    await trigger.click();
    await page
      .getByRole("menuitem", { name: "Preview PDF", exact: true })
      .click();
    expect((await artifact).ok()).toBe(true);
    await expect(
      dialog("Preview PDF").getByRole("textbox", { name: "PDF page number" }),
    ).toBeEnabled({ timeout: 30_000 });
    await page.keyboard.press("Escape");
    await expect(dialog("Preview PDF")).toBeHidden();
    await expect(trigger).toBeFocused();
  };
  await preview();
  const shared = await shareVersion(page, rows.first());
  await expect(
    rows.first().getByRole("button", { name: /^Shared/ }),
  ).toBeVisible();
  await preview();
  const legacy = await seedLegacyLink(
    userId,
    resume.id,
    Buffer.from("%PDF-1.7\n%%EOF\n"),
  );
  const urls = [shared, legacy, `${legacy}/1`, `${legacy}/2`];
  for (const url of urls) expect((await anonymous.get(url)).status()).toBe(200);

  await rows
    .first()
    .getByRole("button", { name: /^Actions for version/ })
    .click();
  await page.getByRole("menuitem", { name: "Compare", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/version-compare\//);
  await expect(page.getByText("No content differences")).toBeVisible();
  await page.getByRole("button", { name: "Compare PDFs" }).click();
  for (const side of ["Left", "Right"])
    await expect(
      page.getByRole("textbox", { name: `${side} PDF page number` }),
    ).toHaveValue("1", { timeout: 30000 });
  await page.goBack();

  const main = page.getByRole("main");
  await main
    .getByRole("button", { name: `Actions for ${resume.name}`, exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Delete resume" }).click();
  const review = dialog("Delete resume?");
  for (const [term, count] of [
    ["Private versions", "2"],
    ["Version share URLs", "1"],
    ["Legacy latest PDF URLs", "1"],
    ["Legacy pinned PDF URLs", "2"],
  ])
    await expect(
      review.getByRole("term").filter({ hasText: term }).locator("+ dd"),
    ).toHaveText(count);
  await review.getByRole("button", { name: "Delete resume" }).click();
  await expect(
    page.getByText("2 private versions deleted · 4 public URLs revoked"),
  ).toBeVisible();
  for (const url of urls) expect((await anonymous.get(url)).status()).toBe(404);

  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await main.getByRole("button", { name: "Open resume" }).click();
  await page.getByRole("tab", { name: "Versions", exact: true }).click();
  await expect(rows).toHaveCount(2);
  // Undo restores the versions unshared; revoked URLs stay revoked.
  await expect(rows.getByText("Private", { exact: true })).toHaveCount(2);
  for (const url of urls) expect((await anonymous.get(url)).status()).toBe(404);

  // Reloading ends the tab's history; stored versions stay.
  await page.reload();
  await expect(rows).toHaveCount(2);
});

test("moves a guest workspace's private versions into the account with their exact bytes", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto("/app");
  await installHarness(page);
  const guest = await page.evaluate(async () => {
    const harness = window.careerHarness;
    const storage = await harness.openCareerStorage();
    try {
      const { document, resume } = harness.showcaseWorkspace();
      const head = await storage.replace(await storage.load(), document);
      for (const size of [8192, 16_384])
        await storage.captureVersion(
          await harness.prepareGuestVersion(
            head,
            resume.id,
            harness.randomPdf(size),
          ),
        );
      return (await storage.listVersions()).map(
        ({ versionId, pdfSha256, snapshotSha256 }) => ({
          versionId,
          pdfSha256,
          snapshotSha256,
        }),
      );
    } finally {
      storage.close();
    }
  });
  expect(guest).toHaveLength(2);

  const { userId } = await signIn(page.context());
  await page.goto("/app/settings/account");
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  await settings
    .getByRole("button", { name: "Review guest workspace import" })
    .click();
  const review = page.getByRole("dialog", {
    name: "Review guest workspace import",
  });
  await expect(review).toContainText("Nothing is merged");
  await review
    .getByRole("button", { name: "Replace workspace", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Workspace replaced" }),
  ).toBeVisible({ timeout: 30_000 });

  const stored = await database.query<{
    versionId: string;
    pdfSha256: string;
    snapshotSha256: string;
    pdf: Buffer;
  }>(
    `SELECT v."versionId", v."pdfSha256", v."snapshotSha256", p.pdf
     FROM resume_version v
     JOIN account_workspace w ON w."userId" = v."userId" AND w."collectionId" = v."collectionId"
     JOIN version_pdf p ON p."userId" = v."userId" AND p."collectionId" = v."collectionId" AND p."versionId" = v."versionId"
     WHERE v."userId" = $1`,
    [userId],
  );
  const byId = <T extends { versionId: string }>(rows: T[]) =>
    [...rows].sort((a, b) => a.versionId.localeCompare(b.versionId));
  expect(
    byId(stored.rows).map(({ versionId, pdfSha256, snapshotSha256, pdf }) => ({
      versionId,
      pdfSha256,
      snapshotSha256,
      actual: createHash("sha256").update(pdf).digest("hex"),
    })),
  ).toEqual(byId(guest).map((row) => ({ ...row, actual: row.pdfSha256 })));

  // The guest copy stays in this browser, unchanged.
  await installHarness(page);
  const kept = await page.evaluate(async () => {
    const storage = await window.careerHarness.openCareerStorage();
    try {
      return (await storage.listVersions()).map(({ versionId }) => versionId);
    } finally {
      storage.close();
    }
  });
  expect(kept.sort()).toEqual(guest.map(({ versionId }) => versionId).sort());
});

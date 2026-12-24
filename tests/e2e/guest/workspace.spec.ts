import { writeFile } from "node:fs/promises";

import { expect, type Page, test } from "@playwright/test";

import { createCareerDocument, createEntry } from "@/lib/career/model";

/** Open Settings › Data, the sidebar Settings entry (desktop or drawer). */
async function openDataSettings(page: Page) {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(
    page
      .getByRole("dialog", { name: "Settings", exact: true })
      .getByRole("heading", { name: "Data", exact: true }),
  ).toBeVisible();
}

/** Close the durable Settings dialog before interacting with its underlying workspace. */
async function closeSettings(page: Page) {
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  await settings
    .getByRole("button", { name: "Close settings", exact: true })
    .click();
  await expect(settings).toBeHidden();
}

function fixture(language = "en-US") {
  const document = createCareerDocument(language);
  document.sections = [];
  document.profile.fields[0].wording[language] = "Ana São & Silva";
  const entry = createEntry("experience");
  entry.name = "Fictional role";
  entry.fields[0].wording[language] =
    language === "pt-BR" ? "Engenheira de sistemas" : "Systems engineer";
  entry.fields[1].wording[language] = "Example & Company";
  entry.fields[3].fact = "2024-02";
  entry.achievements.push({
    id: "achievement",
    archived: false,
    wording: { [language]: "Ação segura · 100% delivery" },
  });
  entry.links.push({
    id: "link",
    archived: false,
    url: "https://example.com/?a=1&b=2",
    label: { [language]: "Project details" },
  });
  document.sections.push({
    id: "section",
    name: "Fictional work",
    kind: "experience",
    icon: "briefcase-business",
    heading: {
      [language]: language === "pt-BR" ? "Experiência" : "Experience",
    },
    archived: false,
    entries: [entry],
  });
  document.resumes.push({
    id: "resume",
    name: "Application",
    language,
    template: "yabuki-reference@2.0.0",
    selection: [
      {
        sectionId: "section",
        entryIds: [entry.id],
        fieldIds: entry.fields.map((field) => field.id),
        achievementIds: ["achievement"],
        linkIds: ["link"],
      },
    ],
    overrides: {},
    layout: { ...document.defaults },
  });
  return { document, entry };
}

const envelope = (document: ReturnType<typeof fixture>["document"]) => ({
  format: "verso.workspace",
  template: "yabuki-reference@2.0.0",
  schemaVersion: 2,
  workspaceId: "external-workspace",
  exportedAt: "2026-11-02T12:00:00.000Z",
  document,
});

async function openFilePicker(page: Page, activate: () => Promise<void>) {
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    activate(),
  ]);
  return chooser;
}

/** Download saved content from Settings › Data, or from the delete dialog's own button. */
async function downloadWorkspaceBackup(page: Page, from: "menu" | "dialog") {
  const downloadEvent = page.waitForEvent("download");
  if (from === "menu") {
    await page
      .getByRole("button", { name: "Download backup", exact: true })
      .click();
    await page.getByRole("menuitem", { name: "Workspace only" }).click();
  } else
    await page
      .getByRole("button", { name: "Download workspace backup", exact: true })
      .click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toBe("verso-workspace.json");
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as ReturnType<
    typeof envelope
  >;
}

test("workspace loads, saves one-language career wording, and survives reload", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  expect((await page.goto("/app"))?.status()).toBe(200);
  await expect(
    page.getByRole("heading", { name: /Career details.*Overview/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Profile", exact: true }).click();
  await page.getByRole("textbox", { name: "Full name" }).fill("Ana Silva");
  await page
    .getByRole("region", { name: "Editing form" })
    .getByRole("button", { name: "Save", exact: true })
    .click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: /^Saved locally · revision 1$/ }),
  ).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Profile", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Full name" })).toHaveValue(
    "Ana Silva",
  );
  expect(errors).toEqual([]);
});

test("Back and Forward guard dirty forms with Cancel/Discard and preserve native draft undo", async ({
  page,
}) => {
  await page.goto("/app");
  await page.getByRole("button", { name: "Summary", exact: true }).click();
  const field = page.getByRole("textbox", {
    name: "Summary",
  });
  await field.fill("Local draft");
  await page.goBack();
  await expect(
    page.getByRole("dialog", { name: "Unsaved form" }),
  ).toBeVisible();
  await page
    .getByRole("dialog", { name: "Unsaved form" })
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  await expect(field).toHaveText("Local draft");
  await field.press("Control+z");
  await field.press("Control+z");
  await field.press("Control+z");
  await expect(
    page.getByRole("button", { name: "Undo", exact: true }),
  ).toBeDisabled();
  await field.fill("Another draft");
  await page.goBack();
  await page.getByRole("button", { name: "Discard", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: /Career details.*Overview/ }),
  ).toBeVisible();
  await page.goForward();
  await expect(field).toHaveText("");
});

test("undoes backup and sample replacements, including after reload", async ({
  page,
}, testInfo) => {
  const { document } = fixture();
  await page.goto("/app");
  await openDataSettings(page);
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  const workspace = page.getByRole("region", {
    name: "Workspace",
    exact: true,
  });
  const undo = workspace.getByRole("button", {
    name: "Undo replacement",
    exact: true,
  });
  const replaced = page
    .getByRole("dialog", { name: "Workspace replaced" })
    .last();
  const restored = page
    .getByRole("dialog", { name: "Previous workspace restored" })
    .last();
  await expect(undo).toHaveCount(0);
  const original = await downloadWorkspaceBackup(page, "menu");
  const importBackup = workspace.getByRole("button", {
    name: "Import backup…",
  });
  const unsupported = await openFilePicker(page, () => importBackup.click());
  await unsupported.setFiles({
    name: "unsupported.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({ ...envelope(document), schemaVersion: 1 }),
    ),
  });
  await expect(
    page
      .getByRole("region", { name: "Workspace", exact: true })
      .getByRole("alert"),
  ).toContainText("schemaVersion");
  const backupPath = testInfo.outputPath("workspace.json");
  await writeFile(backupPath, JSON.stringify(envelope(document)));
  const firstPick = await openFilePicker(page, () => importBackup.click());
  await firstPick.setFiles(backupPath);
  const replacement = page.getByRole("dialog", {
    name: "Review workspace replacement",
  });
  await expect(
    replacement.getByText("workspace.json", { exact: true }),
  ).toBeVisible();
  await replacement
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  await expect(undo).toHaveCount(0);
  const secondPick = await openFilePicker(page, () => importBackup.click());
  await secondPick.setFiles(backupPath);
  await expect(
    replacement.getByText("Application", { exact: true }),
  ).toBeVisible();
  await replacement
    .getByRole("button", { name: "Replace workspace", exact: true })
    .click();
  // A confirmed replacement closes Settings and announces itself in a toast.
  await expect(replacement).toBeHidden();
  await expect(settings).toBeHidden();
  await expect(replaced.getByRole("button", { name: "Undo" })).toBeVisible();
  await openDataSettings(page);
  await expect(undo).toHaveCount(1);
  const backup = await downloadWorkspaceBackup(page, "menu");
  expect(backup.document).toEqual(document);
  expect(backup.schemaVersion).toBe(2);

  await undo.click();
  const restore = page.getByRole("dialog", {
    name: "Review workspace restore",
  });
  await expect(restore.getByText("Application", { exact: true })).toBeVisible();
  await restore.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(restore).toBeHidden();
  expect((await downloadWorkspaceBackup(page, "menu")).document).toEqual(
    document,
  );

  await page.reload();
  await expect(
    workspace.getByText(
      "Verso kept a copy of the workspace you had before the replacement.",
    ),
  ).toBeVisible();
  await undo.click();
  await restore
    .getByRole("button", { name: "Restore workspace", exact: true })
    .click();
  await expect(settings).toBeHidden();
  await expect(restored).toBeVisible();
  await openDataSettings(page);
  expect((await downloadWorkspaceBackup(page, "menu")).document).toEqual(
    original.document,
  );
  // Restoration rotates the single copy, making the imported workspace available again.
  await undo.click();
  await expect(restore.getByText("Application", { exact: true })).toBeVisible();
  await restore
    .getByRole("button", { name: "Restore workspace", exact: true })
    .click();
  await expect(restored).toBeVisible();
  await openDataSettings(page);
  expect((await downloadWorkspaceBackup(page, "menu")).document).toEqual(
    document,
  );

  // Discarding the older retained copy needs no export decision.
  await page.getByRole("button", { name: "Load sample workspace" }).click();
  await expect(
    replacement.getByText("Alex Morgan · English", { exact: true }),
  ).toBeVisible();
  await replacement
    .getByRole("button", { name: "Replace workspace", exact: true })
    .click();
  await expect(settings).toBeHidden();
  // The toast restores immediately, without another review.
  await replaced.getByRole("button", { name: "Undo" }).click();
  await expect(restored).toBeVisible();
  await expect(restore).toBeHidden();
  await openDataSettings(page);
  expect((await downloadWorkspaceBackup(page, "menu")).document).toEqual(
    document,
  );
  await closeSettings(page);
  await page
    .getByRole("button", { name: "Application (en-US)", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Update preview" }),
  ).toBeVisible();
});

test("two tabs preserve unrelated saves and retain same-scope drafts on conflict", async ({
  page,
  context,
}) => {
  await page.goto("/app");
  const other = await context.newPage();
  await other.goto("/app");
  await page.getByRole("button", { name: "Summary", exact: true }).click();
  await other.getByRole("button", { name: "Profile", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Summary" })
    .fill("Summary from tab one");
  await other
    .getByRole("textbox", { name: "Full name" })
    .fill("Name from tab two");
  await page
    .getByRole("region", { name: "Editing form" })
    .getByRole("button", { name: "Save", exact: true })
    .click();
  await expect(
    other.getByText("Updated from another tab · revision 1", { exact: true }),
  ).toBeVisible();
  await other
    .getByRole("region", { name: "Editing form" })
    .getByRole("button", { name: "Save", exact: true })
    .click();
  await page.getByRole("button", { name: "Summary", exact: true }).click();
  await other.getByRole("button", { name: "Summary", exact: true }).click();
  await page.getByRole("textbox", { name: "Summary" }).fill("Winner");
  await other
    .getByRole("textbox", { name: "Summary" })
    .fill("Retained contender");
  await page
    .getByRole("region", { name: "Editing form" })
    .getByRole("button", { name: "Save", exact: true })
    .click();
  await other
    .getByRole("region", { name: "Editing form" })
    .getByRole("button", { name: "Save", exact: true })
    .click();
  await expect(
    other
      .getByRole("region", { name: "Editing form" })
      .locator('[data-slot="card-footer"]')
      .getByRole("alert"),
  ).toContainText(/scope|changed/);
  await expect(other.getByRole("textbox", { name: "Summary" })).toHaveText(
    "Retained contender",
  );
  await other.close();
});

/** Count workspace records stored in this browser, read through IndexedDB directly. */
function storedRecords(page: Page) {
  return page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open("verso-local");
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const count = (name: string) =>
      new Promise<number>((resolve, reject) => {
        const request = database
          .transaction(name, "readonly")
          .objectStore(name)
          .count();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const result = {
      drafts: await count("drafts"),
      previous: await count("previous"),
      operations: await count("operations"),
    };
    database.close();
    return result;
  });
}

test("reviews newer entry recovery across tabs and keeps independent entry order", async ({
  page,
  context,
}) => {
  const { document } = fixture();
  const section = document.sections[0];
  const [role] = section.entries;
  const second = { ...createEntry("experience"), name: "Beta" };
  section.entries.push(second);
  await page.goto("/app/settings/data");
  const input = page.getByRole("button", { name: "Import backup…" });
  await (
    await openFilePicker(page, () => input.click())
  ).setFiles({
    name: "workspace.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(envelope(document))),
  });
  const replacement = page.getByRole("dialog", {
    name: "Review workspace replacement",
  });
  await replacement
    .getByRole("button", { name: "Replace workspace", exact: true })
    .click();
  await expect(replacement).toBeHidden();

  const writer = await context.newPage();
  await writer.goto(`/app/entry/${role.id}`);
  const title = writer.getByRole("textbox", { name: "Title", exact: true });
  await title.fill("Old unsaved title");
  await writer
    .getByRole("button", { name: "Move Beta up", exact: true })
    .click();
  await expect.poll(async () => (await storedRecords(writer)).drafts).toBe(2);

  await page.goto(`/app/entry/${role.id}`);
  const review = page.getByRole("dialog", {
    name: "Continue editing Fictional role?",
  });
  await review.getByRole("button", { name: "Show changes" }).click();
  await expect(
    review.getByRole("cell", { name: "Old unsaved title" }),
  ).toBeVisible();
  await title.fill("New unsaved title");
  await expect(review.getByRole("status")).toContainText("A newer version");
  await expect(
    review.getByRole("cell", { name: "New unsaved title" }),
  ).toBeVisible();
  await review.getByRole("button", { name: "Discard changes" }).click();
  await expect(review).toBeHidden();
  await expect(
    page.getByRole("textbox", { name: "Title", exact: true }),
  ).toHaveValue("Systems engineer");
  await writer.close();
  await page.reload();
  await expect(
    page.getByRole("textbox", { name: "Title", exact: true }),
  ).toHaveValue("Systems engineer");
  await expect(review).toBeHidden();
  await page.goto(`/app/entries/${section.id}`);
  const orderReview = page.getByRole("dialog", {
    name: "Continue editing Fictional work entry order?",
  });
  await orderReview.getByRole("button", { name: "Show changes" }).click();
  await expect(
    orderReview.getByText("Reordered", { exact: true }),
  ).toBeVisible();
  await expect.poll(async () => (await storedRecords(page)).drafts).toBe(1);
});

test("deletes guest workspace data across tabs and keeps backup import working", async ({
  page,
  context,
}, testInfo) => {
  const { document } = fixture();
  const backupPath = testInfo.outputPath("workspace.json");
  await writeFile(backupPath, JSON.stringify(envelope(document)));
  await page.goto("/app/settings/data");
  const importBackup = page.getByRole("button", {
    name: "Import backup…",
  });
  const undo = page
    .getByRole("region", { name: "Workspace", exact: true })
    .getByRole("button", { name: "Undo replacement", exact: true });
  await (
    await openFilePicker(page, () => importBackup.click())
  ).setFiles(backupPath);
  const replacement = page.getByRole("dialog", {
    name: "Review workspace replacement",
  });
  await replacement
    .getByRole("button", { name: "Replace workspace", exact: true })
    .click();
  await expect(replacement).toBeHidden();
  await openDataSettings(page);
  await expect(undo).toBeVisible();

  // A second tab holds unsaved work that recovery has stored.
  const other = await context.newPage();
  await other.goto("/app");
  await other.getByRole("button", { name: "Profile", exact: true }).click();
  await other
    .getByRole("textbox", { name: "Full name" })
    .fill("Unsaved in the other tab");
  await expect.poll(async () => (await storedRecords(page)).drafts).toBe(1);

  const section = page.getByRole("region", { name: "Delete workspace data" });
  await section
    .getByRole("button", { name: "Delete workspace data", exact: true })
    .click();
  const dialog = page.getByRole("alertdialog", {
    name: "Delete workspace data permanently?",
  });
  await expect(dialog).toContainText("in this browser");
  await expect(dialog).toContainText("1 resume");
  await expect(dialog).toContainText("The previous workspace");
  await expect(dialog).toContainText("1 unsaved draft");
  await expect(dialog).toContainText("Saved content only");
  const backup = await downloadWorkspaceBackup(page, "dialog");
  expect(backup.document.resumes.map((resume) => resume.name)).toEqual([
    "Application",
  ]);
  const confirm = dialog.getByRole("button", {
    name: "Hold to delete",
    exact: true,
  });
  await confirm.click({ delay: 2200 });

  await expect(page.getByText("Workspace data deleted")).toBeVisible();
  await expect(
    page.getByRole("dialog", { name: "Settings", exact: true }),
  ).toBeHidden();
  await expect(
    other.getByText("Workspace data was deleted in another tab or device"),
  ).toBeVisible();
  await expect(other.getByRole("textbox", { name: "Full name" })).toBeHidden();
  // Outlast the other tab's recovery timers: nothing repopulates the fresh workspace.
  await page.waitForTimeout(2_500);
  expect(await storedRecords(page)).toEqual({
    drafts: 0,
    previous: 0,
    operations: 0,
  });

  await page.reload();
  await expect(
    page.getByRole("button", { name: "Application (en-US)", exact: true }),
  ).toHaveCount(0);
  await expect(page.getByText("0 active · 0 archived entries")).toHaveCount(5);
  await other.close();

  // Explicit backup import still works after deletion.
  await openDataSettings(page);
  await expect(importBackup).toBeVisible();
  await expect(undo).toHaveCount(0);
  await (
    await openFilePicker(page, () => importBackup.click())
  ).setFiles({
    name: "downloaded-workspace.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  await replacement
    .getByRole("button", { name: "Replace workspace", exact: true })
    .click();
  await expect(replacement).toBeHidden();
  await expect(
    page.getByRole("dialog", { name: "Settings", exact: true }),
  ).toBeHidden();
  await openDataSettings(page);
  await expect(undo).toBeVisible();
  expect((await downloadWorkspaceBackup(page, "menu")).document).toEqual(
    backup.document,
  );
  await closeSettings(page);
  await expect(
    page.getByRole("button", { name: "Application (en-US)", exact: true }),
  ).toBeVisible();
});

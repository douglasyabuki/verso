import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { CareerWorkspace } from "@/components/career/career-workspace";
import { createCareerDocument } from "@/lib/career/model";
import { createResume } from "@/lib/career/resumes";
import { CareerController } from "@/stores/career/controller";
import {
  type CareerHead,
  CareerStorage,
  openCareerStorage,
} from "@/stores/career/persistence";
import {
  controllerOwner,
  request,
  setupCareerTests,
  storage,
  summaryDraft,
  trackController,
} from "@/tests/support/browser/career";

setupCareerTests();
afterEach(() => vi.restoreAllMocks());

const ACCOUNT_DB = "verso-account-deletion-test-owner";

/** Count raw records per store, independent of the storage class under test. */
async function rawStores(name: string) {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(name);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  const read = (store: string) =>
    new Promise<IDBValidKey[]>((resolve, reject) => {
      const keys = database
        .transaction(store, "readonly")
        .objectStore(store)
        .getAllKeys();
      keys.onsuccess = () => resolve(keys.result);
      keys.onerror = () => reject(keys.error);
    });
  const result = {
    heads: (await read("heads")).length,
    previous: (await read("previous")).length,
    drafts: (await read("drafts")).length,
    operations: (await read("operations")).length,
    preferences: (await read("preferences")).map(String).sort(),
  };
  database.close();
  return result;
}

function withResume(name: string) {
  const document = createCareerDocument();
  document.resumes.push({ ...createResume(document, "en-US"), name });
  return document;
}

/** Guest workspace with a resume, a previous workspace, recovery, a prepared request,
 * and device preferences. */
async function seedGuest() {
  const writer = await storage();
  const first = await writer.load(withResume("Older resume"));
  const head = await writer.replace(first, withResume("Current resume"));
  await writer.writeDraft(summaryDraft(head, "Unsaved summary"));
  const save = request(
    head,
    "sections",
    head.document.sections.map((s) => s.id),
    head.document.sections.map((s) => s.id).reverse(),
  );
  await writer.prepare(save);
  await writer.writeDevicePreferences({
    version: 1,
    values: { automaticRefresh: true },
  });
  return { writer, head };
}

async function seedOtherOwner() {
  const other = await openCareerStorage(ACCOUNT_DB);
  await other.cacheAccountHead({
    workspaceId: "account-workspace",
    revision: 0,
    generation: 0,
    document: createCareerDocument(),
  });
  await other.writeDraft(
    summaryDraft(
      {
        workspaceId: "account-workspace",
        revision: 0,
        generation: 0,
        document: createCareerDocument(),
      },
      "Account draft",
    ),
  );
  other.close();
}

async function deleteOtherOwner() {
  await new Promise<void>((resolve) => {
    const deletion = indexedDB.deleteDatabase(ACCOUNT_DB);
    deletion.onsuccess = deletion.onerror = () => resolve();
  });
}

async function openData(controller: CareerController) {
  window.history.replaceState(
    { versoIndex: 0, versoBackground: "overview" },
    "",
    "?scope=settings/data",
  );
  await render(<CareerWorkspace controller={controller} />);
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  const section = settings.getByRole("region", {
    name: "Delete workspace data",
  });
  await expect.element(section).toBeVisible();
  return { settings, section };
}

it("dims Settings behind the deletion dialog with its own backdrop", async () => {
  await seedGuest();
  const controller = await controllerOwner();
  const { settings, section } = await openData(controller);
  // Settings is inert while the confirmation is open, so measure it first.
  const bounds = settings.element().getBoundingClientRect();

  await section.getByRole("button", { name: "Delete workspace data" }).click();
  await expect
    .element(
      page.getByRole("alertdialog", {
        name: "Delete workspace data permanently?",
      }),
    )
    .toBeVisible();
  const backdrop = document.querySelector('[data-slot="alert-dialog-overlay"]');
  expect(backdrop).not.toBeNull();
  // A corner of Settings, outside the centered confirmation, is covered.
  expect(document.elementFromPoint(bounds.left + 8, bounds.top + 8)).toBe(
    backdrop,
  );
});

it("ignores short presses, cancels without changes, then deletes only the guest workspace after a hold", async () => {
  const { writer, head } = await seedGuest();
  await seedOtherOwner();
  const controller = await controllerOwner();
  controller.open("profile");
  controller.change({
    ...head.document.profile,
    links: [],
  });
  const { settings, section } = await openData(controller);
  await controller.flushRecovery();
  const before = await rawStores("verso-local");

  await section.getByRole("button", { name: "Delete workspace data" }).click();
  const dialog = page.getByRole("alertdialog", {
    name: "Delete workspace data permanently?",
  });
  await expect.element(dialog).toHaveTextContent(/in this browser/);
  await expect.element(dialog).toHaveTextContent(/1 resume/);
  await expect.element(dialog).toHaveTextContent(/The previous workspace/);
  await expect
    .element(dialog)
    .toHaveTextContent(/Saved content only; unsaved drafts aren.t included/);
  const confirm = dialog.getByRole("button", {
    name: "Hold to delete",
  });
  await expect
    .element(confirm)
    .toHaveAccessibleDescription(/Hold for 2 seconds.*Space or Enter/);
  await confirm.click();
  await expect.element(confirm).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect.element(dialog).not.toBeInTheDocument();
  expect(await rawStores("verso-local")).toEqual(before);

  await section.getByRole("button", { name: "Delete workspace data" }).click();
  // Keys pressed before the dialog takes focus would move through Settings.
  await expect
    .poll(() => dialog.query()?.contains(document.activeElement))
    .toBe(true);
  await userEvent.keyboard("{Tab}{Tab}");
  await expect.element(confirm).toHaveFocus();
  await userEvent.keyboard("{Space>}");
  try {
    await expect.element(dialog, { timeout: 5000 }).not.toBeInTheDocument();
  } finally {
    await userEvent.keyboard("{/Space}");
  }
  await expect.element(settings).not.toBeInTheDocument();

  const fresh = controller.getSnapshot();
  expect(fresh.head!.workspaceId).not.toBe(head.workspaceId);
  expect(fresh.head!.generation).toBe(head.generation + 1);
  expect(fresh.head!.document.resumes).toEqual([]);
  expect(fresh.draft).toBeNull();
  expect(fresh.recovery).toEqual([]);
  expect(fresh.undoCount + fresh.redoCount).toBe(0);
  expect(await rawStores("verso-local")).toEqual({
    heads: 1,
    previous: 0,
    drafts: 0,
    operations: 0,
    preferences: ["device-settings-v1"],
  });
  expect(await writer.readDevicePreferences()).toEqual({
    version: 1,
    values: { automaticRefresh: true },
  });
  expect(await rawStores(ACCOUNT_DB)).toMatchObject({ heads: 1, drafts: 1 });
  await deleteOtherOwner();

  // The empty state persists across a reload.
  const reloaded = await controllerOwner();
  expect(reloaded.getSnapshot().head).toEqual(fresh.head);
  expect(reloaded.getSnapshot().recovery).toEqual([]);
});

it("requires fresh confirmation when a Save changes the workspace after review", async () => {
  const writer = await storage();
  const head = await writer.load(withResume("Reviewed resume"));
  const controller = await controllerOwner();
  const { section } = await openData(controller);
  await section.getByRole("button", { name: "Delete workspace data" }).click();
  const dialog = page.getByRole("alertdialog", {
    name: "Delete workspace data permanently?",
  });
  // Another tab saves after the dialog opened.
  const other = new CareerController();
  trackController(other);
  await other.initialize();
  const order = head.document.sections.map((item) => item.id);
  other.open("sections");
  other.change([...order].reverse());
  expect(await other.save()).toBe(true);
  // That tab closes; its Save notice already reached this tab.
  await other.dispose();

  await expect
    .element(dialog.getByRole("status"))
    .toHaveTextContent(/changed since you opened this/);
  await expect
    .element(dialog.getByRole("button", { name: "Hold to delete" }))
    .toBeDisabled();
  await dialog
    .getByRole("button", { name: "Review updated workspace" })
    .click();
  // A transaction-time recheck also rejects a stale reviewed identity.
  await expect(controller.deleteWorkspaceData(head)).resolves.toMatchObject({
    ok: false,
    reason: "conflict",
  });
  expect((await writer.load()).workspaceId).toBe(head.workspaceId);

  await dialog.getByRole("button", { name: "Hold to delete" }).click({
    delay: 2200,
  });
  await expect.element(dialog).not.toBeInTheDocument();
  expect((await writer.load()).workspaceId).not.toBe(head.workspaceId);
});

it("fences a stale tab's queued recovery write and pending Save, then moves it to the fresh workspace", async () => {
  const writer = await storage();
  const head = await writer.load(withResume("Shared resume"));
  const deleting = await controllerOwner();
  const stale = await controllerOwner();
  stale.open("summary");
  stale.change({
    ...head.document.summary,
    wording: { "en-US": "Typed in the stale tab" },
  });

  const result = await deleting.deleteWorkspaceData(head);
  expect(result).toMatchObject({ ok: true, cleanup: "complete" });
  const fresh = deleting.getSnapshot().head!;

  // A delayed write carrying the deleted workspace is rejected by storage itself.
  await expect(
    writer.writeDraft(summaryDraft(head, "Late"), head.workspaceId),
  ).rejects.toMatchObject({ code: "replaced" });
  // The stale tab's own Save and recovery cannot repopulate the fresh workspace.
  await stale.flushRecovery();
  await stale.save();
  await expect
    .poll(() => stale.getSnapshot().head?.workspaceId)
    .toBe(fresh.workspaceId);
  expect(stale.getSnapshot().draft).toBeNull();
  expect(stale.getSnapshot().workspaceReset?.source).toBe("elsewhere");
  expect(await writer.drafts()).toEqual([]);
  expect(await rawStores("verso-local")).toMatchObject({
    drafts: 0,
    operations: 0,
  });
  expect(await writer.load()).toEqual(fresh);

  // Explicit recovery import still works in the fresh workspace.
  await stale.importRecovery([summaryDraft(head, "Imported from file")]);
  expect(await writer.drafts()).toHaveLength(1);
});

it.each([
  ["a conflict", "conflict"],
  ["a storage failure", "storage"],
] as const)(
  "keeps open drafts and resumes recovery after %s",
  async (_label, failure) => {
    const writer = await storage();
    const head = await writer.load(createCareerDocument());
    const controller = await controllerOwner();
    controller.open("summary");
    controller.change({
      ...head.document.summary,
      wording: { "en-US": "Before deletion" },
    });
    let reviewed: CareerHead = head;
    if (failure === "conflict") {
      const order = head.document.sections.map((item) => item.id);
      const save = request(head, "sections", order, [...order].reverse());
      await writer.prepare(save);
      await writer.commit(save.id);
    } else {
      vi.spyOn(CareerStorage.prototype, "resetWorkspace").mockRejectedValueOnce(
        new DOMException("Disk full", "QuotaExceededError"),
      );
      reviewed = controller.getSnapshot().head!;
    }
    const result = await controller.deleteWorkspaceData(reviewed);
    expect(result).toMatchObject({ ok: false, reason: failure });
    expect(controller.getSnapshot().draft?.values).toMatchObject({
      wording: { "en-US": "Before deletion" },
    });
    controller.change({
      ...head.document.summary,
      wording: { "en-US": "After the failed deletion" },
    });
    await controller.dispose();

    const reloaded = new CareerController();
    trackController(reloaded);
    await reloaded.initialize();
    expect(reloaded.getSnapshot().head!.workspaceId).toBe(head.workspaceId);
    expect(reloaded.getSnapshot().recovery).toEqual([
      expect.objectContaining({
        scope: "summary",
        values: expect.objectContaining({
          wording: { "en-US": "After the failed deletion" },
        }),
      }),
    ]);
  },
);

it("blocks an older-format guest workspace without writes and deletes it only after a reviewed confirmation", async () => {
  const writer = await storage();
  const head = await writer.load(withResume("Older format resume"));
  // Store the same workspace as an earlier release would have: template 1.0.3.
  const older = structuredClone(head) as unknown as {
    revision: number;
    document: { resumes: { template: string }[] };
  };
  older.document.resumes[0].template = "yabuki-reference@1.0.3";
  const storeOlder = () =>
    new Promise<void>((resolve, reject) => {
      const open = indexedDB.open("verso-local");
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const transaction = open.result.transaction("heads", "readwrite");
        transaction.objectStore("heads").put(older, "guest");
        transaction.oncomplete = () => {
          open.result.close();
          resolve();
        };
        transaction.onerror = () => reject(transaction.error);
      };
    });
  await storeOlder();
  let before = await rawStores("verso-local");
  const controller = await controllerOwner();
  expect(controller.getSnapshot().blocked).toMatchObject({
    workspaceId: head.workspaceId,
    revision: head.revision,
    template: "yabuki-reference@1.0.3",
  });
  await render(<CareerWorkspace controller={controller} />);
  await expect
    .element(
      page.getByRole("heading", { name: "This workspace can't be opened" }),
    )
    .toBeVisible();
  // Nothing was written by opening it.
  expect(await rawStores("verso-local")).toEqual(before);

  await page.getByRole("button", { name: "Delete workspace data" }).click();
  const dialog = page.getByRole("alertdialog", {
    name: "Delete workspace data permanently?",
  });
  await expect
    .element(dialog)
    .toHaveTextContent(/Everything in the unsupported workspace/);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect(await rawStores("verso-local")).toEqual(before);

  // Another tab running the earlier release saves while this review is open. The
  // transaction-time recheck refuses the stale confirmation and deletes nothing.
  await page.getByRole("button", { name: "Delete workspace data" }).click();
  older.revision = head.revision + 1;
  await storeOlder();
  before = await rawStores("verso-local");
  await dialog.getByRole("button", { name: "Hold to delete" }).click({
    delay: 2200,
  });
  await expect
    .poll(() => controller.getSnapshot().blocked?.revision, { timeout: 20_000 })
    .toBe(head.revision + 1);
  await expect.element(dialog).toHaveTextContent(/Your workspace changed/);
  expect(await rawStores("verso-local")).toEqual(before);

  // A confirmation of the re-read workspace deletes it.
  await dialog
    .getByRole("button", { name: "Review updated workspace" })
    .click();
  await dialog.getByRole("button", { name: "Hold to delete" }).click({
    delay: 2200,
  });
  // Role queries ignore content behind the open dialog, so wait for storage.
  await expect
    .poll(() => controller.getSnapshot().blocked, { timeout: 20_000 })
    .toBeNull();
  await expect.poll(() => controller.getSnapshot().durable).toBe(true);
  await expect.element(dialog).not.toBeInTheDocument();
  const fresh = controller.getSnapshot();
  expect(fresh.blocked).toBeNull();
  expect(fresh.durable).toBe(true);
  expect(fresh.head!.workspaceId).not.toBe(head.workspaceId);
  expect(fresh.head!.generation).toBe(head.generation + 1);
});

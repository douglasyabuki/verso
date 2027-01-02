import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { CareerWorkspace } from "@/components/career/career-workspace";
import { Toaster } from "@/components/ui/toast";
import { importPortable } from "@/lib/career/portable-import";
import { BACKUP_FILENAME } from "@/lib/career/version-backup";
import { suggestedVersionTitle } from "@/lib/career/version-details";
import { openAccountBackend } from "@/stores/career/account-backend";
import {
  CareerStorage,
  CareerStorageError,
  deleteAccountStorage,
} from "@/stores/career/persistence";
import { previewPdf } from "@/tests/fixtures/pdf";
import { showcaseWorkspace } from "@/tests/fixtures/showcase";
import {
  controllerOwner,
  deleteLocalDatabase,
  prepareVersion,
  setupCareerTests,
  storage,
} from "@/tests/support/browser/career";
import type {
  VersionDetailChange,
  VersionDetailRequest,
  VersionListItem,
} from "@/types-and-constants/versions";

setupCareerTests();
afterEach(() => {
  vi.restoreAllMocks();
});

const add = (
  body: string,
  noteId: string = crypto.randomUUID(),
): VersionDetailChange => ({ kind: "note-add", noteId, note: { body } });

async function seed(titles: (string | undefined)[] = ["Sent to Acme"]) {
  const { document, resume } = showcaseWorkspace();
  const owner = await storage();
  const head = await owner.load(document);
  for (const [index, title] of titles.entries()) {
    const prepared = await prepareVersion(
      head,
      resume.id,
      `version ${index + 1}`,
    );
    await owner.captureVersion({
      ...prepared,
      request: {
        ...prepared.request,
        ...(title === undefined ? {} : { title }),
      },
    });
    // Capture times order the list, so no two may be equal.
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  return {
    owner,
    head,
    document,
    resume,
    versions: await owner.listVersions(),
  };
}

/** Send one change to storage the way a tab with this head would. */
async function change(
  owner: CareerStorage,
  { versionId, collectionId, resumeId }: VersionListItem,
  detail: VersionDetailChange,
) {
  const { workspaceId, generation, revision } = await owner.load();
  return owner.changeVersionDetails({
    operationId: crypto.randomUUID(),
    versionId,
    collectionId,
    resumeId,
    workspaceId,
    generation,
    revision,
    change: detail,
  });
}

it("commits guest titles and notes atomically across tabs without touching the capture", async () => {
  const { owner, head, versions } = await seed();
  const [version] = versions;
  expect(version).toMatchObject({ title: "Sent to Acme", noteCount: 0 });
  const other = await storage();
  const snapshot = await owner.versionPart(version, "snapshot");
  const results = await Promise.allSettled([
    change(owner, version, add("From one tab")),
    change(other, version, add("From another tab")),
    change(owner, version, { kind: "rename", title: "First", revision: 1 }),
    change(other, version, { kind: "rename", title: "Second", revision: 1 }),
  ]);
  expect(results.map(({ status }) => status).sort()).toEqual([
    "fulfilled",
    "fulfilled",
    "fulfilled",
    "rejected",
  ]);
  expect(results.find(({ status }) => status === "rejected")).toMatchObject({
    reason: { code: "conflict" },
  });
  const [listed] = await other.listVersions();
  const { title, titleRevision, noteCount, detailRevision, ...metadata } =
    listed;
  expect({ titleRevision, noteCount, detailRevision }).toEqual({
    titleRevision: 2,
    noteCount: 2,
    detailRevision: 4,
  });
  expect(["First", "Second"]).toContain(title);
  expect(version).toMatchObject(metadata);
  expect(await other.versionPart(version, "snapshot")).toBe(snapshot);
  const pdf = (await other.versionPart(version, "pdf")) as Blob;
  expect(new Uint8Array(await pdf.arrayBuffer())).toEqual(
    previewPdf("version 1"),
  );
  expect((await other.load()).revision).toBe(head.revision);
});

it("upgrades an earlier database and names its versions by date until they are renamed", async () => {
  const { owner, versions } = await seed([undefined]);
  owner.close();
  const open = (version: number, upgrade?: (db: IDBDatabase) => void) =>
    new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("verso-local", version);
      request.onupgradeneeded = () => upgrade?.(request.result);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  const read = <T,>(request: IDBRequest<T>) =>
    new Promise<T>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  // Rebuild the same records in database version 2, without the stores added since.
  const current = await open(4);
  const names = [...current.objectStoreNames].filter(
    (name) => !["versionDetails", "careerProposals"].includes(name),
  );
  const records = await Promise.all(
    names.map(async (name) => {
      const store = current.transaction(name).objectStore(name);
      const [keys, values] = await Promise.all([
        read(store.getAllKeys()),
        read(store.getAll()),
      ]);
      return { name, keys, values };
    }),
  );
  current.close();
  await deleteLocalDatabase();
  const old = await open(2, (db) => {
    for (const { name, keys, values } of records) {
      const store = db.createObjectStore(name);
      keys.forEach((key, index) => store.put(values[index], key));
    }
  });
  old.close();

  const upgraded = await storage();
  expect(await upgraded.listVersions()).toEqual(versions);
  expect(versions[0]).toMatchObject({ title: null, detailRevision: 0 });
  await change(upgraded, versions[0], {
    kind: "rename",
    title: "Named",
    revision: 0,
  });
  expect((await upgraded.listVersions())[0].title).toBe("Named");
});

it("keeps notes through a backup, replacement, rollback and resume Undo, and deletes them with the version", async () => {
  const { owner, head, resume, versions } = await seed();
  const details = await change(owner, versions[0], add("Kept"));
  const controller = await controllerOwner();
  const file = new File([await controller.exportBackup()], BACKUP_FILENAME);
  const imported = await importPortable(
    file,
    "workspace",
    new AbortController().signal,
  );
  if (imported.format !== "verso.backup")
    throw new Error("Expected a backup with versions");
  const replaced = await owner.replace(head, imported.document, "replace", {
    versions: imported.versions,
    collections: await owner.collections(),
  });
  const [adopted] = await owner.listVersions();
  expect(adopted.collectionId).not.toBe(versions[0].collectionId);
  expect(await owner.versionDetails(adopted)).toEqual(details);
  // The outgoing collection is no longer editable.
  await expect(change(owner, versions[0], add("Late"))).rejects.toMatchObject({
    code: "conflict",
  });
  await owner.replace(replaced);
  expect(await owner.versionDetails(versions[0])).toEqual(details);

  const tab = await controllerOwner();
  await tab.reviewResumeDeletion(resume.id);
  expect(await tab.confirmResumeDeletion()).toBe(true);
  expect(await owner.versionDetails(versions[0])).toBeUndefined();
  expect(await tab.history("undo")).toBe(true);
  expect(await owner.versionDetails(versions[0])).toEqual(details);

  await tab.loadVersions();
  await tab.deleteVersion(tab.getSnapshot().versions![0]);
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("verso-local");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const keys = await new Promise<IDBValidKey[]>((resolve, reject) => {
    const request = database
      .transaction("versionDetails")
      .objectStore("versionDetails")
      .getAllKeys();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  database.close();
  // Only the previous workspace's imported copy remains.
  expect(keys).toEqual([[adopted.collectionId, adopted.versionId]]);
});

it("resends an unanswered change with its original request before applying a different one", async () => {
  const { owner, versions } = await seed();
  const controller = await controllerOwner();
  const noteId = crypto.randomUUID();
  const { changeVersionDetails } = CareerStorage.prototype;
  const sent: VersionDetailRequest[] = [];
  // Account semantics: a replay returns the stored state instead of applying twice.
  const committed = new Set<string>();
  let lose = true;
  vi.spyOn(CareerStorage.prototype, "changeVersionDetails").mockImplementation(
    async function (this: CareerStorage, request) {
      sent.push(request);
      const details = committed.has(request.operationId)
        ? (await this.versionDetails(request))!
        : await changeVersionDetails.call(this, request);
      committed.add(request.operationId);
      if (lose) throw new CareerStorageError("offline", "lost response");
      return details;
    },
  );
  await expect(
    controller.changeVersionDetails(versions[0], add("First text", noteId)),
  ).rejects.toThrow(/has not confirmed/);
  lose = false;
  const details = await controller.changeVersionDetails(
    versions[0],
    add("Second text", noteId),
  );
  expect(sent).toHaveLength(3);
  expect(sent[1]).toEqual(sent[0]);
  expect(sent[2].change).toMatchObject({ kind: "note-edit", revision: 1 });
  expect(details.notes).toMatchObject([{ body: "Second text", revision: 2 }]);
  expect((await owner.listVersions())[0].noteCount).toBe(1);
});

it("replaces a newer title with the same text as an earlier unanswered rename", async () => {
  const { owner, versions } = await seed();
  const controller = await controllerOwner();
  const { changeVersionDetails } = CareerStorage.prototype;
  const committed = new Set<string>();
  let lose = true;
  vi.spyOn(CareerStorage.prototype, "changeVersionDetails").mockImplementation(
    async function (this: CareerStorage, request) {
      const details = committed.has(request.operationId)
        ? (await this.versionDetails(request))!
        : await changeVersionDetails.call(this, request);
      committed.add(request.operationId);
      if (lose) throw new CareerStorageError("offline", "lost response");
      return details;
    },
  );
  const rename = (title: string, revision: number) =>
    controller.changeVersionDetails(versions[0], {
      kind: "rename",
      title,
      revision,
    });
  await expect(rename("Mine", 1)).rejects.toThrow(/has not confirmed/);
  lose = false;
  await change(owner, versions[0], {
    kind: "rename",
    title: "Theirs",
    revision: 2,
  });
  expect((await rename("Mine", 3)).title).toBe("Mine");
  expect((await owner.listVersions())[0].title).toBe("Mine");
});

it("reloads the list when an account reports that the version is gone", async () => {
  const { versions } = await seed();
  const controller = await controllerOwner();
  await controller.loadVersions();
  expect(controller.getSnapshot().versions).toHaveLength(1);
  // The account backend maps a missing version to `invalid`.
  vi.spyOn(
    CareerStorage.prototype,
    "changeVersionDetails",
  ).mockRejectedValueOnce(new CareerStorageError("invalid", "Gone."));
  vi.spyOn(CareerStorage.prototype, "listVersions").mockResolvedValue([]);
  await expect(
    controller.changeVersionDetails(versions[0], add("Late")),
  ).rejects.toThrow("Gone.");
  expect(controller.getSnapshot().versions).toEqual([]);
});

it("rejects an account backup when a note changes while it is prepared", async () => {
  const { owner, head, versions } = await seed();
  const { title, titleRevision, noteCount, detailRevision, ...metadata } =
    versions[0];
  void [title, titleRevision, noteCount];
  const details = await owner.versionDetails(versions[0]);
  const snapshot = await owner.versionPart(versions[0], "snapshot");
  const pdf = (await owner.versionPart(versions[0], "pdf")) as Blob;
  const identity = {
    userId: crypto.randomUUID(),
    sessionId: crypto.randomUUID(),
  };
  let revision = detailRevision;
  let edit = false;
  const backend = await openAccountBackend(identity, {
    fetch: async (input) => {
      const path = String(input);
      if (path.endsWith("/collections"))
        return Response.json({
          ...head,
          active: [{ ...metadata, detailRevision: revision }],
          previous: [],
          shares: [],
        });
      if (path.includes("/details?")) {
        // Another tab saves a note right after this one is read.
        if (edit) revision++;
        return Response.json(details);
      }
      if (path.includes("part=snapshot"))
        return new Response(snapshot as string, {
          headers: { "Content-Type": "application/json" },
        });
      if (path.includes("part=pdf")) return new Response(pdf);
      return Response.json(head);
    },
  });
  try {
    await backend.load();
    const { versions: exported } = await backend.exportCollection!();
    expect(exported[0].metadata.details).toEqual(details);
    edit = true;
    await expect(backend.exportCollection!()).rejects.toMatchObject({
      code: "conflict",
    });
  } finally {
    backend.close();
    await deleteAccountStorage(identity.userId);
  }
});

async function openVersions(resumeId: string) {
  const controller = await controllerOwner();
  window.history.replaceState(null, "", `?scope=resume-versions/${resumeId}`);
  await render(
    <Toaster>
      <CareerWorkspace controller={controller} />
    </Toaster>,
  );
  return controller;
}
const list = () => page.getByRole("list", { name: "Versions", exact: true });
const menuItem = (name: string) =>
  page.getByRole("menuitem", { name, exact: true });
const button = (name: string | RegExp) => page.getByRole("button", { name });
const save = () => page.getByRole("button", { name: "Save", exact: true });

it("suggests an editable title and keeps the entered one when capture fails", async () => {
  await page.viewport(390, 844);
  const { document, resume } = showcaseWorkspace();
  await (await storage()).load(document);
  const controller = await openVersions(resume.id);
  const capture = vi
    .spyOn(controller, "createVersion")
    .mockRejectedValueOnce(new Error("Capture failed."))
    .mockResolvedValueOnce({ title: "Private version created" });
  await button("Create version").click();
  const dialog = page.getByRole("dialog", { name: "Create version" });
  const title = dialog.getByRole("textbox", { name: "Version title" });
  await expect.element(title).toHaveFocus();
  const suggested = suggestedVersionTitle(resume.name, new Date());
  await expect.element(title).toHaveValue(suggested);
  await title.fill("Acme application");
  await userEvent.keyboard("{Enter}");
  await expect
    .element(dialog.getByRole("alert"))
    .toHaveTextContent("Capture failed.");
  await expect.element(title).toHaveValue("Acme application");

  // The title also survives closing the dialog; a success clears it.
  await userEvent.keyboard("{Escape}");
  await expect.element(dialog).not.toBeInTheDocument();
  await button("Create version").click();
  await expect.element(title).toHaveValue("Acme application");
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByText("Private version created")).toBeVisible();
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(button("Create version")).toHaveFocus();
  expect(capture.mock.calls.map((call) => call[3])).toEqual([
    "Acme application",
    "Acme application",
  ]);
  await button("Create version").click();
  await expect.element(title).toHaveValue(suggested);
});

it("renames a version from its row menu and pairs the title with its time in comparison", async () => {
  await page.viewport(390, 844);
  const { resume, versions } = await seed([undefined, "W".repeat(120)]);
  const day = new Date(versions[1].capturedAt).toLocaleDateString(undefined, {
    dateStyle: "medium",
  });
  await openVersions(resume.id);
  await expect
    .element(list())
    .toHaveTextContent(new RegExp(`Version from ${day}`));
  // The longest unbroken title wraps instead of widening the page.
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);

  const actions = list()
    .getByRole("button", { name: /^Actions for version/ })
    .nth(1);
  await actions.click();
  await menuItem("Rename").click();
  const dialog = page.getByRole("dialog", { name: "Rename version" });
  const title = dialog.getByRole("textbox", { name: "Version title" });
  await expect.element(title).toHaveFocus();
  await title.fill("   ");
  await expect.element(save()).toBeDisabled();
  await title.fill("Discarded");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(actions).toHaveFocus();
  await actions.click();
  await menuItem("Rename").click();
  await title.fill("Sent to Acme");
  await userEvent.keyboard("{Enter}");
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(actions).toHaveFocus();
  await expect.element(list().getByText("Sent to Acme")).toBeVisible();

  await page.viewport(1440, 900);
  await actions.click();
  await menuItem("Compare with current saved resume").click();
  const time = new Date(versions[1].capturedAt).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "medium",
  });
  await expect
    .element(page.getByRole("combobox", { name: "Left version", exact: true }))
    .toHaveTextContent(`Sent to Acme · ${time}`);
});

it("adds, edits and deletes notes in a centered dialog and keeps keyboard focus", async () => {
  await page.viewport(390, 844);
  const { owner, resume, versions } = await seed();
  await openVersions(resume.id);
  await list()
    .getByRole("button", { name: /^Add note/ })
    .click();
  const dialog = page.getByRole("dialog", {
    name: /^(Notes|Add note|Edit note)$/,
  });
  const body = dialog.getByRole("textbox", { name: "Note", exact: true });
  await expect.element(body).toHaveFocus();
  await expect
    .poll(() => {
      const { left, right, top, bottom } = dialog
        .element()
        .getBoundingClientRect();
      return [left, 390 - right, Math.round(top + bottom)];
    })
    .toEqual([16, 16, 844]);

  // Empty notes are refused; an organization alone is enough.
  await save().click();
  await expect.element(dialog).toHaveTextContent(/Enter a note/);
  await dialog.getByRole("button", { name: "Application details" }).click();
  await dialog.getByRole("textbox", { name: "Organization" }).fill("Acme");
  await dialog.getByRole("textbox", { name: "Role" }).fill("Designer");
  await dialog.getByLabelText("Used on").fill("2026-12-05");
  await save().click();
  // The first note closes the form and returns to the version row.
  await expect.element(page.getByText("Note added")).toBeVisible();
  await expect.element(dialog).not.toBeInTheDocument();
  const opener = list().getByRole("button", { name: /^1 note for version/ });
  await expect.element(opener).toHaveFocus();
  await opener.click();
  const notes = dialog.getByRole("list", { name: "Notes" });
  await expect.element(notes).toHaveTextContent(/Acme · Designer/);
  await expect.element(notes).toHaveTextContent(/Used on .*5.*Added/);
  const noteMenu = (index: number) =>
    notes.getByRole("button", { name: /^Actions for note/ }).nth(index);

  // Canceling a further note returns to the list.
  const addNote = dialog.getByRole("button", { name: "Add note" });
  await addNote.click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect.element(addNote).toHaveFocus();
  await addNote.click();
  await expect.element(body).toHaveFocus();
  await body.fill("Second\nnote");
  await save().click();
  const texts = () =>
    [...notes.element().querySelectorAll("li")].map((item) => item.textContent);
  await expect.poll(() => texts().length).toBe(2);
  expect(texts()[0]).toMatch(/Second\nnote/);

  // A failed Save keeps the draft open.
  await noteMenu(0).click();
  await menuItem("Edit").click();
  await expect.element(body).toHaveFocus();
  await expect.element(body).toHaveValue("Second\nnote");
  vi.spyOn(
    CareerStorage.prototype,
    "changeVersionDetails",
  ).mockRejectedValueOnce(new Error("Disk full."));
  await body.fill("Edited");
  await save().click();
  await expect.element(dialog).toHaveTextContent(/Disk full/);
  await expect.element(body).toHaveValue("Edited");

  // Closing with unsaved text asks first.
  await userEvent.keyboard("{Escape}");
  const discard = page.getByRole("alertdialog", {
    name: "Discard unsaved note?",
  });
  await expect.element(discard).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(discard).not.toBeInTheDocument();
  await expect.element(body).toHaveValue("Edited");
  await save().click();
  await expect.poll(() => texts()[0]).toMatch(/Edited/);
  await expect.element(noteMenu(0)).toHaveFocus();

  const confirm = page.getByRole("alertdialog", { name: "Delete note?" });
  await noteMenu(0).click();
  await menuItem("Delete").click();
  await expect.element(confirm).toHaveTextContent(/Edited/);
  await userEvent.keyboard("{Escape}");
  await expect.element(confirm).not.toBeInTheDocument();
  await expect.element(noteMenu(0)).toHaveFocus();
  expect(texts()).toHaveLength(2);
  await noteMenu(0).click();
  await menuItem("Delete").click();
  await confirm.getByRole("button", { name: "Delete note" }).click();
  await expect.element(confirm).not.toBeInTheDocument();
  await expect.poll(() => texts().length).toBe(1);
  await expect.element(noteMenu(0)).toHaveFocus();
  expect(texts()[0]).toMatch(/Acme/);

  await userEvent.keyboard("{Escape}");
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(opener).toHaveFocus();
  expect((await owner.versionDetails(versions[0]))?.notes).toMatchObject([
    { organization: "Acme", role: "Designer", usedOn: "2026-12-05" },
  ]);
  await list()
    .getByRole("button", { name: /^Actions for version/ })
    .click();
  await menuItem("Delete version").click();
  await expect
    .element(page.getByRole("alertdialog", { name: "Delete version?" }))
    .toHaveTextContent(/1 note/);
});

it("keeps an unsaved note and the preview split when the window crosses layouts", async () => {
  localStorage.setItem(
    "verso.layout.v1",
    JSON.stringify({ sidebar: true, preview: true, split: 40 }),
  );
  const split = () => {
    const [editor, preview] = ["editor", "preview"].map(
      (id) => document.getElementById(id)?.getBoundingClientRect().width ?? 0,
    );
    return Math.round((100 * editor) / (editor + preview));
  };
  try {
    await page.viewport(1440, 900);
    const { resume } = await seed();
    await openVersions(resume.id);
    await expect.poll(split).toBe(40);
    await list()
      .getByRole("button", { name: /^Add note/ })
      .click();
    const body = page
      .getByRole("dialog", { name: "Add note" })
      .getByRole("textbox", { name: "Note", exact: true });
    await body.fill("Unsaved");
    const field = body.element();
    for (const width of [390, 800, 1440]) {
      await page.viewport(width, 900);
      await expect
        .poll(() =>
          document
            .querySelector("[data-workspace-scroll]")
            ?.closest('[role="tabpanel"]')
            ?.getAttribute("role"),
        )
        .toBe(width < 1024 ? "tabpanel" : undefined);
      await expect.element(body).toHaveValue("Unsaved");
      expect(body.element()).toBe(field);
      await expect.element(body).toHaveFocus();
    }
    await expect.poll(split).toBe(40);
    await save().click();
    await expect
      .element(list().getByRole("button", { name: /^1 note for version/ }))
      .toHaveFocus();

    // Hiding and showing the preview also keeps the split.
    await button("Hide PDF preview").click();
    await expect.poll(split).toBe(100);
    await button("Show PDF preview").click();
    await expect.poll(split).toBe(40);
    expect(JSON.parse(localStorage.getItem("verso.layout.v1")!).split).toBe(40);
  } finally {
    localStorage.removeItem("verso.layout.v1");
  }
});

it("shows a note saved in another tab before replacing it", async () => {
  await page.viewport(1440, 900);
  const { owner, resume, versions } = await seed();
  const noteId = crypto.randomUUID();
  await change(owner, versions[0], add("Original", noteId));
  await openVersions(resume.id);
  await list()
    .getByRole("button", { name: /^1 note/ })
    .click();
  const dialog = page.getByRole("dialog", {
    name: /^(Notes|Add note|Edit note)$/,
  });
  await dialog.getByRole("button", { name: /^Actions for note/ }).click();
  await menuItem("Edit").click();
  const body = dialog.getByRole("textbox", { name: "Note", exact: true });
  await body.fill("Mine");
  await change(owner, versions[0], {
    kind: "note-edit",
    noteId,
    revision: 1,
    note: { body: "Theirs" },
  });
  await save().click();
  await expect
    .element(dialog)
    .toHaveTextContent(/saved note changed elsewhere[^]*Theirs/);
  await expect.element(body).toHaveValue("Mine");
  await save().click();
  await expect
    .element(dialog.getByRole("list", { name: "Notes" }))
    .toHaveTextContent(/Mine/);
  expect((await owner.versionDetails(versions[0]))?.notes).toMatchObject([
    { body: "Mine", revision: 3 },
  ]);
});

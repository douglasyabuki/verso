import { afterEach, expect, it, vi } from "vitest";
import { type Locator, page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { CareerWorkspace } from "@/components/career/career-workspace";
import { Toaster } from "@/components/ui/toast";
import { createCareerDocument, createEntry } from "@/lib/career/model";
import { recoveryFiles } from "@/lib/career/recovery-export";
import { createResume } from "@/lib/career/resumes";
import { backupParts } from "@/lib/career/version-backup";
import type { CareerController } from "@/stores/career/controller";
import { CareerStorage } from "@/stores/career/persistence";
import { showcaseWorkspace } from "@/tests/fixtures/showcase";
import { archivedVersion } from "@/tests/fixtures/versions";
import {
  controllerOwner,
  prepareVersion,
  setupCareerTests,
  storage,
  summaryDraft,
} from "@/tests/support/browser/career";
import type { CareerDraft } from "@/types-and-constants/career";

setupCareerTests();
afterEach(() => vi.restoreAllMocks());

function workspaceWithResume(name: string) {
  const document = createCareerDocument();
  document.resumes.push({ ...createResume(document, "en-US"), name });
  return document;
}

async function openData(controller: CareerController) {
  window.history.replaceState(
    { versoIndex: 0, versoBackground: "overview" },
    "",
    "?scope=settings/data",
  );
  await render(
    <Toaster>
      <CareerWorkspace controller={controller} />
    </Toaster>,
  );
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  await expect
    .element(settings.getByRole("region", { name: "Workspace", exact: true }))
    .toBeVisible();
  return settings;
}

/** Record each file the page downloads, without leaving the test page. */
function captureDownloads() {
  const blobs = new Map<string, Blob>();
  const files: { name: string; blob: Blob }[] = [];
  vi.spyOn(URL, "createObjectURL").mockImplementation((value) => {
    const url = `blob:test-download-${blobs.size}`;
    if (value instanceof Blob) blobs.set(url, value);
    return url;
  });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    files.push({
      name: this.download,
      blob: blobs.get(this.getAttribute("href") ?? "")!,
    });
  });
  return files;
}

/** Choose a Download backup option with the keyboard and expect focus back on the trigger. */
async function downloadByKeyboard(
  settings: Locator,
  option: "Workspace only" | "Workspace + private versions",
) {
  const trigger = settings.getByRole("button", {
    name: "Download backup",
    exact: true,
  });
  (trigger.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  const first = page.getByRole("menuitem", { name: "Workspace only" });
  await expect.element(first).toHaveFocus();
  if (option !== "Workspace only") {
    await userEvent.keyboard("{ArrowDown}");
    await expect
      .element(page.getByRole("menuitem", { name: option }))
      .toHaveFocus();
  }
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
  await expect.element(trigger).toHaveFocus();
}

/** Choose a workspace backup in Settings › Data without expecting a review. */
async function uploadWorkspace(incoming: object) {
  const contents = JSON.stringify({
    format: "verso.workspace",
    template: "yabuki-reference@2.0.0",
    schemaVersion: 2,
    workspaceId: "external-test-workspace",
    exportedAt: "2026-11-23T10:00:00.000Z",
    document: incoming,
  });
  const input = document.querySelector<HTMLInputElement>(
    "#workspace-import-file",
  )!;
  await page
    .elementLocator(input)
    .upload(
      new File([contents], "workspace.json", { type: "application/json" }),
    );
}

async function importWorkspace(incoming: object) {
  await uploadWorkspace(incoming);
  const review = page.getByRole("dialog", {
    name: "Review workspace replacement",
  });
  await expect.element(review).toBeVisible();
  return review;
}

it("keeps both imports available on fresh Data and offers a retry if the previous-workspace read fails", async () => {
  const previous = vi.spyOn(CareerStorage.prototype, "previous");
  previous.mockRejectedValueOnce(new Error("Storage temporarily unavailable"));
  const controller = await controllerOwner();
  const settings = await openData(controller);
  await expect
    .element(settings.getByRole("alert"))
    .toHaveTextContent(/temporarily unavailable/);
  await settings
    .getByRole("button", { name: "Retry previous workspace check" })
    .click();
  await expect.poll(() => previous.mock.calls.length).toBe(2);
  await expect.element(settings.getByRole("alert")).not.toBeInTheDocument();
  await expect
    .element(
      settings.getByRole("button", { name: "Undo replacement", exact: true }),
    )
    .not.toBeInTheDocument();
  await expect
    .element(settings.getByRole("button", { name: "Export unsaved drafts" }))
    .not.toBeInTheDocument();
  await expect.element(settings.getByLabelText("Import backup")).toBeVisible();
  await settings.getByRole("button", { name: "Draft recovery" }).click();
  await expect
    .element(settings.getByLabelText("Import unsaved drafts"))
    .toBeVisible();
});

it("keeps a failed backup on its card until it is retried or dismissed", async () => {
  const controller = await controllerOwner();
  const settings = await openData(controller);
  await uploadWorkspace({ nonsense: true });
  const region = settings.getByRole("region", {
    name: "Workspace",
    exact: true,
  });
  await expect.element(region.getByRole("alert")).toBeVisible();
  const retry = region.getByRole("button", { name: "Retry workspace.json" });
  await retry.click();
  await expect.element(region.getByRole("alert")).toBeVisible();
  await region.getByRole("button", { name: "Dismiss workspace.json" }).click();
  await expect.element(region.getByRole("alert")).not.toBeInTheDocument();
  await expect.element(settings.getByLabelText("Import backup")).toHaveFocus();
});

it("cancels a backup that is still being validated", async () => {
  const terminate = vi.spyOn(Worker.prototype, "terminate");
  // The worker never receives the file, so validation stays pending.
  vi.spyOn(Worker.prototype, "postMessage").mockImplementation(() => {});
  const controller = await controllerOwner();
  const settings = await openData(controller);
  await uploadWorkspace(workspaceWithResume("Canceled resume"));
  await settings.getByRole("button", { name: "Cancel workspace.json" }).click();
  await expect
    .element(settings.getByText("workspace.json"))
    .not.toBeInTheDocument();
  expect(terminate).toHaveBeenCalled();
  await expect
    .element(page.getByRole("dialog", { name: "Review workspace replacement" }))
    .not.toBeInTheDocument();
});

it("imports several draft files in turn, past a manifest and a file that fails", async () => {
  const controller = await controllerOwner();
  const { head } = controller.getSnapshot();
  const names = ["First recovered", "Second recovered"];
  const [first, manifest, second] = [
    ...names.map((wording) => [
      ...recoveryFiles([summaryDraft(head!, wording)], head!.workspaceId),
    ]),
  ].flatMap((files, index) => (index ? [files[0]] : files));
  const settings = await openData(controller);
  await settings.getByRole("button", { name: "Draft recovery" }).click();
  const file = (name: string, content: string) =>
    new File([content], name, { type: "application/json" });
  await settings
    .getByLabelText("Import unsaved drafts")
    .upload([
      file("first.json", first.content),
      file("broken.json", "{"),
      file("manifest.json", manifest.content),
      file("second.json", second.content),
    ]);
  const card = (name: string) =>
    settings
      .getByRole("list", { name: "Draft files" })
      .getByRole("listitem")
      .filter({ hasText: name });
  await expect
    .element(card("second.json"))
    .toHaveTextContent("Added to draft recovery");
  await expect
    .element(card("first.json"))
    .toHaveTextContent("Added to draft recovery");
  await expect
    .element(card("manifest.json"))
    .toHaveTextContent("Inventory only");
  await expect
    .element(card("broken.json").getByRole("button", { name: /^Retry/ }))
    .toBeVisible();
  const recovered = JSON.stringify(controller.getSnapshot().recovery);
  for (const name of names) expect(recovered).toContain(name);
  await card("first.json")
    .getByRole("button", { name: /^Dismiss/ })
    .click();
  await expect.element(card("first.json")).not.toBeInTheDocument();
  expect(JSON.stringify(controller.getSnapshot().recovery)).toContain(names[0]);
});

it("reviews what each collection holds and adopts a backup's versions while the outgoing ones stay with the previous copy", async () => {
  const writer = await storage();
  const first = await writer.load(showcaseWorkspace().document);
  await writer.captureVersion(await prepareVersion(first));
  const current = await writer.replace(first, showcaseWorkspace().document);
  await writer.captureVersion(await prepareVersion(current));
  const outgoing = await writer.listVersions();
  const controller = await controllerOwner();
  const settings = await openData(controller);
  const { document: incoming, resume } = showcaseWorkspace();
  const packaged = [
    await archivedVersion(incoming, resume.id),
    await archivedVersion(incoming, resume.id),
  ];
  const { parts } = await backupParts("source", incoming, packaged);
  await page
    .elementLocator(
      document.querySelector<HTMLInputElement>("#workspace-import-file")!,
    )
    .upload(new File(parts, "backup.json", { type: "application/json" }));
  const review = page.getByRole("dialog", {
    name: "Review workspace replacement",
  });
  await expect
    .element(review)
    .toHaveTextContent(/1 resume · 1 private version/);
  await expect
    .element(review)
    .toHaveTextContent(/2 private versions will be imported\./);
  await expect
    .element(review)
    .toHaveTextContent(/permanently removes its 1 private version\./);
  await review
    .getByRole("button", { name: "Replace workspace", exact: true })
    .click();
  await expect
    .element(page.getByRole("dialog", { name: "Workspace replaced" }))
    .toBeVisible();
  await expect.element(settings).not.toBeInTheDocument();
  expect(
    (await writer.listVersions()).map(({ versionId }) => versionId).sort(),
  ).toEqual(packaged.map(({ metadata }) => metadata.versionId).sort());
  expect(await writer.collections()).toMatchObject({
    previous: outgoing.map(({ versionId }) => versionId),
  });
});

it("replaces without an export step, closes Settings, and undoes from the toast", async () => {
  const writer = await storage();
  const older = workspaceWithResume("Older retained resume");
  const current = workspaceWithResume("Current resume");
  const outgoing = await writer.replace(
    await writer.load(createCareerDocument()),
    older,
  );
  await writer.replace(outgoing, current);
  const controller = await controllerOwner();
  const settings = await openData(controller);
  const incoming = workspaceWithResume("Incoming resume");
  const review = await importWorkspace(incoming);
  await expect.element(review).toHaveTextContent(/Current resume/);
  await expect.element(review).toHaveTextContent(/Incoming resume/);
  await expect.element(review).toHaveTextContent(/5 sections · 1 resume/);
  await expect.element(review).not.toHaveTextContent(/older retained/i);
  await expect
    .element(review.getByRole("button", { name: /download/i }))
    .not.toBeInTheDocument();
  await review
    .getByRole("button", { name: "Replace workspace", exact: true })
    .click();
  await expect.element(review).not.toBeInTheDocument();
  await expect.element(settings).not.toBeInTheDocument();
  expect((await writer.load()).document).toEqual(incoming);
  expect((await writer.previous())?.document).toEqual(current);

  const replaced = page.getByRole("dialog", { name: "Workspace replaced" });
  await expect.element(replaced).toBeVisible();
  await replaced.getByRole("button", { name: "Undo", exact: true }).click();
  await expect
    .element(page.getByRole("dialog", { name: "Previous workspace restored" }))
    .toBeVisible();
  await expect.element(replaced).not.toBeInTheDocument();
  expect((await writer.load()).document).toEqual(current);
  expect((await writer.previous())?.document).toEqual(incoming);
});

it("rejects a backup with saved resume starters without writing, then imports one with an empty starter list", async () => {
  const writer = await storage();
  const current = await writer.replace(
    await writer.load(createCareerDocument()),
    workspaceWithResume("Current resume"),
  );
  const controller = await controllerOwner();
  const settings = await openData(controller);
  const incoming = workspaceWithResume("Incoming resume");
  const entry = createEntry("experience");
  entry.name = "Platform role";
  incoming.sections[0].entries.push(entry);
  incoming.sections.reverse();
  const [resume] = incoming.resumes;
  resume.selection = [
    {
      sectionId: incoming.sections.at(-1)!.id,
      entryIds: [entry.id],
      fieldIds: entry.fields.map((field) => field.id),
      achievementIds: [],
      linkIds: [],
    },
  ];
  resume.layout = { ...resume.layout, paper: "letter", marginLeft: 18 };

  await uploadWorkspace({
    ...incoming,
    starters: [
      {
        id: "starter",
        name: "Structure",
        template: "yabuki-reference@2.0.0",
        layout: incoming.defaults,
        summaryIncluded: false,
        sections: [],
      },
    ],
  });
  await expect
    .element(
      settings.getByText(/Resume starters are no longer supported/, {
        exact: false,
      }),
    )
    .toHaveTextContent(/1 saved resume starter.*nothing was written/);
  await expect
    .element(page.getByRole("dialog", { name: "Review workspace replacement" }))
    .not.toBeInTheDocument();
  expect(await writer.load()).toEqual(current);

  const review = await importWorkspace({ ...incoming, starters: [] });
  await review
    .getByRole("button", { name: "Replace workspace", exact: true })
    .click();
  await expect.element(review).not.toBeInTheDocument();
  const imported = (await writer.load()).document;
  expect(imported).toEqual(incoming);
  expect(imported).not.toHaveProperty("starters");
  expect(imported.sections.map(({ kind }) => kind)).toEqual(
    incoming.sections.map(({ kind }) => kind),
  );
  expect(imported.resumes[0].selection).toEqual(resume.selection);
  expect(imported.resumes[0].layout).toEqual(resume.layout);
  expect((await writer.previous())?.document).toEqual(current.document);
});

it("refuses a toast Undo once the retained copy is gone, without writing", async () => {
  const controller = await controllerOwner();
  const writer = await storage();
  const first = await writer.load();
  await openData(controller);
  const review = await importWorkspace(workspaceWithResume("Imported"));
  await review
    .getByRole("button", { name: "Replace workspace", exact: true })
    .click();
  const replaced = page.getByRole("dialog", { name: "Workspace replaced" });
  await expect.element(replaced).toBeVisible();
  const imported = await writer.load();
  // The copy disappears (for example, cleared by another tab) before Undo.
  vi.spyOn(controller, "previous").mockResolvedValue(undefined);
  await replaced.getByRole("button", { name: "Undo", exact: true }).click();
  await expect
    .element(
      page.getByRole("dialog", { name: "Could not undo the replacement" }),
    )
    .toHaveTextContent(/no longer available/);
  expect(await writer.load()).toEqual(imported);
  expect(await writer.previous()).toEqual(first);
});

it("rejects a stale review", async () => {
  const writer = await storage();
  const current = await writer.replace(
    await writer.load(createCareerDocument()),
    workspaceWithResume("Current"),
  );
  const controller = await controllerOwner();
  await openData(controller);
  const review = await importWorkspace(workspaceWithResume("Prepared"));
  const confirm = review.getByRole("button", {
    name: "Replace workspace",
    exact: true,
  });
  await expect.element(confirm).toBeEnabled();

  const concurrent = await writer.replace(
    current,
    workspaceWithResume("Saved elsewhere"),
  );
  await confirm.click();
  await expect
    .element(review.getByRole("alert"))
    .toHaveTextContent(/changed since this review/);
  await expect.element(confirm).toBeDisabled();
  expect(await writer.load()).toEqual(concurrent);
  expect(await writer.previous()).toEqual(current);
  await review.getByRole("button", { name: "Cancel", exact: true }).click();

  await importWorkspace(workspaceWithResume("Confirmed replacement"));
  await confirm.click();
  await expect.element(review).not.toBeInTheDocument();
  expect((await writer.load()).document.resumes[0].name).toBe(
    "Confirmed replacement",
  );
  expect(await writer.previous()).toEqual(concurrent);
});

it("acknowledges the replacement even if reading recovery afterward fails", async () => {
  const controller = await controllerOwner();
  const writer = await storage();
  const first = await writer.load();
  const settings = await openData(controller);
  const incoming = workspaceWithResume("Acknowledged replacement");
  const review = await importWorkspace(incoming);
  vi.spyOn(CareerStorage.prototype, "drafts").mockRejectedValueOnce(
    new Error("Recovery read failed"),
  );
  await review
    .getByRole("button", { name: "Replace workspace", exact: true })
    .click();
  await expect.element(review).not.toBeInTheDocument();
  await expect.element(settings).not.toBeInTheDocument();
  await expect
    .element(page.getByRole("dialog", { name: "Workspace replaced" }))
    .toBeVisible();
  await expect
    .element(page.getByText(/Unsaved drafts could not be refreshed/))
    .toBeVisible();
  expect((await writer.load()).document).toEqual(incoming);
  expect(await writer.previous()).toEqual(first);
});

it("keeps a pending edit when canceling the undo guard", async () => {
  const writer = await storage();
  const previous = await writer.load(createCareerDocument());
  const current = await writer.replace(
    previous,
    workspaceWithResume("Current"),
  );
  const controller = await controllerOwner();
  controller.open("summary");
  controller.change({
    ...current.document.summary,
    wording: { "en-US": "Pending wording" },
  });
  const settings = await openData(controller);
  await settings.getByRole("button", { name: "Undo replacement" }).click();
  const guard = page.getByRole("dialog", { name: "Unsaved form" });
  await expect.element(guard).toBeVisible();
  await guard.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect.element(guard).not.toBeInTheDocument();
  await expect
    .element(page.getByRole("dialog", { name: "Review workspace restore" }))
    .not.toBeInTheDocument();
  expect(controller.getSnapshot().draft?.values).toMatchObject({
    wording: { "en-US": "Pending wording" },
  });
  expect(await writer.load()).toEqual(current);
  expect(await writer.previous()).toEqual(previous);
});

it("blocks a stale restore and offers a fresh review of the available copy", async () => {
  const writer = await storage();
  const previous = await writer.load(
    workspaceWithResume("Original saved resume"),
  );
  const current = await writer.replace(
    previous,
    workspaceWithResume("First replacement"),
  );
  const controller = await controllerOwner();
  const settings = await openData(controller);
  const undo = settings.getByRole("button", { name: "Undo replacement" });
  await undo.click();
  const review = page.getByRole("dialog", { name: "Review workspace restore" });
  const confirm = review.getByRole("button", {
    name: "Restore workspace",
    exact: true,
  });
  await expect
    .element(review.getByText("Original saved resume", { exact: true }))
    .toBeVisible();

  const latest = await writer.replace(
    current,
    workspaceWithResume("New replacement"),
  );
  await confirm.click();
  await expect
    .element(review.getByRole("alert"))
    .toHaveTextContent(/reviewed is no longer available/);
  await expect.element(confirm).toBeDisabled();
  expect(await writer.load()).toEqual(latest);
  expect(await writer.previous()).toEqual(current);

  await review.getByRole("button", { name: "Cancel", exact: true }).click();
  await undo.click();
  await expect
    .element(review.getByText("First replacement", { exact: true }))
    .toBeVisible();
  await confirm.click();
  await expect.element(review).not.toBeInTheDocument();
  await expect.element(settings).not.toBeInTheDocument();
  await expect
    .element(page.getByRole("dialog", { name: "Previous workspace restored" }))
    .toBeVisible();
  expect((await writer.load()).document).toEqual(current.document);
});

it("reports a removed copy during restore and refreshes the available actions", async () => {
  await page.viewport(1440, 900);
  const writer = await storage();
  const previous = await writer.load(workspaceWithResume("Before deletion"));
  const current = await writer.replace(
    previous,
    workspaceWithResume("Current"),
  );
  const controller = await controllerOwner();
  const settings = await openData(controller);
  const undo = settings.getByRole("button", { name: "Undo replacement" });
  await undo.click();
  const review = page.getByRole("dialog", { name: "Review workspace restore" });
  await expect
    .element(review.getByText("Before deletion", { exact: true }))
    .toBeVisible();

  await expect(writer.resetWorkspace(current)).resolves.toMatchObject({
    status: "deleted",
  });
  const fresh = await writer.load();
  const confirm = review.getByRole("button", {
    name: "Restore workspace",
    exact: true,
  });
  await confirm.click();
  await expect
    .element(review.getByRole("alert"))
    .toHaveTextContent(/reviewed is no longer available/);
  await expect.element(confirm).toBeDisabled();
  await review.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect.element(settings).not.toBeInTheDocument();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect.element(settings.getByLabelText("Import backup")).toBeVisible();
  await expect.element(undo).not.toBeInTheDocument();
  expect(await writer.load()).toEqual(fresh);
  expect(await writer.previous()).toBeUndefined();
});

it("exports stored drafts and the latest active form and order exactly once", async () => {
  const writer = await storage();
  const initial = createCareerDocument();
  const section = initial.sections[0];
  const first = createEntry("experience");
  const second = createEntry("experience");
  section.entries.push(first, second);
  const head = await writer.replace(
    await writer.load(createCareerDocument()),
    initial,
  );
  const stored = summaryDraft(head, "Stored recovery");
  const edited = summaryDraft(head, "Previous active version");
  await writer.writeDraft(stored);
  await writer.writeDraft(edited);
  const controller = await controllerOwner();
  controller.restore(edited);
  controller.change({
    ...head.document.summary,
    wording: { "en-US": "Latest active version" },
  });
  controller.open(`entries/${section.id}`, "order");
  controller.change([second.id, first.id], "order");
  const settings = await openData(controller);

  const blobs: Blob[] = [];
  vi.spyOn(URL, "createObjectURL").mockImplementation((value) => {
    if (value instanceof Blob) blobs.push(value);
    return "blob:test-recovery";
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  await settings.getByRole("button", { name: "Draft recovery" }).click();
  await settings.getByRole("button", { name: "Export unsaved drafts" }).click();
  const exported = await Promise.all(
    blobs.map(async (blob) => JSON.parse(await blob.text())),
  );
  const drafts: CareerDraft[] = exported
    .filter((file) => file.format === "verso.recovery")
    .flatMap((file) => file.drafts);
  expect(drafts).toHaveLength(3);
  expect(drafts).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        draftId: stored.draftId,
        values: stored.values,
      }),
      expect.objectContaining({
        draftId: edited.draftId,
        values: {
          ...head.document.summary,
          wording: { "en-US": "Latest active version" },
        },
      }),
      expect.objectContaining({
        scope: `entries/${section.id}`,
        values: [second.id, first.id],
      }),
    ]),
  );
  expect(await writer.load()).toEqual(head);
});

it("starts each backup download from the menu by keyboard and returns focus to the trigger", async () => {
  const writer = await storage();
  const head = await writer.load(showcaseWorkspace().document);
  await writer.captureVersion(await prepareVersion(head));
  const controller = await controllerOwner();
  const settings = await openData(controller);
  const files = captureDownloads();

  await downloadByKeyboard(settings, "Workspace only");
  await expect.poll(() => files.length).toBe(1);
  expect(files[0].name).toBe("verso-workspace.json");
  expect(JSON.parse(await files[0].blob.text())).toMatchObject({
    format: "verso.workspace",
    workspaceId: head.workspaceId,
    document: head.document,
  });

  await downloadByKeyboard(settings, "Workspace + private versions");
  await expect.poll(() => files.length).toBe(2);
  expect(files[1].name).toBe("verso-backup-with-versions.json");
  const backup = JSON.parse(await files[1].blob.text());
  expect(backup).toMatchObject({
    format: "verso.backup",
    workspaceId: head.workspaceId,
    document: head.document,
  });
  expect(backup.versions).toHaveLength(1);
});

it("explains once, with the menu closed, why tab-only Saves cannot include private versions", async () => {
  const { document } = showcaseWorkspace();
  await (await storage()).load(document);
  const controller = await controllerOwner();
  controller.open("summary");
  controller.change({ ...document.summary, wording: { "en-US": "Tab only" } });
  expect(await controller.save(true)).toBe(true);
  const settings = await openData(controller);
  const reason =
    /Private versions can.t be included while Saves stay in this tab\. Return to durable saving to include them\./;
  await expect.element(settings.getByText(reason)).toBeVisible();
  expect(page.getByText(reason).elements()).toHaveLength(1);

  const files = captureDownloads();
  await settings
    .getByRole("button", { name: "Download backup", exact: true })
    .click();
  const withVersions = page.getByRole("menuitem", {
    name: "Workspace + private versions",
  });
  await expect.element(withVersions).toHaveAttribute("aria-disabled", "true");
  await expect.element(withVersions).toHaveAccessibleDescription(reason);
  expect(page.getByText(reason).elements()).toHaveLength(1);
  await page.getByRole("menuitem", { name: "Workspace only" }).click();
  await expect.poll(() => files.length).toBe(1);
  expect(files[0].name).toBe("verso-workspace.json");
  const exported = JSON.parse(await files[0].blob.text());
  expect(exported.document.summary.wording).toEqual({ "en-US": "Tab only" });
  await expect(controller.exportBackup()).rejects.toThrow(reason);
});

it("states the same zero count for a workspace-only file and a backup without versions", async () => {
  const controller = await controllerOwner();
  await openData(controller);
  const incoming = workspaceWithResume("Incoming resume");
  const workspaceOnly = await importWorkspace(incoming);
  await expect
    .element(workspaceOnly)
    .toHaveTextContent(/No private versions will be imported\./);
  await workspaceOnly
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  await expect.element(workspaceOnly).not.toBeInTheDocument();

  const { parts } = await backupParts("source", incoming, []);
  await page
    .elementLocator(
      document.querySelector<HTMLInputElement>("#workspace-import-file")!,
    )
    .upload(new File(parts, "empty-backup.json", { type: "application/json" }));
  const review = page.getByRole("dialog", {
    name: "Review workspace replacement",
  });
  await expect.element(review).toHaveTextContent(/empty-backup\.json/);
  await expect
    .element(review)
    .toHaveTextContent(/No private versions will be imported\./);
});

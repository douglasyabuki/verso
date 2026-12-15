import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, render } from "vitest-browser-react";

import { CareerWorkspace } from "@/components/career/career-workspace";
import { PreviewMode } from "@/components/career/live-output";
import { createCareerDocument } from "@/lib/career/model";
import { createResume } from "@/lib/career/resumes";
import { CareerController } from "@/stores/career/controller";
import { CareerStorage, openCareerStorage } from "@/stores/career/persistence";
import { deleteLocalDatabase } from "@/tests/support/browser/career";

const controllers: CareerController[] = [];
const connections: CareerStorage[] = [];
const initialUrl = window.location.href;
const initialState = window.history.state;

/** Create an isolated tracked owner; cleanup releases connections before deleting its database. */
async function owner() {
  const controller = new CareerController();
  controllers.push(controller);
  await controller.initialize();
  return controller;
}

/** Store a workspace with one resume, then open its owner. */
async function ownerWithResume() {
  const document = createCareerDocument();
  const resume = createResume(document, "en-US");
  resume.name = "Application";
  document.resumes = [resume];
  const storage = await openCareerStorage();
  await storage.load(document);
  storage.close();
  return { controller: await owner(), resume };
}

afterEach(async () => {
  await cleanup();
  for (const controller of controllers) {
    await controller.flushRecovery();
    controller.dispose();
  }
  controllers.length = 0;
  connections.forEach((connection) => connection.close());
  connections.length = 0;
  vi.restoreAllMocks();
  await deleteLocalDatabase();
  window.history.replaceState(initialState, "", initialUrl);
});

describe("Settings drafts and device preference persistence", () => {
  it("defers receipt pruning after a preference read fails until a write succeeds", async () => {
    vi.spyOn(
      CareerStorage.prototype,
      "readDevicePreferences",
    ).mockRejectedValueOnce(new Error("Read failed"));
    const prune = vi.spyOn(CareerStorage.prototype, "pruneCompleted");
    const controller = await owner();
    expect(controller.getSnapshot().preferenceStatus).toContain(
      "could not be loaded",
    );
    expect(prune).not.toHaveBeenCalled();
    await controller.changePreferences({ livePreview: false });
    controller.open("defaults");
    controller.change({
      ...controller.getSnapshot().head!.document.defaults,
      fontSize: 12,
    });
    expect(await controller.save()).toBe(true);
    expect(prune).toHaveBeenCalledWith();
  });

  it("opens recovery tools without resolving either editor draft and closes back to editing", async () => {
    const controller = await owner();
    controller.open("summary");
    const summary = controller.getSnapshot().head!.document.summary;
    controller.change({ ...summary, wording: { "en-US": "Uncommitted" } });
    const section = controller.getSnapshot().head!.document.sections[0];
    controller.open(`entries/${section.id}`, "order");
    const formId = controller.getSnapshot().draft!.draftId;
    const orderId = controller.getSnapshot().orderDraft!.draftId;
    window.history.replaceState(
      { versoIndex: 0, versoBackground: "summary" },
      "",
      "?scope=settings/data",
    );
    await render(<CareerWorkspace controller={controller} />);
    await expect
      .element(page.getByRole("dialog", { name: "Settings", exact: true }))
      .toBeVisible();
    await page.getByRole("button", { name: "Draft recovery" }).click();
    await expect
      .element(
        page.getByRole("button", {
          name: "Export unsaved drafts",
          exact: true,
        }),
      )
      .toBeVisible();
    expect(controller.getSnapshot().draft?.draftId).toBe(formId);
    expect(controller.getSnapshot().orderDraft?.draftId).toBe(orderId);
    await page.getByRole("button", { name: "Close settings" }).click();
    await expect
      .element(page.getByRole("dialog", { name: "Settings", exact: true }))
      .not.toBeInTheDocument();
    expect(controller.getSnapshot().draft?.draftId).toBe(formId);
    expect(controller.getSnapshot().orderDraft?.draftId).toBe(orderId);
    expect(controller.getSnapshot().head!.revision).toBe(0);
  });

  it("guards entering workspace Settings forms but permits device and data panels", async () => {
    const controller = await owner();
    controller.open("summary");
    controller.change({
      ...controller.getSnapshot().head!.document.summary,
      wording: { "en-US": "Keep this" },
    });
    window.history.replaceState(
      { versoIndex: 0, versoBackground: "summary" },
      "",
      "?scope=settings/appearance",
    );
    await render(<CareerWorkspace controller={controller} />);
    await page.getByRole("button", { name: "Data", exact: true }).click();
    expect(controller.getSnapshot().draft?.scope).toBe("summary");
    await page
      .getByRole("button", { name: "Resume defaults", exact: true })
      .click();
    const guard = page.getByRole("dialog", {
      name: "Unsaved form",
      exact: true,
    });
    await expect.element(guard).toBeVisible();
    await guard.getByRole("button", { name: "Cancel", exact: true }).click();
    expect(window.location.pathname).toContain("settings/data");
    expect(controller.getSnapshot().draft?.scope).toBe("summary");
  });

  it("turns Live preview off from PDF preview options immediately and offers retry after a write failure", async () => {
    await page.viewport(1440, 900);
    const { controller, resume } = await ownerWithResume();
    const write = vi
      .spyOn(CareerStorage.prototype, "writeDevicePreferences")
      .mockRejectedValueOnce(new Error("quota"));
    window.history.replaceState({}, "", `?scope=resume-overview/${resume.id}`);
    await render(<CareerWorkspace controller={controller} />);
    const output = page.getByRole("region", { name: "Resume PDF output" });
    await expect
      .element(output.getByText("Live", { exact: true }))
      .toBeVisible();
    await output.getByRole("button", { name: "PDF preview options" }).click();
    const option = page.getByRole("menuitemcheckbox", {
      name: "Live preview",
    });
    await expect.element(option).toBeChecked();
    await expect
      .element(page.getByRole("menuitem", { name: "Download saved PDF" }))
      .toBeVisible();
    await option.click();
    await expect.element(option).not.toBeChecked();
    await userEvent.keyboard("{Escape}");
    await expect
      .element(output.getByText("Manual", { exact: true }))
      .toBeVisible();
    expect(controller.getSnapshot().undoCount).toBe(0);
    expect(controller.getSnapshot().head!.revision).toBe(0);
    await expect
      .element(output.getByText(/Preferences apply in this tab only/))
      .toBeVisible();
    await output
      .getByRole("button", { name: "Retry saving preferences" })
      .click();
    await expect
      .element(output.getByText("Browser preferences saved."))
      .toBeVisible();
    expect(write).toHaveBeenCalledTimes(2);
    const reloaded = await owner();
    expect(reloaded.getSnapshot().preferences.livePreview).toBe(false);
  });

  it("labels editor previews Live by default and Manual when Live preview is off", async () => {
    await page.viewport(1440, 900);
    const { controller, resume } = await ownerWithResume();
    window.history.replaceState({}, "", `?scope=resume-layout/${resume.id}`);
    await render(<CareerWorkspace controller={controller} />);
    const output = page.getByRole("region", { name: "Resume PDF output" });
    await expect
      .element(output.getByText("Live", { exact: true }))
      .toBeVisible();
    await output.getByRole("button", { name: "About Preview updates" }).click();
    await expect
      .element(page.getByText("Updates as you edit and after each Save."))
      .toBeVisible();
    await userEvent.keyboard("{Escape}");
    await controller.changePreferences({ livePreview: false });
    await expect
      .element(output.getByText("Manual", { exact: true }))
      .toBeVisible();
  });

  it("labels saved output Live while a resume releases automatically, except for editor drafts", async () => {
    const control = {
      enabled: false,
      forced: true,
      editor: false,
      change: () => {},
      status: "",
      retry: () => {},
    };
    const screen = await render(<PreviewMode control={control} />);
    await expect
      .element(screen.getByText("Live", { exact: true }))
      .toBeVisible();
    await screen.getByRole("button", { name: "About Preview updates" }).click();
    await expect
      .element(
        page.getByText(
          "Updates after each Save while this resume releases automatically.",
        ),
      )
      .toBeVisible();
    await screen.rerender(
      <PreviewMode control={{ ...control, editor: true }} />,
    );
    await expect
      .element(screen.getByText("Manual", { exact: true }))
      .toBeVisible();
  });

  it("redirects the retired preview panel to Account and opens Data from the sidebar Settings entry", async () => {
    await page.viewport(1440, 900);
    const controller = await owner();
    window.history.replaceState({}, "", "?scope=settings/editing-preview");
    await render(<CareerWorkspace controller={controller} />);
    const dialog = page.getByRole("dialog", { name: "Settings", exact: true });
    await expect
      .element(dialog.getByRole("heading", { name: "Account", exact: true }))
      .toBeVisible();
    await expect
      .element(
        dialog.getByRole("button", { name: "Editing & preview", exact: true }),
      )
      .not.toBeInTheDocument();
    await page.getByRole("button", { name: "Close settings" }).click();
    await page
      .getByRole("navigation", { name: "Workspace navigation" })
      .getByRole("button", { name: "Settings", exact: true })
      .click();
    await expect
      .element(dialog.getByRole("heading", { name: "Data", exact: true }))
      .toBeVisible();
    expect(window.location.pathname).toContain("settings/data");
  });

  it("serializes rapid preference writes and persists the latest choice", async () => {
    const controller = await owner();
    const original = CareerStorage.prototype.writeDevicePreferences;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const write = vi
      .spyOn(CareerStorage.prototype, "writeDevicePreferences")
      .mockImplementationOnce(async function (this: CareerStorage, value) {
        await gate;
        await original.call(this, value);
      });
    const first = controller.changePreferences({ livePreview: true });
    await expect.poll(() => write.mock.calls.length).toBe(1);
    const second = controller.changePreferences({ livePreview: false });
    expect(controller.getSnapshot().preferences.livePreview).toBe(false);
    await Promise.resolve();
    expect(write).toHaveBeenCalledTimes(1);
    release();
    await Promise.all([first, second]);
    const reloaded = await owner();
    expect(reloaded.getSnapshot().preferences.livePreview).toBe(false);
  });

  it("loads legacy preferences without rewriting them and keeps Live preview across replacement and rollback", async () => {
    const storage = await openCareerStorage();
    connections.push(storage);
    const legacy = {
      version: 1,
      values: {
        automaticRefresh: false,
        completedOperationDays: 0,
        completedOperationCount: 17,
        initializationTimeoutMs: 60_000,
        compilationTimeoutMs: 45_000,
      },
    };
    await storage.writeDevicePreferences(legacy);
    const controller = await owner();
    expect(controller.getSnapshot().preferences).toEqual({
      livePreview: false,
    });
    const incoming = createCareerDocument("pt-BR");
    expect(
      await controller.replace(controller.getSnapshot().head!, incoming),
    ).toEqual({ ok: true });
    expect(await controller.replace(controller.getSnapshot().head!)).toEqual({
      ok: true,
    });
    const prune = vi.spyOn(CareerStorage.prototype, "pruneCompleted");
    const reloaded = await owner();
    expect(prune).toHaveBeenCalledWith();
    expect(reloaded.getSnapshot().preferences.livePreview).toBe(false);
    expect(await storage.readDevicePreferences()).toEqual(legacy);
  });
});

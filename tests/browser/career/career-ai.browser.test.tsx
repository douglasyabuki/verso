import { describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { CareerWorkspace } from "@/components/career/career-workspace";
import { Toaster } from "@/components/ui/toast";
import { createCareerDocument, createEntry } from "@/lib/career/model";
import { CareerController } from "@/stores/career/controller";
import {
  type CareerProposalWork,
  ProposalProgress,
} from "@/stores/career/proposal-progress";
import {
  controllerOwner,
  deleteLocalDatabase,
  setupCareerTests,
  storage,
  trackController,
} from "@/tests/support/browser/career";

setupCareerTests();

const NAME = "Manage Career details with AI";
const common = { reason: "In the resume", source: "document" };
const text = (value: string) => ({ wording: { "en-US": value } });
const role = {
  ...common,
  id: "role",
  op: "addEntry",
  key: "northwind",
  section: { key: "work" },
  name: "Northwind",
  ongoing: true,
  fields: {
    title: text("Data Analyst"),
    organization: text("Northwind"),
    start: { fact: "2022-03" },
  },
  achievements: [{ key: "report", ...text("Built the weekly report.") }],
};
const work = {
  ...common,
  id: "work",
  op: "addSection",
  key: "work",
  kind: "experience",
  name: "Experience",
  heading: { "en-US": "Experience" },
};
const fullName = {
  ...common,
  id: "name",
  op: "set",
  target: { profile: "fullName" },
  property: "wording",
  language: "en-US",
  before: null,
  after: "Ana Example",
};
const email = {
  ...common,
  id: "email",
  op: "set",
  target: { profile: "email" },
  property: "fact",
  before: null,
  after: "ana@example.com",
};

const proposal = (changes: object[], proposalId = "first") =>
  JSON.stringify({
    format: "verso.career-proposal",
    schemaVersion: 1,
    handoffId: "handoff",
    proposalId,
    changes,
    questions: [{ text: "Did you build the report alone?" }],
  });

async function open(controller: CareerController) {
  await page.viewport(1280, 900);
  const screen = await render(
    <Toaster>
      <CareerWorkspace controller={controller} />
    </Toaster>,
  );
  const dialog = screen.getByRole("dialog", { name: NAME });
  return {
    screen,
    dialog,
    async start() {
      await screen.getByRole("button", { name: /^AI/ }).first().click();
      await screen
        .getByRole("menuitem", { name: "Manage Career details" })
        .click();
    },
    async add(source: string) {
      await dialog.getByRole("button", { name: /Add suggestions/ }).click();
      await dialog.getByLabelText("Paste the suggestions").fill(source);
      await dialog.getByRole("button", { name: "Review suggestions" }).click();
    },
  };
}

const saved = (controller: CareerController) =>
  controller.getSnapshot().head!.document;

describe("Career details with an AI", () => {
  it("fills an empty workspace with one Save and reverses it with one Undo", async () => {
    const controller = await controllerOwner();
    const { screen, dialog, start, add } = await open(controller);
    await start();
    // Nothing is saved yet, so there is nothing to choose.
    await expect
      .element(dialog.getByRole("heading", { name: "Give it to your AI" }))
      .toBeVisible();
    await add(proposal([work, role, fullName, email]));

    await expect
      .element(dialog.getByRole("status").first())
      .toHaveTextContent("3 additions, 1 question.");
    await dialog.getByRole("checkbox", { name: /Select all ready/ }).click();
    expect(controller.getSnapshot().head!.revision).toBe(0);
    await dialog.getByRole("button", { name: "Prepare update (3)" }).click();

    const form = screen.getByRole("region", { name: "Editing form" });
    await expect
      .element(form.getByRole("heading", { name: "Career update" }))
      .toBeVisible();
    expect(saved(controller).sections[0].entries).toEqual([]);
    await form
      .getByRole("button", { name: "Edit Experience · Northwind" })
      .click();
    const internal = form.getByRole("textbox", {
      name: "Internal name",
      exact: true,
    });
    await internal.fill("Northwind Ltd");
    await form.getByRole("button", { name: "Save", exact: true }).click();

    await expect.poll(() => controller.getSnapshot().head!.revision).toBe(1);
    expect(saved(controller).sections[0].entries[0]).toMatchObject({
      name: "Northwind Ltd",
      ongoing: true,
    });
    expect(saved(controller).profile.fields[0].wording).toEqual({
      "en-US": "Ana Example",
    });
    await expect
      .element(screen.getByText("Career details updated"))
      .toBeVisible();

    await controller.history("undo");
    expect(saved(controller).sections[0].entries[0].archived).toBe(true);
    expect(saved(controller).profile.fields[0].wording["en-US"] ?? "").toBe("");
    await screen.unmount();
  });

  it("keeps suggestions, choices, and edits across a reload", async () => {
    const controller = await controllerOwner();
    const first = await open(controller);
    await first.start();
    await first.add(proposal([work, role, fullName]));
    const card = first.dialog.getByRole("region", { name: /^Full name/ });
    await card.getByRole("button", { name: "Edit text" }).click();
    await card.getByRole("textbox").fill("Ana Maria Example");
    await card.getByRole("button", { name: "Done" }).click();
    await card.getByRole("checkbox").click();
    await first.dialog.getByRole("button", { name: /^Skip Northwind/ }).click();
    await expect
      .element(first.dialog.getByRole("status").first())
      .toHaveTextContent("1 addition, 1 question. 1 selected.");
    await vi.waitFor(async () => {
      const [stored] = await controller.proposalWork();
      expect(stored).toMatchObject({ selected: ["name"], skipped: ["role"] });
    });
    await first.screen.unmount();

    const again = new CareerController();
    trackController(again);
    const second = await open(again);
    await second.start();
    await expect
      .element(second.dialog.getByText("Ana Maria Example"))
      .toBeVisible();
    await expect
      .element(
        second.dialog.getByRole("button", { name: "Prepare update (1)" }),
      )
      .toBeEnabled();
    await second.screen.unmount();
  });

  it("returns removed and canceled suggestions to the review", async () => {
    const controller = await controllerOwner();
    const { screen, dialog, start, add } = await open(controller);
    await start();
    await add(proposal([work, role, fullName]));
    await dialog.getByRole("checkbox", { name: /Select all ready/ }).click();
    await dialog.getByRole("button", { name: "Prepare update (2)" }).click();
    const form = screen.getByRole("region", { name: "Editing form" });
    await form
      .getByRole("button", { name: "Remove Profile from update" })
      .click();
    await expect
      .element(form.getByRole("region", { name: "Profile" }))
      .not.toBeInTheDocument();
    await form.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect
      .element(dialog.getByRole("button", { name: "Prepare update (2)" }))
      .toBeEnabled();
    expect(controller.getSnapshot().head!.revision).toBe(0);
    expect(controller.getSnapshot().recovery).toEqual([]);
    await screen.unmount();
  });

  it("recovers an unsaved update and marks its suggestions saved", async () => {
    const controller = await controllerOwner();
    const first = await open(controller);
    await first.start();
    await first.add(proposal([work, role, fullName]));
    await first.dialog
      .getByRole("checkbox", { name: /Select all ready/ })
      .click();
    await first.dialog
      .getByRole("button", { name: "Prepare update (2)" })
      .click();
    await expect
      .element(first.screen.getByRole("region", { name: "Editing form" }))
      .toBeVisible();
    await controller.flushRecovery();
    await first.screen.unmount();

    const again = new CareerController();
    trackController(again);
    const second = await open(again);
    await second.screen
      .getByRole("button", { name: "Continue editing" })
      .click();
    const form = second.screen.getByRole("region", { name: "Editing form" });
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await expect.poll(() => again.getSnapshot().head!.revision).toBe(1);
    await vi.waitFor(async () => {
      const [stored] = await again.proposalWork();
      expect(stored.saved.toSorted()).toEqual(["name", "role"]);
      expect(stored.staged).toBeUndefined();
    });
    // Unmounting disposes the controller, which then never reports the end of a Save.
    await expect.poll(() => again.getSnapshot().saving).toBe(false);
    await second.screen.unmount();
  });

  it("asks about an open form before preparing, and keeps the review when canceled", async () => {
    const controller = await controllerOwner();
    window.history.replaceState({}, "", "?scope=summary");
    const { screen, dialog, add } = await open(controller);
    await screen.getByRole("textbox", { name: "Heading" }).fill("Overview");
    await screen.getByRole("button", { name: "AI", exact: true }).click();
    await screen
      .getByRole("menuitem", { name: "Manage Career details" })
      .click();
    await add(proposal([fullName]));
    await dialog.getByRole("checkbox", { name: /Select all ready/ }).click();
    await dialog.getByRole("button", { name: "Prepare update (1)" }).click();
    const guard = screen.getByRole("dialog", { name: "Unsaved form" });
    await guard.getByRole("button", { name: "Cancel" }).click();
    await dialog.getByRole("button", { name: "Prepare update (1)" }).click();
    await guard.getByRole("button", { name: "Save", exact: true }).click();
    await expect
      .element(screen.getByRole("heading", { name: "Career update" }))
      .toBeVisible();
    expect(saved(controller).summary.heading).toEqual({ "en-US": "Overview" });
    await screen.unmount();
  });

  it("shares only what the user chose", async () => {
    const controller = await controllerOwner();
    const section = saved(controller).sections[0];
    const entry = { ...createEntry("experience"), name: "Northwind" };
    await controller.command(`new-entry/${section.id}/${entry.id}`, entry);
    const profile = structuredClone(saved(controller).profile);
    profile.fields[1].fact = "ana@example.com";
    await controller.command("profile", profile);
    const { screen, dialog, start } = await open(controller);
    await start();
    await dialog.getByRole("button", { name: /See exactly/ }).click();
    const shared = dialog.getByRole("region", {
      name: "Shared Career details",
    });
    await expect.element(shared).toHaveTextContent("Northwind");
    await expect.element(shared).not.toHaveTextContent("ana@example.com");
    await dialog.getByRole("checkbox", { name: "Contact details" }).click();
    await expect.element(shared).toHaveTextContent("ana@example.com");
    await dialog.getByRole("checkbox", { name: /^Experience/ }).click();
    await expect.element(shared).not.toHaveTextContent("Northwind");
    await dialog.getByRole("radio", { name: "Nothing I saved" }).click();
    await expect.element(shared).not.toBeInTheDocument();
    await screen.unmount();
  });

  it("rejects a wrong file and works with the keyboard", async () => {
    const controller = await controllerOwner();
    const { screen, dialog, start, add } = await open(controller);
    await start();
    await add('{"format":"verso.review-proposal"}');
    await expect
      .element(dialog.getByText(/These are suggestions for a resume/))
      .toBeVisible();
    await add(proposal([fullName]));
    const box = dialog.getByRole("checkbox", { name: /^Full name/ });
    (box.element() as HTMLElement).focus();
    await userEvent.keyboard(" ");
    await expect.element(box).toBeChecked();
    await userEvent.keyboard("{Escape}");
    await expect.element(dialog).not.toBeInTheDocument();
    await screen.unmount();
  });
});

describe("Stored proposal progress", () => {
  const base: CareerProposalWork = {
    id: "handoff/first",
    workspaceId: "",
    generation: 0,
    source: proposal([fullName]),
    addedAt: "2026-01-01T00:00:00.000Z",
    selected: [],
    skipped: [],
    edits: {},
    accepted: {},
    saved: [],
  };

  it("adds its store to an existing version 3 database without touching content", async () => {
    const current = await storage();
    const head = await current.load(createCareerDocument());
    const names = await new Promise<string[]>((resolve, reject) => {
      const opened = indexedDB.open("verso-local");
      opened.onerror = () => reject(opened.error);
      opened.onsuccess = () => {
        resolve([...opened.result.objectStoreNames]);
        opened.result.close();
      };
    });
    current.close();
    await deleteLocalDatabase();
    await new Promise<void>((resolve, reject) => {
      const old = indexedDB.open("verso-local", 3);
      old.onupgradeneeded = () => {
        for (const name of names)
          if (name !== "careerProposals") old.result.createObjectStore(name);
        old.transaction!.objectStore("heads").put(head, "guest");
      };
      old.onerror = () => reject(old.error);
      old.onsuccess = () => {
        old.result.close();
        resolve();
      };
    });
    const controller = await controllerOwner();
    expect(controller.getSnapshot().head).toMatchObject({
      workspaceId: head.workspaceId,
      document: head.document,
    });
    await controller.saveProposalWork({
      ...base,
      workspaceId: head.workspaceId,
    });
    expect(await controller.proposalWork()).toHaveLength(1);
  });

  it("carries choices over only for unchanged suggestions of a corrected proposal", async () => {
    const controller = await controllerOwner();
    const progress = new ProposalProgress(controller);
    const stop = progress.start();
    const id = await progress.add(proposal([fullName, email]));
    progress.update(id, () => ({ selected: ["name", "email"] }));
    await progress.add(
      proposal([fullName, { ...email, after: "ana.example@example.com" }]),
    );
    const { items } = progress.getSnapshot();
    expect(items).toHaveLength(1);
    expect(items[0].work.selected).toEqual(["name"]);
    await progress.settled();
    stop();
  });

  it("keeps suggestions in memory and says so when storage fails", async () => {
    const controller = await controllerOwner();
    vi.spyOn(controller, "saveProposalWork").mockRejectedValue(
      new Error("full"),
    );
    const { screen, dialog, start, add } = await open(controller);
    await start();
    await add(proposal([fullName]));
    await expect
      .element(dialog.getByText("Your progress is only in this tab"))
      .toBeVisible();
    await screen.unmount();
  });
});

describe("Entry points", () => {
  it("opens from the overview menu, and for one section shares only that section", async () => {
    const controller = await controllerOwner();
    const section = controller
      .getSnapshot()
      .head!.document.sections.find(({ kind }) => kind === "experience")!;
    const entry = { ...createEntry("experience"), name: "Northwind" };
    await controller.command(`new-entry/${section.id}/${entry.id}`, entry);
    const { screen, dialog } = await open(controller);
    // The view itself has no button for it.
    await expect
      .element(screen.getByRole("button", { name: NAME }))
      .not.toBeInTheDocument();
    await screen.getByRole("button", { name: "Overview actions" }).click();
    await screen.getByRole("menuitem", { name: "Manage with AI" }).click();
    await expect
      .element(dialog.getByRole("checkbox", { name: "Summary" }))
      .toBeChecked();
    await dialog.getByRole("button", { name: "Close" }).click();

    await screen
      .getByRole("main")
      .getByRole("button", { name: "Actions for Experience" })
      .click();
    await screen.getByRole("menuitem", { name: "Manage with AI" }).click();
    await expect
      .element(dialog.getByRole("checkbox", { name: /^Experience/ }))
      .toBeChecked();
    for (const name of ["Summary", "Contact details"])
      await expect
        .element(dialog.getByRole("checkbox", { name }))
        .not.toBeChecked();
    await expect
      .element(dialog.getByRole("checkbox", { name: /^Projects/ }))
      .not.toBeChecked();
  });
});

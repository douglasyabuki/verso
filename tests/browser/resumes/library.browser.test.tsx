import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, render } from "vitest-browser-react";

import { CareerWorkspace } from "@/components/career/career-workspace";
import { LayoutFields } from "@/components/career/layout-editor";
import { layoutAppearance } from "@/lib/career/layout";
import { createCareerDocument, readScope } from "@/lib/career/model";
import { createResume } from "@/lib/career/resumes";
import { captureStarter, prepareStarterResume } from "@/lib/career/starters";
import { CareerController } from "@/stores/career/controller";
import { CareerStorage, openCareerStorage } from "@/stores/career/persistence";
import { deleteLocalDatabase } from "@/tests/support/browser/career";
import type { CareerDocument } from "@/types-and-constants/career";

const controllers: CareerController[] = [];
const connections: CareerStorage[] = [];
const initialUrl = window.location.href;
const initialState = window.history.state;

function fixture() {
  const document = createCareerDocument();
  const resume = createResume(document, "en-US");
  resume.name = "Application";
  document.resumes = [resume];
  return { document, resume };
}
async function owner(document?: CareerDocument) {
  if (document) {
    const storage = await openCareerStorage();
    await storage.load(document);
    storage.close();
  }
  const controller = new CareerController();
  controllers.push(controller);
  await controller.initialize();
  return controller;
}
afterEach(async () => {
  for (const controller of controllers)
    await expect.poll(() => controller.getSnapshot().saving).toBe(false);
  await cleanup();
  for (const controller of controllers.splice(0)) {
    await controller.flushRecovery();
    await controller.dispose();
  }
  connections.splice(0).forEach((storage) => storage.close());
  vi.restoreAllMocks();
  await deleteLocalDatabase();
  window.history.replaceState(initialState, "", initialUrl);
});

it("keeps invalid layout values visible and reveals their group", async () => {
  const { document } = fixture();
  function Form() {
    const [values, setValues] = useState<unknown>(document.defaults);
    return <LayoutFields values={values} onChange={setValues} />;
  }
  await render(<Form />);
  const margin = page.getByRole("textbox", {
    name: "Left margin (mm)",
    exact: true,
  });
  await margin.fill("bad");
  await expect.element(margin).toHaveValue("bad");
  await expect.element(margin).toHaveAttribute("aria-invalid", "true");
  await margin.fill("18");
  await expect.element(margin).toHaveAttribute("aria-invalid", "false");
  await page
    .getByRole("button", { name: "Header & contacts", exact: true })
    .click();
  await page
    .getByRole("combobox", { name: "Contacts per row", exact: true })
    .click();
  await page.getByRole("option", { name: "Custom rows", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Custom row sizes", exact: true })
    .fill("3, 2");
  await expect
    .element(
      page.getByRole("textbox", { name: "Custom row sizes", exact: true }),
    )
    .toHaveValue("3, 2");
});

/** Supply saved reusable configurations without coupling UI expectations to their implementation. */
function libraryFixture() {
  const { document, resume } = fixture();
  document.presets = [
    {
      id: "compact",
      name: "Compact",
      template: resume.template,
      layout: { ...layoutAppearance(resume.layout), marginLeft: 18 },
    },
  ];
  const starter = captureStarter(document, resume);
  starter.name = "Project focused";
  starter.layout.paper = "letter";
  document.starters = [starter];
  return { document, resume, starter };
}

/** Open a durable destination with a desktop sidebar and an isolated real controller. */
async function libraryWorkspace(document: CareerDocument, scope: string) {
  await page.viewport(1440, 900);
  const controller = await owner(document);
  window.history.replaceState({}, "", `?scope=${scope}`);
  await render(<CareerWorkspace controller={controller} />);
  return controller;
}

it("offers the recommended colors in role order and keeps current and reset colors available", async () => {
  const { document, resume } = fixture();
  resume.layout.headingColor = "dark-navy";
  resume.layout.linkColor = "#31546D";
  resume.layout.defaults = { ...document.defaults, linkColor: "dark-teal" };
  await libraryWorkspace(document, `resume-layout/${resume.id}`);
  await page.getByRole("button", { name: "Colors", exact: true }).click();
  const palettes = [
    [
      "Section color",
      "Black",
      "Dark gray",
      "Dark navy",
      "Dark teal",
      "Dark burgundy",
    ],
    ["Body text color", "Black", "Dark gray"],
    ["Secondary text color", "Dark gray", "Black"],
    ["Link color", "Link blue", "Dark navy", "#31546D", "Dark teal"],
    ["Icon color", "Dark gray", "Black"],
    ["Divider color", "Medium gray", "Dark gray"],
  ];
  for (const [name, ...colors] of palettes) {
    const trigger = page.getByRole("button", { name: new RegExp(`^${name}:`) });
    await trigger.click();
    const panel = page.getByRole("dialog", { name, exact: true });
    await expect.element(panel).toBeVisible();
    expect(
      panel
        .getByRole("button")
        .elements()
        .map(({ textContent }) => textContent),
    ).toEqual([
      name === "Link color" ? "Automatic · Follow section color" : "Automatic",
      ...colors,
      "Custom color",
    ]);
    if (name === "Link color") {
      await expect
        .element(panel.getByText(/Use Link blue for inline links/))
        .toBeVisible();
      const automatic = panel.getByRole("button", {
        name: "Automatic · Follow section color",
        exact: true,
      });
      const swatch = automatic.element().querySelector("span[aria-hidden]")!;
      expect(getComputedStyle(swatch).backgroundColor).toBe("rgb(30, 58, 95)");
    }
    await expect
      .element(panel.getByRole("button", { name: "Custom color" }))
      .toHaveAttribute("aria-expanded", "false");
    await userEvent.keyboard("{Escape}");
    await expect.element(trigger).toHaveFocus();
    await expect.element(panel).not.toBeInTheDocument();
  }
});

it("applies custom hex from the submenu and updates inherited contrast on a narrow editor", async () => {
  const { document, resume } = fixture();
  resume.layout.headingColor = "#767676";
  resume.layout.linkColor = "#225ea8";
  resume.layout.defaults = {
    ...document.defaults,
    headingColor: "#767676",
    linkColor: "#225ea8",
  };
  const controller = await libraryWorkspace(
    document,
    `resume-layout/${resume.id}`,
  );
  await page.viewport(390, 844);
  await page.getByRole("button", { name: "Colors", exact: true }).click();
  const save = page
    .getByRole("region", { name: "Editing form" })
    .getByRole("button", { name: "Save", exact: true });
  const link = page.getByRole("button", { name: /^Link color:/ });
  await link.click();
  const menu = page.getByRole("dialog", { name: "Link color", exact: true });
  const custom = menu.getByRole("button", { name: "Custom color" });
  for (let i = 0; i < 3; i++) await userEvent.tab();
  await expect.element(custom).toHaveFocus();
  await userEvent.keyboard("{ArrowRight}");
  const submenu = page.getByRole("dialog", { name: "Custom color" });
  const hex = submenu.getByRole("textbox", { name: "Hex color" });
  await expect.element(hex).toHaveFocus();
  await expect.element(hex).toHaveValue("#225EA8");
  await expect
    .element(submenu.getByLabelText("Color picker"))
    .toHaveValue("#225ea8");
  await hex.fill("#123");
  await expect.element(hex).toHaveAttribute("aria-invalid", "true");
  await expect
    .element(submenu.getByRole("button", { name: "Apply color" }))
    .toBeDisabled();
  await userEvent.keyboard("{Enter}");
  await expect.element(hex).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(custom).toHaveFocus();
  await custom.click();
  await expect.element(hex).toHaveValue("#225EA8");
  await hex.fill("#225ea8");
  await userEvent.keyboard("{Enter}");
  await expect.element(link).toHaveFocus();
  await expect.element(save).toBeDisabled();
  expect(controller.getSnapshot().draft?.values).toMatchObject({
    linkColor: "#225EA8",
  });

  await link.click();
  await menu
    .getByRole("button", { name: "Automatic · Follow section color" })
    .click();
  // Opening another menu while this one returns focus to its trigger closes it.
  await expect.element(menu).not.toBeInTheDocument();
  await expect.element(link).toHaveFocus();
  const section = page.getByRole("button", { name: /^Section color:/ });
  await section.click();
  const sectionMenu = page.getByRole("dialog", {
    name: "Section color",
    exact: true,
  });
  await expect.element(sectionMenu).toBeVisible();
  await sectionMenu.getByRole("button", { name: "Custom color" }).click();
  await expect.element(hex).toHaveValue("#767676");
  await expect
    .element(page.getByText(/Contrast is below 4\.5:1/))
    .not.toBeInTheDocument();
  await hex.fill("#777777");
  await submenu.getByRole("button", { name: "Apply color" }).click();
  await expect.element(section).toHaveFocus();
  await expect
    .element(page.getByText(/Contrast is below 4\.5:1/))
    .toHaveLength(2);
  await expect.element(save).toBeEnabled();
});

it("offers saved starters while opening the regular creation dialog in blank mode", async () => {
  const { document } = libraryFixture();
  const controller = await libraryWorkspace(document, "resumes");
  await page
    .getByRole("main")
    .getByRole("button", { name: "Create resume", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Create resume",
    exact: true,
  });
  const selectStarter = dialog.getByRole("combobox", {
    name: "Starter",
    exact: true,
  });
  await expect
    .element(dialog.getByText("Blank resume", { exact: true }))
    .toBeVisible();
  await expect.element(selectStarter).not.toBeInTheDocument();
  await dialog.getByText("From starter", { exact: true }).click();
  await expect
    .element(dialog.getByRole("button", { name: "Create resume", exact: true }))
    .toBeDisabled();
  await selectStarter.click();
  await page.getByRole("option", { name: "Project focused" }).click();
  await expect
    .element(
      dialog.getByText("Review the Career sections to reuse or create.", {
        exact: false,
      }),
    )
    .toBeVisible();
  await dialog
    .getByRole("textbox", { name: "Resume name" })
    .fill("From saved starter");
  await dialog
    .getByRole("button", { name: "Create resume", exact: true })
    .click();
  await expect
    .poll(() => controller.getSnapshot().head?.document.resumes.at(-1))
    .toMatchObject({
      name: "From saved starter",
      layout: { paper: "letter", defaults: { paper: "letter" } },
    });
});

it.each([
  ["presets", "Create preset", "Preset name"],
  ["starters", "Create starter", "Starter name"],
] as const)(
  "starts new %s with built-in appearance",
  async (collection, createLabel, nameLabel) => {
    const { document } = fixture();
    document.defaults.marginLeft = 18;
    const controller = await libraryWorkspace(document, collection);
    await page.getByRole("button", { name: createLabel, exact: true }).click();
    const editor = page.getByRole("region", { name: "Editing form" });
    await expect
      .element(editor.getByRole("textbox", { name: "Left margin (mm)" }))
      .toHaveValue("25");
    await editor
      .getByRole("textbox", { name: nameLabel })
      .fill("New library item");
    await editor.getByRole("button", { name: "Save", exact: true }).click();
    await expect
      .poll(
        () =>
          controller.getSnapshot().head?.document[collection][0]?.layout
            .marginLeft,
      )
      .toBe(25);
  },
);

it.each([
  [
    "presets",
    "Layout presets",
    "Apply preset…",
    "Preset name",
    "Delete preset?",
  ],
  [
    "starters",
    "Resume starters",
    "Create resume…",
    "Starter name",
    "Delete starter?",
  ],
] as const)(
  "keeps a primary action and a keyboard-accessible menu in %s",
  async (collection, collectionLabel, primaryLabel, nameLabel, deleteLabel) => {
    const { document } = libraryFixture();
    const item = document[collection][0];
    const name = item.name.repeat(20).replaceAll(" ", "");
    item.name = name;
    const controller = await libraryWorkspace(document, collection);
    await page.viewport(360, 800);

    const primary = page.getByRole("button", {
      name: primaryLabel,
      exact: true,
    });
    const trigger = page.getByRole("button", { name: `Actions for ${name}` });
    await expect.element(primary).toBeVisible();
    await expect.element(trigger).toBeVisible();
    const card = primary.element().closest('[data-slot="card"]')!;
    expect([...card.querySelectorAll("button")]).toEqual([
      primary.element(),
      trigger.element(),
    ]);
    const cardBounds = card.getBoundingClientRect();
    const primaryBounds = primary.element().getBoundingClientRect();
    const triggerBounds = trigger.element().getBoundingClientRect();
    expect(primaryBounds.left).toBeGreaterThanOrEqual(cardBounds.left);
    expect(triggerBounds.right).toBeLessThanOrEqual(cardBounds.right);
    expect(triggerBounds.top).toBeLessThan(primaryBounds.bottom);
    expect(cardBounds.right).toBeLessThanOrEqual(360);

    (primary.element() as HTMLElement).focus();
    await userEvent.keyboard("{Tab}");
    await expect.element(trigger).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    const menu = page.getByRole("menu");
    await expect.element(menu).toBeVisible();
    await expect.element(menu.getByRole("separator")).toBeVisible();
    expect(
      [...menu.element().querySelectorAll('[role="menuitem"]')].map(
        (entry) => entry.textContent,
      ),
    ).toEqual(["Edit", "Duplicate", "Delete"]);
    await userEvent.keyboard("{Escape}");
    await expect.element(trigger).toHaveFocus();

    const editor = page.getByRole("region", { name: "Editing form" });
    const nameField = editor.getByRole("textbox", { name: nameLabel });
    await trigger.click();
    await menu.getByRole("menuitem", { name: "Edit", exact: true }).click();
    await expect.element(nameField).toHaveValue(name);
    await page.getByRole("button", { name: "Expand sidebar" }).click();
    await page
      .getByRole("dialog", { name: "Verso workspace" })
      .getByRole("button", { name: collectionLabel, exact: true })
      .click();

    await trigger.click();
    await menu
      .getByRole("menuitem", { name: "Duplicate", exact: true })
      .click();
    await expect.element(nameField).toHaveValue(`${name} copy`);
    expect(controller.getSnapshot().head?.document[collection]).toEqual([item]);
    await editor.getByRole("button", { name: "Cancel", exact: true }).click();

    await trigger.click();
    await menu.getByRole("menuitem", { name: "Delete", exact: true }).click();
    const confirmation = page.getByRole("dialog", { name: deleteLabel });
    await expect.element(confirmation).toBeVisible();
    expect(controller.getSnapshot().head?.document[collection]).toEqual([item]);
    await confirmation
      .getByRole("button", { name: "Delete", exact: true })
      .click();
    await expect
      .poll(() => controller.getSnapshot().head?.document[collection])
      .toEqual([]);
    await expect.element(trigger).not.toBeInTheDocument();
  },
);

it("loads a library preset only into a chosen resume draft and preserves committed content until Save", async () => {
  const { document, resume } = libraryFixture();
  const controller = await libraryWorkspace(document, "presets");
  await page
    .getByRole("button", { name: "Apply preset…", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect
    .element(dialog.getByRole("button", { name: "Load into layout" }))
    .toBeDisabled();
  await dialog.getByRole("combobox", { name: "Resume", exact: true }).click();
  await page.getByRole("option", { name: "Application", exact: true }).click();
  await dialog.getByRole("button", { name: "Load into layout" }).click();
  await expect
    .element(
      page.getByRole("textbox", { name: "Left margin (mm)", exact: true }),
    )
    .toHaveValue("18");
  await expect
    .element(
      page.getByRole("button", {
        name: "Layout presets (optional)",
        exact: true,
      }),
    )
    .toHaveAttribute("aria-expanded", "false");
  await expect
    .element(
      page.getByText(
        "Preset loaded into unsaved layout. Save to keep these changes.",
        { exact: true },
      ),
    )
    .toBeVisible();
  expect(controller.getSnapshot().head?.document).toEqual(document);
  expect(controller.getSnapshot().undoCount).toBe(0);
  await expect
    .element(page.getByRole("navigation", { name: "Location" }))
    .toHaveTextContent(/Resumes.*Application.*Layout/);
  await page
    .getByRole("region", { name: "Editing form" })
    .getByRole("button", { name: "Save", exact: true })
    .click();
  await expect
    .poll(
      () =>
        controller.getSnapshot().head?.document.resumes[0].layout.marginLeft,
    )
    .toBe(18);
  expect(controller.getSnapshot().head?.document.resumes[0].selection).toEqual(
    resume.selection,
  );
  expect(controller.getSnapshot().undoCount).toBe(1);
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  await expect.element(undo).toBeEnabled();
  await page
    .getByRole("navigation", { name: "Workspace navigation" })
    .getByRole("button", { name: "Library", exact: true })
    .click();
  await expect
    .element(page.getByRole("heading", { name: "Library", exact: true }))
    .toBeVisible();
  await undo.click();
  await expect
    .poll(() => controller.getSnapshot().head?.document.resumes[0].layout)
    .toEqual(resume.layout);
  expect(controller.getSnapshot().undoCount).toBe(0);
});

it("reviews a saved layout before setting defaults for future blank resumes", async () => {
  const { document, resume } = fixture();
  resume.layout.marginLeft = 22;
  const controller = await libraryWorkspace(
    document,
    `resume-layout/${resume.id}`,
  );
  const layout = page.getByRole("region", { name: "Editing form" });
  const action = layout.getByRole("button", {
    name: "Use this layout for new blank resumes…",
    exact: true,
  });
  const margin = layout.getByRole("textbox", {
    name: "Left margin (mm)",
    exact: true,
  });
  const guard = page.getByRole("dialog", { name: "Unsaved form", exact: true });
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  const defaultMargin = settings.getByRole("textbox", {
    name: "Left margin (mm)",
    exact: true,
  });
  const saveDefaults = settings.getByRole("button", {
    name: "Save",
    exact: true,
  });
  const closeSettings = settings.getByRole("button", {
    name: "Close settings",
  });

  await page.viewport(320, 800);
  await expect.element(action).toBeInViewport({ ratio: 0.99 });
  await page.viewport(1440, 900);

  await margin.fill("18");
  await action.click();
  await guard.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect.element(margin).toHaveValue("18");
  await expect.element(settings).not.toBeInTheDocument();
  await action.click();
  await guard.getByRole("button", { name: "Discard", exact: true }).click();
  await expect
    .element(
      settings.getByRole("heading", { name: "Resume defaults", exact: true }),
    )
    .toBeVisible();
  await expect.element(defaultMargin).toHaveValue("22");
  expect(controller.getSnapshot().head?.document).toEqual(document);
  expect(controller.getSnapshot().undoCount).toBe(0);
  await settings.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect.element(saveDefaults).toBeDisabled();
  await closeSettings.click();
  await expect.element(margin).toHaveValue("22");

  await margin.fill("16");
  await action.click();
  await guard.getByRole("button", { name: "Save", exact: true }).click();
  await expect.element(defaultMargin).toHaveValue("16");
  const savedLayout = { ...resume.layout, marginLeft: 16 };
  expect(controller.getSnapshot().head?.document.resumes[0].layout).toEqual(
    savedLayout,
  );
  expect(controller.getSnapshot().head?.document.defaults).toEqual(
    document.defaults,
  );
  expect(controller.getSnapshot().undoCount).toBe(1);

  await saveDefaults.click();
  await expect
    .poll(() => controller.getSnapshot().head?.document.defaults)
    .toEqual({ ...document.defaults, marginLeft: 16 });
  await expect.element(saveDefaults).toBeDisabled();
  expect(controller.getSnapshot().head?.document.resumes[0].layout).toEqual(
    savedLayout,
  );
  expect(controller.getSnapshot().undoCount).toBe(2);
  await closeSettings.click();
  await action.click();
  await expect.element(saveDefaults).toBeDisabled();
  await closeSettings.click();
  await expect.element(margin).toHaveValue("16");

  await page
    .getByRole("navigation", { name: "Location" })
    .getByRole("button", { name: "Resumes", exact: true })
    .click();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect
    .poll(() => controller.getSnapshot().head?.document.defaults)
    .toEqual(document.defaults);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect
    .poll(() => controller.getSnapshot().head?.document.defaults.marginLeft)
    .toBe(16);
  await page
    .getByRole("main")
    .getByRole("button", { name: "Create resume", exact: true })
    .click();
  const create = page.getByRole("dialog", {
    name: "Create resume",
    exact: true,
  });
  await create
    .getByRole("textbox", { name: "Resume name" })
    .fill("Uses saved defaults");
  await create
    .getByRole("button", { name: "Create resume", exact: true })
    .click();
  await expect
    .poll(() => controller.getSnapshot().head?.document.resumes.at(-1))
    .toMatchObject({
      name: "Uses saved defaults",
      layout: { marginLeft: 16, defaults: { marginLeft: 16 } },
    });
});

it("blocks starter creation when the chosen starter is deleted while reviewing", async () => {
  const { document, starter } = libraryFixture();
  const controller = await libraryWorkspace(document, "starters");
  await page
    .getByRole("button", { name: "Create resume…", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Create resume",
    exact: true,
  });
  const create = dialog.getByRole("button", {
    name: "Create resume",
    exact: true,
  });
  await expect
    .element(dialog.getByRole("combobox", { name: "Starter", exact: true }))
    .toHaveTextContent("Project focused");
  expect(await controller.command(`starter/${starter.id}`, null, starter)).toBe(
    true,
  );
  await expect.element(create).toBeDisabled();
  await expect
    .element(
      page.getByRole("alert").filter({ hasText: "starter is unavailable" }),
    )
    .toBeVisible();
  expect(controller.getSnapshot().head?.document.resumes).toHaveLength(1);
  await expect
    .element(dialog.getByRole("combobox", { name: "Starter", exact: true }))
    .not.toBeInTheDocument();
  await dialog
    .getByRole("button", { name: "Start blank", exact: true })
    .click();
  await expect.element(create).toBeEnabled();
  await expect.element(dialog.getByRole("alert")).not.toBeInTheDocument();
});
it("rechecks reviewed mappings inside real IndexedDB without partially creating sections", async () => {
  const { document, resume } = fixture();
  const first = await owner(document);
  const other = await owner();
  const starter = {
    id: "starter",
    name: "Structure",
    template: resume.template,
    layout: layoutAppearance(resume.layout),
    summaryIncluded: false,
    sections: [
      {
        id: "work-slot",
        label: "Work",
        kind: "experience" as const,
        icon: "briefcase-business" as const,
        hidden: false,
        visibleFields: ["title"],
      },
      {
        id: "extra-slot",
        label: "Extra",
        kind: "custom" as const,
        icon: "file-text" as const,
        hidden: false,
        visibleFields: ["title"],
      },
    ],
  };
  const prepared = prepareStarterResume(
    document,
    starter,
    [document.sections[0].id, "new"],
    "en-US",
  );
  const section = document.sections[0];
  expect(
    await other.command(`section/${section.id}`, {
      ...(readScope(document, `section/${section.id}`) as object),
      name: "Changed in another tab",
    }),
  ).toBe(true);
  first.open(`starter-create/${prepared.resume.id}`);
  first.change(prepared);
  expect(await first.save()).toBe(false);
  const storage = await openCareerStorage();
  connections.push(storage);
  const head = await storage.load();
  expect(head.document.resumes).toHaveLength(1);
  expect(head.document.sections).toHaveLength(document.sections.length);
  expect(first.getSnapshot().draft?.values).toEqual(prepared);
});
it("retries an interrupted composite acknowledgment once and survives restart after undo and redo", async () => {
  const { document, resume } = fixture();
  const controller = await owner(document);
  const starter = {
    id: "starter",
    name: "Structure",
    template: resume.template,
    layout: layoutAppearance(resume.layout),
    summaryIncluded: false,
    sections: [
      {
        id: "extra-slot",
        label: "Extra",
        kind: "custom" as const,
        icon: "file-text" as const,
        hidden: false,
        visibleFields: ["title"],
      },
    ],
  };
  const prepared = prepareStarterResume(document, starter, ["new"], "en-US");
  controller.open(`starter-create/${prepared.resume.id}`);
  controller.change(prepared);
  const original = CareerStorage.prototype.commit;
  const fault = vi
    .spyOn(CareerStorage.prototype, "commit")
    .mockImplementationOnce(async function (this: CareerStorage, id) {
      await original.call(this, id);
      throw new Error("Acknowledgment lost");
    });
  expect(await controller.save()).toBe(false);
  const operation = controller.getSnapshot().draft?.operationId;
  fault.mockRestore();
  expect(await controller.save()).toBe(true);
  expect(controller.getSnapshot().head?.revision).toBe(1);
  expect(controller.getSnapshot().undoCount).toBe(1);
  expect(operation).toBeTruthy();
  await controller.cancel();
  expect(await controller.history("undo")).toBe(true);
  expect(
    controller.getSnapshot().head?.document.sections.at(-1)?.archived,
  ).toBe(true);
  expect(await controller.history("redo")).toBe(true);
  const restarted = await owner();
  expect(restarted.getSnapshot().head?.document.resumes.at(-1)?.id).toBe(
    prepared.resume.id,
  );
  expect(
    restarted.getSnapshot().head?.document.sections.at(-1)?.entries,
  ).toEqual([]);
});
it("rejects a real transaction write failure with neither resume nor section committed", async () => {
  const { document, resume } = fixture();
  const controller = await owner(document);
  const starter = {
    id: "starter",
    name: "Structure",
    template: resume.template,
    layout: layoutAppearance(resume.layout),
    summaryIncluded: false,
    sections: [
      {
        id: "extra-slot",
        label: "Extra",
        kind: "custom" as const,
        icon: "file-text" as const,
        hidden: false,
        visibleFields: [],
      },
    ],
  };
  const prepared = prepareStarterResume(document, starter, ["new"], "en-US");
  const original = IDBObjectStore.prototype.put;
  const fault = vi
    .spyOn(IDBObjectStore.prototype, "put")
    .mockImplementation(function (
      this: IDBObjectStore,
      ...args: Parameters<IDBObjectStore["put"]>
    ) {
      if (this.name === "heads") {
        this.transaction.abort();
        throw new DOMException("Injected quota failure", "QuotaExceededError");
      }
      return original.apply(this, args);
    });
  controller.open(`starter-create/${prepared.resume.id}`);
  controller.change(prepared);
  expect(await controller.save()).toBe(false);
  fault.mockRestore();
  const storage = await openCareerStorage();
  connections.push(storage);
  expect((await storage.load()).document).toEqual(document);
  expect(controller.getSnapshot().draft?.values).toEqual(prepared);
});

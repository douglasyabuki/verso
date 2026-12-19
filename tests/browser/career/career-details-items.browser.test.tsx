import { describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { CareerWorkspace } from "@/components/career/career-workspace";
import { createEntry } from "@/lib/career/model";
import type { CareerController } from "@/stores/career/controller";
import {
  controllerOwner,
  setupCareerTests,
  storage,
} from "@/tests/support/browser/career";
import type { CareerEntry, CareerSection } from "@/types-and-constants/career";

setupCareerTests();

/** Commit one entry in the first section of a kind, creating a Languages section when needed. */
async function seedEntry(
  controller: CareerController,
  kind: CareerSection["kind"],
  change: (entry: CareerEntry) => void = () => {},
) {
  let section = controller
    .getSnapshot()
    .head!.document.sections.find((item) => item.kind === kind);
  if (!section) {
    const properties = {
      id: crypto.randomUUID(),
      kind,
      icon: kind,
      name: "Languages",
      heading: {},
      archived: false,
    };
    expect(
      await controller.command(`new-section/${properties.id}`, properties),
    ).toBe(true);
    section = controller
      .getSnapshot()
      .head!.document.sections.find((item) => item.id === properties.id)!;
  }
  const entry = createEntry(kind);
  change(entry);
  expect(
    await controller.command(`new-entry/${section.id}/${entry.id}`, entry),
  ).toBe(true);
  return { section, entry };
}

const form = () => page.getByRole("region", { name: "Editing form" });
const saveButton = () =>
  form().getByRole("button", { name: "Save", exact: true });
const saveForm = () => saveButton().click();

async function saveWithKeyboard() {
  const button = saveButton();
  await expect.element(button).toBeEnabled();
  button.element().focus();
  await expect.element(button).toHaveFocus();
  await userEvent.keyboard("{Enter}");
}

const date = (label: string) => ({
  year: form().getByRole("textbox", { name: `${label} Year` }),
  month: form().getByRole("combobox", { name: `${label} Month` }),
  day: form().getByRole("textbox", { name: `${label} Day` }),
  addDay: form().getByRole("button", {
    name: `Add day for ${label.toLowerCase()}`,
  }),
  removeDay: form().getByRole("button", {
    name: `Remove day for ${label.toLowerCase()}`,
  }),
  clear: form().getByRole("button", { name: `Clear date (${label})` }),
});

async function typeAprilDate(label: string, year: string) {
  const field = date(label);
  await field.year.click();
  await userEvent.keyboard(`${year}{Tab}`);
  await expect.element(field.month).toHaveFocus();
  await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}");
  await expect.element(field.month).toHaveValue("04");
  await userEvent.keyboard("{Tab}");
  await expect.element(field.addDay).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(field.day).toHaveFocus();
  await userEvent.keyboard("9");
  await expect.element(field.day).toHaveValue("9");
}

describe("career dates", () => {
  it("retains the end date through current-role Save, keyboard toggles and draft recovery", async () => {
    const controller = await controllerOwner();
    const { entry, section } = await seedEntry(
      controller,
      "experience",
      (value) => {
        value.name = "Design role";
        value.fields.find(({ key }) => key === "start")!.fact = "2023";
        value.fields.find(({ key }) => key === "end")!.fact = "2024-04-09";
      },
    );
    const owner = await storage();
    const savedEntry = async () =>
      (await owner.load()).document.sections.find(
        ({ id }) => id === section.id,
      )!.entries[0];
    await page.viewport(390, 844);
    window.history.replaceState({}, "", `?scope=entry/${entry.id}`);
    const screen = await render(<CareerWorkspace controller={controller} />);
    const working = form().getByRole("checkbox", {
      name: "Currently working here",
    });
    const end = date("End date");
    date("Start date").clear.element().focus();
    await userEvent.keyboard("{Tab}");
    await expect.element(working).toHaveFocus();
    await userEvent.keyboard("{Tab}");
    await expect.element(end.year).toHaveFocus();
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}{Space}");
    await expect.element(working).toBeChecked();
    await expect.element(working).toHaveFocus();
    await expect.element(end.year).not.toBeInTheDocument();
    await saveForm();
    await expect.poll(async () => (await savedEntry()).ongoing).toBe(true);
    await expect.poll(() => controller.getSnapshot().saving).toBe(false);
    await page.getByRole("button", { name: "Edit Design role" }).click();
    await expect.element(working).toBeChecked();
    await working.click();
    await expect.element(end.day).toHaveValue("09");
    await end.year.fill("20");
    await working.click();
    await expect
      .element(working)
      .toHaveAccessibleDescription(
        "Uncheck Currently working here to fix or clear the end date before saving.",
      );
    await saveForm();
    await expect
      .poll(() => controller.getSnapshot().error)
      .toMatch(/valid .*date/);
    await expect.poll(() => controller.getSnapshot().saving).toBe(false);
    expect(
      (await savedEntry()).fields.find(({ key }) => key === "end")?.fact,
    ).toBe("2024-04-09");
    await controller.flushRecovery();
    await screen.unmount();
    await controller.dispose();

    const reloaded = await controllerOwner();
    await render(<CareerWorkspace controller={reloaded} />);
    await page
      .getByRole("dialog", { name: /Continue editing Design role/ })
      .getByRole("button", { name: "Continue editing", exact: true })
      .click();
    await expect.element(working).toBeChecked();
    await expect.element(end.year).not.toBeInTheDocument();
    await working.click();
    await expect.element(end.year).toHaveValue("20");
    await end.year.fill("2025");
    await saveForm();
    await expect
      .poll(
        async () =>
          (await savedEntry()).fields.find(({ key }) => key === "end")?.fact,
      )
      .toBe("2025-04-09");
    await expect.poll(() => reloaded.getSnapshot().saving).toBe(false);
    expect((await savedEntry()).ongoing).toBeUndefined();
  });

  it("saves each date at the chosen precision using the keyboard in a narrow editor", async () => {
    const controller = await controllerOwner();
    const { entry, section } = await seedEntry(controller, "experience");
    const owner = await storage();
    await page.viewport(390, 844);
    window.history.replaceState({}, "", `?scope=entry/${entry.id}`);
    await render(<CareerWorkspace controller={controller} />);
    const start = date("Start date");
    const end = date("End date");
    const reopen = () =>
      page.getByRole("button", { name: "Edit Untitled entry" }).click();
    const savedDates = async () =>
      (await owner.load()).document.sections
        .find(({ id }) => id === section.id)!
        .entries[0].fields.filter(({ type }) => type === "date")
        .map(({ id, fact }) => [id, fact]);
    const assertSaved = async (start: string, end: string) => {
      await expect.poll(savedDates).toEqual([
        [entry.fields.find(({ key }) => key === "start")!.id, start],
        [entry.fields.find(({ key }) => key === "end")!.id, end],
      ]);
      await expect.poll(() => controller.getSnapshot().saving).toBe(false);
    };

    await start.year.click();
    await userEvent.keyboard("2023{Tab}");
    await expect.element(start.month).toHaveFocus();
    await expect.element(start.addDay).toBeDisabled();
    await saveWithKeyboard();
    await assertSaved("2023", "");

    await reopen();
    await end.year.click();
    await userEvent.keyboard("2024{Tab}");
    await expect.element(end.month).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}");
    await saveWithKeyboard();
    await assertSaved("2023", "2024-04");

    await reopen();
    await end.year.click();
    await userEvent.keyboard("{Tab}{Tab}");
    await expect.element(end.addDay).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.element(end.day).toHaveFocus();
    await userEvent.keyboard("9");
    await expect.element(end.day).toHaveValue("9");
    await saveWithKeyboard();
    await assertSaved("2023", "2024-04-09");

    await reopen();
    await expect.element(end.day).toHaveValue("09");
    await end.day.click();
    await userEvent.keyboard("{Tab}");
    await expect.element(end.removeDay).toHaveFocus();
    await userEvent.keyboard("{Space}");
    await expect.element(end.day).not.toBeInTheDocument();
    await expect.element(end.month).toHaveFocus();
    await saveWithKeyboard();
    await assertSaved("2023", "2024-04");

    await reopen();
    await start.year.click();
    await userEvent.keyboard("{Tab}{Tab}");
    await expect.element(start.clear).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.element(start.year).toHaveFocus();
    await saveWithKeyboard();
    await assertSaved("", "2024-04");
  });

  it.each([
    { fact: "-04-09", year: "", month: "04" },
    { fact: "20-04-09", year: "20", month: "04" },
    { fact: "2024--09", year: "2024", month: "" },
  ])(
    "recovers the invalid date $fact without changing the saved date",
    async ({ fact, year, month }) => {
      const controller = await controllerOwner();
      const original = "2024-04-09";
      const { section, entry } = await seedEntry(
        controller,
        "experience",
        (value) => {
          value.name = "Design role";
          value.fields.find(({ key }) => key === "start")!.fact = original;
        },
      );
      const owner = await storage();
      await page.viewport(390, 844);
      window.history.replaceState({}, "", `?scope=entry/${entry.id}`);
      const screen = await render(<CareerWorkspace controller={controller} />);
      const start = date("Start date");
      const savedFact = async () =>
        (await owner.load()).document.sections
          .find(({ id }) => id === section.id)!
          .entries[0].fields.find(({ key }) => key === "start")!.fact;
      const assertYearError = () =>
        expect
          .element(start.year)
          .toHaveAccessibleDescription(
            "Enter a four-digit year from 0001 to 9999.",
          );
      const assertMonthError = () =>
        expect
          .element(start.month)
          .toHaveAccessibleDescription(
            "Choose a month for this day, or remove the day",
          );
      if (month) await start.year.fill(year);
      else await start.month.selectOptions("");
      await saveForm();
      await expect
        .poll(() => controller.getSnapshot().error)
        .toMatch(/valid .*date/);
      await expect.poll(() => controller.getSnapshot().saving).toBe(false);
      expect(await savedFact()).toBe(original);
      await controller.flushRecovery();
      expect(
        ((await owner.drafts())[0].values as CareerEntry).fields,
      ).toContainEqual(expect.objectContaining({ key: "start", fact }));
      await screen.unmount();
      await controller.dispose();

      const reloaded = await controllerOwner();
      await render(<CareerWorkspace controller={reloaded} />);
      await page
        .getByRole("dialog", { name: /Continue editing Design role/ })
        .getByRole("button", { name: "Continue editing", exact: true })
        .click();
      await expect.element(start.year).toHaveValue(year);
      await expect.element(start.month).toHaveValue(month);
      await expect.element(start.day).toHaveValue("09");
      if (month) await assertYearError();
      else await assertMonthError();
      await saveForm();
      await expect
        .poll(() => reloaded.getSnapshot().error)
        .toMatch(/valid .*date/);
      expect(await savedFact()).toBe(original);

      if (month) {
        if (year === "") {
          await start.month.selectOptions("");
          await assertYearError();
          await expect
            .element(start.month)
            .toHaveAttribute("aria-invalid", "false");
          await start.year.fill("2024");
          await assertMonthError();
          await start.month.selectOptions("05");
        } else {
          await start.year.fill("2025");
        }
      } else {
        await start.removeDay.click();
        await expect.element(start.day).not.toBeInTheDocument();
      }
      await saveForm();
      await expect
        .poll(savedFact)
        .toBe(!month ? "2024" : year === "" ? "2024-05-09" : "2025-04-09");
      await expect.poll(() => reloaded.getSnapshot().saving).toBe(false);
    },
  );
});

describe("section-specific Career details actions", () => {
  it("labels certification links for verification and offers Score or result on older entries", async () => {
    const controller = await controllerOwner();
    // Certifications saved before Score or result existed have no such field.
    const { entry } = await seedEntry(controller, "certifications", (value) => {
      value.fields = value.fields.filter((field) => field.key !== "score");
    });
    await page.viewport(1280, 900);
    window.history.replaceState({}, "", `?scope=entry/${entry.id}`);
    await render(<CareerWorkspace controller={controller} />);
    await expect
      .element(form().getByText("Credential verification"))
      .toBeVisible();
    await form().getByRole("button", { name: "Add verification link" }).click();
    await expect
      .element(form().getByRole("button", { name: "Archive Link 1" }))
      .toBeVisible();
    const score = form().getByRole("textbox", {
      name: "Score or result",
      exact: true,
    });
    await score.click();
    await userEvent.keyboard("110");
    await expect.element(score).toHaveValue("110");
    await expect.element(score).toHaveFocus();
    const fields = (controller.getSnapshot().draft!.values as CareerEntry)
      .fields;
    expect(fields.filter((field) => field.key === "score")).toEqual([
      expect.objectContaining({ type: "credential", fact: "110" }),
    ]);
  });
});

describe("internal names and link icons", () => {
  it("renames an achievement and a link without changing printed wording", async () => {
    const controller = await controllerOwner();
    const { entry } = await seedEntry(controller, "experience", (value) => {
      value.achievements.push({
        id: "shipped",
        archived: false,
        wording: { "en-US": "Shipped the editor" },
      });
      value.links.push({
        id: "portfolio",
        archived: false,
        url: "https://ana.dev",
        label: { "en-US": "Portfolio" },
      });
    });
    await page.viewport(1280, 900);
    window.history.replaceState({}, "", `?scope=entry/${entry.id}`);
    await render(<CareerWorkspace controller={controller} />);
    // Unnamed rows show their wording; links show their display label.
    await expect
      .element(
        form().getByRole("button", { name: "Archive Shipped the editor" }),
      )
      .toBeVisible();
    await expect
      .element(form().getByRole("button", { name: "Archive Portfolio" }))
      .toBeVisible();

    await form()
      .getByRole("textbox", { name: "Achievement 1 internal name" })
      .fill("Launch");
    await form().getByRole("button", { name: "Cancel", exact: true }).click();
    expect(
      controller.getSnapshot().head!.document.sections[0].entries[0]
        .achievements[0].name,
    ).toBeUndefined();

    await page
      .getByRole("button", { name: "Edit Untitled entry", exact: true })
      .click();
    await form()
      .getByRole("textbox", { name: "Achievement 1 internal name" })
      .fill("Launch");
    await form()
      .getByRole("textbox", { name: "Link 1 internal name" })
      .fill("Portfolio link for design roles");
    await expect
      .element(form().getByRole("button", { name: "Archive Launch" }))
      .toBeVisible();
    await expect
      .element(
        form().getByRole("button", {
          name: "Archive Portfolio link for design roles",
        }),
      )
      .toBeVisible();
    await saveForm();
    await expect
      .poll(
        () => controller.getSnapshot().head!.document.sections[0].entries[0],
      )
      .toMatchObject({
        achievements: [
          {
            id: "shipped",
            name: "Launch",
            wording: { "en-US": "Shipped the editor" },
          },
        ],
        links: [
          {
            id: "portfolio",
            name: "Portfolio link for design roles",
            label: { "en-US": "Portfolio" },
          },
        ],
      });
    await expect.poll(() => controller.getSnapshot().saving).toBe(false);
  });

  it("detects a platform automatically and stores only explicit overrides", async () => {
    const controller = await controllerOwner();
    await page.viewport(1280, 900);
    window.history.replaceState({}, "", "?scope=profile");
    await render(<CareerWorkspace controller={controller} />);
    await expect.element(form().getByText("Profile links")).toBeVisible();
    await form().getByRole("button", { name: "Add link", exact: true }).click();
    await form()
      .getByRole("textbox", { name: "Link 1 address" })
      .fill("https://www.linkedin.com/in/ana");
    const icon = form().getByRole("combobox", { name: "Link 1 icon" });
    await expect.element(icon).toHaveTextContent("Automatic (LinkedIn)");
    const draftLink = () =>
      (
        controller.getSnapshot().draft!.values as {
          links: { icon?: string }[];
        }
      ).links[0];
    expect(draftLink()).not.toHaveProperty("icon");
    await icon.click();
    await page.getByRole("option", { name: "GitHub" }).click();
    expect(draftLink().icon).toBe("github");
    await icon.click();
    await page.getByRole("option", { name: /^Automatic/ }).click();
    expect(draftLink()).not.toHaveProperty("icon");
  });
});

describe("spoken languages", () => {
  it("attaches an existing certification and creates another in one Save", async () => {
    const controller = await controllerOwner();
    const { entry: toefl } = await seedEntry(
      controller,
      "certifications",
      (value) => {
        value.name = "TOEFL iBT";
        value.fields.find((field) => field.key === "title")!.wording = {
          "en-US": "TOEFL iBT",
        };
      },
    );
    const { entry: english } = await seedEntry(
      controller,
      "languages",
      (value) => {
        value.fields[0].wording = { "en-US": "English" };
      },
    );
    await page.viewport(390, 844);
    window.history.replaceState({}, "", `?scope=entry/${english.id}`);
    await render(<CareerWorkspace controller={controller} />);
    await expect
      .element(form().getByRole("textbox", { name: "Language", exact: true }))
      .toHaveValue("English");
    await expect
      .element(form().getByText("No test or certificate attached."))
      .toBeVisible();

    await form()
      .getByRole("button", { name: "Add test or certificate" })
      .click();
    await page.getByRole("menuitem", { name: "Attach TOEFL iBT" }).click();
    await saveForm();
    const language = () =>
      controller
        .getSnapshot()
        .head!.document.sections.flatMap((section) => section.entries)
        .find((item) => item.id === english.id)!;
    await expect
      .poll(() => language().evidence?.map((item) => item.entryId))
      .toEqual([toefl.id]);
    await expect.poll(() => controller.getSnapshot().saving).toBe(false);

    await page.getByRole("button", { name: /^Edit English/ }).click();
    await form()
      .getByRole("button", { name: "Add test or certificate" })
      .click();
    await page
      .getByRole("menuitem", { name: "Create test or certificate" })
      .click();
    await expect
      .element(form().getByText(/Saved once under Certifications/))
      .toBeVisible();
    await form()
      .getByRole("textbox", { name: "Title", exact: true })
      .fill("IELTS Academic");
    await form()
      .getByRole("textbox", { name: "Score or result", exact: true })
      .fill("Band 8");
    await typeAprilDate("Issue date", "2024");
    const issued = date("Issue date");
    await userEvent.keyboard("{Tab}");
    await expect.element(issued.removeDay).toHaveFocus();
    await userEvent.keyboard("{Space}");
    await expect.element(issued.day).not.toBeInTheDocument();
    await userEvent.keyboard("{Tab}{Tab}");
    await expect.element(issued.clear).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.element(issued.year).toHaveFocus();
    await expect.element(issued.month).toHaveValue("");
    await typeAprilDate("Issue date", "2024");
    const undoBefore = controller.getSnapshot().undoCount;
    await saveWithKeyboard();
    await expect.poll(() => language().evidence).toHaveLength(2);
    expect(controller.getSnapshot().undoCount).toBe(undoBefore + 1);
    // Returns to the language entry.
    await expect
      .poll(() => controller.getSnapshot().draft?.scope)
      .toBe(`entry/${english.id}`);
    const created = controller
      .getSnapshot()
      .head!.document.sections.flatMap((section) => section.entries)
      .find((item) => item.id === language().evidence![1].entryId)!;
    expect(created.fields.find((field) => field.key === "score")?.fact).toBe(
      "Band 8",
    );
    expect(created.fields.find((field) => field.key === "issued")?.fact).toBe(
      "2024-04-09",
    );
    expect(
      controller
        .getSnapshot()
        .head!.document.sections.filter(({ kind }) => kind === "certifications")
        .flatMap(({ entries }) => entries.map(({ id }) => id)),
    ).toEqual([toefl.id, created.id]);
    await expect.element(form().getByText("IELTS Academic")).toBeVisible();

    await expect.poll(() => controller.getSnapshot().saving).toBe(false);
    await controller.cancel();
    expect(await controller.history("undo")).toBe(true);
    expect(language().evidence![1].archived).toBe(true);
    expect(
      controller
        .getSnapshot()
        .head!.document.sections.flatMap((section) => section.entries)
        .find((item) => item.id === created.id)!.archived,
    ).toBe(true);
  });

  it("does not open the certification form for a language that was never saved", async () => {
    const controller = await controllerOwner();
    const { section } = await seedEntry(controller, "languages");
    await page.viewport(1280, 900);
    window.history.replaceState({}, "", `?scope=list/${section.id}`);
    await render(<CareerWorkspace controller={controller} />);
    await page
      .getByRole("button", { name: "Add language", exact: true })
      .click();
    await form()
      .getByRole("button", { name: "Add test or certificate" })
      .click();
    await page
      .getByRole("menuitem", { name: "Create test or certificate" })
      .click();
    await page
      .getByRole("dialog", { name: "Unsaved form" })
      .getByRole("button", { name: "Discard", exact: true })
      .click();
    await expect
      .element(page.getByText(/Save the language before adding/))
      .toBeVisible();
    expect(controller.getSnapshot().draft?.scope ?? "").not.toMatch(
      /^language-evidence\//,
    );
  });
});

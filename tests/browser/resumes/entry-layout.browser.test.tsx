import { useState } from "react";
import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { LayoutFields } from "@/components/career/layout-editor";
import type { EntryLine } from "@/lib/career/entry-layout";
import {
  createCareerDocument,
  createEntry,
  resumeLayoutSchema,
} from "@/lib/career/model";
import { createResume } from "@/lib/career/resumes";
import type { CareerResume } from "@/types-and-constants/career";

it("arranges entries with suggestions, chip moves, the tray, a separately arranged entry, and group reset", async () => {
  await page.viewport(480, 900);
  const document = createCareerDocument();
  const section = document.sections.find(({ kind }) => kind === "experience")!;
  const entry = createEntry("experience");
  entry.name = "Designer";
  const text = (key: string, value: string) => {
    const field = entry.fields.find((field) => field.key === key)!;
    if (field.type === "text") field.wording["en-US"] = value;
    else field.fact = value;
  };
  text("title", "Designer");
  text("organization", "Northwind");
  text("location", "Recife");
  text("start", "2021-04");
  section.entries.push(entry);
  const resume = createResume(document, "en-US");
  resume.selection = [
    {
      sectionId: section.id,
      entryIds: [entry.id],
      fieldIds: entry.fields.map(({ id }) => id),
      achievementIds: [],
      linkIds: [],
    },
  ];
  const edited: CareerResume["layout"][] = [];
  function Harness() {
    const [values, setValues] = useState<unknown>(resume.layout);
    return (
      <LayoutFields
        resumeLayout
        values={values}
        onChange={(value: unknown) => {
          edited.push(resumeLayoutSchema.parse(value));
          setValues(value);
        }}
        entries={{ document, resume }}
      />
    );
  }
  const screen = await render(<Harness />);
  const rule = () => edited.at(-1)?.entryLayouts?.sections[0]?.rule;
  await screen
    .getByRole("button", { name: "Arrangement & page breaks", exact: true })
    .click();
  const company = screen.getByRole("button", {
    name: "Arrangement: Company first",
  });
  const custom = screen.getByRole("button", { name: "Arrangement: Custom" });
  await expect.element(custom).toBeDisabled();
  await company.click();
  await expect.element(company).toHaveAttribute("aria-pressed", "true");
  expect((rule() as EntryLine[])[0].start[0]).toEqual({
    fieldKey: "organization",
    style: "title",
  });

  // The leading field's preset style can still be changed, and changing it
  // back matches the preset again.
  await screen
    .getByRole("button", { name: /^Company: Northwind, Title/ })
    .click();
  await page.getByRole("button", { name: "Style: Subtitle" }).click();
  expect((rule() as EntryLine[])[0].start[0].style).toBe("subtitle");
  await expect.element(custom).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Style: Title" }).click();
  await expect.element(company).toHaveAttribute("aria-pressed", "true");
  await userEvent.keyboard("{Escape}");

  await screen.getByRole("button", { name: /^Dates:/ }).click();
  await expect
    .element(page.getByText("Line 2 · Right side", { exact: true }))
    .toBeVisible();
  await page.getByRole("button", { name: "To the line above" }).click();
  await expect
    .element(screen.getByRole("button", { name: /^Dates:/ }))
    .toHaveFocus();
  await expect
    .element(screen.getByText("Dates moved to line 1, right side."))
    .toHaveAttribute("role", "status");
  expect(
    (rule() as EntryLine[])[0].end.map(({ fieldKey }) => fieldKey),
  ).toEqual(["location", "dateRange"]);
  await expect.element(company).toHaveAttribute("aria-pressed", "false");
  await expect.element(custom).toHaveAttribute("aria-pressed", "true");

  // A preset replaces the custom arrangement; Custom brings it back.
  const customized = structuredClone(rule());
  await company.click();
  await expect.element(company).toHaveAttribute("aria-pressed", "true");
  expect(rule()).not.toEqual(customized);
  await expect.element(custom).toBeEnabled();
  await custom.click();
  await expect.element(custom).toHaveAttribute("aria-pressed", "true");
  expect(rule()).toEqual(customized);

  const changes = edited.length;
  await userEvent.dragAndDrop(
    screen.getByRole("button", { name: "Drag Location" }),
    screen.getByText("Not on a line", { exact: true }),
  );
  await expect.poll(() => edited.length).toBe(changes + 1);
  expect(JSON.stringify(rule())).not.toContain("location");
  await expect
    .element(
      screen.getByText("These print on their own lines", { exact: false }),
    )
    .toBeVisible();

  const separate = screen.getByRole("checkbox", {
    name: "Arrange this entry separately",
  });
  await separate.click();
  await screen.getByRole("button", { name: "Arrangement: Standard" }).click();
  expect(edited.at(-1)?.entryLayouts?.entries).toEqual([
    { sectionId: section.id, entryId: entry.id, rule: "standard" },
  ]);
  expect(rule()).not.toBe("standard");
  await separate.click();
  expect(edited.at(-1)?.entryLayouts?.entries).toEqual([]);

  await screen
    .getByRole("button", {
      name: "Reset Arrangement & page breaks to layout defaults",
    })
    .click();
  expect(edited.at(-1)?.entryLayouts).toBeUndefined();
  await expect
    .element(screen.getByRole("button", { name: "Arrangement: Standard" }))
    .toHaveAttribute("aria-pressed", "true");
});

/** An experience section with one previewed entry, mounted in Layout › Entries. */
async function mountColors(
  initial?: (resume: CareerResume, sectionId: string) => void,
) {
  await page.viewport(520, 1000);
  const document = createCareerDocument();
  const section = document.sections.find(({ kind }) => kind === "experience")!;
  const entry = createEntry("experience");
  entry.name = "Designer";
  const text = (key: string, value: string) => {
    const field = entry.fields.find((field) => field.key === key)!;
    if (field.type === "text") field.wording["en-US"] = value;
    else field.fact = value;
  };
  text("title", "Designer");
  text("organization", "Northwind");
  text("location", "Recife");
  text("start", "2024-04-09");
  section.entries.push(entry);
  const resume = createResume(document, "en-US");
  resume.selection = [
    {
      sectionId: section.id,
      entryIds: [entry.id],
      fieldIds: entry.fields.map(({ id }) => id),
      achievementIds: [],
      linkIds: [],
    },
  ];
  initial?.(resume, section.id);
  const edited: CareerResume["layout"][] = [];
  function Harness() {
    const [values, setValues] = useState<unknown>(resume.layout);
    return (
      <LayoutFields
        resumeLayout
        values={values}
        onChange={(value: unknown) => {
          edited.push(resumeLayoutSchema.parse(value));
          setValues(value);
        }}
        entries={{ document, resume }}
      />
    );
  }
  const screen = await render(<Harness />);
  await screen
    .getByRole("button", { name: "Arrangement & page breaks", exact: true })
    .click();
  await screen.getByRole("button", { name: "Entries", exact: true }).click();
  return { screen, section, entry, resume, edited };
}

it("uses the draft date settings in the entry sample and restores frozen Entries defaults", async () => {
  const { screen, edited } = await mountColors((resume) => {
    resume.layout.dateFormat = "day-first";
    resume.layout.showDateDay = "off";
    resume.layout.defaults = {
      ...resume.layout.defaults!,
      dateFormat: "day-first",
      showDateDay: "off",
    };
    resume.layout.fontSize = 11;
  });
  const format = (name: string) =>
    screen.getByRole("button", { name: `Date format: ${name}`, exact: true });
  const day = screen.getByRole("switch", { name: "Show day when available" });
  const reset = screen.getByRole("button", {
    name: "Reset Entries to layout defaults",
  });
  await expect
    .element(format("Day first"))
    .toHaveAttribute("aria-pressed", "true");
  await expect.element(day).not.toBeChecked();
  await expect.element(reset).toBeDisabled();
  const dates = screen.getByRole("button", { name: /^Dates:/ });
  await expect.element(dates).toHaveAccessibleName(/04\/2024/);

  await format("Month first").click();
  await day.click();
  await expect.element(dates).toHaveAccessibleName(/04\/09\/2024/);
  expect(edited.at(-1)).toMatchObject({
    dateFormat: "month-first",
    showDateDay: "on",
  });
  await reset.click();
  expect(edited.at(-1)).toMatchObject({
    dateFormat: "day-first",
    showDateDay: "off",
    fontSize: 11,
  });
  await expect
    .element(format("Day first"))
    .toHaveAttribute("aria-pressed", "true");
  await expect.element(day).not.toBeChecked();
  await expect.element(reset).toBeDisabled();
  await expect.element(dates).toHaveAccessibleName(/04\/2024/);
});

it("colors a field for its section or one entry, reflecting the scope being edited", async () => {
  const { screen, section, entry, edited } = await mountColors();
  const chip = () => screen.getByRole("button", { name: /^Company:/ });
  const picker = () => page.getByRole("button", { name: /^Company color:/ });
  const pick = async (name: string) => {
    await picker().click();
    await page.getByRole("button", { name, exact: true }).click();
  };
  await chip().click();
  await expect
    .element(page.getByText("Using style color (Secondary text color)."))
    .toBeVisible();
  await pick("Dark navy");
  expect(edited.at(-1)?.entryLayouts?.sections).toEqual([
    {
      sectionId: section.id,
      rule: "standard",
      defaults: "standard",
      colors: { organization: "dark-navy" },
    },
  ]);
  await expect
    .element(screen.getByRole("button", { name: "Arrangement: Standard" }))
    .toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: "Only Designer" }).click();
  await picker().click();
  await expect
    .element(page.getByRole("button", { name: "Use section color" }))
    .toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Dark teal", exact: true }).click();
  expect(edited.at(-1)?.entryLayouts?.entryColors).toEqual([
    {
      sectionId: section.id,
      entryId: entry.id,
      colors: { organization: "dark-teal" },
    },
  ]);
  await expect.element(chip()).toHaveAccessibleName(/Dark teal, entry color/);

  // The section scope still shows the section value, not the entry's own.
  await page.getByRole("button", { name: /^All entries in/ }).click();
  await expect
    .element(
      page.getByText("Designer prints Dark teal (its own color).", {
        exact: false,
      }),
    )
    .toBeVisible();
  await picker().click();
  await expect
    .element(page.getByRole("button", { name: "Dark navy", exact: true }))
    .toHaveAttribute("aria-pressed", "true");
  await expect
    .element(page.getByRole("button", { name: "Dark teal", exact: true }))
    .toHaveAttribute("aria-pressed", "false");
  // Choosing the current value closes the picker without another edit.
  const count = edited.length;
  await page.getByRole("button", { name: "Dark navy", exact: true }).click();
  expect(edited).toHaveLength(count);
  // The marker follows what the previewed entry prints in either scope.
  await expect.element(chip()).toHaveAccessibleName(/Dark teal, entry color/);

  // Clearing the entry scope falls back to the section color.
  await page.getByRole("button", { name: "Only Designer" }).click();
  await pick("Use section color");
  expect(edited.at(-1)?.entryLayouts?.entryColors).toBeUndefined();
  await expect.element(chip()).toHaveAccessibleName(/Dark navy, section color/);

  // A light custom color warns about contrast.
  await page.getByRole("button", { name: /^All entries in/ }).click();
  await picker().click();
  await page.getByRole("button", { name: "Custom color" }).click();
  const hex = page.getByRole("textbox", { name: "Hex color" });
  await hex.fill("#cccccc");
  await page.getByRole("button", { name: "Apply color" }).click();
  await expect
    .element(page.getByText(/Contrast is below 4\.5:1/))
    .toBeVisible();
  expect(edited.at(-1)?.entryLayouts?.sections[0].colors).toEqual({
    organization: "#CCCCCC",
  });

  // Clearing the section scope removes the now-empty section item.
  await pick("Use style color");
  expect(edited.at(-1)?.entryLayouts).toBeUndefined();
});

it("shows the inherited weight at each scope and resets to the frozen section weight", async () => {
  const { screen, section, edited } = await mountColors((resume, sectionId) => {
    resume.layout.entryLayouts = {
      version: 1,
      sections: [
        {
          sectionId,
          rule: "standard",
          defaults: "standard",
          weights: { organization: "light" },
          defaultWeights: { organization: "light" },
        },
      ],
      entries: [],
    };
  });
  await page.viewport(320, 800);
  const subtitle = screen.getByRole("combobox", {
    name: "Subtitle weight",
    exact: true,
  });
  const control = subtitle.element() as HTMLSelectElement;
  expect([...control.options].map(({ text }) => text)).toEqual([
    "ExtraLight (200)",
    "Light (300)",
    "Regular (400)",
    "Semibold (600)",
    "Bold (700)",
    "Black (900)",
  ]);
  control.focus();
  await userEvent.keyboard("{ArrowUp}");
  await expect.element(subtitle).toHaveValue("semibold");

  const chip = screen.getByRole("button", { name: /^Company:/ });
  await chip.click();
  const weight = page.getByRole("combobox", {
    name: "Company weight",
    exact: true,
  });
  await expect.element(weight).toHaveValue("light");
  await weight.selectOptions("extra-light");
  await page.getByRole("button", { name: "Weight for Designer" }).click();
  const inherited = () =>
    (weight.element() as HTMLSelectElement).selectedOptions[0].text;
  expect(inherited()).toBe("Inherit · ExtraLight from section");
  await weight.selectOptions("black");
  expect(edited.at(-1)?.entryLayouts?.entryWeights?.[0].weights).toEqual({
    organization: "black",
  });
  await weight.selectOptions("");
  expect(inherited()).toBe("Inherit · ExtraLight from section");
  expect(edited.at(-1)?.entryLayouts?.entryWeights).toBeUndefined();
  await weight.selectOptions("semibold");
  await userEvent.keyboard("{Escape}");
  await screen
    .getByRole("button", {
      name: "Reset Arrangement & page breaks to layout defaults",
    })
    .click();
  expect(edited.at(-1)?.entryLayouts).toEqual({
    version: 1,
    sections: [
      {
        sectionId: section.id,
        rule: "standard",
        defaults: "standard",
        weights: { organization: "light" },
        defaultWeights: { organization: "light" },
      },
    ],
    entries: [],
  });
});

it("keeps a colored, deselected field reachable and resets colors with the group", async () => {
  const { screen, entry, edited } = await mountColors((resume, sectionId) => {
    // Dates are deselected and off every line, but keep a section color.
    const dates = resume.selection[0].fieldIds.slice(3);
    resume.selection[0].fieldIds = resume.selection[0].fieldIds.slice(0, 3);
    expect(dates).toHaveLength(2);
    resume.layout.entryLayouts = {
      version: 1,
      sections: [
        {
          sectionId,
          rule: [
            {
              id: "heading",
              type: "line",
              separator: "dot",
              start: [{ fieldKey: "title", style: "title" }],
              end: [],
            },
          ],
          defaults: "standard",
          defaultColors: { title: "black" },
          colors: { title: "dark-teal", dateRange: "dark-navy" },
        },
      ],
      entries: [],
    };
  });
  expect(entry.fields.slice(3).map(({ key }) => key)).toEqual(["start", "end"]);
  await expect
    .element(screen.getByRole("button", { name: /^Dates:/ }))
    .toHaveAccessibleName(/Dark navy, section color, not selected/);
  await screen.getByRole("button", { name: /^Dates:/ }).click();
  await expect
    .element(
      page.getByText("Its field settings apply when you select it.", {
        exact: false,
      }),
    )
    .toBeVisible();
  await page.getByRole("button", { name: /^Dates color:/ }).click();
  const useStyle = page.getByRole("button", { name: "Use style color" });
  await expect.element(useStyle).toHaveAttribute("aria-pressed", "false");
  await useStyle.click();
  await expect
    .element(screen.getByRole("button", { name: /^Dates:/ }))
    .not.toBeInTheDocument();
  expect(edited.at(-1)?.entryLayouts?.sections[0].colors).toEqual({
    title: "dark-teal",
  });
  await screen
    .getByRole("button", {
      name: "Reset Arrangement & page breaks to layout defaults",
    })
    .click();
  expect(edited.at(-1)?.entryLayouts?.sections).toEqual([
    {
      sectionId: expect.any(String),
      rule: "standard",
      defaults: "standard",
      defaultColors: { title: "black" },
      colors: { title: "black" },
    },
  ]);
});

it("sets section page breaks apart from separate entry arrangement and restores them with the group", async () => {
  const { screen, section, edited } = await mountColors((resume, sectionId) => {
    resume.layout.entryLayouts = {
      version: 1,
      sections: [
        {
          sectionId,
          rule: "standard",
          defaults: "standard",
          keep: "section",
          defaultKeep: "section",
        },
      ],
      entries: [],
    };
  });
  const option = (name: string) =>
    screen.getByRole("button", { name: `Page breaks: ${name}`, exact: true });
  const description = screen.getByText(/^If this section would be split/);
  const reset = screen.getByRole("button", {
    name: "Reset Arrangement & page breaks to layout defaults",
  });
  await expect
    .element(option("Keep section together"))
    .toHaveAttribute("aria-pressed", "true");
  await expect.element(description).toHaveTextContent(/still breaks/);
  await expect
    .element(description)
    .toHaveTextContent(/Default: Keep section together\.$/);
  await expect.element(reset).toBeDisabled();

  await option("Keep each entry together").click();
  expect(edited.at(-1)?.entryLayouts?.sections).toEqual([
    {
      sectionId: section.id,
      rule: "standard",
      defaults: "standard",
      keep: "entries",
      defaultKeep: "section",
    },
  ]);
  await expect.element(reset).toBeEnabled();

  // Page breaks stay section-wide while an entry is arranged separately.
  const separate = screen.getByRole("checkbox", {
    name: "Arrange this entry separately",
  });
  // The scope choice reads after section-wide settings and before what it scopes.
  const follows = (before: Element, after: Element) =>
    !!(
      before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING
    );
  expect(follows(option("Automatic").element(), separate.element())).toBe(true);
  expect(
    follows(
      separate.element(),
      screen.getByRole("button", { name: "Arrangement: Standard" }).element(),
    ),
  ).toBe(true);
  await separate.click();
  await expect
    .element(
      screen.getByText("Only Designer uses this arrangement.", {
        exact: false,
      }),
    )
    .toBeVisible();
  await option("Automatic").click();
  const last = edited.at(-1)!.entryLayouts!;
  expect(last.sections[0]).not.toHaveProperty("keep");
  expect(last.sections[0].defaultKeep).toBe("section");
  expect(last.entries).toHaveLength(1);
  await expect
    .element(screen.getByText(/^Pages break wherever the text reaches/))
    .not.toHaveTextContent(/still breaks/);
  await separate.click();

  await reset.click();
  expect(edited.at(-1)?.entryLayouts?.sections[0]).toMatchObject({
    keep: "section",
    defaultKeep: "section",
  });
  await expect
    .element(option("Keep section together"))
    .toHaveAttribute("aria-pressed", "true");
  await expect.element(reset).toBeDisabled();
});

it.each([320, 480])(
  "keeps long field values readable inside their chips at %ipx",
  async (width) => {
    await page.viewport(width, 900);
    const document = createCareerDocument();
    const section = document.sections.find(
      ({ kind }) => kind === "experience",
    )!;
    const entry = createEntry("experience");
    for (const [key, value] of [
      ["title", "Principal Frontend Platform Engineer"],
      ["organization", "Northstar Studio · Fictional Company"],
    ]) {
      const field = entry.fields.find((item) => item.key === key)!;
      if (field.type === "text") field.wording["en-US"] = value;
    }
    section.entries.push(entry);
    const resume = createResume(document, "en-US");
    resume.selection = [
      {
        sectionId: section.id,
        entryIds: [entry.id],
        fieldIds: entry.fields.map(({ id }) => id),
        achievementIds: [],
        linkIds: [],
      },
    ];
    const screen = await render(
      <LayoutFields
        resumeLayout
        values={resume.layout}
        onChange={() => {}}
        entries={{ document, resume }}
      />,
    );
    await screen
      .getByRole("button", { name: "Arrangement & page breaks", exact: true })
      .click();
    const line = screen.getByRole("group", { name: "Line 1", exact: true });
    await expect.element(line).toBeVisible();
    for (const name of [/^Role:/, /^Company:/]) {
      const chip = screen.getByRole("button", { name }).element();
      const value = chip.querySelector("span")!.getBoundingClientRect();
      const box = chip.parentElement!.getBoundingClientRect();
      expect(value.right).toBeLessThanOrEqual(box.right);
      // Truncation still leaves enough text to recognize the value.
      expect(value.width).toBeGreaterThan(40);
    }
    const end = line
      .getByText("Drop here to align right", { exact: true })
      .element()
      .getBoundingClientRect();
    const title = screen
      .getByRole("button", { name: /^Role:/ })
      .element()
      .querySelector("span")!
      .getBoundingClientRect();
    expect(title.right).toBeLessThanOrEqual(end.left);
  },
);

it("prunes the section item when Automatic is chosen without frozen defaults", async () => {
  const { screen, edited } = await mountColors();
  const option = (name: string) =>
    screen.getByRole("button", { name: `Page breaks: ${name}`, exact: true });
  await expect
    .element(option("Automatic"))
    .toHaveAttribute("aria-pressed", "true");
  await option("Keep each entry together").click();
  expect(edited.at(-1)?.entryLayouts?.sections[0]?.keep).toBe("entries");
  await option("Automatic").click();
  expect(edited.at(-1)?.entryLayouts).toBeUndefined();
});

async function mountLinkGap(frozenGap?: number) {
  await page.viewport(520, 1000);
  const document = createCareerDocument();
  const projects = document.sections.find(({ kind }) => kind === "projects")!;
  const archive = {
    ...structuredClone(projects),
    id: "archive",
    name: "Archive",
    entries: [],
  };
  document.sections.push(archive);
  const entry = createEntry("projects");
  entry.name = "Atlas";
  const title = entry.fields.find(({ key }) => key === "title")!;
  if (title.type === "text") title.wording["en-US"] = "Atlas";
  projects.entries.push(entry);
  const resume = createResume(document, "en-US");
  resume.selection = [
    {
      sectionId: projects.id,
      entryIds: [entry.id],
      fieldIds: entry.fields.map(({ id }) => id),
      achievementIds: [],
      linkIds: [],
    },
  ];
  const frozen = {
    arrangement: "side-by-side" as const,
    ...(frozenGap !== undefined && { gapPt: frozenGap }),
  };
  const other = {
    sectionId: archive.id,
    rule: "standard" as const,
    defaults: "standard" as const,
    keep: "section" as const,
    linkAppearance: { icons: "on" as const, gapPt: 12 },
  };
  const separate = {
    sectionId: projects.id,
    entryId: entry.id,
    rule: "standard" as const,
  };
  resume.layout.entryLayouts = {
    version: 1,
    sections: [
      {
        sectionId: projects.id,
        rule: "standard",
        defaults: "standard",
        linkAppearance: { ...frozen },
        defaultLinkAppearance: frozen,
      },
      other,
    ],
    entries: [separate],
  };
  const edited: unknown[] = [];
  function Harness() {
    const [values, setValues] = useState<unknown>(resume.layout);
    return (
      <LayoutFields
        resumeLayout
        values={values}
        onChange={(value: unknown) => {
          edited.push(structuredClone(value));
          setValues(value);
        }}
        entries={{ document, resume }}
      />
    );
  }
  const screen = await render(<Harness />);
  await screen
    .getByRole("button", { name: "Arrangement & page breaks", exact: true })
    .click();
  const layouts = () => (edited.at(-1) as CareerResume["layout"]).entryLayouts!;
  const current = () => layouts().sections[0].linkAppearance;
  /** The other section and the separately arranged entry survive every edit. */
  const expectOthersKept = () => {
    expect(layouts().sections[1]).toEqual(other);
    expect(layouts().entries).toEqual([separate]);
  };
  const gap = screen.getByRole("textbox", { name: "Between links (pt)" });
  const option = (name: string) =>
    screen.getByRole("button", { name: `Link arrangement: ${name}` });
  return { screen, gap, option, current, expectOthersKept, edited };
}

it("keeps an unfinished gap while Stacked, resets it in place, and restores it when side by side again", async () => {
  const { screen, gap, option, current, expectOthersKept, edited } =
    await mountLinkGap(6);
  // The other section's settings and the separate entry already count.
  await expect
    .element(screen.getByText("4 changed", { exact: true }))
    .toBeVisible();
  await expect.element(gap).toHaveValue("6");
  await expect.element(gap).toBeEnabled();

  await gap.fill("1.");
  expect(current()).toEqual({ arrangement: "side-by-side", gapPt: "1." });
  expect(resumeLayoutSchema.safeParse(edited.at(-1)).success).toBe(false);
  expectOthersKept();
  const error = screen.getByText("Enter a number from 1.5 to 24.");
  await expect.element(error).toBeVisible();
  // Group counts and resets keep working while the gap is unfinished.
  await expect
    .element(screen.getByText("5 changed", { exact: true }))
    .toBeVisible();

  await option("Stacked").click();
  expect(current()).toEqual({ gapPt: "1." });
  expectOthersKept();
  await expect.element(gap).toBeDisabled();
  await expect.element(error).toBeVisible();
  await expect
    .element(
      screen.getByRole("button", { name: "Use automatic Between links" }),
    )
    .toBeDisabled();

  const reset = screen.getByRole("button", {
    name: "Reset Between links to 6 pt",
  });
  await expect.element(reset).toBeEnabled();
  await reset.click();
  expect(current()).toEqual({ gapPt: 6 });
  expect(resumeLayoutSchema.safeParse(edited.at(-1)).success).toBe(true);
  expectOthersKept();
  await expect.element(error).not.toBeInTheDocument();
  await expect.element(gap).toBeDisabled();
  await expect
    .element(option("Stacked"))
    .toHaveAttribute("aria-pressed", "true");

  await option("Side by side").click();
  await expect.element(gap).toBeEnabled();
  await gap.fill("8.5");
  await option("Stacked").click();
  expect(current()).toEqual({ gapPt: 8.5 });
  await option("Side by side").click();
  expect(current()).toEqual({ arrangement: "side-by-side", gapPt: 8.5 });
  await expect.element(gap).toHaveValue("8.5");
  await userEvent.click(gap);
  await userEvent.keyboard("{ArrowUp}");
  expect(current()?.gapPt).toBe(9);
  expectOthersKept();

  await screen
    .getByRole("button", { name: "Use automatic Between links" })
    .click();
  expect(current()).toEqual({ arrangement: "side-by-side" });
  await expect.element(gap).toHaveValue("");
  await expect
    .element(screen.getByRole("button", { name: /^Use \d/ }))
    .not.toBeInTheDocument();
  await userEvent.click(gap);
  await userEvent.keyboard("{ArrowDown}");
  expect(current()).toEqual({ arrangement: "side-by-side", gapPt: 6 });
  expectOthersKept();
});

it("resets the gap to Auto, and the group reset restores the frozen gap", async () => {
  const { screen, gap, current, expectOthersKept } = await mountLinkGap();
  await expect.element(gap).toHaveValue("");
  await screen.getByRole("button", { name: "Increase Between links" }).click();
  expect(current()).toEqual({ arrangement: "side-by-side", gapPt: 6 });
  await screen
    .getByRole("button", { name: "Reset Between links to Auto" })
    .click();
  expect(current()).toEqual({ arrangement: "side-by-side" });
  expectOthersKept();

  await gap.fill("3");
  await screen
    .getByRole("button", {
      name: "Reset Arrangement & page breaks to layout defaults",
    })
    .click();
  expect(current()).toEqual({ arrangement: "side-by-side" });
});

it.each([
  { kind: "experience", linked: true },
  { kind: "skills", linked: false },
] as const)(
  "shows link settings in a $kind section only while its entries have links",
  async ({ kind, linked }) => {
    const document = createCareerDocument();
    const section = document.sections.find((item) => item.kind === kind)!;
    const entry = createEntry(kind);
    entry.name = "Entry";
    if (linked)
      entry.links = [
        {
          id: "site",
          archived: false,
          url: "https://example.com",
          label: { "en-US": "Site" },
        },
      ];
    section.entries.push(entry);
    const resume = createResume(document, "en-US");
    resume.selection = [
      {
        sectionId: section.id,
        entryIds: [entry.id],
        fieldIds: entry.fields.map(({ id }) => id),
        achievementIds: [],
        linkIds: entry.links.map(({ id }) => id),
      },
    ];
    const edited: CareerResume["layout"][] = [];
    function Harness() {
      const [values, setValues] = useState<unknown>(resume.layout);
      return (
        <LayoutFields
          resumeLayout
          values={values}
          onChange={(value: unknown) => {
            edited.push(resumeLayoutSchema.parse(value));
            setValues(value);
          }}
          entries={{ document, resume }}
        />
      );
    }
    const screen = await render(<Harness />);
    await screen
      .getByRole("button", { name: "Arrangement & page breaks", exact: true })
      .click();
    const sideBySide = screen.getByRole("button", {
      name: "Link arrangement: Side by side",
    });
    if (!linked) {
      await expect
        .element(screen.getByRole("switch", { name: "Link icons" }))
        .not.toBeInTheDocument();
      return;
    }
    await sideBySide.click();
    expect(edited.at(-1)?.entryLayouts?.sections).toEqual([
      expect.objectContaining({
        sectionId: section.id,
        linkAppearance: { arrangement: "side-by-side" },
      }),
    ]);
  },
);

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
  await screen.getByRole("button", { name: "Entries" }).click();
  const company = screen.getByRole("button", {
    name: "Arrangement: Company first",
  });
  await company.click();
  await expect.element(company).toHaveAttribute("aria-pressed", "true");
  expect((rule() as EntryLine[])[0].start[0].fieldKey).toBe("organization");

  await screen.getByRole("button", { name: /^Dates:/ }).click();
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
    .getByRole("button", { name: "Reset Entries to layout defaults" })
    .click();
  expect(edited.at(-1)?.entryLayouts).toBeUndefined();
  await expect
    .element(screen.getByRole("button", { name: "Arrangement: Standard" }))
    .toHaveAttribute("aria-pressed", "true");
});

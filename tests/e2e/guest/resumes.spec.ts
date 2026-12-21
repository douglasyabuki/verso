import { expect, type Page, test } from "@playwright/test";

import { createCareerDocument, createEntry } from "@/lib/career/model";
import { createResume } from "@/lib/career/resumes";
import { installHarness } from "@/tests/support/e2e/career-harness";
import type { CareerDocument } from "@/types-and-constants/career";

function fixture() {
  const document = createCareerDocument();
  document.languages.push({ tag: "pt-BR", active: true });
  document.profile.fields[0].wording = {
    "en-US": "Ana Silva",
    "pt-BR": "Ana Silva",
  };
  document.profile.fields[1].fact = "ana@example.com";
  document.summary.wording = {
    "en-US": "Reusable English summary",
    "pt-BR": "Resumo reutilizável",
  };
  const entry = createEntry("experience");
  entry.name = "Product engineering";
  entry.fields[0].wording = { "en-US": "Engineer", "pt-BR": "Engenheira" };
  entry.fields[1].wording = { "en-US": "Acme", "pt-BR": "Acme" };
  entry.achievements = [
    {
      id: "delivered",
      archived: false,
      wording: {
        "en-US": "Delivered accessible software",
        "pt-BR": "Entregou soluções acessíveis",
      },
    },
  ];
  document.sections[0].entries = [entry];
  // New workspaces seed headings in their first language only.
  document.sections[0].heading["pt-BR"] = "Experiência";
  (document.summary.heading ??= {})["pt-BR"] = "Sobre mim";
  return { document, entry };
}

async function seed(
  page: Page,
  document: CareerDocument,
  destination = "resumes",
) {
  await page.goto("/app");
  await expect(
    page.getByRole("heading", {
      name: "Career details · Overview",
      exact: true,
    }),
  ).toBeVisible();
  await installHarness(page);
  await page.evaluate(async (document) => {
    const storage = await window.careerHarness.openCareerStorage();
    try {
      await storage.replace(await storage.load(), document);
    } finally {
      storage.close();
    }
  }, document);
  await page.goto(`/app/${destination}`);
}

test("follows a readiness issue from narrow PDF view, saves its repair and restores durable navigation", async ({
  page,
}) => {
  const { document } = fixture();
  const resume = createResume(document, "en-US");
  resume.name = "Readiness application";
  document.resumes = [resume];
  document.profile.fields[0].wording = {};
  await page.setViewportSize({ width: 390, height: 844 });
  await seed(page, document, `resume-overview/${resume.id}`);
  await expect(
    page
      .getByRole("main")
      .getByRole("button", { name: "Issues (1)", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("tab", { name: "PDF preview", exact: true }).click();
  const pdf = page.getByRole("region", { name: "Resume PDF output" });
  await expect(
    pdf.getByRole("button", { name: "Update preview" }),
  ).toBeEnabled();
  await expect(pdf.getByText("1 blocking", { exact: true })).toBeVisible();
  await expect(
    pdf.getByRole("button", { name: "Issues (1)", exact: true }),
  ).toHaveAttribute("aria-expanded", "false");
  await pdf.getByRole("button", { name: "Issues (1)", exact: true }).click();
  await pdf.getByRole("button", { name: "Edit wording", exact: true }).click();
  await expect(
    page.getByRole("tab", { name: "Editor", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  const card = page.getByRole("group", {
    name: "Profile · Full name",
    exact: true,
  });
  await expect(
    card.getByRole("button", { name: "Customize", exact: true }),
  ).toBeFocused();
  await card.getByRole("button", { name: "Customize", exact: true }).click();
  await card
    .getByRole("textbox", { name: "Profile · Full name", exact: true })
    .fill("Ana Silva");
  await page
    .getByRole("region", { name: "Editing form" })
    .getByRole("button", { name: "Save", exact: true })
    .click();
  await page.getByRole("tab", { name: "PDF preview", exact: true }).click();
  await expect(pdf.getByText("Ready for PDF", { exact: true })).toBeVisible({
    timeout: 110_000,
  });
  await expect(
    pdf.getByRole("button", { name: "Update preview" }),
  ).toBeEnabled();
  await page.reload();
  await expect(
    page.getByRole("main").getByRole("tab", { name: "Wording", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await page.goBack();
  await expect(
    page.getByRole("main").getByRole("tab", { name: "Overview", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await page.goForward();
  await expect(
    page.getByRole("main").getByRole("tab", { name: "Wording", exact: true }),
  ).toHaveAttribute("aria-selected", "true");

  const main = page.getByRole("main");
  const compare = main.getByRole("button", {
    name: "Compare resumes",
    exact: true,
  });
  await expect(compare).toHaveCount(0);
  await page
    .getByRole("navigation", { name: "Location" })
    .getByRole("button", { name: "Resumes", exact: true })
    .click();
  await expect(compare).toBeInViewport({ ratio: 1 });
  await expect(compare).toBeDisabled();
  await expect(
    main.getByRole("button", { name: "Create resume", exact: true }),
  ).toBeInViewport({ ratio: 1 });
});

test("saves both a Layout weight and an individual field weight across reload", async ({
  page,
}) => {
  const { document, entry } = fixture();
  const section = document.sections[0];
  const resume = createResume(document, "en-US");
  resume.name = "Weight specimen";
  resume.selection = [
    {
      sectionId: section.id,
      entryIds: [entry.id],
      fieldIds: entry.fields.slice(0, 2).map(({ id }) => id),
      achievementIds: [],
      linkIds: [],
    },
  ];
  document.resumes = [resume];
  await page.setViewportSize({ width: 320, height: 800 });
  await seed(page, document, `resume-layout/${resume.id}`);
  const main = page.getByRole("main");
  const entries = main.getByRole("button", { name: "Entries", exact: true });
  const arrangement = main.getByRole("button", {
    name: "Arrangement & page breaks",
    exact: true,
  });
  const title = main.getByRole("combobox", {
    name: "Title weight",
    exact: true,
  });
  const field = page.getByRole("combobox", {
    name: "Company weight",
    exact: true,
  });
  const company = main.getByRole("button", { name: /^Company:/ });
  const ownWeight = page.getByRole("button", {
    name: "Weight for Product engineering",
  });

  await entries.click();
  await title.selectOption("extra-light");
  await arrangement.click();
  await company.click();
  await ownWeight.click();
  await field.selectOption("semibold");
  await field.press("Escape");
  const save = main.getByRole("button", { name: "Save", exact: true });
  await save.click();
  // Save is also disabled while it runs; this status appears only after it commits.
  await expect(
    page
      .getByRole("region", { name: "Editing form" })
      .getByText("No unsaved changes", { exact: true }),
  ).toBeVisible();
  await page.reload();
  if ((await entries.getAttribute("aria-expanded")) === "false")
    await entries.click();
  await expect(title).toHaveValue("extra-light");
  if ((await arrangement.getAttribute("aria-expanded")) === "false")
    await arrangement.click();
  await company.click();
  await ownWeight.click();
  await expect(field).toHaveValue("semibold");
});

test("creates, tailors, duplicates, copies languages, compares and deletes independent resumes", async ({
  page,
}, testInfo) => {
  const { document } = fixture();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await seed(page, document);
  const main = page.getByRole("main");
  const collection = page.getByRole("region", { name: "Resume collection" });
  await main
    .getByRole("button", { name: "Create resume", exact: true })
    .click();
  const create = page.getByRole("dialog", {
    name: "Create resume",
    exact: true,
  });
  await create
    .getByRole("textbox", { name: "Resume name" })
    .fill("Primary application");
  await create
    .getByRole("button", { name: "Create resume", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Primary application", level: 1 }),
  ).toBeVisible();
  const contentUrl = page.url();
  await page
    .getByRole("checkbox", { name: "Include Profile · email", exact: true })
    .click();
  await page
    .getByRole("checkbox", { name: "Include summary", exact: true })
    .click();
  await page
    .getByRole("checkbox", { name: "Include Experience", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Experience entries", exact: true })
    .click();
  await page
    .getByRole("checkbox", { name: "Include Product engineering", exact: true })
    .click();
  const details = page.getByRole("button", {
    name: /^Fields, achievements, and links/,
  });
  await expect(details).toContainText(/(\d+) of \1 included/);
  await details.click();
  await expect(
    page.getByRole("checkbox", { name: "Include Title", exact: true }),
  ).toBeChecked();
  const achievement = page.getByRole("checkbox", {
    name: "Include Delivered accessible software",
    exact: true,
  });
  await expect(achievement).toBeChecked();
  await achievement.click();
  await expect(achievement).not.toBeChecked();
  await page
    .getByRole("region", { name: "Editing form" })
    .getByRole("button", { name: "Save", exact: true })
    .click();
  await expect(
    page
      .getByRole("region", { name: "Editing form" })
      .getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  await expect(
    page
      .getByRole("region", { name: "Editing form" })
      .getByText("No unsaved changes", { exact: true }),
  ).toBeVisible();
  // Save is also disabled while writing; wait until the form can navigate.
  await expect(
    page
      .getByRole("region", { name: "Editing form" })
      .locator("fieldset[disabled]"),
  ).toHaveCount(0);
  await page
    .getByRole("main")
    .getByRole("tab", { name: "Wording", exact: true })
    .click();
  await page
    .getByRole("region", { name: "Editing form" })
    .getByRole("button", { name: /^Product engineering/ })
    .click();
  const titleCard = page.getByRole("group", {
    name: "Experience · Product engineering · Title",
    exact: true,
  });
  await titleCard
    .getByRole("button", { name: "Customize", exact: true })
    .click();
  await titleCard
    .getByRole("textbox", {
      name: "Experience · Product engineering · Title",
      exact: true,
    })
    .fill("Senior Engineer");
  await page
    .getByRole("region", { name: "Editing form" })
    .getByRole("button", { name: "Save", exact: true })
    .click();
  await expect(
    page
      .getByRole("region", { name: "Editing form" })
      .getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  await expect(
    page
      .getByRole("region", { name: "Editing form" })
      .getByText("No unsaved changes", { exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Editing form" })
      .locator("fieldset[disabled]"),
  ).toHaveCount(0);
  await page
    .getByRole("navigation", { name: "Workspace navigation" })
    .getByRole("button", { name: "Resumes", exact: true })
    .click();
  await collection
    .getByRole("button", {
      name: "Actions for Primary application",
      exact: true,
    })
    .click();
  await page.getByRole("menuitem", { name: "Duplicate", exact: true }).click();
  await expect(
    page.getByRole("heading", {
      name: "Primary application copy",
      exact: true,
      level: 1,
    }),
  ).toBeVisible();
  await page
    .getByRole("navigation", { name: "Workspace navigation" })
    .getByRole("button", { name: "Resumes", exact: true })
    .click();
  await collection
    .getByRole("button", {
      name: "Actions for Primary application",
      exact: true,
    })
    .click();
  await page
    .getByRole("menuitem", {
      name: "Create copy in another language",
      exact: true,
    })
    .click();
  const copy = page.getByRole("dialog", {
    name: "Create copy in another language",
    exact: true,
  });
  await expect(copy).toContainText("Missing wording remains missing");
  await copy
    .getByRole("button", { name: "Create resume", exact: true })
    .click();
  await expect(
    page.getByRole("heading", {
      name: "Primary application (pt-BR)",
      exact: true,
      level: 1,
    }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("checkbox", {
      name: "Include Profile · email",
      exact: true,
    }),
  ).toBeChecked();
  await page
    .getByRole("main")
    .getByRole("tab", { name: "Wording", exact: true })
    .click();
  await page
    .getByRole("region", { name: "Editing form" })
    .getByRole("button", { name: /^Product engineering/ })
    .click();
  await expect(page.getByText("Engenheira", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("textbox", {
      name: "Experience · Product engineering · Title",
      exact: true,
    }),
  ).toHaveCount(0);
  await page
    .getByRole("navigation", { name: "Workspace navigation" })
    .getByRole("button", { name: "Resumes", exact: true })
    .click();
  await page.screenshot({
    path: testInfo.outputPath("resume-collection-desktop.png"),
    animations: "disabled",
    fullPage: true,
  });
  await main
    .getByRole("button", { name: "Compare resumes", exact: true })
    .click();
  await expect(
    page
      .getByRole("navigation", { name: "Workspace navigation" })
      .getByRole("button", { name: "Resumes", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    page
      .getByRole("combobox", { name: "Left resume", exact: true })
      .locator("svg[data-resume-color]"),
  ).toHaveCount(1);
  await expect(
    page.getByText("Comparing saved content.", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("Right resume", { exact: true }).click();
  await expect(
    page
      .getByRole("option", {
        name: "Primary application (pt-BR) (pt-BR)",
        exact: true,
      })
      .locator("svg[data-resume-color]"),
  ).toHaveCount(1);
  await page
    .getByRole("option", {
      name: "Primary application (pt-BR) (pt-BR)",
      exact: true,
    })
    .click();
  await main.getByRole("combobox", { name: "Section", exact: true }).click();
  await page.getByRole("option", { name: "Experience", exact: true }).click();
  const experience = main.getByRole("button", { name: /^Experience \(\d+\)$/ });
  await expect(experience).toHaveAttribute("aria-expanded", "true");
  await expect(
    page.getByText("Senior Engineer", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Engenheira", { exact: true })).toBeVisible();
  await experience.press("Space");
  await expect(experience).toHaveAttribute("aria-expanded", "false");
  await experience.press("Enter");
  await expect(experience).toHaveAttribute("aria-expanded", "true");
  await main
    .getByRole("combobox", { name: "Change type", exact: true })
    .click();
  await page.getByRole("option", { name: "Order", exact: true }).click();
  await expect(main.getByText("No rows match these filters")).toBeVisible();
  await main
    .getByRole("button", { name: "Clear filters", exact: true })
    .click();
  await expect(
    main.getByRole("combobox", { name: "Section", exact: true }),
  ).toContainText("All sections");
  await page.goto(contentUrl);
  await page
    .getByRole("navigation", { name: "Workspace navigation" })
    .getByRole("button", { name: "Resumes", exact: true })
    .click();
  await collection
    .getByRole("button", {
      name: "Actions for Primary application copy",
      exact: true,
    })
    .click();
  await page
    .getByRole("menuitem", { name: "Delete resume", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "Delete resume?", exact: true })
    .getByRole("button", { name: "Delete resume", exact: true })
    .click();
  await expect(
    collection.getByRole("heading", {
      name: "Primary application copy",
      exact: true,
    }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(
    collection.getByRole("heading", {
      name: "Primary application copy",
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(
    collection.getByRole("heading", {
      name: "Primary application copy",
      exact: true,
    }),
  ).toHaveCount(0);
  expect(errors).toEqual([]);
});

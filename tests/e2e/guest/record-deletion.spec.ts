import { expect, test } from "@playwright/test";

import { resumeReviewWorkspace } from "@/tests/fixtures/resume-review";
import { installHarness } from "@/tests/support/e2e/career-harness";
import {
  downloadReviewJson,
  openAiReview,
  openReviewStep,
} from "@/tests/support/e2e/pdf-actions";

test("invalidates a prepared review after cross-tab deletion and keeps it invalid after Undo", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await page.goto("/app");
  await expect(
    page.getByRole("heading", { name: /^Career details/ }),
  ).toBeVisible();
  await installHarness(page);
  const { document, resume } = resumeReviewWorkspace();
  await page.evaluate(async (document) => {
    const storage = await window.careerHarness.openCareerStorage();
    try {
      await storage.replace(await storage.load(), document);
    } finally {
      storage.close();
    }
  }, document);
  await page.goto(`/app/resume-overview/${resume.id}`);
  const review = await openAiReview(page);
  const showProjects = async () => {
    await review
      .getByRole("button", { name: /Additional Career details/ })
      .click();
    await review
      .getByRole("button", { name: /Projects · \d+ selected/ })
      .click();
  };
  await showProjects();
  const selected = review.getByRole("checkbox", { name: "Release dashboard" });
  await selected.check();
  await openReviewStep(review, "Give it to your AI");
  await expect(
    review.getByRole("button", { name: "Download PDF", exact: true }),
  ).toBeEnabled({ timeout: 45_000 });

  const writer = await context.newPage();
  try {
    const remove = async (id: string) => {
      await writer.goto(`/app/entry/${id}`);
      await writer
        .locator("[data-quick-actions-row]")
        .filter({ has: writer.locator(`[data-career-row="${id}"]`) })
        .getByRole("button", { name: /^Actions for/ })
        .click();
      await writer
        .getByRole("menuitem", { name: "Delete entry", exact: true })
        .click();
      await writer
        .getByRole("alertdialog")
        .getByRole("button", { name: "Delete entry", exact: true })
        .click();
    };
    await remove("private_project");
    await expect(
      review.getByText("Newer saved content available"),
    ).toBeVisible();
    await openReviewStep(review, "Set up the review");
    await showProjects();
    await expect(selected).toBeChecked();
    await expect(
      review.getByRole("checkbox", { name: "Private finance tracker" }),
    ).toHaveCount(0);
    await openReviewStep(review, "Give it to your AI");
    expect(
      (await downloadReviewJson(page, review)).json.additionalCareerDetails[0]
        .entryId,
    ).toBe("release_dashboard");

    await remove("release_dashboard");
    await expect(
      review.getByText("This review is no longer available"),
    ).toBeVisible();
    await expect(review.getByRole("button", { name: /^Download/ })).toHaveCount(
      0,
    );
    await expect(
      review.getByRole("button", { name: "What you’re sharing" }),
    ).toHaveCount(0);
    await writer
      .getByRole("button", { name: "Undo", exact: true })
      .first()
      .click();
    await expect(
      review.getByText("This review is no longer available"),
    ).toBeVisible();
    await expect(review.getByRole("button", { name: /^Download/ })).toHaveCount(
      0,
    );
  } finally {
    await writer.close();
  }
});

test("opens archived records through direct links, reload and Back/Forward, and restores them independently", async ({
  page,
}) => {
  await page.goto("/app");
  await expect(
    page.getByRole("heading", { name: /^Career details/ }),
  ).toBeVisible();
  await installHarness(page);
  const ids = await page.evaluate(async () => {
    const { CareerController, createEntry } = window.careerHarness;
    const owner = new CareerController();
    await owner.initialize();
    const section = owner.getSnapshot().head!.document.sections[0];
    const active = { ...createEntry(section.kind), name: "Active record" };
    const archived = { ...createEntry(section.kind), name: "Archived record" };
    await owner.command(`new-entry/${section.id}/${active.id}`, active);
    await owner.command(`new-entry/${section.id}/${archived.id}`, archived);
    await owner.setRecordArchived({ kind: "entry", id: archived.id }, true);
    await owner.setRecordArchived({ kind: "section", id: section.id }, true);
    await owner.dispose();
    return { section: section.id, active: active.id, archived: archived.id };
  });
  await page.goto(`/app/entry/${ids.active}`);
  const form = page.getByRole("region", { name: "Editing form" });
  const nav = page.getByRole("navigation", { name: "Workspace navigation" });
  const row = nav.locator(`[data-career-row="${ids.section}"]`);
  await expect(row).toContainText("Archived");
  await expect(
    form.getByRole("button", { name: "Restore section to edit" }),
  ).toBeVisible();
  await expect(
    page.getByRole("checkbox", { name: "Include archived entries" }),
  ).not.toBeChecked();
  await page.reload();
  await expect(row).toContainText("Archived");
  await page
    .getByRole("checkbox", { name: "Include archived entries" })
    .check();
  await page
    .getByRole("button", { name: "Archived record", exact: false })
    .filter({ hasText: "Archived record" })
    .click();
  await expect(page).toHaveURL(new RegExp(`/entry/${ids.archived}$`));
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/entry/${ids.active}$`));
  await page.goForward();
  await expect(page).toHaveURL(new RegExp(`/entry/${ids.archived}$`));
  await form.getByRole("button", { name: "Restore section to edit" }).click();
  await expect(
    form.getByRole("button", { name: "Restore entry to edit" }),
  ).toBeVisible();
  await expect(
    form.getByRole("textbox", { name: "Title", exact: true }),
  ).toBeDisabled();
  await form.getByRole("button", { name: "Restore entry to edit" }).click();
  await expect(
    form.getByRole("textbox", { name: "Title", exact: true }),
  ).toBeEnabled();
});

test.describe("touch archive and delete", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test("keeps the drawer open for in-place Archive, Restore, and Delete", async ({
    page,
  }) => {
    await page.goto("/app");
    const nav = page.locator('[data-mobile="true"][data-sidebar="sidebar"]');
    await page.getByRole("button", { name: "Expand sidebar" }).tap();
    await nav.getByRole("button", { name: "Actions for Experience" }).tap();
    await page.getByRole("menuitem", { name: "Archive section" }).tap();
    await expect(
      nav.getByRole("button", { name: "Experience Archived", exact: true }),
    ).toBeFocused();
    await nav.getByRole("button", { name: "Actions for Experience" }).tap();
    await page
      .getByRole("menuitem", { name: "Restore section", exact: true })
      .tap();
    await expect(
      nav.getByRole("button", { name: "Experience", exact: true }),
    ).toBeFocused();
    await nav.getByRole("button", { name: "Actions for Experience" }).tap();
    await page.getByRole("menuitem", { name: "Delete section" }).tap();
    const review = page.getByRole("alertdialog");
    await expect(review.getByRole("button", { name: "Cancel" })).toBeFocused();
    await review
      .getByRole("button", { name: "Delete section", exact: true })
      .tap();
    await expect(nav).toBeVisible();
    await expect(
      nav.getByRole("button", { name: "Projects", exact: true }),
    ).toBeFocused();
    await nav.getByRole("button", { name: "Projects", exact: true }).tap();
    await expect(
      page.getByRole("heading", { name: "Projects", exact: true }),
    ).toBeVisible();
    const deletedUrl = page.url();
    await page.getByRole("button", { name: "Expand sidebar" }).tap();
    await nav.getByRole("button", { name: "Actions for Projects" }).tap();
    await page.getByRole("menuitem", { name: "Delete section" }).tap();
    await review
      .getByRole("button", { name: "Delete section", exact: true })
      .tap();
    await expect(nav).toBeHidden();
    await expect(
      page.getByRole("heading", { name: /^Career details/ }),
    ).toBeFocused();
    await page.goBack();
    await page.goForward();
    await expect(page).toHaveURL(/\/app$/);
    await page.goto(deletedUrl);
    await expect(
      page.getByRole("heading", { name: "Record unavailable" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Draft recovery" }).tap();
    await expect(
      page.getByRole("region", { name: "Unsaved drafts" }),
    ).toBeVisible();
  });
});

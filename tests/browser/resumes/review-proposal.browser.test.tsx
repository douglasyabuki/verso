import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, render } from "vitest-browser-react";

import { CareerWorkspace } from "@/components/career/career-workspace";
import {
  exportResumeReview,
  prepareResumeReview,
} from "@/lib/career/resume-review";
import { CareerController } from "@/stores/career/controller";
import { openCareerStorage } from "@/stores/career/persistence";
import { resumeReviewWorkspace } from "@/tests/fixtures/resume-review";
import { deleteLocalDatabase } from "@/tests/support/browser/career";

const controllers: CareerController[] = [];
const initialUrl = window.location.href;
const wording = "resume-wording/software_engineer";
const layout = "resume-layout/software_engineer";
const content = "resume-content/software_engineer";
const original = "Automated deployment checks with GitHub Actions.";
const replacement = {
  area: "Wording",
  operation: "replace",
  target: { fieldId: "deployment_checks" },
  before: original,
  after: "Used GitHub Actions to automate deployment checks.",
  reason: "Emphasize automated checks.",
};
const removal = {
  area: "Wording",
  operation: "useCareerWording",
  target: { fieldId: "experience" },
  before: "Experience",
  after: "Experience",
  reason: "Reuse the shared heading.",
};

afterEach(async () => {
  for (const controller of controllers)
    await expect.poll(() => controller.getSnapshot().saving).toBe(false);
  await cleanup();
  await Promise.all(controllers.map((controller) => controller.dispose()));
  controllers.length = 0;
  await deleteLocalDatabase();
  window.history.replaceState({}, "", initialUrl);
});

async function owner() {
  const controller = new CareerController();
  controllers.push(controller);
  await controller.initialize();
  return controller;
}

async function workspace(
  scope: string,
  prepare?: (
    resume: ReturnType<typeof resumeReviewWorkspace>["resume"],
  ) => void,
) {
  const { document, resume } = resumeReviewWorkspace();
  prepare?.(resume);
  resume.overrides.experience = "Experience";
  const storage = await openCareerStorage();
  try {
    await storage.load(document);
  } finally {
    storage.close();
  }
  const controller = await owner();
  window.history.replaceState({}, "", `?scope=${scope}`);
  await render(<CareerWorkspace controller={controller} />);
  return { controller, resume, document };
}

const dialog = () =>
  page.getByRole("dialog", { name: "Import review proposals" });
const stage = () =>
  dialog().getByRole("button", { name: "Stage selected in Wording" });
const row = (name: RegExp) => dialog().getByRole("region", { name });
const select = (name: RegExp) =>
  row(name).getByRole("checkbox", { name: "Select suggestion" });

async function openProposal() {
  await page
    .getByRole("main")
    .getByRole("button", { name: "Actions for Software Engineer", exact: true })
    .click();
  await page
    .getByRole("menuitem", { name: "Import review proposals", exact: true })
    .click();
}

async function upload(edits: unknown[], language?: string) {
  const json = JSON.stringify({
    format: "verso.review-proposal",
    schemaVersion: 1,
    resumeId: "software_engineer",
    baseRevision: 1,
    reviewId: "test",
    language,
    edits,
  });
  await expect.element(dialog()).toBeVisible();
  await userEvent.upload(
    dialog().element().querySelector<HTMLInputElement>('input[type="file"]')!,
    new File([json], "proposal.json", { type: "application/json" }),
  );
}

it("reviews mixed rows locally, requires the exact language tag, and confirms each legacy override change", async () => {
  const { controller } = await workspace(wording);
  await openProposal();
  await upload([{ ...replacement, beforeSource: "custom" }], "en");
  await expect
    .element(dialog().getByText(/must match the resume’s full tag, en-US/))
    .toBeVisible();
  await expect.element(stage()).toBeDisabled();

  await upload([
    replacement,
    removal,
    { ...replacement, field: "unknown" },
    {
      area: "Content & order",
      operation: "include",
      target: { sectionId: "projects", entryId: "release_dashboard" },
      location: "Projects › Release dashboard",
      before: false,
      after: true,
      reason: "Adds a dashboard.",
    },
  ]);
  await expect
    .element(dialog().getByText("Manual recommendation"))
    .toBeVisible();
  await expect.element(dialog().getByText("Invalid edit")).toBeVisible();
  await expect.element(dialog().getByText("Unknown").first()).toBeVisible();
  await expect.element(select(/Achievement 1/)).toBeDisabled();
  await dialog()
    .getByRole("checkbox", {
      name: "I confirm the proposed wording is for en-US",
    })
    .click();
  await expect.element(select(/Achievement 1/)).toBeDisabled();
  await expect.element(select(/Required headings.*Experience/)).toBeDisabled();
  await dialog()
    .getByRole("checkbox", { name: "Confirm replacing this override" })
    .click();
  await expect.element(select(/Achievement 1/)).toBeEnabled();
  await expect.element(select(/Required headings.*Experience/)).toBeDisabled();
  await dialog()
    .getByRole("checkbox", { name: "Confirm removing this override" })
    .click();
  await expect.element(select(/Required headings.*Experience/)).toBeEnabled();
  await expect.element(stage()).toBeDisabled();
  await select(/Achievement 1/).click();
  await select(/Required headings.*Experience/).click();
  await stage().click();
  await expect.element(dialog()).not.toBeInTheDocument();
  const snapshot = controller.getSnapshot();
  expect(snapshot.draft?.values).toEqual({
    deployment_checks: replacement.after,
  });
  expect(snapshot.head?.document.resumes[0].overrides).toEqual({
    deployment_checks: original,
    experience: "Experience",
  });
});

it("keeps legacy confirmation after an unrelated Save and clears it when the displayed values change", async () => {
  const { controller, document, resume } = await workspace(wording);
  const writer = await owner();
  await openProposal();
  await upload([replacement, removal], "en-US");
  const replace = () =>
    dialog().getByRole("checkbox", { name: "Confirm replacing this override" });
  const remove = () =>
    dialog().getByRole("checkbox", { name: "Confirm removing this override" });
  await replace().click();
  await remove().click();
  const revision = controller.getSnapshot().head!.revision;
  expect(
    await writer.command(layout, { ...resume.layout, marginTop: 30 }),
  ).toBe(true);
  await controller.refresh();
  await expect
    .element(dialog().getByText(new RegExp(`Saved revision ${revision + 1} ·`)))
    .toBeVisible();
  await expect.element(replace()).toBeChecked();
  await expect.element(remove()).toBeChecked();

  expect(
    await writer.command(wording, {
      ...resume.overrides,
      deployment_checks: "Changed override",
    }),
  ).toBe(true);
  await controller.refresh();
  await expect
    .element(row(/Achievement 1/).getByText("Stale", { exact: true }))
    .toBeVisible();
  expect(await writer.command(wording, resume.overrides)).toBe(true);
  await controller.refresh();
  await expect.element(replace()).not.toBeChecked();
  await expect.element(remove()).toBeChecked();

  const section = document.sections[0];
  const properties = {
    id: section.id,
    name: section.name,
    kind: section.kind,
    icon: section.icon,
    archived: section.archived,
    heading: section.heading,
  };
  expect(
    await writer.command("section/experience", {
      ...properties,
      heading: { "en-US": "Work history" },
    }),
  ).toBe(true);
  await controller.refresh();
  await expect
    .element(
      row(/Required headings.*Experience/).getByText("Stale", { exact: true }),
    )
    .toBeVisible();
  expect(await writer.command("section/experience", properties)).toBe(true);
  await controller.refresh();
  await expect.element(remove()).not.toBeChecked();
});

it("merges only a selected alternative into the same draft and protects locally edited fields", async () => {
  const { controller, resume, document } = await workspace(wording);
  const name = document.profile.fields[0].id;
  controller.change({
    ...resume.overrides,
    [name]: "Draft Alex Morgan",
    experience: "Local history",
  });
  const before = controller.getSnapshot().draft!;
  await openProposal();
  await upload(
    [
      { ...replacement, beforeSource: "custom" },
      {
        ...replacement,
        beforeSource: "custom",
        after: "Automated deployment validation.",
        reason: "Alternate rewrite.",
      },
      { ...removal, beforeSource: "custom" },
    ],
    "en-US",
  );
  const first = select(/Achievement 1/).nth(0);
  const second = select(/Achievement 1/).nth(1);
  await expect
    .element(dialog().getByText("Edited in your draft"))
    .toBeVisible();
  await expect.element(dialog().getByText("Local history")).toBeVisible();
  await first.click();
  await second.click();
  await expect.element(first).not.toBeChecked();
  await stage().click();
  await expect.element(dialog()).not.toBeInTheDocument();
  expect(controller.getSnapshot().draft).toMatchObject({
    draftId: before.draftId,
    draftVersion: before.draftVersion + 1,
    values: {
      [name]: "Draft Alex Morgan",
      experience: "Local history",
      deployment_checks: "Automated deployment validation.",
    },
  });
});

it("keeps the dirty editor and selected proposals when Keep editing is chosen", async () => {
  const { controller, resume } = await workspace(layout);
  controller.change({ ...resume.layout, marginTop: 30 });
  const before = controller.getSnapshot().draft;
  await openProposal();
  await upload([{ ...replacement, beforeSource: "custom" }], "en-US");
  await select(/Achievement 1/).click();
  await stage().click();
  const confirmation = page.getByRole("dialog", {
    name: "Unsaved form",
    exact: true,
  });
  await expect
    .element(confirmation.getByRole("button", { name: "Save and go" }))
    .toBeVisible();
  await confirmation.getByRole("button", { name: "Keep editing" }).click();
  expect(controller.getSnapshot().draft).toEqual(before);
  await page.getByRole("button", { name: "Return to review proposal" }).click();
  await expect.element(select(/Achievement 1/)).toBeChecked();
  await stage().click();
  await confirmation.getByRole("button", { name: "Save and go" }).click();
  await expect.element(dialog()).not.toBeInTheDocument();
  await expect.poll(() => controller.getSnapshot().draft?.scope).toBe(wording);
  expect(
    controller.getSnapshot().head?.document.resumes[0].layout.marginTop,
  ).toBe(30);
  expect(controller.getSnapshot().draft?.values).toMatchObject({
    deployment_checks: replacement.after,
  });
});

it("stages approved Content & order beside other draft edits and keeps the files for the next editor", async () => {
  const { controller, resume } = await workspace(content, (resume) => {
    resume.selection.push({
      sectionId: "projects",
      hidden: true,
      entryIds: ["private_project"],
      fieldIds: ["private_project_title"],
      achievementIds: ["private_project_detail"],
      linkIds: [],
    });
  });
  const writer = await owner();
  const head = controller.getSnapshot().head!;
  const json = exportResumeReview(
    prepareResumeReview(head.document, resume.id, head.revision)!,
    head.revision,
    "test",
    new Set(["release_dashboard"]),
    false,
    true,
    "context",
  );
  const choice = {
    area: "Content & order",
    operation: "include",
    before: false,
    after: true,
    reason: "Relevant.",
  };
  const edits = [
    { ...choice, target: { sectionId: "projects" } },
    {
      ...choice,
      target: { sectionId: "projects", entryId: "release_dashboard" },
    },
    {
      ...choice,
      operation: "move",
      target: { sectionId: "skills", entryId: "postgresql" },
      before: { afterId: "typescript", beforeId: null },
      after: { afterId: null },
    },
    { ...replacement, beforeSource: "custom" },
    { ...choice, before: true, target: { sectionId: "projects" } },
  ];
  await openProposal();
  await expect.element(dialog()).toBeVisible();
  const inputs = () =>
    dialog().element().querySelectorAll<HTMLInputElement>("input[type=file]");
  const file = (value: unknown, name: string) =>
    new File([JSON.stringify(value)], name, { type: "application/json" });
  const envelope = {
    format: "verso.review-proposal",
    schemaVersion: 1,
    resumeId: resume.id,
    language: "en-US",
    baseRevision: head.revision,
    reviewId: "test",
    selectionContextId: "context",
    edits,
  };
  await userEvent.upload(inputs()[0], file(envelope, "proposal.json"));
  await expect
    .element(dialog().getByText("Manual recommendation").first())
    .toBeVisible();
  await userEvent.upload(
    inputs()[1],
    file(
      { ...json, review: { ...json.review, selectionContextId: "other" } },
      "other.json",
    ),
  );
  await expect
    .element(dialog().getByText(/different selection context ID/))
    .toBeVisible();
  await userEvent.upload(inputs()[1], file(json, "original.json"));
  await expect
    .element(dialog().getByText("Does not match original review"))
    .toBeVisible();

  const stageContent = () =>
    dialog().getByRole("button", { name: "Stage selected in Content & order" });
  const section = row(/order › Projects$/).first();
  const approve = section.getByRole("checkbox", { name: "Select suggestion" });
  const project = row(/› Release dashboard$/);
  await expect
    .element(section.getByText(/Private detail sentinel/))
    .toBeVisible();
  await project.getByRole("checkbox", { name: "Select suggestion" }).click();
  await expect
    .element(project.getByText(/Approve the inclusion of “Projects” too/))
    .toBeVisible();
  await expect.element(stageContent()).toBeDisabled();
  await approve.click();
  await select(/› PostgreSQL$/).click();
  await select(/Achievement 1/).click();
  await expect.element(stageContent()).toBeEnabled();

  expect(
    await writer.command(layout, { ...resume.layout, marginTop: 30 }),
  ).toBe(true);
  await controller.refresh();
  await expect.element(approve).toBeChecked();
  const selection = structuredClone(
    writer.getSnapshot().head!.document.resumes[0].selection,
  );
  selection.at(-1)!.achievementIds = [];
  expect(
    await writer.command(content, {
      selection,
      profileSelection: resume.profileSelection,
      summaryIncluded: resume.summaryIncluded,
    }),
  ).toBe(true);
  await controller.refresh();
  await expect.element(approve).not.toBeChecked();
  await expect.element(select(/› PostgreSQL$/)).toBeChecked();
  await approve.click();
  await stageContent().click();
  await expect.element(dialog()).not.toBeInTheDocument();
  await expect.poll(() => controller.getSnapshot().draft?.scope).toBe(content);
  const values = controller.getSnapshot().draft!.values as typeof resume;
  expect(
    values.selection.find(({ sectionId }) => sectionId === "projects"),
  ).toMatchObject({
    hidden: false,
    entryIds: ["private_project", "release_dashboard"],
  });
  expect(
    values.selection.find(({ sectionId }) => sectionId === "skills")?.entryIds,
  ).toEqual(["postgresql", "typescript"]);
  expect(controller.getSnapshot().head!.document.resumes[0].selection).toEqual(
    selection,
  );

  await page.getByRole("button", { name: "Return to review proposal" }).click();
  await expect.element(select(/Achievement 1/)).toBeChecked();
  await expect
    .element(row(/› PostgreSQL$/).getByText("Edited in your draft"))
    .toBeVisible();
  await stage().click();
  await page
    .getByRole("dialog", { name: "Unsaved form", exact: true })
    .getByRole("button", { name: "Save and go" })
    .click();
  await expect.poll(() => controller.getSnapshot().draft?.scope).toBe(wording);
  expect(controller.getSnapshot().draft?.values).toMatchObject({
    deployment_checks: replacement.after,
  });
  await page.getByRole("button", { name: "Return to review proposal" }).click();
  await expect
    .element(row(/› PostgreSQL$/).getByText("Already applied"))
    .toBeVisible();
});

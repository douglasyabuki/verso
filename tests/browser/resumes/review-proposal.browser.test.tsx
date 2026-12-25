import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, render } from "vitest-browser-react";

import { CareerWorkspace } from "@/components/career/career-workspace";
import { reviewRecordDeletion } from "@/lib/career/record-deletion";
import {
  exportResumeReview,
  prepareResumeReview,
} from "@/lib/career/resume-review";
import { CareerController } from "@/stores/career/controller";
import { openCareerStorage } from "@/stores/career/persistence";
import {
  bilingualReviewWorkspace,
  resumeReviewWorkspace,
} from "@/tests/fixtures/resume-review";
import { deleteLocalDatabase } from "@/tests/support/browser/career";
import type { CareerEntry } from "@/types-and-constants/career";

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
  await page.viewport(414, 896);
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
  fixture: () => ReturnType<
    typeof resumeReviewWorkspace
  > = resumeReviewWorkspace,
) {
  const { document, resume } = fixture();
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
    .getByRole("button", { name: "Actions for Software Engineer", exact: true })
    .last()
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

async function uploadBoth(
  { controller, resume }: Awaited<ReturnType<typeof workspace>>,
  edits: unknown[],
) {
  const head = controller.getSnapshot().head!;
  const json = exportResumeReview(
    prepareResumeReview(head.document, resume.id, head.revision)!,
    head.revision,
    "test",
    new Set(),
    false,
    true,
    "context",
  );
  const proposal = {
    format: "verso.review-proposal",
    schemaVersion: 1,
    resumeId: resume.id,
    language: "en-US",
    baseRevision: head.revision,
    reviewId: "test",
    selectionContextId: "context",
    edits,
  };
  await openProposal();
  await expect.element(dialog()).toBeVisible();
  for (const [index, value] of [proposal, json].entries())
    await userEvent.upload(
      dialog().element().querySelectorAll<HTMLInputElement>("input[type=file]")[
        index
      ],
      new File([JSON.stringify(value)], "review.json", {
        type: "application/json",
      }),
    );
}

it("stages selected Layout controls beside other draft edits and opens the page-break setting", async () => {
  const opened = await workspace(layout);
  const { controller, resume } = opened;
  controller.change({ ...resume.layout, marginTop: 30 });
  const edit = (target: object, before: unknown, after: unknown) => ({
    area: "Layout",
    operation: "setLayout",
    target,
    before,
    after,
    reason: "Fit more on the page.",
  });
  await uploadBoth(opened, [
    edit(
      { settingKey: "pageBreaks", sectionId: "education" },
      "automatic",
      "section",
    ),
    edit({ settingKey: "marginLeft", unit: "mm" }, 35, 20),
    edit({ settingKey: "marginLeft", unit: "mm" }, 35, 25),
    edit({ settingKey: "marginTop", unit: "mm" }, resume.layout.marginTop, 12),
  ]);
  await expect
    .element(row(/Top margin/).getByText("Edited in your draft"))
    .toBeVisible();
  await expect.element(row(/Top margin/).getByText("30 mm")).toBeVisible();
  await select(/Page breaks/).click();
  await select(/Left margin/)
    .nth(0)
    .click();
  await select(/Left margin/)
    .nth(1)
    .click();
  await expect.element(select(/Left margin/).nth(0)).not.toBeChecked();
  await dialog()
    .getByRole("button", { name: "Stage selected in Layout" })
    .click();
  await expect.element(dialog()).not.toBeInTheDocument();
  expect(controller.getSnapshot().draft?.values).toMatchObject({
    marginTop: 30,
    marginLeft: 25,
    marginRight: 35,
    entryLayouts: { sections: [{ sectionId: "education", keep: "section" }] },
  });
  expect(
    controller.getSnapshot().head?.document.resumes[0].layout.marginLeft,
  ).toBe(35);
  await expect
    .poll(() => document.activeElement?.getAttribute("data-preview-field"))
    .toBe("pageBreaks/education");
});

it("confirms shared edits against every resume and asks again when the impact changes", async () => {
  // The sidebar offers the resume's actions while a Career details editor is open.
  await page.viewport(1280, 900);
  const opened = await workspace(
    "entry/release_dashboard",
    undefined,
    bilingualReviewWorkspace,
  );
  const { controller } = opened;
  const writer = await owner();
  const entry = structuredClone(
    controller.getSnapshot().draft!.values,
  ) as CareerEntry;
  entry.fields.find(({ key }) => key === "title")!.wording["en-US"] =
    "Deploy dashboard";
  controller.change(entry);
  const target = {
    sectionId: "projects",
    entryId: "release_dashboard",
    fieldId: "release_dashboard_link",
  };
  const edit = (target: object, before: string, after: string) => ({
    area: "Career details",
    operation: "replace",
    target,
    before,
    after,
    reason: "Use the current address.",
  });
  await uploadBoth(opened, [
    edit(
      { ...target, property: "url" },
      "https://example.org/release-dashboard",
      "https://example.org/dashboard",
    ),
    edit({ ...target, property: "shared" }, "Repository", "Source code"),
    edit(
      { sectionId: "experience", fieldId: "experience" },
      "Experience",
      "Work",
    ),
  ]);
  await select(/Destination$/).click();
  await expect.element(select(/Section heading$/)).toBeDisabled();
  await select(/Label$/).click();

  const effects = (name: string) =>
    dialog().getByRole("region", { name, exact: true });
  const drafted = effects("Already in your draft");
  await expect
    .element(drafted.getByText(/Deploy dashboard/).last())
    .toBeVisible();
  expect(drafted.element().textContent).toContain("Software Engineer · en-US");
  expect(drafted.element().textContent).not.toMatch(/Engenharia|Source code/);
  const added = effects("Added by this proposal").element().textContent;
  expect(added).toContain("Software Engineer · en-US");
  expect(added).toContain("Engenharia de Software · pt-BR");
  expect(added).toContain("Kept by this resume’s override");
  expect(added).toContain("Código do painel");
  expect(added).not.toContain("Deploy dashboard");
  const save = effects("What Save will change").element().textContent;
  expect(save).toContain("Deploy dashboard");
  expect(save).toContain("Source code");
  expect(save).toContain("https://example.org/dashboard");

  const stageCareer = dialog().getByRole("button", {
    name: "Stage selected in Career details",
  });
  const confirm = dialog().getByRole("checkbox", {
    name: "I reviewed what Save will change",
  });
  await expect.element(stageCareer).toBeDisabled();
  await confirm.click();
  // Another tab drops the override after confirmation, just before staging rechecks.
  const refresh = controller.refresh.bind(controller);
  controller.refresh = async () => {
    controller.refresh = refresh;
    expect(await writer.command("resume-wording/engenharia", {})).toBe(true);
    return refresh();
  };
  await stageCareer.click();
  await expect
    .element(dialog().getByText(/impact on your resumes changed/))
    .toBeVisible();
  await expect.element(confirm).not.toBeChecked();
  await expect.element(stageCareer).toBeDisabled();
  expect(controller.getSnapshot().draft?.values).toEqual(entry);
  expect(effects("Added by this proposal").element().textContent).not.toContain(
    "Código do painel",
  );

  await confirm.click();
  await stageCareer.click();
  await expect.element(dialog()).not.toBeInTheDocument();
  const staged = controller.getSnapshot().draft!.values as CareerEntry;
  expect(staged.fields).toEqual(entry.fields);
  expect(staged.links).toMatchObject([
    {
      url: "https://example.org/dashboard",
      label: { "en-US": "Source code", "pt-BR": "Repositório" },
    },
  ]);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => controller.isDirty()).toBe(false);
  await page.getByRole("button", { name: "Return to review proposal" }).click();
  await expect
    .element(row(/Destination$/).getByText("Already applied"))
    .toBeVisible();
  await expect.element(select(/Section heading$/)).toBeEnabled();
});

it("shows a new PDF blocker and withdraws edits to omitted, archived, and deleted records", async () => {
  await page.viewport(1280, 900);
  const opened = await workspace(
    "resume-overview/software_engineer",
    undefined,
    bilingualReviewWorkspace,
  );
  const { controller } = opened;
  const writer = await owner();
  const edit = (fieldId: string, before: string, after: string) => ({
    area: "Career details",
    operation: "replace",
    target: { fieldId },
    before,
    after,
    reason: "Correct the shared value.",
  });
  await uploadBoth(opened, [
    edit("release_dashboard_title", "Release dashboard", ""),
    edit("release_dashboard_technologies", "TypeScript, PostgreSQL", "Rust"),
  ]);
  const omitted = dialog().getByRole("region").filter({
    hasText: "The original review does not include this record.",
  });
  await expect
    .element(omitted.getByText("Manual recommendation"))
    .toBeVisible();
  await select(/Release dashboard › Title$/).click();
  const save = dialog().getByRole("region", {
    name: "What Save will change",
    exact: true,
  });
  await expect.element(save.getByText("PDF will be blocked")).toBeVisible();
  await expect.element(save.getByText("New PDF issue")).toBeVisible();
  await expect
    .element(dialog().getByText("No unsaved edits in", { exact: false }))
    .toBeVisible();
  await dialog()
    .getByRole("checkbox", { name: "I reviewed what Save will change" })
    .click();
  const stageCareer = dialog().getByRole("button", {
    name: "Stage selected in Career details",
  });
  await expect.element(stageCareer).toBeEnabled();

  const entry = { kind: "entry", id: "release_dashboard" } as const;
  expect(await writer.setRecordArchived(entry, true)).toBe(true);
  await controller.refresh();
  await expect
    .element(
      dialog()
        .getByText(/This entry is archived. Restore it/)
        .first(),
    )
    .toBeVisible();
  await expect.element(stageCareer).toBeDisabled();

  const { request, impact, inverse } = (await reviewRecordDeletion(
    writer.getSnapshot().head!,
    entry,
    crypto.randomUUID(),
  ))!;
  expect(
    await writer.deleteCareerRecord({
      request,
      sectionId: impact.sectionId,
      inverse: request.undo ? inverse : undefined,
    }),
  ).toBe("committed");
  await controller.refresh();
  await expect
    .element(dialog().getByText("This record was deleted.").first())
    .toBeVisible();
  await expect.element(stageCareer).toBeDisabled();
});

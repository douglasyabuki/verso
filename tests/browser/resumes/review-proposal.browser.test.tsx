import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, render } from "vitest-browser-react";

import { CareerWorkspace } from "@/components/career/career-workspace";
import {
  entryArrangements,
  setFieldColor,
  setFieldWeight,
} from "@/lib/career/entry-layout";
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
import { REVIEW_AREAS } from "@/types-and-constants/resume-review";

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
  page.getByRole("dialog", { name: "Review a resume with AI", exact: true });
const step = (name: string) =>
  dialog()
    .getByRole("navigation", { name: "Review steps" })
    .getByRole("button", { name });
const proposalFile = () =>
  dialog().getByLabelText("Or choose the proposal file");
const originalFile = () => dialog().getByLabelText("Original review JSON");
const stage = () =>
  dialog().getByRole("button", { name: "Stage selected in Wording" });
const tab = (name: string) => dialog().getByRole("tab", { name });
const selectAll = (name: string | RegExp = "Select all") =>
  dialog().getByRole("checkbox", { name, exact: name === "Select all" });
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
  await step("Add the proposal").click();
  await userEvent.upload(
    proposalFile(),
    new File([json], "proposal.json", { type: "application/json" }),
  );
  // Suggestions outside Wording wait for the original review.
  await expect
    .element(dialog().getByText(/Proposal added|Review test ·/))
    .toBeVisible();
  await step("Review and stage").click();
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
  await expect.element(tab("Layout")).not.toBeInTheDocument();
  await tab("Content & order").click();
  await expect
    .element(dialog().getByText("Manual recommendation"))
    .toBeVisible();
  await expect.element(stage()).not.toBeInTheDocument();
  await tab("Other").click();
  await expect.element(dialog().getByText("Invalid edit")).toBeVisible();
  await expect
    .element(dialog().getByRole("button", { name: /^Stage selected/ }))
    .not.toBeInTheDocument();
  await tab("Wording").click();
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
  // Select all skips what still needs a confirmation.
  await selectAll().click();
  await expect.element(select(/Achievement 1/)).toBeChecked();
  await expect
    .element(dialog().getByText("1 of 2 selected · 1 needs confirmation"))
    .toBeVisible();
  await selectAll().click();
  await expect.element(select(/Achievement 1/)).not.toBeChecked();
  await dialog()
    .getByRole("checkbox", { name: "Confirm removing this override" })
    .click();
  await expect.element(select(/Required headings.*Experience/)).toBeEnabled();
  await expect.element(stage()).toBeDisabled();
  await select(/Achievement 1/).click();
  await expect.element(selectAll()).toHaveAttribute("aria-checked", "mixed");
  await selectAll().click();
  await expect.element(select(/Required headings.*Experience/)).toBeChecked();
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

it("keeps the current proposal when another file fails, until the failure is dismissed", async () => {
  await workspace(wording);
  await openProposal();
  await upload([replacement], "en-US");
  await step("Add the proposal").click();
  await userEvent.upload(
    proposalFile(),
    new File(["{"], "broken.json", { type: "application/json" }),
  );
  await expect.element(dialog().getByRole("alert")).toBeVisible();
  await expect.element(dialog().getByText(/Proposal added/)).toBeVisible();
  await dialog().getByRole("button", { name: "Dismiss broken.json" }).click();
  await expect.element(dialog().getByRole("alert")).not.toBeInTheDocument();
  await expect.element(dialog().getByText(/Proposal added/)).toBeVisible();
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
  const blocked = () =>
    dialog().getByRole("button", { name: /^Can’t be staged now/ });
  await blocked().click();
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
  await blocked().click();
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
  await dialog()
    .getByRole("button", { name: "Can’t be staged now (1)" })
    .click();
  await expect
    .element(dialog().getByText("Edited in your draft"))
    .toBeVisible();
  await expect.element(dialog().getByText("Local history")).toBeVisible();
  await first.click();
  await second.click();
  await expect.element(first).not.toBeChecked();
  // One choice per field already selects everything, so clear and reselect.
  await expect.element(selectAll()).toBeChecked();
  await selectAll().click();
  await expect.element(second).not.toBeChecked();
  await selectAll().click();
  await expect.element(first).toBeChecked();
  await expect.element(second).not.toBeChecked();
  await second.click();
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

it("shows the draft instead of inherited wording the draft already replaces", async () => {
  const { controller, resume, document } = await workspace(wording);
  const field = document.profile.fields[0].id;
  controller.change({ ...resume.overrides, [field]: "Draft Alex Morgan" });
  await openProposal();
  await upload(
    [
      {
        ...replacement,
        target: { fieldId: field },
        before: "Alex Morgan",
        beforeSource: "inherited",
        after: "Alex M.",
      },
    ],
    "en-US",
  );
  const card = row(/Full name/);
  await expect.element(card.getByText("Draft Alex Morgan")).toBeVisible();
  await expect.element(card.getByText("Edited in your draft")).toBeVisible();
  expect(card.element().textContent).not.toMatch(/Inherited|Current/);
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
  await page.getByRole("button", { name: "Return to AI review" }).click();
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
    REVIEW_AREAS,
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
  await userEvent.upload(proposalFile(), file(envelope, "proposal.json"));
  await expect.element(originalFile()).toBeVisible();
  await dialog().getByRole("button", { name: "Review suggestions" }).click();
  await tab("Content & order").click();
  await expect
    .element(dialog().getByText("Manual recommendation").first())
    .toBeVisible();
  await dialog().getByRole("button", { name: "Add original JSON" }).click();
  await userEvent.upload(
    originalFile(),
    file(
      { ...json, review: { ...json.review, selectionContextId: "other" } },
      "other.json",
    ),
  );
  await expect
    .element(dialog().getByText(/different selection context ID/))
    .toBeVisible();
  await userEvent.upload(originalFile(), file(json, "original.json"));
  await dialog()
    .getByRole("button", { name: "Can’t be staged now (1)" })
    .click();
  await expect
    .element(dialog().getByText("Does not match original review"))
    .toBeVisible();

  const stageContent = () =>
    dialog().getByRole("button", { name: "Stage selected in Content & order" });
  const section = row(/^Projects$/).first();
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
  await tab("Wording").click();
  await select(/Achievement 1/).click();
  await tab("Content & order").click();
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

  await page.getByRole("button", { name: "Return to AI review" }).click();
  await expect
    .element(row(/› PostgreSQL$/).getByText("Edited in your draft"))
    .toBeVisible();
  await tab("Wording").click();
  await expect.element(select(/Achievement 1/)).toBeChecked();
  await stage().click();
  await page
    .getByRole("dialog", { name: "Unsaved form", exact: true })
    .getByRole("button", { name: "Save and go" })
    .click();
  await expect.poll(() => controller.getSnapshot().draft?.scope).toBe(wording);
  expect(controller.getSnapshot().draft?.values).toMatchObject({
    deployment_checks: replacement.after,
  });
  await page.getByRole("button", { name: "Return to AI review" }).click();
  await tab("Content & order").click();
  await expect
    .element(row(/› PostgreSQL$/).getByText("Already applied"))
    .toBeVisible();
});

async function uploadBoth(
  { controller, resume }: Awaited<ReturnType<typeof workspace>>,
  edits: unknown[],
  shared: string[] = [],
  parts: object = {},
) {
  const head = controller.getSnapshot().head!;
  const json = exportResumeReview(
    prepareResumeReview(head.document, resume.id, head.revision)!,
    head.revision,
    "test",
    new Set(shared),
    false,
    true,
    "context",
    REVIEW_AREAS,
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
    questions: ["Did the checks reduce failed releases?"],
    ...parts,
  };
  await openProposal();
  await expect.element(dialog()).toBeVisible();
  for (const [input, value] of [
    [proposalFile, proposal],
    [originalFile, json],
  ] as const)
    await userEvent.upload(
      input(),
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
  await dialog()
    .getByRole("button", { name: "Can’t be staged now (1)" })
    .click();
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

it("stages a built-in arrangement and opens it for the section", async () => {
  const opened = await workspace(layout);
  const { controller } = opened;
  const [preset] = entryArrangements("education").choices;
  await uploadBoth(opened, [
    {
      area: "Layout",
      operation: "setLayout",
      target: { settingKey: "arrangements", sectionId: "education" },
      before: "standard",
      after: preset.id,
      reason: "Save a line per entry.",
    },
  ]);
  await expect
    .element(row(/Arrangement/).getByText(preset.label, { exact: true }))
    .toBeVisible();
  await select(/Arrangement/).click();
  await dialog()
    .getByRole("button", { name: "Stage selected in Layout" })
    .click();
  await expect.element(dialog()).not.toBeInTheDocument();
  expect(controller.getSnapshot().draft?.values).toMatchObject({
    entryLayouts: {
      sections: [{ sectionId: "education", rule: preset.rule }],
    },
  });
  await expect
    .poll(() => document.activeElement?.getAttribute("data-preview-field"))
    .toBe("arrangements/education");
});

it("replaces a custom style only after its own confirmation and keeps other styles", async () => {
  await page.viewport(1280, 900);
  const experience = { sectionId: "experience" };
  const opened = await workspace(layout, (resume) => {
    resume.layout.entryLayouts = setFieldWeight(
      setFieldColor(undefined, experience, "dateRange", "#1E3A5F"),
      experience,
      "dateRange",
      "bold",
    );
  });
  const { controller, resume } = opened;
  const edit = (
    operation: string,
    target: object,
    before: unknown,
    after: unknown,
  ) => ({
    area: "Layout",
    operation,
    target,
    before,
    after,
    reason: "Improve the hierarchy.",
    problem: "Dates compete with titles.",
  });
  await uploadBoth(
    opened,
    [
      edit(
        "changeOverride",
        { settingKey: "fieldColor", ...experience, fieldKey: "dateRange" },
        "#1E3A5F",
        "dark-gray",
      ),
      edit(
        "setLayout",
        { settingKey: "bodyColor" },
        resume.layout.bodyColor,
        "dark-gray",
      ),
    ],
    [],
    {
      assessment: {
        summary: "Dates compete with entry titles.",
        dimensions: [
          {
            dimension: "entry-dates",
            verdict: "improve",
            observation: "On page 1, dates are as dark as titles.",
            findings: [{ type: "preference", text: "Use a dark gray." }],
          },
        ],
      },
      recommendations: [
        { dimension: "links", suggestion: "Underline project links." },
      ],
      checklist: ["Check that dates stay readable in print."],
    },
  );
  const card = row(/Field color/);
  await expect
    .element(card.getByText(/^Applies to · All of Experience/))
    .toBeVisible();
  await expect.element(card.getByText("Not tested")).toBeVisible();
  await expect.element(select(/Field color/)).toBeDisabled();
  await expect
    .element(row(/Body text color/))
    .toHaveTextContent("Keeps its own style · Experience › Dates");

  // Select all takes only what needs no confirmation.
  await selectAll("Select all").click();
  await expect.element(select(/Body text color/)).toBeChecked();
  await expect.element(select(/Field color/)).not.toBeChecked();
  await card
    .getByRole("checkbox", { name: "Confirm replacing this custom style" })
    .click();
  await select(/Field color/).click();

  await dialog().getByRole("tab", { name: "Assessment" }).click();
  for (const text of [
    "Dates compete with entry titles.",
    "On page 1, dates are as dark as titles.",
    "Not available in Verso",
    "Underline project links.",
    "Check in the final PDF",
  ])
    await expect
      .element(dialog().getByText(text, { exact: true }))
      .toBeVisible();
  await expect
    .element(dialog())
    .toHaveTextContent(/Not assessed · Header, .*Links/);
  await dialog().getByRole("tab", { name: "Layout" }).click();
  await dialog()
    .getByRole("button", { name: "Stage selected in Layout" })
    .click();
  await expect.element(dialog()).not.toBeInTheDocument();
  expect(controller.getSnapshot().draft?.values).toMatchObject({
    bodyColor: "dark-gray",
    entryLayouts: {
      sections: [
        {
          sectionId: "experience",
          colors: { dateRange: "dark-gray" },
          weights: { dateRange: "bold" },
        },
      ],
    },
  });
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
  await selectAll(/^Select all in .*Release dashboard/).click();
  await expect.element(select(/Destination$/)).toBeChecked();
  await expect.element(select(/Label$/)).toBeChecked();
  await expect.element(select(/Section heading$/)).toBeDisabled();
  await expect.element(selectAll(/^Select all in .*Experience/)).toBeDisabled();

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
  await page.getByRole("button", { name: "Return to AI review" }).click();
  await dialog()
    .getByRole("button", { name: "Can’t be staged now (2)" })
    .click();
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

it("selects every Content & order change at once, and skips what an owner restores", async () => {
  await page.viewport(1280, 900);
  const opened = await workspace(content, (resume) => {
    resume.selection.push({
      sectionId: "projects",
      hidden: true,
      entryIds: ["private_project"],
      fieldIds: ["private_project_title"],
      achievementIds: ["private_project_detail"],
      linkIds: [],
    });
  });
  const { controller } = opened;
  const edit = (operation: string, target: object, before: boolean) => ({
    area: "Content & order",
    operation,
    target,
    before,
    after: !before,
    reason: "Relevant.",
  });
  const move = {
    area: "Content & order",
    operation: "move",
    target: { sectionId: "skills", entryId: "postgresql" },
    before: { afterId: "typescript", beforeId: null },
    after: { afterId: null },
    reason: "Lead with it.",
  };
  const dashboard = { sectionId: "projects", entryId: "release_dashboard" };
  await uploadBoth(
    opened,
    [
      edit("include", { sectionId: "projects" }, false),
      edit("include", dashboard, false),
      edit(
        "include",
        { sectionId: "projects", entryId: "private_project" },
        false,
      ),
      move,
    ],
    ["release_dashboard", "private_project"],
  );
  const stageContent = dialog().getByRole("button", {
    name: "Stage selected in Content & order",
  });
  await expect
    .element(dialog().getByRole("button", { name: /^Stage selected/ }))
    .toBeVisible();
  await selectAll().click();
  await expect.element(selectAll()).toBeChecked();
  await expect.element(dialog().getByText("3 of 3 selected")).toBeVisible();
  await expect.element(select(/^Projects$/)).toBeChecked();
  await expect.element(select(/› Release dashboard$/)).toBeChecked();
  await expect.element(select(/› PostgreSQL$/)).toBeChecked();
  await expect
    .element(dialog().getByText("Satisfied by section approval"))
    .toBeVisible();
  await expect.element(stageContent).toBeEnabled();
  await stageContent.click();
  await expect.element(dialog()).not.toBeInTheDocument();
  const values = controller.getSnapshot().draft!.values as typeof opened.resume;
  expect(
    values.selection.find(({ sectionId }) => sectionId === "projects"),
  ).toMatchObject({
    hidden: false,
    entryIds: ["private_project", "release_dashboard"],
  });
  expect(
    values.selection.find(({ sectionId }) => sectionId === "skills")?.entryIds,
  ).toEqual(["postgresql", "typescript"]);
});

it("reports conflicts between suggestions selected together and shows the agent's questions", async () => {
  await page.viewport(1280, 900);
  const opened = await workspace(content);
  const move = (after: object) => ({
    area: "Content & order",
    operation: "move",
    target: { sectionId: "skills", entryId: "postgresql" },
    before: { afterId: "typescript", beforeId: null },
    after,
    reason: "Lead with it.",
  });
  await uploadBoth(opened, [
    move({ afterId: null }),
    {
      area: "Content & order",
      operation: "exclude",
      target: { sectionId: "skills", entryId: "postgresql" },
      before: true,
      after: false,
      reason: "Not needed.",
    },
  ]);
  await expect
    .element(dialog().getByText(/will be left out of this resume/))
    .toBeVisible();
  const stageContent = dialog().getByRole("button", {
    name: "Stage selected in Content & order",
  });
  await selectAll().click();
  await expect
    .element(
      dialog().getByText("Some selected suggestions don’t work together"),
    )
    .toBeVisible();
  await expect.element(stageContent).toBeDisabled();
  await select(/› PostgreSQL$/)
    .nth(1)
    .click();
  await expect.element(stageContent).toBeEnabled();

  await tab("Content & order").click();
  await userEvent.keyboard("{ArrowRight}{Enter}");
  await expect
    .element(dialog().getByText("Did the checks reduce failed releases?"))
    .toBeVisible();
  await expect.element(stageContent).not.toBeInTheDocument();
  await userEvent.keyboard("{ArrowLeft}{Enter}");
  await expect.element(select(/› PostgreSQL$/).nth(0)).toBeChecked();
});

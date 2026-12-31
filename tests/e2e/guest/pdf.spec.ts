import { readFile, writeFile } from "node:fs/promises";

import { expect, type Page, test } from "@playwright/test";

import { entryArrangements } from "@/lib/career/entry-layout";
import { layoutAppearance } from "@/lib/career/layout";
import { createCareerDocument, createEntry } from "@/lib/career/model";
import { prepareResumeReview } from "@/lib/career/resume-review";
import { createResume } from "@/lib/career/resumes";
import { reviewInstructions } from "@/lib/career/review-instructions";
import {
  resumeReviewWorkspace,
  reviewTrialJson,
  reviewTrialPosting,
} from "@/tests/fixtures/resume-review";
import {
  showcaseLinkAppearance,
  showcaseUrls,
  showcaseWorkspace,
} from "@/tests/fixtures/showcase";
import {
  installHarness,
  installPdfInspector,
} from "@/tests/support/e2e/career-harness";
import {
  capturePreviewPdfs,
  chooseSavedPdfAction,
  downloadReviewFile,
  downloadReviewJson,
  inspectLatestPreview,
  inspectPreviews,
  openAiReview,
  openProposalImport,
  openReviewStep,
  pdfLinkLayout,
} from "@/tests/support/e2e/pdf-actions";
import type { CareerDocument } from "@/types-and-constants/career";
import { CURRENT_ROLE_WORDING } from "@/types-and-constants/career";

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
  ).toBeVisible({ timeout: 20_000 });
  await installHarness(page);
  const revision = await page.evaluate(async (document) => {
    const storage = await window.careerHarness.openCareerStorage();
    try {
      return (await storage.replace(await storage.load(), document)).revision;
    } finally {
      storage.close();
    }
  }, document);
  await page.goto(`/app/${destination}`);
  return revision;
}

async function downloadPdf(
  page: Page,
  action: Parameters<typeof chooseSavedPdfAction>[1],
  specimenPath?: string,
) {
  const downloaded = page.waitForEvent("download", { timeout: 110_000 });
  await chooseSavedPdfAction(page, action);
  const file = await downloaded;
  if (specimenPath) await file.saveAs(specimenPath);
  const bytes = await readFile((await file.path())!);
  await installPdfInspector(page);
  const pdf = await page.evaluate(
    (base64) => window.careerPdf.inspectPdf(base64),
    bytes.toString("base64"),
  );
  return { name: file.suggestedFilename(), pdf };
}

async function downloadSaved(page: Page, specimenPath?: string) {
  return (await downloadPdf(page, "Download saved PDF", specimenPath)).pdf;
}

const weightFaces: Record<string, RegExp> = {
  "extra-light": /ExtraLight$/,
  light: /-Light$/,
  regular: /-Regular$/,
  semibold: /Semi[Bb]old$/,
  bold: /-Bold$/,
  black: /-Black$/,
};

/** Check that the styles a review shares are the ones the PDF prints. */
function expectSharedStyles(
  document: CareerDocument,
  resumeId: string,
  pdf: Awaited<ReturnType<typeof downloadSaved>>,
  texts: Record<string, string>,
) {
  const { elements } = prepareResumeReview(document, resumeId, 1)!.styles;
  const [{ paintedText, runs, sizes }] = pdf.pages;
  for (const [id, text] of Object.entries(texts)) {
    const found = elements.filter(
      (item) =>
        item.id === id || `field/${item.sectionId}/${item.fieldKey}` === id,
    );
    // An entry's own style is listed after its section's.
    const element = found.at(-1)!;
    expect(element, id).toBeDefined();
    const holds = (item: { text: string }) => item.text.includes(text);
    // PDF.js converts the template's CMYK heading color to another red.
    const color = String(element.color?.value);
    expect(paintedText.find(holds)?.color, `${id} color`).toBe(
      color === "#4D0000" ? "#5D1601" : color,
    );
    expect(runs.find(holds)?.face, `${id} weight`).toMatch(
      weightFaces[element.weight!.value],
    );
    expect(sizes.find(holds)?.size, `${id} size`).toBeCloseTo(
      // Layout sizes are TeX points, 72.27 to the inch.
      Number(element.size!.value) * (72 / 72.27),
      1,
    );
  }
}

function textColor(
  pdf: Awaited<ReturnType<typeof downloadSaved>>,
  text: string,
) {
  return pdf.pages.flatMap(({ paintedText }) =>
    paintedText
      .filter((run) => run.text.includes(text))
      .map((run) => run.color),
  );
}

test("exports the fictional resume for the external review trial", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const { document, resume } = resumeReviewWorkspace();
  const revision = await seed(page, document, `resume-overview/${resume.id}`);
  const stem = `verso-review-r${revision}-a7k3`;
  const pdf = await downloadSaved(page, testInfo.outputPath(`${stem}.pdf`));
  const text = pdf.pages.map((page) => page.text).join("\n");
  expect(text).toContain("Alex Morgan");
  expect(text).toContain("Northwind Labs");
  expect(text).toContain("Automated deployment checks with GitHub Actions.");
  expect(text).toContain("Harbor State College");
  expect(text).toContain("PostgreSQL");
  expect(text).not.toMatch(
    /Release dashboard|Deployment monitor|Private finance/,
  );

  const json = JSON.stringify(reviewTrialJson(revision, true), null, 2);
  expect(json).not.toMatch(
    /Alex Morgan|alex\.morgan@example|private.sentinel/i,
  );
  await writeFile(testInfo.outputPath(`${stem}.json`), json);
  await writeFile(testInfo.outputPath("job-posting.txt"), reviewTrialPosting);

  document.sections[0].heading["en-US"] = "";
  const blockedRevision = await seed(
    page,
    document,
    `resume-overview/${resume.id}`,
  );
  await page.getByRole("button", { name: "Issues (1)", exact: true }).click();
  await expect(
    page.getByText(/Experience: add a section heading in en-US\./),
  ).toBeVisible();
  await writeFile(
    testInfo.outputPath(`verso-review-r${blockedRevision}-a7k3.json`),
    JSON.stringify(reviewTrialJson(blockedRevision, false), null, 2),
  );
  const review = await openAiReview(page);
  await openReviewStep(review, "Give it to your AI");
  await expect(review.getByText("The saved PDF needs attention")).toBeVisible();
  const jsonOnly = await downloadReviewJson(page, review, "Download JSON only");
  expect(jsonOnly.json.review.pdfAvailable).toBe(false);
  await writeFile(
    testInfo.outputPath(jsonOnly.name),
    JSON.stringify(jsonOnly.json, null, 2),
  );
  await writeFile(
    testInfo.outputPath("review-prompt-json-only.md"),
    reviewInstructions(jsonOnly.json.resume, jsonOnly.json.review, {
      goal: { kind: "none" },
      pages: null,
    }).replace("[Optional: paste the job posting here]", reviewTrialPosting),
  );
  expect(jsonOnly.json.readinessIssues).toContainEqual({
    code: "missing-heading",
    fieldId: "experience",
    label: "Experience heading",
    area: "Wording",
  });
  await review
    .getByRole("button", { name: "Go to issue", exact: true })
    .click();
  await expect(page).toHaveURL(/\/app\/resume-wording\/software_engineer$/);
});

test("imports a review proposal into the fictional resume's Wording draft", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { document, resume } = resumeReviewWorkspace();
  const draftName = "Alex A. Morgan";
  const original = "Automated deployment checks with GitHub Actions.";
  const rewrite = "Used GitHub Actions to automate deployment checks.";
  const accountRequests: string[] = [];
  page.on("request", (request) => {
    if (/\/review\/|\/api\/account\//.test(request.url()))
      accountRequests.push(request.url());
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) =>
          sessionStorage.setItem("copied-text", text),
      },
    });
  });
  await capturePreviewPdfs(page);
  await seed(page, document, `resume-overview/${resume.id}`);
  await page.getByRole("button", { name: "AI", exact: true }).click();
  await page.getByRole("menuitem", { name: "Review with your AI" }).click();
  const review = page.getByRole("dialog", { name: "Review with your AI" });
  await review.getByRole("button", { name: /Software Engineer/ }).click();
  await review
    .getByRole("button", { name: /Additional Career details/ })
    .click();
  await review.getByRole("button", { name: /Projects · 0 selected/ }).click();
  await review
    .getByRole("checkbox", { name: "Release dashboard", exact: true })
    .check();
  await review.getByRole("button", { name: "Continue" }).click();
  // Guests get the complete file handoff and never an account-only link.
  const pdfFile = await downloadReviewFile(page, review, "Download PDF");
  expect(pdfFile.bytes.subarray(0, 5).toString()).toBe("%PDF-");
  await expect(review.getByRole("button", { name: /review link/ })).toHaveCount(
    0,
  );
  const { json } = await downloadReviewJson(page, review);
  await installPdfInspector(page);
  const { pages } = await page.evaluate(
    (base64) => window.careerPdf.inspectPdf(base64),
    pdfFile.bytes.toString("base64"),
  );
  await review
    .getByRole("button", { name: "Copy review instructions" })
    .click();
  await expect(review.getByText("Review instructions copied.")).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem("copied-text"))).toBe(
    reviewInstructions(json.resume, json.review, {
      goal: { kind: "none" },
      pages: pages.length,
    }),
  );
  await review.getByRole("button", { name: "Close", exact: true }).click();
  const experience = json.content.find(
    ({ sectionId }) => sectionId === "experience",
  )!;
  const northwind = experience.entries[0];
  const achievement = northwind.achievements[0];
  const project = json.additionalCareerDetails.find(
    ({ label }) => label === "Release dashboard",
  )!;
  const proposal = {
    format: "verso.review-proposal",
    schemaVersion: 1,
    resumeId: json.resume.id,
    language: json.resume.language,
    baseRevision: json.resume.revision,
    // Reviews from before areas could be chosen stage Wording on their own.
    reviewId: "a7k3",
    edits: [
      {
        area: "Wording",
        operation: "customize",
        target: {
          sectionId: experience.sectionId,
          entryId: northwind.entryId,
          fieldId: achievement.id,
        },
        before: achievement.effective,
        beforeSource: "custom",
        after: rewrite,
        reason: "Emphasize workflow automation.",
      },
      {
        area: "Wording",
        operation: "replace",
        target: {
          sectionId: experience.sectionId,
          fieldId: experience.heading.id,
        },
        before: experience.heading.effective,
        beforeSource: "inherited",
        after: "Work history",
        reason: "Clarify the heading.",
      },
      {
        area: "Content & order",
        operation: "include",
        location: `${project.sectionLabel} › ${project.label}`,
        target: { sectionId: project.sectionId, entryId: project.entryId },
        before: false,
        after: true,
        reason: "Demonstrates PostgreSQL experience.",
      },
    ],
  };

  const form = page.getByRole("region", { name: "Editing form" });
  const save = form.getByRole("button", { name: "Save", exact: true });
  const saveChanges = async () => {
    await save.click();
    await expect(
      form.getByText("No unsaved changes", { exact: true }),
    ).toBeVisible();
  };
  await page.getByRole("tab", { name: "Layout", exact: true }).click();
  await form.getByRole("textbox", { name: /Top margin/ }).fill("24");
  await saveChanges();
  await page.getByRole("tab", { name: "Wording", exact: true }).click();
  const heading = form.getByRole("group", {
    name: "Experience · Heading",
    exact: true,
  });
  await heading.getByRole("button", { name: "Customize", exact: true }).click();
  await saveChanges();
  const name = form.getByRole("group", {
    name: "Profile · Full name",
    exact: true,
  });
  await name.getByRole("button", { name: "Customize", exact: true }).click();
  await name.getByRole("textbox").fill(draftName);

  const dialog = await openProposalImport(page);
  await dialog.getByLabel("Or choose the proposal file").setInputFiles({
    name: "proposal.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(proposal)),
  });
  await expect(dialog.getByLabel("Original review JSON")).toBeVisible();
  await dialog.getByRole("button", { name: "Review suggestions" }).click();
  await dialog.getByRole("button", { name: "Can’t be staged now (1)" }).click();
  await expect(
    dialog.getByText("The saved wording source changed."),
  ).toBeVisible();
  await dialog.getByRole("tab", { name: "Content & order" }).click();
  await expect(dialog.getByText("Manual recommendation")).toBeVisible();
  await dialog.getByRole("tab", { name: "Wording" }).click();
  const selectable = dialog.getByRole("checkbox", {
    name: "Select suggestion",
  });
  await expect(selectable).toHaveCount(1);
  await expect(selectable).not.toBeChecked();
  await selectable.check();
  await dialog
    .getByRole("button", { name: "Stage selected in Wording" })
    .click();
  await expect(dialog).toBeHidden();
  await expect(
    form.getByRole("group", { name: /Northwind Labs · Achievement 1/ }),
  ).toBeFocused();

  const output = page.getByRole("region", { name: "Resume PDF output" });
  await expect(
    output.getByText("Draft PDF · Unsaved", { exact: true }),
  ).toBeVisible({ timeout: 45_000 });
  const draft = await inspectLatestPreview(page, rewrite);
  const draftText = draft.pages.map(({ text }) => text).join("\n");
  expect(draftText).toContain(draftName);
  expect(draftText).not.toContain("Release dashboard");

  const saved = await downloadSaved(page);
  const savedText = saved.pages.map(({ text }) => text).join("\n");
  expect(savedText).toContain(original);
  expect(savedText).toContain("Alex Morgan");
  expect(savedText).not.toContain(rewrite);
  expect(savedText).not.toContain(draftName);
  await saveChanges();
  await page.reload();
  await expect(name.getByRole("textbox")).toHaveValue(draftName);
  await expect(heading.getByRole("textbox")).toHaveValue("Experience");
  await expect(
    heading.getByRole("button", { name: "Use career wording", exact: true }),
  ).toBeVisible();
  const reloaded = await downloadSaved(page);
  const reloadedText = reloaded.pages.map(({ text }) => text).join("\n");
  expect(reloadedText).toContain(rewrite);
  expect(reloadedText).toContain(draftName);
  expect(reloadedText).not.toContain("Release dashboard");
  expect(accountRequests).toEqual([]);
});

test("downloads the draft PDF with a staged suggestion separately from the saved PDF, and only while it is current", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { document, resume } = resumeReviewWorkspace();
  const original = "Automated deployment checks with GitHub Actions.";
  const rewrite = "Used GitHub Actions to automate deployment checks.";
  const revision = await seed(page, document, `resume-overview/${resume.id}`);
  const proposal = {
    format: "verso.review-proposal",
    schemaVersion: 1,
    resumeId: resume.id,
    language: resume.language,
    baseRevision: revision,
    reviewId: "a7k3",
    edits: [
      {
        area: "Wording",
        operation: "customize",
        target: {
          sectionId: "experience",
          entryId: "northwind",
          fieldId: "deployment_checks",
        },
        before: original,
        beforeSource: "custom",
        after: rewrite,
        reason: "Emphasize workflow automation.",
      },
    ],
  };
  const dialog = await openProposalImport(page);
  await dialog.getByLabel("Or choose the proposal file").setInputFiles({
    name: "proposal.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(proposal)),
  });
  await dialog.getByRole("checkbox", { name: "Select suggestion" }).check();
  await dialog
    .getByRole("button", { name: "Stage selected in Wording" })
    .click();
  await expect(dialog).toBeHidden();

  const output = page.getByRole("region", { name: "Resume PDF output" });
  const status = output.getByRole("status").first();
  const form = page.getByRole("region", { name: "Editing form" });
  const save = form.getByRole("button", { name: "Save", exact: true });
  const ready = () =>
    expect(
      output.getByText("Draft PDF · Unsaved", { exact: true }),
    ).toBeVisible({ timeout: 45_000 });
  const textOf = ({ pages }: Awaited<ReturnType<typeof downloadSaved>>) =>
    pages.map(({ text }) => text).join("\n");
  const expectDraftDisabled = async () => {
    await output.getByRole("button", { name: "PDF preview options" }).click();
    await expect(
      page.getByRole("menuitem", { name: /^Download draft PDF/ }),
    ).toBeDisabled();
    await page.keyboard.press("Escape");
  };

  await ready();
  const draft = await downloadPdf(page, "Download draft PDF");
  expect(draft.name).toBe("verso-unsaved-draft.pdf");
  expect(draft.pdf.info).toMatchObject({
    Subject: expect.stringMatching(/^Verso unsaved draft/),
  });
  expect(textOf(draft.pdf)).toContain(rewrite);
  expect(textOf(draft.pdf)).not.toContain(original);

  const saved = await downloadPdf(page, "Download saved PDF");
  expect(saved.name).toMatch(/^Alex-Morgan-.+\.pdf$/);
  expect(textOf(saved.pdf)).toContain(original);
  expect(textOf(saved.pdf)).not.toContain(rewrite);
  await expect(save).toBeEnabled();

  // Hangul needs a font pack that has not loaded yet; fail its download.
  let failing = true;
  await page.route("**/renderer/packs/kr.font.br", (route) =>
    failing ? route.fulfill({ status: 503, body: "" }) : route.continue(),
  );
  const name = form.getByRole("group", {
    name: "Profile · Full name",
    exact: true,
  });
  await name.getByRole("button", { name: "Customize", exact: true }).click();
  await name.getByRole("textbox").fill("김민준 Alex");
  // Typing holds the refresh, so the previous draft stays on screen.
  await expect(status).toContainText("Showing previous draft");
  await expectDraftDisabled();
  await expect(status).toContainText("Out of date · Draft PDF · Unsaved", {
    timeout: 45_000,
  });
  await expect(
    output.getByRole("region", { name: "PDF document pages" }),
  ).toContainText("Alex Morgan");
  await expectDraftDisabled();

  failing = false;
  await output.getByRole("button", { name: "Retry", exact: true }).click();
  await ready();
  const retried = textOf((await downloadPdf(page, "Download draft PDF")).pdf);
  expect(retried).toContain("김민준");
  expect(retried).toContain(rewrite);

  await save.click();
  await expect(
    form.getByText("No unsaved changes", { exact: true }),
  ).toBeVisible();
  const committed = textOf(await downloadSaved(page));
  expect(committed).toContain("김민준");
  expect(committed).toContain(rewrite);
});

test("stages one mixed review proposal through Wording and Content & order into only the reviewed resume", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { document, resume } = resumeReviewWorkspace();
  const original = "Automated deployment checks with GitHub Actions.";
  const rewrite = "Used GitHub Actions to automate deployment checks.";
  const role = createEntry("experience");
  role.id = "harbor";
  role.name = "Harbor Systems";
  role.fields[0].id = "harbor_title";
  role.fields[0].wording["en-US"] = "Support Engineer";
  role.fields[1].id = "harbor_organization";
  role.fields[1].wording["en-US"] = "Harbor Systems";
  document.sections[0].entries.push(role);
  resume.selection[0].entryIds.push("harbor");
  resume.selection[0].fieldIds.push("harbor_title", "harbor_organization");
  resume.selection.push({
    sectionId: "projects",
    hidden: true,
    entryIds: ["private_project"],
    fieldIds: ["private_project_title"],
    achievementIds: ["private_project_detail"],
    linkIds: [],
  });
  const other = structuredClone(resume);
  other.id = "other_resume";
  other.name = "Other resume";
  document.resumes.push(other);

  await capturePreviewPdfs(page);
  await seed(page, document, `resume-overview/${resume.id}`);
  const review = await openAiReview(page);
  await review
    .getByRole("button", { name: /Additional Career details/ })
    .click();
  await review.getByRole("button", { name: /Projects · 0 selected/ }).click();
  await review
    .getByRole("checkbox", { name: "Release dashboard", exact: true })
    .check();
  await openReviewStep(review, "Give it to your AI");
  const { json } = await downloadReviewJson(page, review);
  await review.getByRole("button", { name: "Close", exact: true }).click();
  // The export withholds the retained project and the list order it would reveal.
  expect(JSON.stringify(json)).not.toMatch(/private_project|Private/);
  expect(
    json.selection.orders.some(
      ({ list, sectionId }) => list === "entries" && sectionId === "projects",
    ),
  ).toBe(false);

  const include = {
    area: "Content & order",
    operation: "include",
    before: false,
    after: true,
    reason: "Demonstrates PostgreSQL experience.",
  };
  const proposal = {
    format: "verso.review-proposal",
    schemaVersion: 2,
    resumeId: json.resume.id,
    language: json.resume.language,
    baseRevision: json.resume.revision,
    reviewId: json.review.id,
    selectionContextId: json.review.selectionContextId,
    edits: [
      {
        area: "Wording",
        operation: "customize",
        target: {
          sectionId: "experience",
          entryId: "northwind",
          fieldId: "deployment_checks",
        },
        before: original,
        beforeSource: "custom",
        after: rewrite,
        reason: "Emphasize workflow automation.",
      },
      { ...include, target: { sectionId: "projects" } },
      {
        ...include,
        target: { sectionId: "projects", entryId: "release_dashboard" },
      },
      {
        area: "Content & order",
        operation: "move",
        target: { sectionId: "experience", entryId: "harbor" },
        before: { afterId: "northwind", beforeId: null },
        after: { afterId: null, beforeId: "northwind" },
        reason: "Lead with systems support.",
      },
    ],
  };

  const dialog = await openProposalImport(page);
  // This tab still knows the review JSON it downloaded.
  await dialog.getByLabel("Or choose the proposal file").setInputFiles({
    name: "review.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(proposal)),
  });
  const select = (name: RegExp) =>
    dialog
      .getByRole("region", { name })
      .getByRole("checkbox", { name: "Select suggestion" });
  await select(/Achievement 1/).check();
  await dialog
    .getByRole("button", { name: "Stage selected in Wording" })
    .click();
  await expect(dialog).toBeHidden();

  const output = page.getByRole("region", { name: "Resume PDF output" });
  const form = page.getByRole("region", { name: "Editing form" });
  const draftReady = () =>
    expect(
      output.getByText("Draft PDF · Unsaved", { exact: true }),
    ).toBeVisible({ timeout: 45_000 });
  const saveChanges = async () => {
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await expect(
      form.getByText("No unsaved changes", { exact: true }),
    ).toBeVisible();
  };
  const textOf = (pdf: Awaited<ReturnType<typeof downloadSaved>>) =>
    pdf.pages.map(({ text }) => text).join("\n");
  await draftReady();
  await inspectLatestPreview(page, rewrite);
  const beforeWording = textOf(await downloadSaved(page));
  expect(beforeWording).toContain(original);
  expect(beforeWording).not.toContain(rewrite);
  await saveChanges();

  await page.getByRole("button", { name: "Return to AI review" }).click();
  await expect(
    dialog
      .getByRole("region", { name: /Achievement 1/ })
      .getByText("Already applied"),
  ).toBeVisible();
  await dialog.getByRole("tab", { name: "Content & order" }).click();
  const section = dialog.getByRole("region", { name: /^Projects$/ });
  await expect(
    section.getByText("Private finance tracker", { exact: true }).first(),
  ).toBeVisible();
  await expect(section.getByText(/Private detail sentinel/)).toBeVisible();
  await dialog
    .getByRole("checkbox", { name: "Select all", exact: true })
    .check();
  await expect(select(/^Projects$/)).toBeChecked();
  await expect(select(/› Release dashboard$/)).toBeChecked();
  await expect(select(/› Harbor Systems$/)).toBeChecked();
  await dialog
    .getByRole("button", { name: "Stage selected in Content & order" })
    .click();
  await expect(dialog).toBeHidden();

  await draftReady();
  const expectChanged = (text: string) => {
    expect(text).toContain(rewrite);
    expect(text).toContain("Private detail sentinel");
    expect(text).toContain("tracking failed deployments");
    expect(text.indexOf("Harbor Systems")).toBeGreaterThan(-1);
    expect(text.indexOf("Harbor Systems")).toBeLessThan(
      text.indexOf("Northwind Labs"),
    );
  };
  expectChanged(
    textOf(await inspectLatestPreview(page, "Private detail sentinel")),
  );
  const beforeContent = textOf(await downloadSaved(page));
  expect(beforeContent).toContain(rewrite);
  expect(beforeContent).not.toMatch(/Private detail|failed deployments/);
  expect(beforeContent.indexOf("Northwind Labs")).toBeLessThan(
    beforeContent.indexOf("Harbor Systems"),
  );
  await saveChanges();
  await page.reload();
  expectChanged(textOf(await downloadSaved(page)));

  await page.goto(`/app/resume-content/${other.id}`);
  const untouched = textOf(await downloadSaved(page));
  expect(untouched).toContain(original);
  expect(untouched).not.toMatch(/Private detail|failed deployments/);
  expect(untouched.indexOf("Northwind Labs")).toBeLessThan(
    untouched.indexOf("Harbor Systems"),
  );
});

test("stages a layout-only review toward its page goal and changes the saved download only after Save", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { document, resume } = resumeReviewWorkspace();
  resume.layout.paper = "a4";
  const [northwind] = document.sections[0].entries;
  for (let index = 0; index < 14; index++) {
    const id = `extra_${index}`;
    northwind.achievements.push({
      id,
      archived: false,
      wording: {
        "en-US": `Documented release step ${index + 1} and reviewed its failure reports with the platform team every week.`,
      },
    });
    resume.selection[0].achievementIds.push(id);
  }
  await capturePreviewPdfs(page);
  await seed(page, document, `resume-overview/${resume.id}`);
  const review = await openAiReview(page);
  for (const area of ["Wording", "Content & order"])
    await review.getByRole("checkbox", { name: area, exact: true }).uncheck();
  await expect(review.getByText("Currently 2 pages")).toBeVisible({
    timeout: 45_000,
  });
  await review.getByRole("radio", { name: "Maximum number of pages" }).click();
  await review.getByRole("textbox", { name: "Maximum pages" }).fill("1");
  await openReviewStep(review, "Give it to your AI");
  const { json } = await downloadReviewJson(page, review);
  expect(json.review.areas).toEqual(["Layout"]);
  expect(JSON.stringify(json)).not.toMatch(/Alex Morgan|release step/);
  // The browser already rendered layout changes on this resume.
  const layoutTests = json.layoutTests!;
  expect(layoutTests.current.spaceLeftMm).toHaveLength(2);
  expect(layoutTests.current.sections[0]).toMatchObject({
    sectionId: "experience",
    startPage: 1,
  });
  expect(layoutTests.tests.length).toBeGreaterThan(0);
  const { lines } = json.layout!.arrangements.find(
    ({ sectionId }) => sectionId === "experience",
  )!;
  const [title, organization, ...others] = lines as { start?: string[] }[];
  await review.getByRole("button", { name: "Close", exact: true }).click();
  const edit = (
    settingKey: string,
    before: unknown,
    after: unknown,
    sectionId?: string,
  ) => ({
    area: "Layout",
    operation: "setLayout",
    target: { settingKey, sectionId },
    before,
    after,
    reason: "Use the page better.",
  });
  const proposal = {
    format: "verso.review-proposal",
    schemaVersion: 2,
    resumeId: json.resume.id,
    language: json.resume.language,
    baseRevision: json.resume.revision,
    reviewId: json.review.id,
    selectionContextId: json.review.selectionContextId,
    edits: [
      edit("paper", "a4", "letter"),
      edit("marginLeft", 35, 15),
      edit("marginRight", 35, 15),
      edit("fontSize", 12, 10),
      edit(
        "arrangements",
        "standard",
        [{ start: title.start, end: organization.start }, ...others],
        "experience",
      ),
    ],
  };
  const dialog = await openProposalImport(page);
  await dialog
    .getByLabel("Paste the proposal")
    .fill("```json\n" + JSON.stringify(proposal, null, 2) + "\n```");
  await dialog.getByRole("button", { name: "Review suggestions" }).click();
  const selectable = dialog.getByRole("checkbox", {
    name: "Select suggestion",
  });
  await expect(selectable).toHaveCount(5);
  for (const checkbox of await selectable.all()) await checkbox.check();
  await dialog.getByRole("button", { name: "Check page count" }).click();
  await expect(dialog.getByText("1 page, was 2")).toBeVisible({
    timeout: 45_000,
  });
  await selectable.last().uncheck();
  await expect(dialog.getByText("1 page, was 2")).toBeHidden();
  await selectable.last().check();
  await dialog
    .getByRole("button", { name: "Stage selected in Layout" })
    .click();
  await expect(dialog).toBeHidden();

  const output = page.getByRole("region", { name: "Resume PDF output" });
  const form = page.getByRole("region", { name: "Editing form" });
  await expect(
    output.getByText("Draft PDF · Unsaved", { exact: true }),
  ).toBeVisible({ timeout: 45_000 });
  await expect(
    page.getByRole("button", { name: "Update preview", exact: true }),
  ).toBeVisible();
  const geometry = ({
    pages: [first, ...rest],
  }: Awaited<ReturnType<typeof downloadSaved>>) => ({
    pages: rest.length + 1,
    width: Math.round(first.width),
    // The body starts at the left margin; the name may be centered.
    left: Math.round(Math.min(...first.positions.map(({ left }) => left))),
  });
  const a4 = { pages: 2, width: 595, left: 99 };
  const letter = { pages: 1, width: 612, left: 43 };
  expect((await inspectPreviews(page)).map(geometry)).toContainEqual(letter);
  // The displayed page has US Letter proportions.
  await expect
    .poll(async () => {
      const box = await output
        .locator('.page[data-page-number="1"]')
        .boundingBox();
      return box && box.width / box.height;
    })
    .toBeCloseTo(8.5 / 11, 1.5);
  expect(geometry(await downloadSaved(page))).toEqual(a4);
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    form.getByText("No unsaved changes", { exact: true }),
  ).toBeVisible();
  expect(geometry(await downloadSaved(page))).toEqual(letter);
});

test("downloads a pinned review across a draft and a Save in another tab, then refreshes explicitly", async ({
  page,
  context,
}, testInfo) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text: string) =>
          sessionStorage.setItem("review-test-instructions", text),
      },
    });
  });
  const { document, resume } = resumeReviewWorkspace();
  const location = `resume-wording/${resume.id}`;
  const oldRevision = await seed(page, document, location);
  const form = page.getByRole("region", { name: "Editing form" });
  const draftName = form.getByRole("group", {
    name: "Profile · Full name",
    exact: true,
  });
  await draftName
    .getByRole("button", { name: "Customize", exact: true })
    .click();
  await draftName.getByRole("textbox").fill("UNSAVED_NAME_SENTINEL");
  await page
    .getByRole("button", { name: "Update preview", exact: true })
    .click();
  await expect(
    page.getByText("Draft PDF · Unsaved", { exact: true }),
  ).toBeVisible({ timeout: 30_000 });
  const dialog = await openAiReview(page);
  await dialog
    .getByRole("button", { name: /Additional Career details/ })
    .click();
  await dialog.getByRole("button", { name: /Projects · 0 selected/ }).click();
  await dialog.getByRole("checkbox", { name: "Release dashboard" }).check();
  await dialog.getByRole("checkbox", { name: "Deployment monitor" }).check();
  await dialog.getByRole("button", { name: "What you’re sharing" }).click();
  await dialog
    .getByRole("button", { name: "Projects · Release dashboard", exact: true })
    .click();
  await expect(
    dialog.getByText(/https:\/\/example\.org\/release-dashboard/),
  ).toBeVisible();
  await openReviewStep(dialog, "Give it to your AI");
  await expect(
    dialog.getByRole("button", { name: "Download PDF", exact: true }),
  ).toBeEnabled({ timeout: 45_000 });
  const firstPdf = await downloadReviewFile(page, dialog, "Download PDF");

  const writer = await context.newPage();
  try {
    await writer.goto(`/app/entry/northwind`);
    await writer
      .getByRole("textbox", { name: "Title", exact: true })
      .fill("Developer Productivity Engineer");
    await writer
      .getByRole("region", { name: "Editing form" })
      .getByRole("button", { name: "Save", exact: true })
      .click();
    await expect(
      dialog.getByText("Newer saved content available"),
    ).toBeVisible();
  } finally {
    await writer.close();
  }

  const original = await downloadReviewJson(page, dialog);
  expect(original.name).toBe(firstPdf.name.replace(/\.pdf$/, ".json"));
  expect(original.name).toMatch(
    new RegExp(`^verso-review-r${oldRevision}-v2-[a-f0-9]{8}\\.json$`),
  );
  expect(original.json.resume.revision).toBe(oldRevision);
  await dialog
    .getByRole("button", { name: "Copy review instructions" })
    .click();
  await expect(dialog.getByText("Review instructions copied.")).toBeVisible();
  const instructions = await page.evaluate(() =>
    sessionStorage.getItem("review-test-instructions"),
  );
  expect(instructions).toContain(`"baseRevision": ${oldRevision}`);
  await writeFile(testInfo.outputPath(firstPdf.name), firstPdf.bytes);
  await writeFile(
    testInfo.outputPath(original.name),
    JSON.stringify(original.json, null, 2),
  );
  await writeFile(
    testInfo.outputPath("review-prompt.md"),
    instructions!.replace(
      "[Optional: paste the job posting here]",
      reviewTrialPosting,
    ),
  );
  expect(
    original.json.additionalCareerDetails.map(({ entryId }) => entryId),
  ).toEqual(["release_dashboard", "deployment_monitor"]);
  expect(original.json.review.profileIncluded).toBe(true);
  expect(JSON.stringify(original.json.profile)).toContain("Alex Morgan");
  expect(JSON.stringify(original.json)).not.toMatch(
    /UNSAVED_NAME_SENTINEL|Developer Productivity Engineer|Private finance/,
  );
  await installPdfInspector(page);
  const inspect = async (bytes: Buffer) =>
    (
      await page.evaluate(
        (base64) => window.careerPdf.inspectPdf(base64),
        bytes.toString("base64"),
      )
    ).pages
      .map(({ text }) => text)
      .join("\n");
  expect(await inspect(firstPdf.bytes)).toContain("Alex Morgan");
  expect(await inspect(firstPdf.bytes)).not.toMatch(
    /UNSAVED_NAME_SENTINEL|Developer Productivity Engineer/,
  );

  await dialog.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(
    dialog.getByRole("button", { name: "Download PDF", exact: true }),
  ).toBeEnabled({ timeout: 45_000 });
  const updatedPdf = await downloadReviewFile(page, dialog, "Download PDF");
  const updated = await downloadReviewJson(page, dialog);
  expect(updated.name).toBe(updatedPdf.name.replace(/\.pdf$/, ".json"));
  expect(updated.json.resume.revision).toBe(oldRevision + 1);
  expect(updated.json.additionalCareerDetails).toEqual(
    original.json.additionalCareerDetails,
  );
  expect(JSON.stringify(updated.json)).toContain(
    "Developer Productivity Engineer",
  );
  expect(await inspect(updatedPdf.bytes)).toContain(
    "Developer Productivity Engineer",
  );
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(draftName.getByRole("textbox")).toHaveValue(
    "UNSAVED_NAME_SENTINEL",
  );
});

test("applies the review’s wording and project recommendations to only the reviewed resume", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { document, resume } = resumeReviewWorkspace();
  const baseline = {
    ...structuredClone(resume),
    id: "other_resume",
    name: "Other resume",
  };
  document.resumes.push(baseline);
  await seed(page, document, `resume-wording/${resume.id}`);
  const form = page.getByRole("region", { name: "Editing form" });
  const save = form.getByRole("button", { name: "Save", exact: true });
  await form.getByRole("button", { name: /^Northwind Labs/ }).click();
  const achievement = form.getByRole("group", {
    name: "Experience · Northwind Labs · Achievement 1",
    exact: true,
  });
  await achievement
    .getByRole("textbox")
    .fill("Used GitHub Actions to automate deployment checks.");
  await save.click();
  await expect(
    form.getByText("No unsaved changes", { exact: true }),
  ).toBeVisible();

  await page.goto(`/app/resume-content/${resume.id}`);
  await form
    .getByRole("checkbox", { name: "Include Projects", exact: true })
    .click();
  await form
    .getByRole("button", { name: "Projects entries", exact: true })
    .click();
  await form
    .getByRole("checkbox", { name: "Include Release dashboard", exact: true })
    .click();
  await form
    .getByRole("checkbox", { name: "Include Deployment monitor", exact: true })
    .click();
  await save.click();
  await expect(
    form.getByText("No unsaved changes", { exact: true }),
  ).toBeVisible();

  const text = (pdf: Awaited<ReturnType<typeof downloadSaved>>) =>
    pdf.pages.map((page) => page.text).join("\n");
  const updated = text(await downloadSaved(page));
  expect(updated).toContain(
    "Used GitHub Actions to automate deployment checks.",
  );
  expect(updated).toContain("Release dashboard");
  expect(updated).toContain("Deployment monitor");
  await page.goto(`/app/resume-overview/${baseline.id}`);
  const original = text(await downloadSaved(page));
  expect(original).toContain(
    "Automated deployment checks with GitHub Actions.",
  );
  expect(original).not.toMatch(
    /Used GitHub Actions|Release dashboard|Deployment monitor/,
  );
});

test("applies, previews, saves, compares and resets project link appearance", async ({
  page,
}) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(20_000);
  await page.setViewportSize({ width: 1600, height: 1000 });
  const { document, resume, section } = showcaseWorkspace("pt-BR");
  const layout = {
    ...resume.layout,
    entryLayouts: {
      version: 1 as const,
      sections: [
        {
          sectionId: section.id,
          rule: "standard" as const,
          defaults: "standard" as const,
          linkAppearance: showcaseLinkAppearance,
        },
      ],
      entries: [],
    },
  };
  document.presets = [
    {
      id: "showcase-preset",
      name: "Packed links",
      template: document.template,
      layout: layoutAppearance(layout, document.sections),
    },
  ];
  const baseline = {
    ...structuredClone(resume),
    id: "stacked-showcase",
    name: "Stacked showcase",
    overrides: { [section.entries[0].fields[0].id]: "Comparison project" },
  };
  document.resumes.push(baseline);
  const path = `/app/resume-layout/${resume.id}`;
  await capturePreviewPdfs(page);
  await seed(page, document, `resume-layout/${resume.id}`);
  const form = page.getByRole("region", { name: "Editing form" });
  const output = page.getByRole("region", { name: "Resume PDF output" });
  const arrangement = form.getByRole("button", {
    name: "Arrangement & page breaks",
    exact: true,
  });
  const icons = form.getByRole("switch", { name: "Link icons", exact: true });
  const stacked = form.getByRole("button", {
    name: "Link arrangement: Stacked",
  });
  const sideBySide = form.getByRole("button", {
    name: "Link arrangement: Side by side",
  });
  const save = form.getByRole("button", { name: "Save", exact: true });

  const compare = async () => {
    await page.goto(`/app/resume-compare/${resume.id}`);
    await page.getByRole("tab", { name: "PDFs", exact: true }).click();
    for (const side of ["Left", "Right"])
      await expect(
        page.getByRole("region", { name: new RegExp(`^${side} PDF pages`) }),
      ).toContainText("GitHub", { timeout: 110_000 });
    return pdfLinkLayout(await inspectLatestPreview(page, "Atlas"));
  };
  const before = pdfLinkLayout(await downloadSaved(page));
  expect(before[0].urls).toEqual(showcaseUrls);
  expect(await compare()).toEqual(before);
  await page.goto(path);

  await form
    .getByRole("button", { name: "Layout presets", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Layout presets",
    exact: true,
  });
  await dialog.getByRole("combobox", { name: "Layout preset" }).click();
  await page.getByRole("option", { name: "Packed links" }).click();
  await dialog.getByRole("button", { name: "Apply to draft" }).click();
  await arrangement.click();
  await expect(
    form.getByRole("combobox", { name: "Section", exact: true }),
  ).toContainText("Showcase");
  await expect(icons).toBeChecked();
  await expect(sideBySide).toHaveAttribute("aria-pressed", "true");
  await expect(
    form.getByRole("button", { name: "Arrangement: Standard" }),
  ).toHaveAttribute("aria-pressed", "true");
  await output.getByRole("button", { name: "Update preview" }).click();
  await expect(
    output.getByText("Draft PDF · Unsaved", { exact: true }),
  ).toBeVisible({ timeout: 110_000 });
  const draft = pdfLinkLayout(await inspectLatestPreview(page));
  expect(draft[0].text).toContain("Site GitHub");
  expect(draft[0].urls).toEqual([...showcaseUrls, ...showcaseUrls]);
  expect(pdfLinkLayout(await downloadSaved(page))).toEqual(before);
  await save.click();
  await expect(output.getByText(/^Saved PDF · Revision/)).toBeVisible({
    timeout: 110_000,
  });
  expect(pdfLinkLayout(await downloadSaved(page))).toEqual(draft);
  expect(await compare()).toEqual(draft);

  await page.goto(path);
  await arrangement.click();
  await icons.click();
  await stacked.click();
  await expect(arrangement).toHaveAccessibleDescription(
    "2 changed from defaults",
  );
  await save.click();
  await expect(
    form.getByText("No unsaved changes", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await arrangement.click();
  await expect(icons).not.toBeChecked();
  await expect(stacked).toHaveAttribute("aria-pressed", "true");
  expect(pdfLinkLayout(await downloadSaved(page))).toEqual(before);
  await form
    .getByRole("button", {
      name: "Reset Arrangement & page breaks to layout defaults",
    })
    .click();
  await expect(icons).toBeChecked();
  await expect(sideBySide).toHaveAttribute("aria-pressed", "true");
  await save.click();
  await expect(output.getByText(/^Saved PDF · Revision/)).toBeVisible({
    timeout: 110_000,
  });
  expect(pdfLinkLayout(await downloadSaved(page))).toEqual(draft);
});

test("previews, saves and reloads a custom gap between side-by-side project links", async ({
  page,
}) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(20_000);
  await page.setViewportSize({ width: 1600, height: 1000 });
  const { document, resume, section } = showcaseWorkspace();
  const appearance = { arrangement: "side-by-side" } as const;
  resume.layout.entryLayouts = {
    version: 1,
    sections: [
      {
        sectionId: section.id,
        rule: "standard",
        defaults: "standard",
        linkAppearance: appearance,
        defaultLinkAppearance: appearance,
      },
    ],
    entries: [],
  };
  /** Points between the Website and GitHub hit areas on the first page. */
  const linkGap = ({ pages }: Awaited<ReturnType<typeof downloadSaved>>) => {
    const [website, github] = showcaseUrls.map((url) =>
      pages[0].linkRects.filter((rect) => rect.url === url),
    );
    expect(website.length * github.length).toBeGreaterThan(0);
    return (
      Math.min(...github.map(({ left }) => left)) -
      Math.max(...website.map(({ right }) => right))
    );
  };
  // TeX points to PDF points.
  const sixPoints = (6 * 72) / 72.27;
  await capturePreviewPdfs(page);
  await seed(page, document, `resume-layout/${resume.id}`);
  const form = page.getByRole("region", { name: "Editing form" });
  const output = page.getByRole("region", { name: "Resume PDF output" });
  const arrangement = form.getByRole("button", {
    name: "Arrangement & page breaks",
    exact: true,
  });
  const gap = form.getByRole("textbox", {
    name: "Between links (pt)",
    exact: true,
  });
  const save = form.getByRole("button", { name: "Save", exact: true });

  const before = await downloadSaved(page);
  const automatic = linkGap(before);
  expect(automatic).toBeGreaterThan(0);
  expect(Math.abs(automatic - sixPoints)).toBeGreaterThan(0.5);
  await arrangement.click();
  await expect(gap).toHaveValue("");
  await expect(
    form.getByRole("button", { name: "Use automatic Between links" }),
  ).toHaveAttribute("aria-pressed", "true");
  await gap.fill("6");
  await output.getByRole("button", { name: "Update preview" }).click();
  await expect(
    output.getByText("Draft PDF · Unsaved", { exact: true }),
  ).toBeVisible({ timeout: 110_000 });
  const draft = pdfLinkLayout(await inspectLatestPreview(page, "Atlas"));
  expect(draft[0].text).toContain("Website GitHub");
  expect(linkGap({ pages: draft } as never)).toBeCloseTo(sixPoints, 1);
  expect(pdfLinkLayout(await downloadSaved(page))).toEqual(
    pdfLinkLayout(before),
  );

  await save.click();
  await expect(
    form.getByText("No unsaved changes", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await arrangement.click();
  await expect(gap).toHaveValue("6");
  const saved = await downloadSaved(page);
  expect(saved.pages[0].text).toContain("Website GitHub");
  expect(linkGap(saved)).toBeCloseTo(sixPoints, 1);
});

test("prints current Experience wording separately in English and Portuguese", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1600, height: 1000 });
  const { document, entry } = fixture();
  const section = document.sections[0];
  entry.ongoing = true;
  entry.fields.find(({ key }) => key === "start")!.fact = "2025-08";
  entry.fields.find(({ key }) => key === "end")!.fact = "2024-10";
  const english = createResume(document, "en-US");
  const portuguese = createResume(document, "pt-BR");
  english.name = "English application";
  portuguese.name = "Portuguese application";
  english.layout.dateFormat = "month-first";
  portuguese.layout.dateFormat = "day-first";
  portuguese.overrides[CURRENT_ROLE_WORDING] = "Atual";
  portuguese.layout.entryLayouts = {
    version: 1,
    sections: [
      {
        sectionId: section.id,
        defaults: "standard",
        rule: entryArrangements("experience").choices.find(
          ({ id }) => id === "company-first",
        )!.rule,
      },
    ],
    entries: [],
  };
  for (const resume of [english, portuguese])
    resume.selection = [
      {
        sectionId: section.id,
        entryIds: [entry.id],
        fieldIds: entry.fields.map(({ id }) => id),
        achievementIds: [],
        linkIds: [],
      },
    ];
  document.resumes = [english, portuguese];

  await seed(page, document, `resume-wording/${english.id}`);
  const form = page.getByRole("region", { name: "Editing form" });
  const label = form.getByRole("textbox", {
    name: "Current role label",
    exact: true,
  });
  const output = page.getByRole("region", { name: "Resume PDF output" });
  await expect(label).toHaveValue("");
  await label.fill("Present");
  await output.getByRole("button", { name: "Update preview" }).click();
  await expect(
    output.getByText("Draft PDF · Unsaved", { exact: true }),
  ).toBeVisible({ timeout: 110_000 });
  await expect(
    output.getByRole("region", { name: "PDF document pages" }),
  ).toContainText("08/2025 – Present", { timeout: 40_000 });
  const text = (pdf: Awaited<ReturnType<typeof downloadSaved>>) =>
    pdf.pages
      .map(({ text }) => text)
      .join(" ")
      .replace(/\s+/g, " ");
  const old = text(await downloadSaved(page));
  expect(old).toContain("08/2025");
  expect(old).not.toMatch(/Present|10\/2024/);

  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    form.getByText("No unsaved changes", { exact: true }),
  ).toBeVisible();
  const saved = text(
    await downloadSaved(page, testInfo.outputPath("current-role-en.pdf")),
  );
  expect(saved).toContain("08/2025 – Present");
  expect(saved).not.toContain("10/2024");

  await page.goto(`/app/resume-compare/${english.id}`);
  const main = page.getByRole("main");
  await expect(
    main.getByText("Current role label", { exact: true }),
  ).toBeVisible();
  await expect(main.getByText("Present", { exact: true })).toBeVisible();
  await expect(main.getByText("Atual", { exact: true })).toBeVisible();
  await main.getByRole("tab", { name: "PDFs", exact: true }).click();
  await expect(
    main.getByRole("region", { name: /Left PDF pages/ }),
  ).toContainText("08/2025 – Present", { timeout: 110_000 });
  await expect(
    main.getByRole("region", { name: /Right PDF pages/ }),
  ).toContainText("08/2025 – Atual", { timeout: 110_000 });
  await main
    .getByRole("tabpanel", { name: "PDFs", exact: true })
    .screenshot({ path: testInfo.outputPath("current-role-comparison.png") });

  await page.goto(`/app/resume-layout/${portuguese.id}`);
  const custom = text(
    await downloadSaved(page, testInfo.outputPath("current-role-pt.pdf")),
  );
  expect(custom).toContain("08/2025 – Atual");
  expect(custom).not.toMatch(/Present|10\/2024/);

  await page.goto(`/app/resume-content/${portuguese.id}`);
  await form
    .getByRole("button", { name: "Experience entries", exact: true })
    .click({ timeout: 10_000 });
  await form
    .getByRole("button", { name: /Fields, achievements, and links/ })
    .click({ timeout: 10_000 });
  const includeLabel = form.getByRole("checkbox", {
    name: "Include Current role label",
    exact: true,
  });
  await expect(includeLabel).toBeChecked();
  await expect(
    form.getByRole("checkbox", { name: "Include End date", exact: true }),
  ).toHaveCount(0);
  await includeLabel.click();
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    form.getByText("No unsaved changes", { exact: true }),
  ).toBeVisible();
  const startOnly = text(await downloadSaved(page));
  expect(startOnly).toContain("08/2025");
  expect(startOnly).not.toMatch(/Atual|10\/2024/);
});

test("previews color changes and keeps saved PDF colors and link destinations through Save, Cancel and reload", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(20_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const { document, entry } = fixture();
  const inline = "https://example.com/inline";
  const contact = "https://example.com/contact";
  const project = "https://example.com/entry";
  document.summary.wording["en-US"] = [
    { text: "Black prose ", emphasis: false, href: "" },
    { text: "Inline reference", emphasis: false, href: inline },
    { text: " continues here.", emphasis: false, href: "" },
  ];
  document.profile.links.push({
    id: "portfolio",
    url: contact,
    label: { "en-US": "Portfolio" },
    archived: false,
  });
  entry.links.push({
    id: "project",
    url: project,
    label: { "en-US": "Project site" },
    archived: false,
  });
  const resume = createResume(document, "en-US");
  resume.summaryIncluded = true;
  resume.profileSelection = ["portfolio"];
  resume.selection = [
    {
      sectionId: document.sections[0].id,
      entryIds: [entry.id],
      fieldIds: [entry.fields[0].id],
      achievementIds: ["delivered"],
      linkIds: ["project"],
    },
  ];
  Object.assign(resume.layout, {
    bodyColor: "black",
    headingColor: "dark-navy",
    sectionDivider: "off",
  });
  document.resumes = [resume];
  await capturePreviewPdfs(page);
  await seed(page, document, `resume-layout/${resume.id}`);
  const output = page.getByRole("region", { name: "Resume PDF output" });
  const form = page.getByRole("region", { name: "Editing form" });
  const colors = form.getByRole("button", { name: "Text", exact: true });
  const openColors = async () => {
    if ((await colors.getAttribute("aria-expanded")) !== "true")
      await colors.click();
  };
  const check = (
    pdf: Awaited<ReturnType<typeof downloadSaved>>,
    link: string,
  ) => {
    expect(textColor(pdf, "Black prose")).toEqual(["#000000"]);
    expect(textColor(pdf, "EXPERIENCE")).toEqual(["#1E3A5F"]);
    for (const label of ["Inline reference", "Project site"])
      expect(textColor(pdf, label)).toEqual([link]);
    // Header contacts follow Contact color, which matches body text by default.
    expect(textColor(pdf, "Portfolio")).toEqual(["#000000"]);
    // A long inline link can yield multiple annotations for the same destination.
    expect([...new Set(pdf.pages.flatMap(({ urls }) => urls))].sort()).toEqual(
      [contact, project, inline].sort(),
    );
    expect(pdf.pages.flatMap(({ links }) => links)).toEqual(
      expect.arrayContaining([
        { url: inline, label: expect.stringContaining("Inline reference") },
        { url: contact, label: expect.stringContaining("Portfolio") },
        { url: project, label: expect.stringContaining("Project site") },
      ]),
    );
  };
  await expect(output.getByText(/^Saved PDF · Revision/)).toBeVisible({
    timeout: 110_000,
  });
  check(
    await downloadSaved(page, testInfo.outputPath("automatic-navy.pdf")),
    "#1E3A5F",
  );
  await openColors();
  const linkColor = form.getByRole("button", { name: /^Link color:/ });
  const options = page.getByRole("dialog", { name: "Link color", exact: true });
  await linkColor.click();
  await options.getByRole("button", { name: "Link blue", exact: true }).click();
  const refresh = output.getByRole("button", { name: "Update preview" });
  await refresh.click();
  await expect(
    output.getByText("Draft PDF · Unsaved", { exact: true }),
  ).toBeVisible();
  const draft = await inspectLatestPreview(page);
  expect(draft.info).toMatchObject({ Subject: "Verso unsaved draft" });
  check(draft, "#225EA8");
  check(await downloadSaved(page), "#1E3A5F");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    form.getByText("No unsaved changes", { exact: true }),
  ).toBeVisible();
  await expect(output.getByText(/^Saved PDF · Revision/)).toBeVisible();
  check(
    await downloadSaved(page, testInfo.outputPath("link-blue.pdf")),
    "#225EA8",
  );

  await openColors();
  await linkColor.click();
  await options.getByRole("button", { name: "Custom color" }).click();
  const hex = page.getByRole("textbox", { name: "Hex color" });
  await hex.fill("#115e59");
  await hex.press("Enter");
  await refresh.click();
  await expect(
    output.getByText("Draft PDF · Unsaved", { exact: true }),
  ).toBeVisible();
  check(await inspectLatestPreview(page), "#115E59");
  await form.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(output.getByText(/^Saved PDF · Revision/)).toBeVisible();
  // The preview can reuse the saved blob here, so inspect the saved download.
  check(await downloadSaved(page), "#225EA8");
  await page.reload();
  await expect(output.getByText(/^Saved PDF · Revision/)).toBeVisible();
  check(await downloadSaved(page), "#225EA8");
  await page
    .context()
    .route("https://example.com/**", (route) =>
      route.fulfill({ body: "PDF link destination" }),
    );
  const viewer = output.getByRole("region", { name: "PDF document pages" });
  for (const url of [inline, contact, project]) {
    const [popup] = await Promise.all([
      page.waitForEvent("popup"),
      viewer.getByRole("link", { name: url, exact: true }).click(),
    ]);
    await popup.waitForURL(url);
    await expect(popup.getByText("PDF link destination")).toBeVisible();
    await popup.close();
  }
});

test("paints the same Experience entry using Standard and custom styles, field colors, and weights", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const { document, entry } = fixture();
  const section = document.sections[0];
  entry.fields.find(({ key }) => key === "start")!.fact = "2021-04";
  entry.fields.find(({ key }) => key === "end")!.fact = "2024-07";
  entry.fields.find(({ key }) => key === "location")!.wording["en-US"] =
    "Porto";
  const standard = createResume(document, "en-US");
  standard.name = "Standard colors";
  standard.layout.bodyColor = "#252525";
  standard.layout.secondaryColor = "#31546D";
  standard.layout.entryTitleSize = 13;
  standard.layout.nameSize = 22;
  standard.selection = [
    {
      sectionId: section.id,
      entryIds: [entry.id],
      // Details print in selection order: Location sits between the dates.
      fieldIds: ["title", "organization", "start", "location", "end"].map(
        (key) => entry.fields.find((field) => field.key === key)!.id,
      ),
      achievementIds: [],
      linkIds: [],
    },
  ];
  const custom = {
    ...structuredClone(standard),
    id: "custom-colors",
    name: "Custom colors",
  };
  custom.layout.entryLayouts = {
    version: 1,
    sections: [
      {
        sectionId: section.id,
        defaults: "standard",
        rule: [
          {
            id: "company",
            type: "line",
            start: [{ fieldKey: "organization", style: "title" }],
            end: [],
            separator: "space",
          },
          {
            id: "role-dates",
            type: "line",
            start: [{ fieldKey: "title", style: "subtitle" }],
            end: [{ fieldKey: "dateRange", style: "secondary" }],
            separator: "space",
          },
        ],
      },
    ],
    entries: [],
  };
  // Standard stays Standard: a section color on the middle detail and an
  // entry color on the title.
  const standardColored = {
    ...structuredClone(standard),
    id: "standard-field-colors",
    name: "Standard field colors",
  };
  standardColored.layout.entryLayouts = {
    version: 1,
    sections: [
      {
        sectionId: section.id,
        rule: "standard",
        defaults: "standard",
        colors: { location: "dark-navy" },
        weights: { location: "light" },
      },
    ],
    entries: [],
    entryColors: [
      {
        sectionId: section.id,
        entryId: entry.id,
        colors: { title: "#115e59" },
      },
    ],
    entryWeights: [
      {
        sectionId: section.id,
        entryId: entry.id,
        weights: { title: "semibold" },
      },
    ],
  };
  const customColored = {
    ...structuredClone(custom),
    id: "custom-field-colors",
    name: "Custom field colors",
  };
  customColored.layout.entryLayouts!.sections[0].colors = {
    dateRange: "dark-burgundy",
  };
  customColored.layout.entryLayouts!.sections[0].weights = {
    dateRange: "extra-light",
  };
  customColored.layout.entryLayouts!.entryColors = [
    {
      sectionId: section.id,
      entryId: entry.id,
      colors: { organization: "black" },
    },
  ];
  document.resumes = [standard, custom, standardColored, customColored];
  await seed(page, document, `resume-overview/${standard.id}`);
  const original = await downloadSaved(
    page,
    testInfo.outputPath("standard-entry.pdf"),
  );
  expect(textColor(original, "Engineer")).toEqual(["#252525"]);
  expect(textColor(original, "2021-04")).toEqual(["#252525"]);
  expect(textColor(original, "Porto")).toEqual(["#252525"]);
  expect(textColor(original, "Acme")).toEqual(["#31546D"]);
  const field = (key: string) => `field/${section.id}/${key}`;
  const shared = {
    name: "Ana Silva",
    headings: "EXPERIENCE",
    [field("title")]: "Engineer",
    [field("organization")]: "Acme",
    [field("dateRange")]: "2021-04",
  };
  const withLocation = { ...shared, [field("location")]: "Porto" };
  expectSharedStyles(document, standard.id, original, withLocation);
  await page.goto(`/app/resume-overview/${custom.id}`);
  const arranged = await downloadSaved(
    page,
    testInfo.outputPath("custom-entry.pdf"),
  );
  expect(textColor(arranged, "Acme")).toEqual(["#252525"]);
  expect(textColor(arranged, "2021-04")).toEqual(["#252525"]);
  expect(textColor(arranged, "Engineer")).toEqual(["#31546D"]);
  expect(arranged.pages[0].text).toMatch(/Engineer[^\n]*2021-04/);
  expectSharedStyles(document, custom.id, arranged, shared);

  await page.goto(`/app/resume-overview/${standardColored.id}`);
  const standardPainted = await downloadSaved(
    page,
    testInfo.outputPath("standard-field-colors.pdf"),
  );
  expect(textColor(standardPainted, "Engineer")).toEqual(["#115E59"]);
  expect(textColor(standardPainted, "Porto")).toEqual(["#1E3A5F"]);
  expect(textColor(standardPainted, "2021-04")).toEqual(["#252525"]);
  expect(textColor(standardPainted, "2024-07")).toEqual(["#252525"]);
  // Both detail separators stay outside the colored field.
  expect(textColor(standardPainted, "·")).toEqual(["#252525", "#252525"]);
  expect(textColor(standardPainted, "Acme")).toEqual(["#31546D"]);
  expect(standardPainted.pages[0].text).toBe(original.pages[0].text);
  expectSharedStyles(
    document,
    standardColored.id,
    standardPainted,
    withLocation,
  );
  expect(standardPainted.pages[0].runs).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        text: expect.stringContaining("Engineer"),
        face: expect.stringMatching(/\+Inter-SemiBold$/),
      }),
      expect.objectContaining({
        text: expect.stringContaining("Porto"),
        face: expect.stringMatching(/\+Inter-Light$/),
      }),
    ]),
  );

  await page.goto(`/app/resume-overview/${customColored.id}`);
  const customPainted = await downloadSaved(
    page,
    testInfo.outputPath("custom-field-colors.pdf"),
  );
  expect(textColor(customPainted, "Acme")).toEqual(["#000000"]);
  expect(textColor(customPainted, "2021-04")).toEqual(["#701A32"]);
  expect(textColor(customPainted, "Engineer")).toEqual(["#31546D"]);
  expect(customPainted.pages[0].text).toBe(arranged.pages[0].text);
  expectSharedStyles(document, customColored.id, customPainted, shared);
  expect(customPainted.pages[0].runs).toContainEqual(
    expect.objectContaining({
      text: expect.stringContaining("2021-04"),
      face: expect.stringMatching(/\+Inter-ExtraLight$/),
    }),
  );
});

test("keeps entry arrangement drafts separate from saved downloads on mobile", async ({
  page,
}) => {
  const { document, entry } = fixture();
  const section = document.sections[0];
  entry.fields.find(({ key }) => key === "location")!.wording["en-US"] =
    "Recife";
  entry.fields.find(({ key }) => key === "start")!.fact = "2021-04";
  entry.fields.find(({ key }) => key === "end")!.fact = "2024-07";
  const resume = createResume(document, "en-US");
  resume.name = "Entry arrangement";
  resume.selection = [
    {
      sectionId: section.id,
      entryIds: [entry.id],
      fieldIds: entry.fields.map(({ id }) => id),
      achievementIds: ["delivered"],
      linkIds: [],
    },
  ];
  document.resumes = [resume];
  await page.setViewportSize({ width: 390, height: 844 });
  await seed(page, document, `resume-layout/${resume.id}`);
  const editor = page.getByRole("tab", { name: "Editor", exact: true });
  const preview = page.getByRole("tab", { name: "PDF preview", exact: true });
  const form = page.getByRole("region", { name: "Editing form" });
  const arrangement = form.getByRole("button", {
    name: "Arrangement: Company first",
    exact: true,
  });
  const viewer = page.getByRole("region", { name: "Resume PDF output" });
  // Cancel and reload remount the form with the arrangement group collapsed.
  const entries = form.getByRole("button", {
    name: "Arrangement & page breaks",
    exact: true,
  });
  const openEntries = async () => {
    if ((await entries.getAttribute("aria-expanded")) !== "true")
      await entries.click();
  };
  await openEntries();
  await arrangement.click();
  await preview.click();
  await expect(
    viewer.getByText("Draft PDF · Unsaved", { exact: true }),
  ).toBeVisible({ timeout: 110_000 });
  const original = (await downloadSaved(page)).pages[0].text;
  expect(original.indexOf("Engineer")).toBeLessThan(original.indexOf("Acme"));
  await editor.click();
  await expect(arrangement).toHaveAttribute("aria-pressed", "true");
  await form.getByRole("button", { name: "Cancel", exact: true }).click();
  await openEntries();
  await expect(
    form.getByRole("button", { name: "Arrangement: Standard", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await arrangement.click();
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    form.getByText("No unsaved changes", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await editor.click();
  await openEntries();
  await expect(arrangement).toHaveAttribute("aria-pressed", "true");
  await preview.click();
  const saved = (await downloadSaved(page)).pages[0].text;
  expect(saved.indexOf("Acme")).toBeLessThan(saved.indexOf("Engineer"));
  expect(saved).toContain("2021-04 – 2024-07");
});

test("compares saved layouts with independent reading positions and shared zoom", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1600, height: 1000 });
  const { document } = fixture();
  const section = document.sections[0];
  section.entries = Array.from({ length: 10 }, (_, index) => {
    const entry = createEntry("experience");
    entry.fields[0].wording["en-US"] = `Engineering role ${index + 1}`;
    entry.achievements = [
      {
        id: `engineering-detail-${index}`,
        archived: false,
        wording: {
          "en-US":
            "Designed accessible systems for teams across the organization. Worked with design and support to improve workflows, resolve problems, and document the decisions behind each release.",
        },
      },
    ];
    return entry;
  });
  const compact = createResume(document, "en-US");
  compact.name = "Compact A4";
  compact.selection = [
    {
      sectionId: section.id,
      entryIds: section.entries.map((entry) => entry.id),
      fieldIds: section.entries.map((entry) => entry.fields[0].id),
      achievementIds: section.entries.map((entry) => entry.achievements[0].id),
      linkIds: [],
    },
  ];
  Object.assign(compact.layout, {
    paper: "a4",
    fontSize: 9,
    marginTop: 10,
    marginBottom: 10,
    marginLeft: 10,
    marginRight: 10,
    sectionGap: 0,
    entryGap: 0,
    bulletGap: 0,
    listAbove: 0,
    listBelow: 0,
  });
  const spacious = {
    ...structuredClone(compact),
    id: crypto.randomUUID(),
    name: "Spacious Letter",
  };
  Object.assign(spacious.layout, {
    paper: "letter",
    fontSize: 12,
    lineHeight: 1.4,
    marginTop: 35,
    marginBottom: 35,
    marginLeft: 35,
    marginRight: 35,
    entryGap: 24,
    beforeDetailsGap: 12,
    listAbove: 24,
    listBelow: 24,
  });
  // Every tag renders; this one lacks full name wording, so its pane is blocked.
  document.languages.push({ tag: "es", active: true });
  const unworded = {
    ...createResume(document, "es"),
    name: "Spanish resume",
  };
  document.resumes = [compact, spacious, unworded];
  await seed(page, document, `resume-compare/${compact.id}`);

  const main = page.getByRole("main");
  const content = main.getByRole("tab", { name: "Content", exact: true });
  const pdfs = main.getByRole("tab", { name: "PDFs", exact: true });
  await expect(content).toHaveAttribute("aria-selected", "true");
  await expect(
    main.getByText("No content differences", { exact: true }),
  ).toBeVisible();
  await main.getByRole("button", { name: "Compare PDFs", exact: true }).click();
  await expect(pdfs).toBeFocused();

  const left = main.getByRole("region", {
    name: "Left · Compact A4",
    exact: true,
  });
  const right = main.getByRole("region", {
    name: "Right · Spacious Letter",
    exact: true,
  });
  const leftPdf = left.getByRole("region", { name: /Left PDF pages/ });
  const rightPdf = right.getByRole("region", { name: /Right PDF pages/ });
  await expect(leftPdf).toContainText("Ana Silva", { timeout: 110_000 });
  await expect(rightPdf).toContainText("Ana Silva", { timeout: 40_000 });
  const leftPage = left.getByRole("textbox", { name: "Left PDF page number" });
  const rightPage = right.getByRole("textbox", {
    name: "Right PDF page number",
  });
  await expect(leftPage).toHaveAccessibleDescription("of 1");
  await expect(rightPage).toHaveAccessibleDescription(/^of [2-9]$/);

  const widthRatio = async () => {
    const widths = await Promise.all(
      [leftPdf, rightPdf].map((pdf) =>
        pdf
          .locator(".pdfViewer > .page")
          .first()
          .evaluate((sheet) => sheet.clientWidth),
      ),
    );
    return widths[0] / widths[1];
  };
  await expect.poll(widthRatio).toBeCloseTo(595.28 / 612, 2);
  await page.setViewportSize({ width: 1375, height: 1000 });
  await expect.poll(widthRatio).toBeCloseTo(595.28 / 612, 2);
  await page.setViewportSize({ width: 1600, height: 1000 });

  const zoom = main.getByRole("textbox", { name: "Comparison PDF zoom" });
  const longerCount = Number(
    (await right.getByText(/^of [2-9]$/, { exact: true }).textContent())?.split(
      " ",
    )[1],
  );
  await zoom.fill("125%");
  await zoom.press("Enter");
  await expect.poll(widthRatio).toBeCloseTo(595.28 / 612, 2);

  const scrollTop = (pdf: ReturnType<Page["getByRole"]>) =>
    pdf.evaluate((scroller) => scroller.scrollTop);
  const jump = async (input: ReturnType<Page["getByRole"]>, number: number) => {
    await input.fill(String(number));
    await input.press("Enter");
    await expect(input).toHaveValue(String(number));
    // Page jumps scroll smoothly; later steps read the settled position.
    await expect
      .poll(() =>
        rightPdf.evaluate((scroller, number) => {
          const sheet = scroller.querySelector(
            `.page[data-page-number="${number}"]`,
          )!;
          const fromPage =
            sheet.getBoundingClientRect().top +
            sheet.clientTop -
            scroller.getBoundingClientRect().top;
          const fromEnd =
            scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
          return Math.min(Math.abs(fromPage), Math.abs(fromEnd));
        }, number),
      )
      .toBeLessThan(2);
  };
  const pageHeight = await rightPdf
    .locator(".page")
    .first()
    .evaluate((sheet) => sheet.clientHeight);
  const leftStart = await scrollTop(leftPdf);
  await rightPdf.hover({ position: { x: 140, y: 120 } });
  await page.mouse.wheel(0, pageHeight + 100);
  await expect(rightPage).toHaveValue("2");
  expect(await scrollTop(leftPdf)).toBe(leftStart);
  await jump(rightPage, longerCount);
  await expect(
    rightPdf.locator(
      `.page[data-page-number="${longerCount}"] canvas[role="presentation"]`,
    ),
  ).toBeVisible();
  await rightPage.fill(String(longerCount + 1));
  await rightPage.press("Enter");
  await expect(rightPage).toHaveValue(String(longerCount));
  await rightPage.fill("1");
  await rightPage.press("Escape");
  await expect(rightPage).toHaveValue(String(longerCount));
  const rightBefore = await scrollTop(rightPdf);
  await leftPdf.focus();
  await leftPdf.press("PageDown");
  await expect.poll(() => scrollTop(leftPdf)).toBeGreaterThan(leftStart + 200);
  expect(await scrollTop(rightPdf)).toBe(rightBefore);
  await expect(leftPage).toHaveValue("1");

  const savedViewport = (pdf: ReturnType<Page["getByRole"]>) =>
    pdf.evaluate((scroller) => ({
      x: scroller.scrollLeft,
      y: scroller.scrollTop,
    }));
  const leftDesktop = await savedViewport(leftPdf);

  await page.setViewportSize({ width: 430, height: 950 });
  const switcher = main.getByRole("group", { name: "Resume PDF to show" });
  const selectShort = switcher.getByRole("button", { name: /Compact A4/ });
  const selectLong = switcher.getByRole("button", { name: /Spacious Letter/ });
  await expect(selectShort).toHaveAttribute("aria-pressed", "true");
  await expect(leftPdf).toBeFocused();
  await expect(leftPage).toHaveValue("1");
  await expect(rightPdf).toHaveCount(0);
  await expect.poll(() => scrollTop(leftPdf)).toBeCloseTo(leftDesktop.y, -1);
  await selectShort.focus();
  await selectShort.press("ArrowRight");
  await expect(selectLong).toBeFocused();
  await selectLong.press("Enter");
  await expect(
    rightPdf.locator(
      `.page[data-page-number="${longerCount}"] canvas[role="presentation"]`,
    ),
  ).toBeVisible();
  await expect(rightPage).toHaveValue(String(longerCount));
  await rightPdf.hover({ position: { x: 100, y: 140 } });
  await page.mouse.wheel(90, 100);
  await expect
    .poll(async () => (await savedViewport(rightPdf)).x)
    .toBeGreaterThan(40);
  const rightMobile = await savedViewport(rightPdf);
  await selectShort.click();
  await expect(leftPage).toHaveValue("1");
  await expect.poll(() => scrollTop(leftPdf)).toBeCloseTo(leftDesktop.y, -1);
  await content.click();
  await main
    .getByRole("button", { name: "Show all rows", exact: true })
    .click();
  const experience = main.getByRole("button", { name: /^Experience \(/ });
  if ((await experience.getAttribute("aria-expanded")) !== "true")
    await experience.click();
  await expect
    .poll(
      () =>
        page
          .workers()
          .filter((worker) => worker.url().endsWith("/compiler/pdf.worker.mjs"))
          .length,
    )
    .toBe(0);
  await content.press("ArrowRight");
  await expect(pdfs).toBeFocused();
  await expect(content).toHaveAttribute("aria-selected", "true");
  await pdfs.press("Enter");
  await expect(selectShort).toHaveAttribute("aria-pressed", "true");
  await expect(leftPage).toHaveValue("1");
  await expect.poll(() => scrollTop(leftPdf)).toBeCloseTo(leftDesktop.y, -1);
  await expect(zoom).toHaveValue("125%");
  await selectLong.click();
  await expect(rightPage).toHaveValue(String(longerCount));
  await expect
    .poll(async () => (await savedViewport(rightPdf)).x)
    .toBeCloseTo(rightMobile.x, -1);
  await expect.poll(() => scrollTop(rightPdf)).toBeCloseTo(rightMobile.y, -1);
  await selectShort.click();
  await expect(leftPage).toHaveValue("1");
  await selectLong.click();
  await expect(rightPage).toHaveValue(String(longerCount));
  await jump(rightPage, 1);
  await expect(rightPdf).toContainText("Ana Silva");
  await content.click();
  await expect(
    main
      .getByRole("combobox", { name: "Show", exact: true })
      .locator('[data-slot="select-value"]'),
  ).toHaveText("All rows");
  await expect(experience).toHaveAttribute("aria-expanded", "true");
  await pdfs.click();
  await expect(selectLong).toHaveAttribute("aria-pressed", "true");
  await expect(rightPdf).toContainText("Ana Silva");

  const review = process.env.VERSO_REVIEW_PDF_COMPARISON === "1";
  const fit = main.getByRole("button", { name: "Fit width", exact: true });
  await fit.click();
  if (review)
    await page.screenshot({
      path: testInfo.outputPath("pdf-comparison-mobile.png"),
      fullPage: true,
    });

  await page.setViewportSize({ width: 1600, height: 1000 });
  await expect.poll(widthRatio).toBeCloseTo(595.28 / 612, 2);
  await jump(rightPage, longerCount);
  const endOffset = await scrollTop(rightPdf);
  expect(endOffset).toBeGreaterThan(0);
  await main
    .getByRole("combobox", { name: "Left resume", exact: true })
    .click();
  await page.getByRole("option", { name: /Spacious Letter/ }).click();
  await expect(
    main.getByRole("textbox", { name: "Left PDF page number" }),
  ).toHaveValue(String(longerCount));
  await expect(
    main.getByRole("textbox", { name: "Right PDF page number" }),
  ).toHaveValue("1");
  const movedPdf = main.getByRole("region", {
    name: "Left PDF pages for Spacious Letter",
    exact: true,
  });
  await expect.poll(() => scrollTop(movedPdf)).toBeCloseTo(endOffset, -1);
  await main
    .getByRole("combobox", { name: "Left resume", exact: true })
    .click();
  await page.getByRole("option", { name: /Compact A4/ }).click();
  await expect.poll(() => scrollTop(rightPdf)).toBeCloseTo(endOffset, -1);
  if (review)
    await page.screenshot({
      path: testInfo.outputPath("pdf-comparison-desktop.png"),
      fullPage: true,
    });

  await main
    .getByRole("combobox", { name: "Right resume", exact: true })
    .click();
  await page.getByRole("option", { name: /Spanish resume/ }).click();
  const blocked = main.getByRole("region", {
    name: "Right · Spanish resume",
    exact: true,
  });
  await blocked.getByRole("button", { name: "Issues (1)" }).click();
  await expect(blocked.getByText(/Add full name wording in es/)).toBeVisible();
  await expect(leftPdf).toContainText("Ana Silva");

  for (const [resume, count, width] of [
    [compact, 1, 595.28],
    [spacious, longerCount, 612],
  ] as const) {
    await page
      .getByRole("navigation", { name: "Workspace navigation" })
      .getByRole("button", { name: `${resume.name} (en-US)`, exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp(`/resume-overview/${resume.id}$`));
    const saved = await downloadSaved(
      page,
      review ? testInfo.outputPath(`${resume.layout.paper}.pdf`) : undefined,
    );
    expect(saved.pageCount).toBe(count);
    expect(saved.pages[0].width).toBeCloseTo(width, 0);
    expect(saved.pages[0].text).toContain("Engineering role 1");
  }
});

test("defers typing, previews an unsaved override and keeps one-click downloads saved", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { document } = fixture();
  const resume = createResume(document, "en-US");
  resume.overrides[document.profile.fields[0].id] = "Ana Silva";
  document.resumes = [resume];
  await page.addInitScript(() => {
    const original = Worker.prototype.postMessage;
    const messages: { kind: string; keys?: string[] }[] = [];
    Object.assign(window, { previewMessages: messages });
    Worker.prototype.postMessage = function (message, options) {
      if (message?.kind === "run" || message?.kind === "pieces") {
        messages.push({
          kind: message.kind,
          keys: message.pieces?.map(([key]: [string]) => key),
        });
      }
      return original.call(
        this,
        message,
        options as StructuredSerializeOptions,
      );
    };
  });
  const messages = () =>
    page.evaluate(
      () =>
        (
          window as unknown as {
            previewMessages: { kind: string; keys?: string[] }[];
          }
        ).previewMessages,
    );
  const expectedText = "Ana Draft";
  await seed(page, document, `resume-wording/${resume.id}`);
  const output = page.getByRole("region", { name: "Resume PDF output" });
  const saved = output
    .getByRole("status")
    .filter({ hasText: /^Saved PDF \u00b7 Revision/ });
  await expect(saved).toBeVisible({ timeout: 110_000 });
  const before = (await messages()).length;
  const form = page.getByRole("region", { name: "Editing form" });
  const input = form.getByRole("textbox", {
    name: "Profile \u00b7 Full name",
    exact: true,
  });
  await input.fill("Ana composing");
  await expect(output.getByText(/Draft changes pending/)).toBeVisible();
  // The coalescing window elapses while focus stays inside the editing session.
  await page.waitForTimeout(400);
  expect(await messages()).toHaveLength(before);
  await expect(output.getByText(/Draft changes pending/)).toBeVisible();
  // A synthetic composition leaves focus in the input until the final input
  // transaction. A native click can commit the composition on blur in Firefox.
  await input.evaluate((field) => {
    field.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true }),
    );
  });
  await output
    .getByRole("button", { name: "Update preview" })
    .evaluate((button) => (button as HTMLButtonElement).click());
  expect(await messages()).toHaveLength(before);
  await input.fill(expectedText);
  await input.evaluate((field, value) => {
    field.dispatchEvent(
      new CompositionEvent("compositionend", { bubbles: true, data: value }),
    );
  }, expectedText);
  await expect(
    output.getByText("Draft PDF \u00b7 Unsaved", { exact: true }),
  ).toBeVisible({ timeout: 30_000 });
  const updates = (await messages()).slice(before);
  expect(updates.filter(({ kind }) => kind === "run")).toHaveLength(1);
  expect(updates.flatMap(({ keys }) => keys ?? []).sort()).toEqual(
    [`draft/${document.profile.fields[0].id}`, "draftShape"].sort(),
  );
  const viewer = output.getByRole("region", { name: "PDF document pages" });
  await expect(viewer.getByText(expectedText, { exact: true })).toBeVisible();
  const committed = await downloadSaved(page);
  expect(committed.pages[0].text).toContain("Ana Silva");
  expect(committed.pages[0].text).not.toContain(expectedText);
  expect((committed.info as { Subject?: string }).Subject).toMatch(
    /^Verso revision /,
  );
  await form.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(saved).toBeVisible();
  await expect(viewer.getByText("Ana Silva", { exact: true })).toBeVisible();
});

test("previews bold in Wording and downloads it only after Save", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const { document } = fixture();
  const phrase = "Quarterly delivery milestone";
  const resume = createResume(document, "en-US");
  resume.summaryIncluded = true;
  resume.overrides[document.summary.id] = phrase;
  document.resumes = [resume];
  await capturePreviewPdfs(page);
  await seed(page, document, `resume-wording/${resume.id}`);
  const output = page.getByRole("region", { name: "Resume PDF output" });
  await expect(output.getByText(/^Saved PDF · Revision/)).toBeVisible({
    timeout: 110_000,
  });
  const form = page.getByRole("region", { name: "Editing form" });
  const summary = form.getByRole("group", { name: "Summary", exact: true });
  const toolbar = summary.getByRole("toolbar", { name: "Summary formatting" });
  await page.locator('[data-slot="resizable-handle"]').press("Home");
  expect((await toolbar.boundingBox())!.width).toBeLessThan(512);
  const bold = toolbar.getByRole("button", { name: "Bold", exact: true });
  await expect(bold.locator("span")).toHaveCSS("position", "absolute");
  await bold.focus();
  await bold.press("ArrowRight");
  await expect(
    toolbar.getByRole("button", { name: "Italic", exact: true }),
  ).toBeFocused();
  const field = summary.getByRole("textbox", { name: "Summary", exact: true });
  await field.click();
  await field.press("ControlOrMeta+a");
  await bold.click();
  await output.getByRole("button", { name: "Update preview" }).click();
  await expect(
    output.getByText("Draft PDF · Unsaved", { exact: true }),
  ).toBeVisible({
    timeout: 30_000,
  });
  await expect(
    output.getByRole("region", { name: "PDF document pages" }),
  ).toContainText(phrase);
  const preview = await inspectLatestPreview(page);
  const phraseFaces = (inspection: typeof preview) =>
    inspection.pages.flatMap(({ runs }) =>
      runs.filter(({ text }) => text.includes(phrase)).map(({ face }) => face),
    );
  expect(preview.info).toMatchObject({ Subject: "Verso unsaved draft" });
  expect(phraseFaces(preview)).toEqual([
    expect.stringMatching(/\+Inter-Bold$/),
  ]);
  expect(phraseFaces(await downloadSaved(page))).toEqual([
    expect.stringMatching(/\+Inter-Regular$/),
  ]);
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    form.getByText("No unsaved changes", { exact: true }),
  ).toBeVisible();
  expect(phraseFaces(await downloadSaved(page))).toEqual([
    expect.stringMatching(/\+Inter-Bold$/),
  ]);
});

test("starts a saved download from the actions menu when no PDF has been generated", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { document } = fixture();
  const resume = createResume(document, "en-US");
  document.resumes = [resume];
  await seed(page, document, `resume-overview/${resume.id}`);
  const inspection = await downloadSaved(page);
  expect(inspection.pages[0].text).toContain("Ana Silva");
  await expect(
    page.getByRole("link", { name: "Download saved PDF directly" }),
  ).toBeVisible();
});

test("keeps zoom through Layout Save and opens the latest saved PDF on narrow screens", async ({
  page,
}) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(20_000);
  const { document } = fixture();
  const resume = createResume(document, "en-US");
  resume.name = "Layout preview";
  document.resumes = [resume];
  await seed(page, document, `resume-layout/${resume.id}`);
  const pdf = page.getByRole("region", { name: "Resume PDF output" });
  const form = page.getByRole("region", { name: "Editing form" });
  const zoom = pdf.getByRole("textbox", { name: "PDF zoom" });
  const output = pdf.getByRole("status").filter({ hasText: "Revision" });
  await expect(zoom).toBeEnabled({ timeout: 110_000 });
  await zoom.fill("125");
  await zoom.press("Enter");
  await expect(zoom).toHaveValue("125%");

  const margin = form.getByRole("textbox", {
    name: "Left margin (mm)",
    exact: true,
  });
  await margin.fill("bad");
  await pdf.getByRole("button", { name: "Update preview" }).click();
  await expect(pdf.getByText(/Draft preview blocked/)).toBeVisible();
  await pdf.getByRole("button", { name: "Issues (1)", exact: true }).click();
  await pdf.getByRole("button", { name: "Go to field", exact: true }).click();
  await expect(margin).toBeFocused();
  await expect(margin).toHaveAttribute("aria-invalid", "true");
  await expect(margin).toHaveValue("bad");
  await form.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(output).toHaveText(/^Saved PDF \u00b7 Revision \d+$/);
  const before = await output.textContent();
  await form
    .getByRole("button", { name: "Paper: US Letter", exact: true })
    .click();
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(output).not.toHaveText(before!);
  await expect(output).toHaveText(/^Saved PDF \u00b7 Revision \d+$/, {
    timeout: 30_000,
  });
  await expect(zoom).toHaveValue("125%");

  const previous = await output.textContent();
  await page.setViewportSize({ width: 430, height: 900 });
  await expect(
    page.getByRole("tab", { name: "Editor", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await form.getByRole("button", { name: "Paper: A4", exact: true }).click();
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    form.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  await page.getByRole("tab", { name: "PDF preview", exact: true }).click();
  await expect(output).not.toHaveText(previous!);
  await expect(output).toHaveText(/^Saved PDF \u00b7 Revision \d+$/, {
    timeout: 30_000,
  });
  const inspection = await downloadSaved(page);
  const paper = inspection.pages[0];
  expect(paper.width).toBeCloseTo(595, 0);
  expect(paper.height).toBeCloseTo(842, 0);
});

test("previews, saves, and resets header contact layout", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  const { document } = fixture();
  const [, email, phone] = document.profile.fields;
  phone.fact = "+1 (202) 555-0147";
  const resume = createResume(document, "en-US");
  resume.profileSelection = [email.id, phone.id];
  document.resumes = [resume];
  const form = page.getByRole("region", { name: "Editing form" });
  const output = page.getByRole("region", { name: "Resume PDF output" });
  const openContacts = () =>
    form
      .getByRole("button", { name: "Header & contacts", exact: true })
      .click();
  const nameRight = form.getByRole("button", {
    name: "Name alignment: Right",
    exact: true,
  });
  const spread = form.getByRole("button", {
    name: "Contact alignment: Space between",
    exact: true,
  });
  const gap = form.getByRole("textbox", {
    name: "Between contact items (pt)",
    exact: true,
  });
  const save = form.getByRole("button", { name: "Save", exact: true });

  await seed(page, document, `resume-layout/${resume.id}`);
  await openContacts();
  await expect(gap).toHaveValue("");
  await nameRight.click();
  await spread.click();
  await gap.fill("25");
  await expect(gap).toHaveAttribute("aria-invalid", "true");
  await form
    .getByRole("button", { name: "Use automatic Between contact items" })
    .click();
  await expect(gap).toHaveValue("");
  await gap.fill("6.5");
  await output.getByRole("button", { name: "Update preview" }).click();
  await expect(
    output.getByText("Draft PDF · Unsaved", { exact: true }),
  ).toBeVisible();
  await save.click();
  await expect(save).toBeDisabled();
  await expect(
    form.getByText("No unsaved changes", { exact: true }),
  ).toBeVisible();

  await page.reload();
  await openContacts();
  await expect(nameRight).toHaveAttribute("aria-pressed", "true");
  await expect(spread).toHaveAttribute("aria-pressed", "true");
  await expect(gap).toHaveValue("6.5");
  const saved = await downloadSaved(page);
  expect(saved.pages[0].text).toContain("ana@example.com");
  expect(saved.pages[0].text).toContain(phone.fact);

  await form
    .getByRole("button", { name: "Reset Header & contacts to layout defaults" })
    .click();
  await expect(nameRight).toHaveAttribute("aria-pressed", "false");
  await expect(spread).toHaveAttribute("aria-pressed", "false");
  await expect(gap).toHaveValue("");
});

test("links the PDF phone to WhatsApp per resume and respects contact icons", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  const { document } = fixture();
  const phone = document.profile.fields.find((field) => field.key === "phone")!;
  phone.fact = "+1 (202) 555-0147";
  const destination = "https://api.whatsapp.com/send?phone=12025550147";
  const english = createResume(document, "en-US");
  const portuguese = createResume(document, "pt-BR");
  english.profileSelection = [document.profile.fields[1].id, phone.id];
  portuguese.profileSelection = [...english.profileSelection];
  portuguese.summaryIncluded = true;
  portuguese.layout.contactRows = "1";
  document.resumes = [english, portuguese];
  const form = page.getByRole("region", { name: "Editing form" });
  const output = page.getByRole("region", { name: "Resume PDF output" });
  const openContacts = () =>
    form
      .getByRole("button", { name: "Header & contacts", exact: true })
      .click();
  const whatsapp = form.getByRole("switch", {
    name: "Link phone to WhatsApp",
  });
  const save = form.getByRole("button", { name: "Save", exact: true });
  // Save is also disabled while it runs; this status appears only after it commits.
  const saved = form.getByText("No unsaved changes", { exact: true });

  await seed(page, document, `resume-layout/${english.id}`);
  await openContacts();
  await expect(whatsapp).not.toBeChecked();
  await whatsapp.press("Space");
  await expect(whatsapp).toBeChecked();
  const contactColor = form.getByRole("button", { name: /^Contact color:/ });
  await contactColor.click();
  await page
    .getByRole("dialog", { name: "Contact color", exact: true })
    .getByRole("button", { name: "Link blue", exact: true })
    .click();
  await output.getByRole("button", { name: "Update preview" }).click();
  await expect(
    output.getByText("Draft PDF \u00b7 Unsaved", { exact: true }),
  ).toBeVisible({ timeout: 110_000 });
  await expect(output.locator(`a[href="${destination}"]`)).toHaveCount(2);
  const committedBeforeSave = await downloadSaved(page);
  expect(committedBeforeSave.pages[0].urls).not.toContain(destination);
  await save.click();
  await expect(saved).toBeVisible();

  await page.reload();
  await openContacts();
  await expect(whatsapp).toBeChecked();
  await expect(contactColor).toHaveAccessibleName("Contact color: Link blue");
  const linked = await downloadSaved(
    page,
    testInfo.outputPath("whatsapp-en.pdf"),
  );
  expect(linked.pages[0].text).toContain(phone.fact);
  expect(linked.pages[0].urls).toEqual([destination, destination]);
  expect(textColor(linked, phone.fact)).toEqual(["#225EA8"]);

  await page.goto(`/app/resume-layout/${portuguese.id}`);
  await openContacts();
  await expect(whatsapp).not.toBeChecked();
  await whatsapp.check();
  await form
    .getByRole("switch", { name: "Contact icons", exact: true })
    .uncheck();
  await save.click();
  await expect(saved).toBeVisible();
  const iconsOff = await downloadSaved(
    page,
    testInfo.outputPath("whatsapp-pt.pdf"),
  );
  expect(iconsOff.pages[0].text).toContain(phone.fact);
  expect(iconsOff.pages[0].text).toContain("Resumo reutilizável");
  expect(iconsOff.pages[0].urls).toEqual([destination]);
  expect(textColor(iconsOff, phone.fact)).toEqual(["#000000"]);
});

// Portuguese exercises a non-default resume language; English output is covered above.
for (const language of ["pt-BR"]) {
  test(`renders independent committed ${language} selections and custom wording in the actual PDF`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const { document, entry } = fixture();
    const resume = createResume(document, language);
    resume.name = "Selected output";
    resume.profileSelection = [];
    resume.summaryIncluded = false;
    resume.selection = [
      {
        sectionId: document.sections[0].id,
        entryIds: [entry.id],
        fieldIds: [entry.fields[0].id],
        achievementIds: ["delivered"],
        linkIds: [],
      },
    ];
    const customTitle =
      language === "pt-BR" ? "Engenheira sênior" : "Senior Engineer";
    resume.overrides[entry.fields[0].id] = customTitle;
    document.resumes = [resume];
    await seed(page, document, `resume-content/${resume.id}`);
    await expect(
      page.getByRole("button", { name: "Search PDF", exact: true }),
    ).toBeEnabled({ timeout: 110_000 });
    const inspection = await downloadSaved(page);
    const text = inspection.pages.map((page) => page.text).join(" ");
    expect(text).toContain(resume.overrides[entry.fields[0].id]);
    expect(text).toContain(
      language === "pt-BR"
        ? "Entregou soluções acessíveis"
        : "Delivered accessible software",
    );
    expect(text).not.toContain("ana@example.com");
    expect(text).not.toContain("Reusable English summary");
    expect(text).not.toContain("Resumo reutilizável");
    expect(text).not.toContain("Acme");
    const viewer = page.getByRole("region", {
      name: "PDF viewer",
      exact: true,
    });
    await expect(
      viewer.getByRole("region", { name: "PDF document pages" }),
    ).toContainText(customTitle);
    await viewer
      .getByRole("button", { name: "Search PDF", exact: true })
      .click();
    await viewer
      .getByRole("textbox", { name: "Search PDF text" })
      .fill(customTitle);
    await expect(
      viewer.getByRole("status").filter({ hasText: "1 / 1" }),
    ).toBeVisible();
    await viewer
      .getByRole("button", { name: "Close PDF search", exact: true })
      .click();
    await viewer
      .getByRole("button", { name: "PDF navigation", exact: true })
      .click();
    await expect(
      viewer.getByRole("button", { name: "Go to PDF page 1", exact: true }),
    ).toBeVisible();
    await viewer
      .getByRole("tab", { name: "Document outline", exact: true })
      .click();
    await expect(
      viewer
        .getByRole("tabpanel", { name: "Document outline", exact: true })
        .getByRole("button")
        .first(),
    ).toBeVisible();
    await viewer
      .getByRole("button", { name: "Close PDF navigation", exact: true })
      .click();
    await viewer.getByRole("button", { name: "Fit page", exact: true }).click();
    await viewer
      .getByRole("button", { name: "PDF actions", exact: true })
      .click();
    await page
      .getByRole("menuitem", { name: "Document properties", exact: true })
      .click();
    const properties = page.getByRole("dialog", {
      name: "Document properties",
      exact: true,
    });
    await expect(
      properties.getByText("Ana Silva", { exact: true }),
    ).toHaveCount(2);
    await expect(
      properties.getByText("Selected output", { exact: true }),
    ).toHaveCount(0);
    await page.keyboard.press("Escape");
    expect(
      inspection.pages.every((page) =>
        page.fonts.every((font) => !font.missingFile && font.embeddedBytes > 0),
      ),
    ).toBe(true);
  });
}

test("keeps each Experience entry on one page in draft, saved and compared PDFs, and names an oversized entry", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(20_000);
  await page.setViewportSize({ width: 1600, height: 1000 });
  const { document } = fixture();
  const section = document.sections[0];
  // Varied entry heights make some entry straddle a page under Automatic;
  // the last entry alone is taller than a page.
  const counts = [5, 7, 4, 8, 6, 7, 5, 70];
  section.entries = counts.map((count, index) => {
    const role = index + 1;
    const entry = createEntry("experience");
    entry.fields[0].wording["en-US"] = `Role ${role}`;
    entry.achievements = Array.from({ length: count }, (_, item) => ({
      id: `r${role}-${item}`,
      archived: false,
      wording: {
        "en-US": `R${role}A${item} coordinated accessible delivery across product, design and support teams for every release.`,
      },
    }));
    entry.links = [
      {
        id: `r${role}-site`,
        url: `https://example.com/role-${role}`,
        label: { "en-US": `Role ${role} site` },
        archived: false,
      },
    ];
    return entry;
  });
  const resume = createResume(document, "en-US");
  resume.name = "Kept entries";
  resume.selection = [
    {
      sectionId: section.id,
      entryIds: section.entries.map(({ id }) => id),
      fieldIds: section.entries.map(({ fields }) => fields[0].id),
      achievementIds: section.entries.flatMap(({ achievements }) =>
        achievements.map(({ id }) => id),
      ),
      linkIds: section.entries.flatMap(({ links }) =>
        links.map(({ id }) => id),
      ),
    },
  ];
  Object.assign(resume.layout, {
    pageNumbering: "shown",
    pageNumberFormat: "page-x-of-y",
  });
  const automatic = {
    ...structuredClone(resume),
    id: crypto.randomUUID(),
    name: "Automatic breaks",
  };
  document.resumes = [resume, automatic];
  await capturePreviewPdfs(page);
  await seed(page, document, `resume-layout/${resume.id}`);
  const output = page.getByRole("region", { name: "Resume PDF output" });
  const form = page.getByRole("region", { name: "Editing form" });
  const warning =
    "“Role 8” in EXPERIENCE is taller than one page, so it continues on the next page.";

  type Pdf = Awaited<ReturnType<typeof downloadSaved>>;
  const pageOf = (pdf: Pdf, marker: string) =>
    pdf.pages.findIndex(({ text }) =>
      new RegExp(`(^|\\s)${marker}(\\s|$)`).test(text),
    );
  const spans = (pdf: Pdf) =>
    counts.map((count, index) => {
      const role = index + 1;
      return [
        pageOf(pdf, `Role ${role}`),
        pageOf(pdf, `R${role}A0`),
        pageOf(pdf, `R${role}A${count - 1}`),
      ];
    });
  const checkKept = (pdf: Pdf) => {
    const pages = spans(pdf);
    for (const [index, span] of pages.slice(0, -1).entries())
      expect(span, `Role ${index + 1}`).toEqual([span[0], span[0], span[0]]);
    // The oversized entry still breaks, starting where Automatic would.
    expect(pages.at(-1)![2]).toBeGreaterThan(pages.at(-1)![0]);
    // The heading travels with the first entry.
    expect(pageOf(pdf, "EXPERIENCE")).toBe(pages[0][0]);
    // Links print after the details, on the page of the entry's last line.
    for (const [index, count] of counts.entries()) {
      const label = `Role ${index + 1} site`;
      const linked = pdf.pages.findIndex(({ links }) =>
        links.some((link) => link.label.includes(label)),
      );
      expect(linked, label).toBe(pageOf(pdf, `R${index + 1}A${count - 1}`));
    }
    expect(pdf.outline.length).toBeGreaterThan(0);
    for (const { title, page: target } of pdf.outline)
      expect(
        pdf.pages[target]?.text.toUpperCase(),
        `bookmark ${title}`,
      ).toContain(title.toUpperCase());
    for (const [index, { text }] of pdf.pages.entries()) {
      // Page X of Y prints as "X / Y".
      expect(text).toContain(`${index + 1} / ${pdf.pageCount}`);
      expect(text.replace(/\d+ \/ \d+\s*$/, "").trim()).not.toBe("");
    }
  };

  await expect(output.getByText(/^Saved PDF · Revision/)).toBeVisible({
    timeout: 110_000,
  });
  const before = await downloadSaved(
    page,
    testInfo.outputPath("automatic.pdf"),
  );
  // Precondition: Automatic splits at least one entry that fits on a page.
  expect(
    spans(before)
      .slice(0, -1)
      .some(([title, , last]) => last !== title),
  ).toBe(true);
  await expect(output.getByText(warning)).toHaveCount(0);

  await form
    .getByRole("button", { name: "Arrangement & page breaks", exact: true })
    .click();
  await form
    .getByRole("button", {
      name: "Page breaks: Keep each entry together",
      exact: true,
    })
    .click();
  await output.getByRole("button", { name: "Update preview" }).click();
  await expect(
    output.getByText("Draft PDF · Unsaved", { exact: true }),
  ).toBeVisible({ timeout: 110_000 });
  checkKept(await inspectLatestPreview(page));
  const statuses = output.getByRole("status");
  await expect(statuses.filter({ hasText: warning })).toHaveCount(1);
  // The page-count warning keeps its own strip.
  await expect(
    statuses.filter({ hasText: /warning threshold/ }),
  ).not.toContainText(warning);

  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(output.getByText(/^Saved PDF · Revision/)).toBeVisible({
    timeout: 110_000,
  });
  await expect(output.getByText(warning)).toBeVisible();
  checkKept(await downloadSaved(page, testInfo.outputPath("kept.pdf")));

  await page.goto(`/app/resume-compare/${resume.id}`);
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Compare PDFs", exact: true }).click();
  const left = main.getByRole("region", {
    name: "Left · Kept entries",
    exact: true,
  });
  const right = main.getByRole("region", {
    name: "Right · Automatic breaks",
    exact: true,
  });
  await expect(
    left.getByRole("region", { name: /Left PDF pages/ }),
  ).toContainText("Role 1", { timeout: 110_000 });
  await expect(
    right.getByRole("region", { name: /Right PDF pages/ }),
  ).toContainText("Role 1", { timeout: 60_000 });
  await expect(left.getByText(warning)).toBeVisible();
  await expect(right.getByText(warning)).toHaveCount(0);
});

test("keeps a Portuguese section together, with custom rows, and breaks an oversized section only between entries", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(20_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  const { document } = fixture();
  const experience = document.sections[0];
  const projects = document.sections.find(({ kind }) => kind === "projects")!;
  projects.heading["pt-BR"] = "Projetos";
  const build = (
    kind: "experience" | "projects",
    prefix: string,
    name: string,
    entries: number,
    achievements: number,
  ) =>
    Array.from({ length: entries }, (_, index) => {
      const entry = createEntry(kind);
      const field = (key: string) =>
        entry.fields.find((field) => field.key === key);
      const title =
        field(kind === "experience" ? "title" : "name") ?? entry.fields[0];
      if (title.type === "text")
        title.wording["pt-BR"] = `${name} ${index + 1}`;
      const organization = field("organization");
      if (organization?.type === "text")
        organization.wording["pt-BR"] = `Empresa ${index + 1}`;
      entry.achievements = Array.from({ length: achievements }, (_, item) => ({
        id: `${prefix}${index + 1}-${item}`,
        archived: false,
        wording: {
          "pt-BR": `${prefix}${index + 1}A${item} liderou entregas acessíveis com produto, design e suporte.`,
        },
      }));
      return entry;
    });
  // Experience is taller than a page; Projects fits a page but, under
  // Automatic, straddles one after it.
  experience.entries = build("experience", "C", "Cargo", 6, 10);
  projects.entries = build("projects", "P", "Projeto", 6, 4);
  const selection = (section: typeof experience) => ({
    sectionId: section.id,
    entryIds: section.entries.map(({ id }) => id),
    fieldIds: section.entries.flatMap(({ fields }) =>
      fields
        .filter(({ key }) => ["title", "name", "organization"].includes(key))
        .map(({ id }) => id),
    ),
    achievementIds: section.entries.flatMap(({ achievements }) =>
      achievements.map(({ id }) => id),
    ),
    linkIds: [],
  });
  const automatic = createResume(document, "pt-BR");
  automatic.name = "Automático";
  automatic.selection = [selection(experience), selection(projects)];
  const companyFirst = entryArrangements("experience").choices.find(
    ({ label }) => label === "Company first",
  )!.rule;
  automatic.layout.entryLayouts = {
    version: 1,
    sections: [
      { sectionId: experience.id, rule: companyFirst, defaults: "standard" },
    ],
    entries: [],
  };
  const kept = {
    ...structuredClone(automatic),
    id: crypto.randomUUID(),
    name: "Seções juntas",
  };
  kept.layout.entryLayouts = {
    version: 1,
    sections: [
      {
        sectionId: experience.id,
        rule: companyFirst,
        defaults: "standard",
        keep: "section",
      },
      {
        sectionId: projects.id,
        rule: "standard",
        defaults: "standard",
        keep: "section",
      },
    ],
    entries: [],
  };
  document.resumes = [automatic, kept];
  const output = page.getByRole("region", { name: "Resume PDF output" });
  const saved = async (id: string, name: string) => {
    if (id === automatic.id) await seed(page, document, `resume-layout/${id}`);
    else await page.goto(`/app/resume-layout/${id}`);
    await expect(output.getByText(/^Saved PDF · Revision/)).toBeVisible({
      timeout: 110_000,
    });
    return downloadSaved(page, testInfo.outputPath(name));
  };

  type Pdf = Awaited<ReturnType<typeof downloadSaved>>;
  const pageOf = (pdf: Pdf, marker: string) =>
    pdf.pages.findIndex(({ text }) =>
      new RegExp(`(^|\\s)${marker}(\\s|$)`).test(text),
    );
  const entries = (
    pdf: Pdf,
    prefix: string,
    name: string,
    achievements: number,
  ) =>
    Array.from({ length: 6 }, (_, index) => [
      pageOf(pdf, `${name} ${index + 1}`),
      pageOf(pdf, `${prefix}${index + 1}A0`),
      pageOf(pdf, `${prefix}${index + 1}A${achievements - 1}`),
    ]);
  const before = await saved(automatic.id, "automatico.pdf");
  const projectPages = entries(before, "P", "Projeto", 4).flat();
  // Precondition: Automatic splits Projects across two pages.
  expect(new Set(projectPages).size).toBe(2);
  expect(pageOf(before, "PROJETOS")).toBe(projectPages[0]);
  await expect(
    output.getByRole("status").filter({ hasText: /taller than one page/ }),
  ).toHaveCount(0);

  const after = await saved(kept.id, "secoes-juntas.pdf");
  for (const [index, span] of [
    ...entries(after, "C", "Cargo", 10),
    ...entries(after, "P", "Projeto", 4),
  ].entries())
    expect(span, `entry ${index + 1}`).toEqual([span[0], span[0], span[0]]);
  // The oversized section breaks between entries, keeping its heading.
  const experiencePages = entries(after, "C", "Cargo", 10).map(
    ([title]) => title,
  );
  expect(new Set(experiencePages).size).toBeGreaterThan(1);
  expect(pageOf(after, "EXPERIÊNCIA")).toBe(experiencePages[0]);
  // Projects moves whole to the next page with its heading.
  const keptProjects = entries(after, "P", "Projeto", 4).flat();
  expect(new Set(keptProjects).size).toBe(1);
  expect(pageOf(after, "PROJETOS")).toBe(keptProjects[0]);
  expect(keptProjects[0]).toBeGreaterThan(projectPages[0]);
  // Custom rows still print the company first.
  const first = after.pages[experiencePages[0]].text;
  expect(first.indexOf("Empresa 1")).toBeLessThan(first.indexOf("Cargo 1"));
  for (const { title, page: target } of after.outline)
    expect(after.pages[target]?.text.toUpperCase(), title).toContain(
      title.toUpperCase(),
    );
  await expect(
    output.getByText(
      "EXPERIÊNCIA is taller than one page, so it breaks between entries.",
      { exact: true },
    ),
  ).toBeVisible();
});

test("names every current-resume download from the saved filename and reuses its PDF", async ({
  page,
}) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(20_000);
  await page.setViewportSize({ width: 1600, height: 1000 });
  const { document } = fixture();
  const resume = createResume(document, "en-US");
  resume.name = "Application";
  resume.summaryIncluded = true;
  document.resumes = [resume];
  await seed(page, document, `resume-details/${resume.id}`);
  const output = page.getByRole("region", { name: "Resume PDF output" });
  const save = page.getByRole("button", { name: "Save", exact: true });
  const direct = output.getByRole("link", {
    name: "Download saved PDF directly",
  });
  const receive = async (start: () => Promise<unknown>) => {
    const downloaded = page.waitForEvent("download", { timeout: 60_000 });
    await start();
    const file = await downloaded;
    return {
      name: file.suggestedFilename(),
      bytes: await readFile((await file.path())!),
    };
  };
  const fromMenu = () =>
    receive(() => chooseSavedPdfAction(page, "Download saved PDF"));
  const rename = async (base: string) => {
    await page.getByRole("textbox", { name: "Custom filename" }).fill(base);
    await save.click();
    await expect(save).toBeDisabled();
  };

  const automatic = await fromMenu();
  expect(automatic.name).toBe("Ana-Silva-Application.pdf");
  await expect(direct).toHaveAttribute("download", automatic.name);
  const url = await direct.getAttribute("href");
  expect(url).toMatch(/^blob:/);

  // Live: a filename-only Save keeps the same blob under the new name.
  await page
    .getByRole("combobox", { name: "PDF filename" })
    .selectOption("custom");
  await rename("Ana for Acme.pdf");
  await expect(direct).toHaveAttribute("download", "Ana for Acme.pdf");
  await expect(direct).toHaveAttribute("href", url!);

  // Manual: the reuse check restores the link without an update.
  await output.getByRole("button", { name: "PDF preview options" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Live preview" }).click();
  await page.keyboard.press("Escape");
  await rename("Ana 履歴書");
  await expect(direct).toHaveAttribute("download", "Ana 履歴書.pdf");
  await expect(direct).toHaveAttribute("href", url!);
  // An unsaved name never reaches a saved download.
  await page.getByRole("textbox", { name: "Custom filename" }).fill("Draft");
  const viaLink = await receive(() => direct.click());
  await output.getByRole("button", { name: "PDF actions" }).click();
  const viaViewer = await receive(() =>
    page
      .getByRole("menuitem", { name: "Download saved PDF", exact: true })
      .click(),
  );
  for (const file of [viaLink, viaViewer, await fromMenu()]) {
    expect(file.name).toBe("Ana 履歴書.pdf");
    expect(file.bytes.equals(automatic.bytes)).toBe(true);
  }
});

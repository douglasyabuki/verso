import { readFile } from "node:fs/promises";

import { expect, type Page, test } from "@playwright/test";

import { createEntry } from "@/lib/career/model";
import { copyResume } from "@/lib/career/resumes";
import {
  installHarness,
  installPdfInspector,
} from "@/tests/support/e2e/career-harness";
import {
  capturePreviewPdfs,
  chooseSavedPdfAction,
  inspectLatestPreview,
} from "@/tests/support/e2e/pdf-actions";
import { integrationCase } from "@/tools/compiler-proof/multiscript/app-entry";
import type { CareerDocument } from "@/types-and-constants/career";

async function seed(page: Page, document: CareerDocument, destination: string) {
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

async function inspectSaved(page: Page, specimenPath?: string) {
  const downloaded = page.waitForEvent("download", { timeout: 150_000 });
  await chooseSavedPdfAction(page, "Download saved PDF");
  const file = await downloaded;
  if (specimenPath) await file.saveAs(specimenPath);
  const bytes = await readFile((await file.path())!);
  await installPdfInspector(page);
  return page.evaluate(
    (base64) => window.careerPdf.inspectPdf(base64),
    bytes.toString("base64"),
  );
}

// One localized sample proves links, icons, and evidence reach the real PDF;
// unit career/links-and-languages covers the per-language rules.
const expectations = {
  "example-resume-pt-BR": {
    text: [
      "Inglês",
      "Avançado",
      "TOEFL iBT",
      "110/120",
      "Português",
      "Nativo",
      "Demonstração",
      "Verificar credencial",
    ],
  },
} as const;

for (const [resumeId, expected] of Object.entries(expectations))
  test(`renders sample links, icons, and language evidence in ${resumeId}`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(180_000);
    const sample = JSON.parse(
      await readFile("public/examples/alex-morgan.schema-2.json", "utf8"),
    ) as { document: CareerDocument };
    await seed(page, sample.document, `resume-overview/${resumeId}`);
    // Kept in test-results for owner visual/PDF review.
    const pdf = await inspectSaved(
      page,
      testInfo.outputPath(`${resumeId}.pdf`),
    );
    const text = pdf.pages.map((item) => item.text).join(" ");
    const urls = pdf.pages.flatMap((item) => item.urls);
    for (const value of expected.text) expect(text).toContain(value);
    // Internal names stay in the editor.
    expect(text).not.toContain("Demo link for product roles");
    expect(text).not.toContain("Writing tool pitch");
    // Profile links stay clickable, and a Website/link pair to the same
    // destination prints once.
    expect(urls).toEqual(
      expect.arrayContaining([
        "https://github.com/alex-morgan-example",
        "https://www.linkedin.com/in/alex-morgan-example",
      ]),
    );
    expect(
      urls.filter((url) => url === "https://example.com/project"),
    ).toHaveLength(1);
    expect(
      urls.filter((url) => url === "https://example.com/credential"),
    ).toHaveLength(1);
    for (const font of pdf.pages.flatMap((item) => item.fonts))
      expect(font.missingFile).toBe(false);

    // Page images for visual review of icons and layout.
    const pages = page
      .getByRole("region", { name: "Resume PDF output" })
      .getByRole("region", { name: "PDF document pages" });
    await expect(pages).toBeVisible({ timeout: 60_000 });
    await pages.screenshot({ path: testInfo.outputPath(`${resumeId}.png`) });
  });

test("formats shared certification dates independently in each resume and in draft PDF output", async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000);
  const { document } = integrationCase("en-US");
  const [yearFirst] = document.resumes;
  const certificates = document.sections.find(
    ({ kind }) => kind === "certifications",
  )!;
  const languages = document.sections.find(({ kind }) => kind === "languages")!;
  const [spoken] = languages.entries;
  certificates.entries = [
    ["Full date certificate", "2024-04-09"],
    ["Month precision certificate", "2024-04"],
    ["Year precision certificate", "2024"],
  ].map(([title, fact]) => {
    const entry = createEntry("certifications");
    entry.fields.find(({ key }) => key === "title")!.wording["en-US"] = title;
    entry.fields.find(({ key }) => key === "issued")!.fact = fact;
    return entry;
  });
  spoken.evidence = certificates.entries.map(({ id }) => ({
    id: crypto.randomUUID(),
    entryId: id,
    archived: false,
  }));
  yearFirst.name = "Year first resume";
  delete yearFirst.layout.dateFormat;
  delete yearFirst.layout.showDateDay;
  yearFirst.summaryIncluded = false;
  yearFirst.layout.pageNumbering = "hidden";
  yearFirst.selection = [
    {
      sectionId: certificates.id,
      entryIds: certificates.entries.map(({ id }) => id),
      fieldIds: certificates.entries.flatMap(({ fields }) =>
        fields
          .filter(({ key }) => key === "title" || key === "issued")
          .map(({ id }) => id),
      ),
      achievementIds: [],
      linkIds: [],
    },
    {
      ...yearFirst.selection.find(
        ({ sectionId }) => sectionId === languages.id,
      )!,
      evidenceIds: spoken.evidence.map(({ id }) => id),
    },
  ];
  const other = copyResume(yearFirst, "en-US");
  other.name = "Day first resume";
  other.layout.dateFormat = "day-first";
  document.resumes.push(other);

  const assertDates = (
    pdf: Awaited<ReturnType<typeof inspectSaved>>,
    expected: string[],
  ) => {
    const text = pdf.pages.map(({ text }) => text).join("\n");
    const certificationStart = text.search(/\bCertifications\b/i);
    const languagesStart = text.search(/\bLanguages\b/i);
    expect(certificationStart).toBeGreaterThan(-1);
    expect(languagesStart).toBeGreaterThan(certificationStart);
    for (const [section, printed] of [
      ["Certifications", text.slice(certificationStart, languagesStart)],
      ["Languages", text.slice(languagesStart)],
    ]) {
      expect(printed.match(/[0-9][0-9/-]*/g), section).toEqual(expected);
    }
  };
  const form = page.getByRole("region", { name: "Editing form" });
  const output = page.getByRole("region", { name: "Resume PDF output" });
  const pages = output.getByRole("region", { name: "PDF document pages" });
  const draft = output.getByText("Draft PDF · Unsaved", { exact: true });
  const entries = form.getByRole("button", { name: "Entries", exact: true });
  const showDay = form.getByRole("checkbox", {
    name: "Show day when available",
  });
  const update = output.getByRole("button", { name: "Update preview" });
  await capturePreviewPdfs(page);
  await seed(page, document, `resume-layout/${yearFirst.id}`);
  assertDates(await inspectSaved(page, testInfo.outputPath("year-first.pdf")), [
    "2024-04-09",
    "2024-04",
    "2024",
  ]);
  await entries.click();
  await showDay.click();
  await update.click();
  await expect(draft).toBeVisible({ timeout: 120_000 });
  assertDates(await inspectLatestPreview(page), ["2024-04", "2024-04", "2024"]);
  await form.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(
    form.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();

  await page.goto(`/app/resume-layout/${other.id}`);
  assertDates(await inspectSaved(page, testInfo.outputPath("day-first.pdf")), [
    "09/04/2024",
    "04/2024",
    "2024",
  ]);

  await entries.click();
  await form
    .getByRole("button", { name: "Date format: Month first", exact: true })
    .click();
  await update.click();
  await expect(draft).toBeVisible({ timeout: 120_000 });
  await expect(pages).toContainText("04/09/2024");
  assertDates(await inspectLatestPreview(page), [
    "04/09/2024",
    "04/2024",
    "2024",
  ]);

  await showDay.click();
  await update.click();
  await expect(draft).toBeVisible({ timeout: 120_000 });
  await expect(pages).not.toContainText("04/09/2024", { timeout: 120_000 });
  assertDates(await inspectLatestPreview(page), ["04/2024", "04/2024", "2024"]);
  assertDates(await inspectSaved(page), ["09/04/2024", "04/2024", "2024"]);

  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(output.getByRole("status").first()).toContainText(
    "Saved PDF · Revision",
    { timeout: 120_000 },
  );
  assertDates(await inspectSaved(page, testInfo.outputPath("day-hidden.pdf")), [
    "04/2024",
    "04/2024",
    "2024",
  ]);
  await installHarness(page);
  const facts = await page.evaluate(async (sectionId) => {
    const storage = await window.careerHarness.openCareerStorage();
    try {
      const { document } = await storage.load();
      return document.sections
        .find(({ id }) => id === sectionId)!
        .entries.map(
          ({ fields }) => fields.find(({ key }) => key === "issued")!.fact,
        );
    } finally {
      storage.close();
    }
  }, certificates.id);
  expect(facts).toEqual(["2024-04-09", "2024-04", "2024"]);
});

test("uses independent attachment choices in draft and downloaded PDFs for both resumes", async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000);
  const { document } = integrationCase("en-US");
  const [first] = document.resumes;
  const certificates = document.sections.find(
    ({ kind }) => kind === "certifications",
  )!;
  const languages = document.sections.find(({ kind }) => kind === "languages")!;
  const [spoken] = languages.entries;
  const credential = createEntry("certifications");
  credential.name = "TOEFL";
  const website = "https://example.com/toefl";
  const verify = "https://example.com/verify-toefl";
  for (const field of credential.fields) {
    if (field.key === "title") field.wording["en-US"] = "TOEFL iBT";
    if (field.key === "organization")
      field.wording["en-US"] = "Testing Service";
    if (field.key === "score") field.fact = "110/120";
    if (field.key === "issued") field.fact = "2024-04-09";
    if (field.key === "url") field.fact = website;
  }
  credential.links.push({
    id: "verify-toefl",
    archived: false,
    url: verify,
    label: { "en-US": "Verify result" },
  });
  certificates.entries = [credential];
  spoken.name = "English";
  spoken.evidence = [
    { id: "english-toefl", entryId: credential.id, archived: false },
  ];
  first.summaryIncluded = false;
  first.profileSelection = [];
  first.layout.dateFormat = "year-first";
  first.layout.showDateDay = "on";
  first.selection = [
    {
      sectionId: certificates.id,
      entryIds: [credential.id],
      achievementIds: [],
      linkIds: ["verify-toefl"],
      fieldIds: credential.fields
        .filter(({ key }) => ["title", "organization", "issued"].includes(key))
        .map(({ id }) => id),
    },
    {
      ...first.selection.find(({ sectionId }) => sectionId === languages.id)!,
      evidenceIds: ["english-toefl"],
    },
  ];
  const second = copyResume(first);
  second.layout.dateFormat = "day-first";
  second.selection[1].hiddenEvidenceDetails = {
    "english-toefl": { score: true, issued: true },
  };
  document.resumes.push(second);

  const assertPdf = (
    pdf: Awaited<ReturnType<typeof inspectSaved>>,
    date: string,
    shown: { issuer: boolean; score: boolean; date: boolean; links: boolean },
  ) => {
    const text = pdf.pages.map(({ text }) => text).join("\n");
    const certificationStart = text.search(/\bCertifications\b/i);
    const languageStart = text.search(/\bLanguages\b/i);
    expect(certificationStart).toBeGreaterThanOrEqual(0);
    expect(languageStart).toBeGreaterThan(certificationStart);
    const standalone = text.slice(certificationStart, languageStart);
    const attached = text.slice(languageStart);
    for (const value of ["TOEFL iBT", "Testing Service", date, "Verify result"])
      expect(standalone).toContain(value);
    expect(standalone).not.toContain("110/120");
    expect(standalone).not.toContain(website);
    expect(attached).toContain("TOEFL iBT");
    for (const [value, included] of [
      ["Testing Service", shown.issuer],
      ["110/120", shown.score],
      [date, shown.date],
      ["Verify result", shown.links],
      [website, shown.links],
    ] as const) {
      if (included) expect(attached).toContain(value);
      else expect(attached).not.toContain(value);
    }
    const urls = pdf.pages.flatMap((item) => item.urls);
    expect(urls.filter((url) => url === verify)).toHaveLength(
      shown.links ? 2 : 1,
    );
    expect(urls.filter((url) => url === website)).toHaveLength(
      shown.links ? 1 : 0,
    );
  };

  const form = page.getByRole("region", { name: "Editing form" });
  const output = page.getByRole("region", { name: "Resume PDF output" });
  const pdfPages = output.getByRole("region", { name: "PDF document pages" });
  const save = form.getByRole("button", { name: "Save", exact: true });
  const openDetails = async () => {
    await form
      .getByRole("button", { name: "Languages entries", exact: true })
      .click();
    await form
      .getByRole("button", { name: /^Fields, tests, details, and links/ })
      .click();
    await form
      .getByRole("button", { name: "Details to show for TOEFL", exact: true })
      .click();
  };
  const updateDraft = async () => {
    await output.getByRole("button", { name: "Update preview" }).click();
    await expect(
      output.getByText("Draft PDF · Unsaved", { exact: true }),
    ).toBeVisible({ timeout: 120_000 });
    await expect(pdfPages).toContainText("TOEFL iBT");
    return inspectLatestPreview(page);
  };
  await capturePreviewPdfs(page);
  await seed(page, document, `resume-content/${first.id}`);
  const firstSaved = { issuer: true, score: true, date: true, links: true };
  const firstDraft = { ...firstSaved, issuer: false, links: false };
  await openDetails();
  await form.getByRole("checkbox", { name: "Issuer", exact: true }).click();
  await form
    .getByRole("checkbox", { name: "Verification links", exact: true })
    .click();
  assertPdf(await updateDraft(), "2024-04-09", firstDraft);
  assertPdf(await inspectSaved(page), "2024-04-09", firstSaved);
  await save.click();
  await expect(save).toBeDisabled();
  await expect(output.getByRole("status").first()).toContainText(
    "Saved PDF · Revision",
    { timeout: 120_000 },
  );
  assertPdf(
    await inspectSaved(page, testInfo.outputPath("year-first-attachment.pdf")),
    "2024-04-09",
    firstDraft,
  );

  await page.goto(`/app/resume-content/${second.id}`);
  const secondSaved = { issuer: true, score: false, date: false, links: true };
  const secondDraft = { ...secondSaved, date: true };
  await openDetails();
  await form.getByRole("checkbox", { name: "Issue date", exact: true }).click();
  assertPdf(await updateDraft(), "09/04/2024", secondDraft);
  assertPdf(
    await inspectSaved(page, testInfo.outputPath("day-first-attachment.pdf")),
    "09/04/2024",
    secondSaved,
  );
});

import { readFile } from "node:fs/promises";

import { devices, expect, type Page, test } from "@playwright/test";

import { createEntry } from "@/lib/career/model";
import { createResume } from "@/lib/career/resumes";
import {
  installHarness,
  installPdfInspector,
} from "@/tests/support/e2e/career-harness";
import { chooseSavedPdfAction } from "@/tests/support/e2e/pdf-actions";
import { integrationCase } from "@/tools/compiler-proof/multiscript/app-entry";
import type { CareerDocument } from "@/types-and-constants/career";

// Every PDF here comes from the production renderer in the preview worker.
test.describe.configure({ timeout: 120_000 });

async function seed(page: Page, document: CareerDocument, destination: string) {
  await page.goto("/app");
  await expect(
    page.getByRole("heading", {
      name: "Career details · Overview",
      exact: true,
    }),
  ).toBeVisible({ timeout: 20_000 });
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

async function downloadSaved(page: Page, specimenPath?: string) {
  const downloaded = page.waitForEvent("download", { timeout: 110_000 });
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

const normalize = (value: string) =>
  value.normalize("NFC").replace(/\s+/g, " ").trim().toUpperCase();

test("positions captioned dates and a custom date range in an Arabic PDF", async ({
  page,
}, testInfo) => {
  const tag = "ar-SA";
  const { document, resumeId } = integrationCase(tag);
  const [resume] = document.resumes;
  const certificates = document.sections.find(
    ({ kind }) => kind === "certifications",
  )!;
  certificates.heading[tag] = "الشهادات";
  const [standard] = certificates.entries;
  standard.fields.find(({ key }) => key === "issued")!.fact = "2024-04-09";
  const paired = createEntry("certifications");
  paired.fields.find(({ key }) => key === "title")!.wording[tag] =
    "شهادة متقدمة";
  paired.fields.find(({ key }) => key === "organization")!.wording[tag] =
    Array.from({ length: 18 }, () => "التحرير").join(" ");
  paired.fields.find(({ key }) => key === "issued")!.fact = "2025-06-13";
  certificates.entries.push(paired);
  const experience = document.sections.find(
    ({ kind }) => kind === "experience",
  )!;
  const [job] = experience.entries;
  job.fields.find(({ key }) => key === "start")!.fact = "2021-02-03";
  job.fields.find(({ key }) => key === "end")!.fact = "2024-10-27";
  resume.selection = [
    {
      sectionId: certificates.id,
      entryIds: [standard.id, paired.id],
      fieldIds: [standard, paired].flatMap(({ fields }) =>
        fields
          .filter(({ key }) =>
            ["title", "organization", "issued"].includes(key),
          )
          .map(({ id }) => id),
      ),
      achievementIds: [],
      linkIds: [],
    },
    {
      sectionId: experience.id,
      entryIds: [job.id],
      fieldIds: job.fields
        .filter(({ key }) => ["title", "start", "end"].includes(key))
        .map(({ id }) => id),
      achievementIds: [],
      linkIds: [],
    },
  ];
  resume.summaryIncluded = false;
  resume.layout.dateFormat = "day-first";
  resume.layout.credentialDateCaptions = "on";
  resume.layout.entryLayouts = {
    version: 1,
    sections: [
      {
        sectionId: experience.id,
        defaults: "standard",
        rule: [
          {
            id: "dates",
            type: "line",
            separator: "space",
            start: [{ fieldKey: "title", style: "title" }],
            end: [{ fieldKey: "dateRange", style: "secondary" }],
          },
        ],
      },
    ],
    entries: [
      {
        sectionId: certificates.id,
        entryId: paired.id,
        rule: [
          {
            id: "paired-credential",
            type: "line",
            separator: "space",
            start: [{ fieldKey: "organization", style: "secondary" }],
            end: [{ fieldKey: "issued", style: "secondary" }],
          },
        ],
      },
    ],
  };

  await seed(page, document, `resume-overview/${resumeId}`);
  const pdf = await downloadSaved(
    page,
    testInfo.outputPath("arabic-dates.pdf"),
  );
  expect(pdf.pageCount).toBe(1);
  const [{ positions, text }] = pdf.pages;
  const compact = (value: string) => value.replace(/\s/g, "");
  const item = (value: string) => {
    const matches = positions.filter(({ text }) => text.trim() === value);
    expect(matches, value).toHaveLength(1);
    return matches[0];
  };
  const date = (value: string) => {
    expect(text).toContain(value);
    const number = item(value);
    const line = positions.filter(
      ({ baseline }) => Math.abs(baseline - number.baseline) < 0.1,
    );
    const numberIndex = line.indexOf(number);
    // The pinned reader emits the RTL caption as several positioned text items.
    const expectedCaption = compact("صدر في");
    let captionStart = numberIndex;
    let caption = "";
    while (captionStart > 0 && caption.length < expectedCaption.length) {
      caption = compact(line[--captionStart].text) + caption;
    }
    expect(caption, `caption aligned with ${value}`).toBe(expectedCaption);
    const captionRuns = line.slice(captionStart, numberIndex);
    const captionLeft = Math.min(...captionRuns.map(({ left }) => left));
    const captionRight = Math.max(...captionRuns.map(({ right }) => right));
    const gap = captionLeft - number.right;
    expect(gap, `caption gap for ${value}`).toBeGreaterThan(1);
    return {
      number,
      captionLeft,
      captionRight,
      gap,
      neighbor: line.slice(0, captionStart),
    };
  };
  const standardDate = date("09/04/2024");
  const { neighbor, ...pairedDate } = date("13/06/2025");
  const joined = (runs: typeof positions) =>
    compact(runs.map(({ text }) => text).join(""));
  expect(joined(neighbor)).toMatch(/^(?:التحرير)+$/u);
  const baselines = [...new Set(positions.map(({ baseline }) => baseline))];
  const wrapped = baselines
    .filter((baseline) => baseline < pairedDate.number.baseline - 1)
    .map((baseline) => positions.filter((run) => run.baseline === baseline))
    .filter((line) => /^(?:التحرير)+$/u.test(joined(line)));
  expect(wrapped.length).toBeGreaterThan(0);
  expect(joined([...neighbor, ...wrapped.flat()])).toBe("التحرير".repeat(18));
  const neighborGap =
    Math.min(...[...neighbor, ...wrapped.flat()].map(({ left }) => left)) -
    pairedDate.captionRight;
  expect(neighborGap).toBeGreaterThan(1);

  expect(text).toContain("03/02/2021 – 27/10/2024");
  const start = item("03/02/2021");
  const dash = item("–");
  const end = item("27/10/2024");
  expect(start.baseline).toBeCloseTo(dash.baseline, 1);
  expect(end.baseline).toBeCloseTo(dash.baseline, 1);
  expect(start.right).toBeLessThan(dash.left);
  expect(dash.right).toBeLessThan(end.left);
  await testInfo.attach("Arabic PDF text coordinates", {
    body: JSON.stringify(
      {
        standard: { ...standardDate, neighbor: undefined },
        paired: {
          ...pairedDate,
          neighborGap,
          neighborLines: 1 + wrapped.length,
        },
        range: { start, dash, end },
      },
      null,
      2,
    ),
    contentType: "application/json",
  });
});

for (const [tag, bold, combined, boldFace, combinedFace] of [
  ["en-US", "Delivery", "Milestone", "Inter-Bold", "Inter-BoldItalic"],
  ["pt-BR", "Publicação", "Soluções", "Inter-Bold", "Inter-BoldItalic"],
  ["ar-SA", "منصة", "النشر", "Noto-arabic-700", "Noto-arabic-900"],
  ["zh-Hans-CN", "出版工具", "数据团队", "Noto-sc-700", "Noto-sc-900"],
  ["zh-Hant-TW", "出版工具", "資料團隊", "Noto-tc-700", "Noto-tc-900"],
  ["ja-JP", "出版ツール", "データチーム", "Noto-jp-700", "Noto-jp-900"],
  ["ko-KR", "출판", "데이터", "Noto-kr-700", "Noto-kr-900"],
]) {
  test(`embeds the bold and combined faces in a saved ${tag} PDF`, async ({
    page,
  }, testInfo) => {
    const { document, resumeId } = integrationCase(tag);
    const href = "https://example.com/formatting";
    document.summary.wording[tag] = [
      { text: `${bold} `, bold: true, emphasis: false, href },
      { text: combined, bold: true, emphasis: true, href },
    ];
    await seed(page, document, `resume-wording/${resumeId}`);
    const inspection = await downloadSaved(
      page,
      testInfo.outputPath(`${tag}.pdf`),
    );
    expect((inspection.info as { Language?: string }).Language).toBe(tag);
    for (const [phrase, faceName] of [
      [bold, boldFace],
      [combined, combinedFace],
    ]) {
      const sheet = inspection.pages.find(({ runs }) =>
        runs.some(
          ({ text, face }) =>
            text.normalize("NFC").replace(/\s/g, "").includes(phrase) &&
            face.endsWith(`+${faceName}`),
        ),
      );
      expect(sheet, `${phrase} uses ${faceName}`).toBeDefined();
      expect(sheet?.fonts).toContainEqual(
        expect.objectContaining({
          name: expect.stringMatching(new RegExp(`\\+${faceName}$`)),
          missingFile: false,
          embeddedBytes: expect.any(Number),
        }),
      );
      expect(
        sheet?.fonts.find(({ name }) => name.endsWith(`+${faceName}`))
          ?.embeddedBytes,
      ).toBeGreaterThan(0);
    }
    expect(
      inspection.pages
        .flatMap(({ urls }) => urls)
        .filter((url) => url === href),
    ).toHaveLength(1);
  });
}

// One Latin, one right-to-left, and one mixed Han/kana script cover the app path.
// Every integration language is checked by tools/compiler-proof/multiscript/app.mjs.
for (const tag of ["en-US", "ar-SA", "ja-JP"]) {
  test(`creates, previews, saves, and downloads a ${tag} resume`, async ({
    page,
  }) => {
    const item = integrationCase(tag);
    await seed(page, item.document, `resume-wording/${item.resumeId}`);
    const output = page.getByRole("region", { name: "Resume PDF output" });
    await expect(output.getByRole("status").first()).toContainText(
      "Saved PDF · Revision",
      { timeout: 110_000 },
    );
    // Write in this resume: append to its full name, preview the draft, then Save.
    const name = page.getByRole("group", { name: "Profile · Full name" });
    await name.getByRole("button", { name: "Customize" }).click();
    const field = name.getByRole("textbox");
    const fullName = await field.inputValue();
    await field.fill(`${fullName} Edited`);
    await output.getByRole("button", { name: "Update preview" }).click();
    await expect(output.getByRole("status").first()).toContainText(
      "Draft PDF · Unsaved",
      { timeout: 120_000 },
    );
    await expect(
      output.getByRole("region", { name: "PDF document pages" }),
    ).toContainText("Edited");
    const form = page.getByRole("region", { name: "Editing form" });
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await expect(
      form.getByText("No unsaved changes", { exact: true }),
    ).toBeVisible();
    const inspection = await downloadSaved(page);
    expect((inspection.info as { Language?: string }).Language).toBe(tag);
    const text = normalize(inspection.pages.map((page) => page.text).join(" "));
    expect(text).toContain("EDITED");
    for (const value of item.expected) expect(text).toContain(normalize(value));
    expect(inspection.pages.flatMap((page) => page.urls)).toContain(
      "https://example.com/report",
    );
  });
}

test("hidden unsupported text never blocks; a missing heading blocks until a draft fixes it", async ({
  page,
}) => {
  const item = integrationCase("ar-SA");
  const experience = item.document.sections.find(
    (section) => section.kind === "experience",
  )!;
  // Excluded content may hold characters the renderer cannot draw.
  experience.entries[0].achievements.push({
    id: "hidden-emoji",
    archived: false,
    wording: { "ar-SA": "أطلقتُ 🚀" },
  });
  delete experience.heading["ar-SA"];
  await seed(page, item.document, `resume-wording/${item.resumeId}`);
  const output = page.getByRole("region", { name: "Resume PDF output" });
  await output.getByRole("button", { name: /^Issues/ }).click();
  await expect(output.getByText(/add a section heading in ar-SA/)).toBeVisible({
    timeout: 120_000,
  });
  await expect(output.getByText(/verified character set/)).toHaveCount(0);
  // The Required headings group lists the section; customizing it previews a draft.
  const required = page
    .getByRole("group", { name: /Experience · Heading/ })
    .first();
  await expect(required.getByText("Required for PDF")).toBeVisible();
  await output.getByRole("button", { name: "Edit wording" }).click();
  const heading = required.getByRole("textbox");
  await expect(heading).toBeFocused();
  await heading.fill("الخبرة العملية");
  await output.getByRole("button", { name: "Update preview" }).click();
  await expect(output.getByRole("status").first()).toContainText(
    "Draft PDF · Unsaved",
    { timeout: 120_000 },
  );
  const save = page
    .getByRole("region", { name: "Editing form" })
    .getByRole("button", { name: "Save", exact: true });
  await save.click();
  await expect(output.getByRole("status").first()).toContainText(
    "Saved PDF · Revision",
    { timeout: 90_000 },
  );
  await heading.fill("");
  await output.getByRole("button", { name: "Update preview" }).click();
  await expect(output.getByRole("status").first()).toContainText(
    "Draft preview blocked",
  );
  await expect(output.getByRole("status").first()).toContainText(
    "Out of date · Saved PDF · Revision",
  );
  await expect(save).toBeEnabled();
  await save.click();
  await expect(output.getByRole("status").first()).toContainText(
    "Saved PDF blocked",
  );
});

test("a failed refresh keeps the last PDF out of date and Retry recovers", async ({
  page,
}) => {
  const item = integrationCase("en-US");
  await seed(page, item.document, `resume-wording/${item.resumeId}`);
  const output = page.getByRole("region", { name: "Resume PDF output" });
  await expect(output.getByRole("status").first()).toContainText(
    "Saved PDF · Revision",
    { timeout: 110_000 },
  );
  // Hangul needs the Korean font pack and no Han forms; fail its first download.
  let blocked = true;
  await page.route("**/renderer/packs/kr.font.br", (route) =>
    blocked ? route.fulfill({ status: 503, body: "" }) : route.continue(),
  );
  const name = page.getByRole("group", { name: "Profile · Full name" });
  await name.getByRole("button", { name: "Customize" }).click();
  await name.getByRole("textbox").fill("김민준 Alex");
  await output.getByRole("button", { name: "Update preview" }).click();
  await expect(output.getByRole("status").first()).toContainText(
    "Out of date · Saved PDF · Revision",
    { timeout: 120_000 },
  );
  await expect(output.getByRole("alert")).toBeVisible();
  blocked = false;
  await output.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(output.getByRole("status").first()).toContainText(
    "Draft PDF · Unsaved",
    { timeout: 120_000 },
  );
});

test("a resume whose language implies no Han forms renders Simplified Chinese", async ({
  page,
}) => {
  const item = integrationCase("en-US");
  const job = item.document.sections.find(
    (section) => section.kind === "experience",
  )!.entries[0];
  job.fields.find((field) => field.key === "organization")!.wording["en-US"] =
    "示例出版公司";
  await seed(page, item.document, `resume-content/${item.resumeId}`);
  const output = page.getByRole("region", { name: "Resume PDF output" });
  await expect(
    output.getByRole("region", { name: "PDF document pages" }),
  ).toContainText("示例出版公司", {
    timeout: 120_000,
  });
});

test("blocks one comparison pane while the other renders", async ({ page }) => {
  const item = integrationCase("en-US");
  const second = createResume(item.document, "en-US");
  second.name = "Second";
  const custom = createEntry("custom");
  custom.fields[0].wording["en-US"] = "Unheaded role";
  const section = {
    id: "unheaded",
    kind: "custom" as const,
    icon: "file-text" as const,
    name: "Unheaded",
    heading: {},
    archived: false,
    entries: [custom],
  };
  item.document.sections.push(section);
  second.selection = [
    {
      sectionId: section.id,
      entryIds: [custom.id],
      fieldIds: [custom.fields[0].id],
      achievementIds: [],
      linkIds: [],
    },
  ];
  item.document.resumes.push(second);
  await seed(page, item.document, `resume-compare/${item.resumeId}`);
  await page.getByRole("tab", { name: "PDFs" }).click();
  const main = page.getByRole("main");
  const left = main.getByRole("region", {
    name: "Left · Integration en-US",
    exact: true,
  });
  await expect(left.getByRole("status").first()).toHaveText("PDF ready", {
    timeout: 120_000,
  });
  await expect(left).toContainText("Alex Example");
  // The other pane is blocked by its unheaded section; its issue names the fix.
  await main
    .getByRole("button", { name: "Right · Second PDF blocked" })
    .click();
  const right = main.getByRole("region", {
    name: "Right · Second",
    exact: true,
  });
  await right.getByRole("button", { name: /^Issues/ }).click();
  await expect(right.getByText(/add a section heading in en-US/)).toBeVisible();
});

test.describe("touch viewport", () => {
  const { viewport, hasTouch, deviceScaleFactor, userAgent } =
    devices["Pixel 7"];
  test.use({
    viewport,
    hasTouch,
    deviceScaleFactor,
    userAgent,
    reducedMotion: "reduce",
  });

  test("opens the responsive preview, uses its toolbar, and downloads saved Arabic", async ({
    page,
  }) => {
    const item = integrationCase("ar-SA");
    await seed(page, item.document, `resume-wording/${item.resumeId}`);
    const previewTab = page.getByRole("tab", {
      name: "PDF preview",
      exact: true,
    });
    await previewTab.tap();
    const region = page.getByRole("region", { name: "Resume PDF output" });
    await region.getByRole("button", { name: "Update preview" }).tap();
    await expect(region.getByRole("status").first()).toContainText(
      "Saved PDF · Revision",
      { timeout: 90_000 },
    );
    await expect(
      region.getByRole("button", { name: "Search PDF", exact: true }),
    ).toBeEnabled();
    await expect(
      region.getByRole("textbox", { name: /page number/i }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBe(0);
    const inspection = await downloadSaved(page);
    expect((inspection.info as { Language?: string }).Language).toBe("ar-SA");
    expect(inspection.pages[0].text).toContain(item.expected[0]);
    await page.getByRole("tab", { name: "Editor", exact: true }).tap();
    await expect(
      page.getByRole("region", { name: "Editing form" }),
    ).toBeVisible();
  });
});

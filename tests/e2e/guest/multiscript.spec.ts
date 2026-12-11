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
test.describe.configure({ timeout: 240_000 });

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
  const downloaded = page.waitForEvent("download", { timeout: 180_000 });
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
      { timeout: 180_000 },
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
    { timeout: 180_000 },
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

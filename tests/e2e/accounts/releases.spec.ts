import { randomUUID } from "node:crypto";

import { expect, type Page, test } from "@playwright/test";

import { createCareerDocument, createEntry } from "@/lib/career/model";
import { createResume } from "@/lib/career/resumes";
import { accountsTestEnv } from "@/playwright.accounts.config";
import {
  database,
  seedLegacyLink,
  setupAccountTests,
  signIn,
  status,
} from "@/tests/support/e2e/accounts";
import { installPdfInspector } from "@/tests/support/e2e/career-harness";
import {
  chooseSavedPdfAction,
  shareVersion,
} from "@/tests/support/e2e/pdf-actions";
import { CURRENT_ROLE_WORDING } from "@/types-and-constants/career";
setupAccountTests();

test.describe("public PDFs", () => {
  /** Seed a committed account workspace whose only resume is ready for output. */
  async function seedReadyWorkspace(
    userId: string,
    customize?: (
      resume: ReturnType<typeof createResume>,
      sectionId: string,
    ) => void,
  ) {
    const document = createCareerDocument();
    document.profile.fields[0].wording = { "en-US": "Ana Public" };
    const resume = createResume(document, "en-US");
    resume.name = "Public application";
    resume.layout.dateFormat = "month-first";
    resume.overrides[CURRENT_ROLE_WORDING] = "Present";
    const section = document.sections.find(
      ({ kind }) => kind === "experience",
    )!;
    const entry = createEntry("experience");
    entry.ongoing = true;
    entry.fields.find(({ key }) => key === "title")!.wording["en-US"] =
      "Engineer";
    entry.fields.find(({ key }) => key === "start")!.fact = "2025-08";
    entry.fields.find(({ key }) => key === "end")!.fact = "2024-10";
    section.entries.push(entry);
    resume.selection = [
      {
        sectionId: section.id,
        entryIds: [entry.id],
        fieldIds: entry.fields.map(({ id }) => id),
        achievementIds: [],
        linkIds: [],
      },
    ];
    customize?.(resume, section.id);
    document.resumes = [resume];
    await database.query(
      `INSERT INTO account_workspace ("userId", "workspaceId", revision, generation, document, "updatedAt")
       VALUES ($1, $2, 1, 0, $3, now())`,
      [userId, randomUUID(), JSON.stringify(document)],
    );
    return resume.id;
  }

  async function compile(page: Page) {
    const pdf = page.getByRole("region", { name: "Resume PDF output" });
    await pdf.getByRole("button", { name: "Update preview" }).click();
    await expect(pdf.getByText(/^Saved PDF \u00b7 Revision \d+$/)).toBeVisible({
      timeout: 110_000,
    });
    return pdf;
  }

  async function createVersion(page: Page) {
    await page.getByRole("button", { name: "Create version" }).click();
    const created = page.getByRole("dialog", { name: "Create version" });
    await expect(created).toContainText("created", { timeout: 110_000 });
    await created.getByRole("button", { name: "Close" }).click();
    return page
      .getByRole("list", { name: "Versions", exact: true })
      .getByRole("listitem")
      .first();
  }

  const shareCount = async (userId: string) =>
    Number(
      (
        await database.query<{ count: string }>(
          `SELECT count(*) FROM version_share WHERE "userId" = $1`,
          [userId],
        )
      ).rows[0].count,
    );

  test("shares a version PDF, checks a lost response, copies the link, and stops sharing in Settings", async ({
    page,
    request: anonymous,
  }) => {
    test.setTimeout(120_000);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (text: string) =>
            sessionStorage.setItem("copied-public-url", text),
        },
      });
    });
    const { userId } = await signIn(page.context());
    const resumeId = await seedReadyWorkspace(userId);
    await page.goto(`/app/resume-versions/${resumeId}`);
    // First open on a freshly started server can exceed the default timeout.
    await expect(status(page, /^Saved to account · revision 1$/)).toBeVisible({
      timeout: 15_000,
    });
    // Publishing the current saved PDF is gone; Download saved PDF stays.
    await page
      .getByRole("region", { name: "Resume PDF output" })
      .getByRole("button", { name: "PDF preview options" })
      .click();
    await expect(
      page.getByRole("menuitem", { name: "Download saved PDF" }),
    ).toBeVisible();
    await expect(page.getByRole("menuitem", { name: /Publish/ })).toHaveCount(
      0,
    );
    await page.keyboard.press("Escape");

    const row = await createVersion(page);
    const downloaded = page.waitForEvent("download");
    await row.getByRole("button", { name: /^Actions for version/ }).click();
    await page.getByRole("menuitem", { name: "Download PDF" }).click();
    const stream = await (await downloaded).createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(chunk as Buffer);
    const versionBytes = Buffer.concat(chunks);

    // Drop the first response after the server stores the share.
    let dropped = false;
    await page.route("**/api/account/versions/shares", async (route) => {
      if (dropped) return route.continue();
      dropped = true;
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      await route.abort();
    });
    await row.getByRole("button", { name: /^Actions for version/ }).click();
    await page
      .getByRole("menuitem", { name: "Share PDF", exact: true })
      .click();
    const review = page.getByRole("dialog", { name: "Share this version" });
    await expect(review).toContainText("0 of 10 version links in use.");
    await review
      .getByRole("button", { name: "Share PDF", exact: true })
      .click();
    await expect(review).toContainText("Sharing unconfirmed");
    expect(await shareCount(userId)).toBe(1);
    await review.getByRole("button", { name: "Retry share" }).click();
    const shared = page.getByRole("dialog", { name: "Public link" });
    const link = shared.getByRole("link", { name: /\/pdf\/v\// });
    await expect(link).toBeVisible();
    expect(await shareCount(userId)).toBe(1);
    const url = (await link.getAttribute("href"))!;
    await shared.getByRole("button", { name: "Copy link" }).click();
    await expect(shared.getByRole("button", { name: "Copied" })).toBeVisible();
    expect(
      await page.evaluate(() => sessionStorage.getItem("copied-public-url")),
    ).toBe(new URL(url, accountsTestEnv.BETTER_AUTH_URL).href);
    await shared.getByRole("button", { name: "Done" }).click();
    await expect(
      row.getByRole("button", { name: /^Actions for version/ }),
    ).toBeFocused();
    await expect(row.getByRole("button", { name: /^Shared/ })).toBeVisible();
    await expect(row.getByText("0 views", { exact: true })).toBeVisible();
    // The row menu copies the same link without opening the dialog.
    await page.evaluate(() => sessionStorage.removeItem("copied-public-url"));
    await row.getByRole("button", { name: /^Actions for version/ }).click();
    await page.getByRole("menuitem", { name: "Copy link" }).click();
    await expect(page.getByText("Link copied")).toBeVisible();
    expect(
      await page.evaluate(() => sessionStorage.getItem("copied-public-url")),
    ).toBe(new URL(url, accountsTestEnv.BETTER_AUTH_URL).href);

    const served = await anonymous.get(url);
    expect(served.status()).toBe(200);
    expect(served.headers()["cache-control"]).toBe("no-store");
    expect(served.headers()["content-disposition"]).toContain(
      'filename="resume.pdf"',
    );
    expect((await served.body()).equals(versionBytes)).toBe(true);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(row.getByText("1 view", { exact: true })).toBeVisible();

    const resumeTabs = page.getByRole("tablist", { name: "Resume views" });
    await resumeTabs.getByRole("tab", { name: "Overview" }).click();
    expect((await anonymous.head(url)).status()).toBe(200);
    expect((await anonymous.get(url)).status()).toBe(200);
    await resumeTabs.getByRole("tab", { name: "Versions" }).click();
    await expect(row.getByText("2 views", { exact: true })).toBeVisible();

    await page.goto("/app/settings/releases");
    const list = page.getByRole("list", { name: "Shared versions" });
    await expect(list.getByRole("listitem")).toHaveCount(1);
    await expect(list).toContainText("Public application");
    await expect(page.getByText("1 of 10 shared")).toBeVisible();
    await list.getByRole("button", { name: "Stop sharing" }).click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Stop sharing" })
      .click();
    await expect(page.getByText("No shared versions.")).toBeVisible();
    expect((await anonymous.get(url)).status()).toBe(404);
    expect(await shareCount(userId)).toBe(0);
    await page.goto(`/app/resume-versions/${resumeId}`);
    await expect(row.getByText("Private", { exact: true })).toBeVisible();
    await expect(row.getByText(/\d+ views?/)).toHaveCount(0);
  });

  test("keeps legacy links frozen but revocable in Settings", async ({
    page,
    request: anonymous,
  }) => {
    test.setTimeout(120_000);
    const { userId } = await signIn(page.context());
    const resumeId = await seedReadyWorkspace(userId);
    const bytes = Buffer.from("%PDF-1.7\n%%EOF\n");
    const latest = await seedLegacyLink(userId, resumeId, bytes);
    await page.goto("/app/settings/releases");
    const link = page.getByRole("region", {
      name: "Legacy public link for Public application",
    });
    await expect(link.getByText("Current workspace")).toBeVisible({
      timeout: 15_000,
    });
    await expect(
      page.getByText("Publishing to these links has ended."),
    ).toBeVisible();
    await expect(
      link.getByRole("button", { name: /Make latest|Restore/ }),
    ).toHaveCount(0);
    await expect(link.getByRole("checkbox")).toHaveCount(0);
    for (const path of [latest, `${latest}/1`, `${latest}/2`])
      expect((await anonymous.get(path)).status()).toBe(200);

    await link
      .getByRole("listitem", { name: "Release 1" })
      .getByRole("button", { name: "Revoke" })
      .click();
    await expect(
      link.getByRole("listitem", { name: "Release 1" }).getByText("Revoked"),
    ).toBeVisible();
    expect((await anonymous.get(`${latest}/1`)).status()).toBe(404);
    expect((await anonymous.get(latest)).status()).toBe(200);

    await link.getByRole("button", { name: "Revoke link" }).click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Revoke link" })
      .click();
    await expect(link).toHaveCount(0);
    for (const path of [latest, `${latest}/1`, `${latest}/2`])
      expect((await anonymous.get(path)).status()).toBe(404);
  });

  test("shares the saved bytes of a resume with page breaks set", async ({
    page,
    request: anonymous,
  }) => {
    test.setTimeout(120_000);
    const { userId } = await signIn(page.context());
    const resumeId = await seedReadyWorkspace(userId, (resume, sectionId) => {
      resume.layout.entryLayouts = {
        version: 1,
        sections: [
          {
            sectionId,
            rule: "standard",
            defaults: "standard",
            keep: "entries",
          },
        ],
        entries: [],
      };
    });
    await page.goto(`/app/resume-versions/${resumeId}`);
    await expect(status(page, /^Saved to account · revision 1$/)).toBeVisible({
      timeout: 15_000,
    });
    await compile(page);
    const downloaded = page.waitForEvent("download", { timeout: 110_000 });
    await chooseSavedPdfAction(page, "Download saved PDF");
    const saved = await (await downloaded).createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of saved) chunks.push(chunk as Buffer);
    const savedBytes = Buffer.concat(chunks);

    const url = await shareVersion(page, await createVersion(page));
    const published = await anonymous.get(url);
    expect(published.status()).toBe(200);
    // The server accepted the kept output's fingerprint and stores its bytes.
    const bytes = await published.body();
    expect(bytes.equals(savedBytes)).toBe(true);
    await installPdfInspector(page);
    const text = await page.evaluate(
      async (base64) =>
        (await window.careerPdf.inspectPdf(base64)).pages
          .map(({ text }) => text)
          .join(" "),
      bytes.toString("base64"),
    );
    expect(text).toContain("Present");
  });
});

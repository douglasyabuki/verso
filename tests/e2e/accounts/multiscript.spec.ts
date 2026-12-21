import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

import { expect, test } from "@playwright/test";

import {
  database,
  saveButton,
  setupAccountTests,
  signIn,
  status,
} from "@/tests/support/e2e/accounts";
import { installPdfInspector } from "@/tests/support/e2e/career-harness";
import {
  chooseSavedPdfAction,
  shareVersion,
} from "@/tests/support/e2e/pdf-actions";
import { integrationCase } from "@/tools/compiler-proof/multiscript/app-entry";

setupAccountTests();
test.describe.configure({ timeout: 120_000 });

// Sharing does not depend on the script; these cover right-to-left and Han/kana.
// Every integration language is checked by tools/compiler-proof/multiscript/app.mjs.
for (const tag of ["ar-SA", "ja-JP"]) {
  test(`saves, downloads, and shares a ${tag} version PDF`, async ({
    page,
    request,
  }) => {
    const { userId } = await signIn(page.context());
    const { document, resumeId } = integrationCase(tag);
    await database.query(
      `INSERT INTO account_workspace ("userId", "workspaceId", revision, generation, document, "updatedAt")
        VALUES ($1, $2, 1, 0, $3, now())`,
      [userId, randomUUID(), JSON.stringify(document)],
    );
    await page.goto(`/app/resume-wording/${resumeId}`);
    const wording = page.getByRole("group", {
      name: "Profile · Full name",
      exact: true,
    });
    await wording
      .getByRole("button", { name: "Customize", exact: true })
      .click();
    const name = wording.getByRole("textbox");
    await name.fill(`${await name.inputValue()} Edited`);
    const output = page.getByRole("region", { name: "Resume PDF output" });
    await output.getByRole("button", { name: "Update preview" }).click();
    await expect(
      output.getByText("Draft PDF · Unsaved", { exact: true }),
    ).toBeVisible({ timeout: 90_000 });
    await saveButton(page).click();
    await expect(status(page, /^Saved to account · revision 2$/)).toBeVisible();

    const download = page.waitForEvent("download");
    await chooseSavedPdfAction(page, "Download saved PDF");
    const downloaded = await readFile((await (await download).path())!);
    await installPdfInspector(page);
    const inspected = await page.evaluate(
      (base64) => window.careerPdf.inspectPdf(base64),
      downloaded.toString("base64"),
    );
    expect((inspected.info as { Language?: string }).Language).toBe(tag);
    expect(inspected.pages.map(({ text }) => text).join(" ")).toContain(
      "Edited",
    );

    await page.goto(`/app/resume-versions/${resumeId}`);
    await page.getByRole("button", { name: "Create version" }).click();
    const created = page.getByRole("dialog", { name: "Create version" });
    await expect(created).toContainText("created", { timeout: 90_000 });
    await created.getByRole("button", { name: "Close" }).click();
    const url = await shareVersion(
      page,
      page
        .getByRole("list", { name: "Versions", exact: true })
        .getByRole("listitem")
        .first(),
    );
    const publicPdf = await request.get(url);
    expect(publicPdf.ok()).toBe(true);
    expect(publicPdf.headers()["cache-control"]).toBe("no-store");
    expect(publicPdf.headers()["content-disposition"]).toContain(
      'filename="resume.pdf"',
    );
    // Navigation replaced the page that held the inspector.
    await installPdfInspector(page);
    const shared = await page.evaluate(
      (base64) => window.careerPdf.inspectPdf(base64),
      (await publicPdf.body()).toString("base64"),
    );
    expect((shared.info as { Language?: string }).Language).toBe(tag);
    expect(shared.pages.map(({ text }) => text).join(" ")).toContain("Edited");
  });
}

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
import { integrationCase } from "@/tools/compiler-proof/multiscript/app-entry";

setupAccountTests();
test.describe.configure({ timeout: 180_000 });

// Publication does not depend on the script; these cover right-to-left and Han/kana.
// Every integration language is checked by tools/compiler-proof/multiscript/app.mjs.
for (const tag of ["ar-SA", "ja-JP"]) {
  test(`reviews and publishes the downloaded saved ${tag} PDF`, async ({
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
    await output
      .getByRole("button", { name: "Download saved PDF", exact: true })
      .click();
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

    await output
      .getByRole("button", { name: "Publish saved PDF", exact: true })
      .click();
    const review = page.getByRole("dialog", { name: "Publish this PDF" });
    const reviewed = review.getByRole("link", {
      name: "Open the saved PDF being reviewed",
    });
    const reviewedBytes = await reviewed.evaluate(async (link) =>
      Array.from(
        new Uint8Array(
          await (await fetch((link as HTMLAnchorElement).href)).arrayBuffer(),
        ),
      ),
    );
    expect(Buffer.from(reviewedBytes).equals(downloaded)).toBe(true);
    await review
      .getByRole("button", { name: "Publish PDF", exact: true })
      .click();
    const published = page.getByRole("dialog", { name: "PDF published" });
    await expect(published.getByRole("link")).toBeVisible();
    const url = await published.getByRole("link").getAttribute("href");
    const publicPdf = await request.get(url!);
    expect(publicPdf.ok()).toBe(true);
    expect(publicPdf.headers()["cache-control"]).toBe("no-store");
    expect((await publicPdf.body()).equals(downloaded)).toBe(true);
  });
}

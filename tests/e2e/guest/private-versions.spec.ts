import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

import { expect, test } from "@playwright/test";

import { installHarness } from "@/tests/support/e2e/career-harness";
import { chooseSavedPdfAction } from "@/tests/support/e2e/pdf-actions";
import { integrationCase } from "@/tools/compiler-proof/multiscript/app-entry";

// Exercise the production saved worker independently of public release limits.
for (const language of ["en-US", "ar-SA", "zh-Hans-CN"]) {
  test(`captures the exact saved ${language} PDF in Manual mode`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const { document, resumeId } = integrationCase(language);
    await page.goto("/app");
    await expect(
      page.getByRole("heading", {
        name: "Career details · Overview",
        exact: true,
      }),
    ).toBeVisible({ timeout: 20000 });
    await installHarness(page);
    await page.evaluate(async (document) => {
      const storage = await window.careerHarness.openCareerStorage();
      try {
        await storage.writeDevicePreferences({
          version: 1,
          values: { automaticRefresh: false },
        });
        await storage.replace(await storage.load(), document);
      } finally {
        storage.close();
      }
    }, document);
    await page.goto(`/app/resume-overview/${resumeId}`);
    await page.getByRole("button", { name: "Create version" }).click();
    await expect(page.getByRole("dialog")).toContainText(
      "Private version created.",
      { timeout: 90000 },
    );
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Close" })
      .click();
    const downloaded = page.waitForEvent("download");
    await chooseSavedPdfAction(page, "Download saved PDF");
    const bytes = await readFile(await (await downloaded).path());
    await page.reload();
    await installHarness(page);
    const stored = await page.evaluate(async () => {
      const storage = await window.careerHarness.openCareerStorage();
      try {
        const [version] = await storage.listVersions();
        const pdf = await storage.versionPart(version, "pdf");
        if (!(pdf instanceof Blob)) throw new Error("Missing saved PDF");
        return {
          size: pdf.size,
          digest: await window.careerHarness.sha256Hex(
            new Uint8Array(await pdf.arrayBuffer()),
          ),
        };
      } finally {
        storage.close();
      }
    });
    console.log(language, stored.size, "saved PDF bytes");
    expect(stored.size).toBeLessThanOrEqual(4 * 1024 * 1024);
    const exported = page.waitForEvent("download");
    await page
      .getByRole("button", { name: /^Actions for version from / })
      .click();
    await page.getByRole("menuitem", { name: "Download PDF" }).click();
    const copy = await exported;
    expect(await readFile(await copy.path())).toEqual(bytes);
    expect(copy.suggestedFilename()).toMatch(/^[a-z0-9-]+\.pdf$/);
    expect(stored.digest).toEqual(
      createHash("sha256").update(bytes).digest("hex"),
    );
  });
}

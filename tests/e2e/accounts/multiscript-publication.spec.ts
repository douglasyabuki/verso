import { createHash, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { brotliDecompressSync } from "node:zlib";

import {
  expect,
  type Page,
  type Request,
  type Response,
  test,
  type TestInfo,
} from "@playwright/test";

import { createEntry, validateDocument } from "@/lib/career/model";
import { outputFingerprint } from "@/lib/career/output";
import { resolveResumeOutput } from "@/lib/career/render-input";
import { accountsTestEnv } from "@/playwright.accounts.config";
import { showcaseUrls, showcaseWorkspace } from "@/tests/fixtures/showcase";
import {
  database,
  latestUrl,
  releaseCount,
  saveButton,
  setupAccountTests,
  signIn,
  status,
} from "@/tests/support/e2e/accounts";
import { alternateRenderer } from "@/tests/support/e2e/alternate-renderer";
import { installPdfInspector } from "@/tests/support/e2e/career-harness";
import {
  capturePreviewPdfs,
  chooseSavedPdfAction,
  inspectLatestPreview,
  pdfLinkLayout,
} from "@/tests/support/e2e/pdf-actions";
import { integrationCase } from "@/tools/compiler-proof/multiscript/app-entry";
import { hanSpecimenBlocks } from "@/tools/compiler-proof/multiscript/resumes.mjs";
import baselineLock from "@/tools/compiler-proof/renderer/assets.lock.json";
import {
  ACCOUNT_ROUTES,
  ACCOUNT_SESSION_HEADER,
  type AccountOperationStatus,
  type AccountSaveRequest,
  type AccountSaveResponse,
} from "@/types-and-constants/account";
import {
  CAREER_TEMPLATE,
  type CareerDocument,
} from "@/types-and-constants/career";
import {
  type CreateReleaseResponse,
  RELEASE_LIMITS,
  RELEASE_ROUTES,
  type ReleaseRequestMetadata,
} from "@/types-and-constants/releases";
import { defaultSectionIcons } from "@/types-and-constants/section-icons";

setupAccountTests();
test.describe.configure({ timeout: 300_000 });

const sha256 = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
const output = (page: Page) =>
  page.getByRole("region", { name: "Resume PDF output" });
const isReleasePost = (response: Response) =>
  new URL(response.url()).pathname === RELEASE_ROUTES.releases &&
  response.request().method() === "POST";

async function seedWorkspace(userId: string, document: CareerDocument) {
  const workspaceId = randomUUID();
  await database.query(
    `INSERT INTO account_workspace ("userId", "workspaceId", revision, generation, document, "updatedAt")
     VALUES ($1, $2, 1, 0, $3, now())`,
    [userId, workspaceId, JSON.stringify(validateDocument(document))],
  );
  return workspaceId;
}

async function currentDocument(userId: string) {
  const { rows } = await database.query<{ document: CareerDocument }>(
    `SELECT document FROM account_workspace WHERE "userId" = $1`,
    [userId],
  );
  return rows[0].document;
}

async function downloadPdf(page: Page) {
  const download = page.waitForEvent("download", { timeout: 150_000 });
  await chooseSavedPdfAction(page, "Download saved PDF");
  return readFile((await (await download).path())!);
}

async function inspect(page: Page, bytes: Buffer) {
  await installPdfInspector(page);
  return page.evaluate(
    (base64) => window.careerPdf.inspectPdf(base64),
    bytes.toString("base64"),
  );
}

async function writeEvidence(
  testInfo: TestInfo,
  name: string,
  evidence: object,
) {
  const path = testInfo.outputPath(`${name}.json`);
  await writeFile(path, `${JSON.stringify(evidence, null, 2)}\n`);
  await testInfo.attach(name, { contentType: "application/json", path });
}

async function reviewPdf(page: Page) {
  await chooseSavedPdfAction(page, "Publish saved PDF");
  const review = page.getByRole("dialog", { name: "Publish this PDF" });
  await expect(
    review.getByRole("link", { name: "Open the saved PDF being reviewed" }),
  ).toBeVisible({ timeout: 150_000 });
  return review;
}

async function publishAndOptIn(page: Page, userId: string) {
  const review = await reviewPdf(page);
  const request = page.waitForResponse(isReleasePost);
  await review
    .getByRole("button", { name: "Publish PDF", exact: true })
    .click();
  const response = await request;
  expect(response.ok()).toBe(true);
  const result = (await response.json()) as CreateReleaseResponse;
  const published = page.getByRole("dialog", { name: "PDF published" });
  const latest = await latestUrl(userId);
  await expect(published.getByRole("link")).toHaveAttribute("href", latest);
  await published.getByRole("button", { name: "Done" }).click();
  await page.goto("/app/settings/releases");
  const auto = page.getByRole("checkbox", {
    name: "Release automatically after Save",
  });
  const toggle = page.waitForResponse(
    (res) =>
      res.url().includes("/api/account/releases/links/") &&
      res.request().method() === "PATCH",
  );
  await auto.click();
  expect((await toggle).ok()).toBe(true);
  await expect(auto).toBeChecked();
  expect(await releaseCount(userId)).toBe(1);
  return { latest, release: result.list.links[0].releases[0] };
}

async function saveAccount(page: Page, button = saveButton(page)) {
  await expect(button).toBeEnabled();
  const pending = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === ACCOUNT_ROUTES.operations &&
      response.request().method() === "POST",
  );
  await button.click();
  const response = await pending;
  expect(response.ok()).toBe(true);
  const request = response.request().postDataJSON() as AccountSaveRequest;
  const receipt = (await response.json()) as AccountSaveResponse;
  expect(receipt).toMatchObject({
    revision: 2,
    generation: 0,
    replayed: false,
  });
  expect(receipt.automaticRelease?.saveOperationId).toBe(request.id);
  await expect(status(page, /^Saved to account · revision 2$/)).toBeVisible();
  return { receipt, request };
}

async function readUpload(request: Request) {
  const raw = request.postDataBuffer()!;
  const contentType = request.headers()["content-type"];
  const form = await new globalThis.Response(new Uint8Array(raw), {
    headers: { "content-type": contentType },
  }).formData();
  const metadata = JSON.parse(
    String(form.get("metadata")),
  ) as ReleaseRequestMetadata;
  const pdf = Buffer.from(await (form.get("pdf") as File).arrayBuffer());
  return { metadata, pdf, raw, contentType };
}

async function publicBytes(url: string) {
  const response = await fetch(url);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  return Buffer.from(await response.arrayBuffer());
}

async function verifyServedAssets(origin: string, lock: typeof baselineLock) {
  const response = await fetch(`${origin}/renderer/manifest.json`);
  expect(response.ok).toBe(true);
  expect(await response.json()).toEqual(lock);
  const assets: {
    path: string;
    bytes: number;
    sha256: string;
    fontBytes?: number;
    fontSha256?: string;
  }[] = [
    ...Object.entries(lock.core).map(([path, entry]) => ({ path, ...entry })),
    ...Object.values(lock.packs),
  ];
  for (const asset of assets) {
    const response = await fetch(`${origin}/renderer/${asset.path}`);
    expect(response.ok, asset.path).toBe(true);
    const buffer = Buffer.from(await response.arrayBuffer());
    expect(buffer.length, asset.path).toBe(asset.bytes);
    expect(sha256(buffer), asset.path).toBe(asset.sha256);
    if (asset.fontSha256 !== undefined) {
      const decoded = brotliDecompressSync(buffer);
      expect(decoded.length, asset.path).toBe(asset.fontBytes);
      expect(sha256(decoded), asset.path).toBe(asset.fontSha256);
    }
  }
}

test("publishes a saved entry arrangement and preserves the bytes of its earlier release", async ({
  page,
}) => {
  const item = integrationCase("en-US");
  const { userId } = await signIn(page.context());
  await seedWorkspace(userId, item.document);
  await page.goto(`/app/resume-layout/${item.resumeId}`);
  const publish = async () => {
    const review = await reviewPdf(page);
    const request = page.waitForResponse(isReleasePost);
    await review
      .getByRole("button", { name: "Publish PDF", exact: true })
      .click();
    const response = await request;
    expect(response.ok()).toBe(true);
    const result = (await response.json()) as CreateReleaseResponse;
    await page
      .getByRole("dialog", { name: "PDF published" })
      .getByRole("button", { name: "Done" })
      .click();
    return result.list.links[0].releases[0];
  };
  const first = await publish();
  const url = `${accountsTestEnv.BETTER_AUTH_URL}${await latestUrl(userId)}`;
  const original = await publicBytes(url);
  await page
    .getByRole("button", { name: "Arrangement & page breaks", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Arrangement: Company first", exact: true })
    .click();
  await expect(
    output(page).getByText("Draft PDF · Unsaved", { exact: true }),
  ).toBeVisible({ timeout: 150_000 });
  expect((await downloadPdf(page)).equals(original)).toBe(true);
  await saveButton(page).click();
  await expect(status(page, /^Saved to account · revision 2$/)).toBeVisible();
  const current = resolveResumeOutput(
    await currentDocument(userId),
    item.resumeId,
    2,
  );
  expect(current.input?.sections[0].entries[0].rows?.length).toBeGreaterThan(0);
  const expected = await outputFingerprint(
    current.input!,
    current.packs,
    baselineLock,
  );
  const second = await publish();
  expect(second).toMatchObject({ fingerprint: expected, revision: 2 });
  expect(sha256(await publicBytes(url))).toBe(second.pdfSha256);
  expect((await publicBytes(`${url}/${first.number}`)).equals(original)).toBe(
    true,
  );
});

test("publishes reviewed Showcase links and preserves the prior pinned PDF", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  const { document, resume } = showcaseWorkspace("pt-BR");
  const { userId } = await signIn(page.context());
  await seedWorkspace(userId, document);
  await capturePreviewPdfs(page);
  await page.goto(`/app/resume-layout/${resume.id}`);
  const publish = async (expected: Buffer) => {
    const review = await reviewPdf(page);
    const href = await review
      .getByRole("link", { name: "Open the saved PDF being reviewed" })
      .getAttribute("href");
    const reviewedHash = await page.evaluate(async (url) => {
      const bytes = await (await fetch(url!)).arrayBuffer();
      return Array.from(
        new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
        (byte) => byte.toString(16).padStart(2, "0"),
      ).join("");
    }, href);
    expect(reviewedHash).toBe(sha256(expected));
    const request = page.waitForResponse(isReleasePost);
    await review
      .getByRole("button", { name: "Publish PDF", exact: true })
      .click();
    const response = await request;
    expect(response.ok()).toBe(true);
    const result = (await response.json()) as CreateReleaseResponse;
    await page
      .getByRole("dialog", { name: "PDF published" })
      .getByRole("button", { name: "Done" })
      .click();
    return result.list.links[0].releases[0].number;
  };

  const before = await downloadPdf(page);
  const first = await publish(before);
  const publicUrl = new URL(
    await latestUrl(userId),
    accountsTestEnv.BETTER_AUTH_URL,
  ).href;
  const pinned = `${publicUrl}/${first}`;
  expect((await publicBytes(pinned)).equals(before)).toBe(true);
  expect((await inspect(page, before)).pages[0].urls).toEqual(showcaseUrls);

  await page
    .getByRole("button", { name: "Arrangement & page breaks", exact: true })
    .click();
  await page.getByRole("switch", { name: "Link icons" }).click();
  await page
    .getByRole("button", { name: "Link arrangement: Side by side" })
    .click();
  await output(page).getByRole("button", { name: "Update preview" }).click();
  await expect(
    output(page).getByText("Draft PDF · Unsaved", { exact: true }),
  ).toBeVisible({ timeout: 150_000 });
  const draft = pdfLinkLayout(await inspectLatestPreview(page));
  expect(draft[0].text).toContain("Site GitHub");
  expect((await downloadPdf(page)).equals(before)).toBe(true);
  await saveButton(page).click();
  await expect(status(page, /^Saved to account · revision 2$/)).toBeVisible();
  const after = await downloadPdf(page);
  expect(pdfLinkLayout(await inspect(page, after))).toEqual(draft);
  const second = await publish(after);
  const published = await publicBytes(`${publicUrl}/${second}`);
  expect(published.equals(after)).toBe(true);
  expect(pdfLinkLayout(await inspect(page, published))).toEqual(draft);
  expect((await publicBytes(pinned)).equals(before)).toBe(true);
});

// Builds a second production app, so it runs only through `npm run test:e2e:renderer`.
test(
  "publishes a font-only Arabic change only after an acknowledged account Save",
  {
    tag: "@renderer-gate",
  },
  async ({ page, browser }, testInfo) => {
    const baseline = accountsTestEnv.BETTER_AUTH_URL;
    const item = integrationCase("ar-SA");
    item.document.resumes[0].hanForms = "automatic";
    const { userId } = await signIn(page.context());
    const workspaceId = await seedWorkspace(userId, item.document);
    const { input, packs } = resolveResumeOutput(
      item.document,
      item.resumeId,
      1,
    );
    expect(input).not.toBeNull();
    expect(packs).toEqual(["arabic"]);
    const baselineFingerprint = await outputFingerprint(
      input!,
      packs,
      baselineLock,
    );

    await page.goto(`/app/resume-overview/${item.resumeId}`);
    const originalPdf = await downloadPdf(page);
    const original = await inspect(page, originalPdf);
    expect(original.info).toMatchObject({
      Title: item.expected[0],
      Language: "ar-SA",
      Subject: "Verso revision 1",
    });
    const { latest, release } = await publishAndOptIn(page, userId);
    const pinned = `${baseline}${latest}/${release.number}`;
    expect(release).toMatchObject({
      revision: 1,
      fingerprint: baselineFingerprint,
      pdfSha256: sha256(originalPdf),
    });
    expect(
      (await publicBytes(`${baseline}${latest}`)).equals(originalPdf),
    ).toBe(true);

    const alternate = await alternateRenderer();
    try {
      await verifyServedAssets(baseline, baselineLock);
      await verifyServedAssets(alternate.origin, alternate.manifest);
      expect(alternate.manifest).toEqual({
        ...baselineLock,
        packs: {
          ...baselineLock.packs,
          arabic: alternate.manifest.packs.arabic,
        },
      });
      expect(alternate.manifest.packs.arabic.sha256).not.toBe(
        baselineLock.packs.arabic.sha256,
      );
      expect(alternate.manifest.packs.arabic.fontSha256).not.toBe(
        baselineLock.packs.arabic.fontSha256,
      );
      const context = await browser.newContext({ baseURL: alternate.origin });
      try {
        const { sessionId } = await signIn(context, userId, alternate.origin);
        const other = await context.newPage();
        const uploadResponses: Response[] = [];
        other.on("response", (response) => {
          if (isReleasePost(response)) uploadResponses.push(response);
        });
        await other.goto(`/app/resume-overview/${item.resumeId}`);
        await expect(
          status(other, /^Saved to account · revision 1$/),
        ).toBeVisible();
        const alternatePdf = await downloadPdf(other);
        const variant = await inspect(other, alternatePdf);
        const text = (pdf: typeof original) =>
          pdf.pages
            .map((page) => page.text)
            .join(" ")
            .replace(/\s+/g, " ")
            .trim();
        expect(text(variant)).toBe(text(original));
        expect(
          variant.pages.map(({ width, height }) => [width, height]),
        ).toEqual(original.pages.map(({ width, height }) => [width, height]));
        expect(variant.info).toMatchObject({
          Title: item.expected[0],
          Language: "ar-SA",
          Subject: "Verso revision 1",
        });
        expect(sha256(alternatePdf)).not.toBe(sha256(originalPdf));
        const sameHead = resolveResumeOutput(
          await currentDocument(userId),
          item.resumeId,
          1,
        );
        expect(sameHead.input?.settings).toEqual(input!.settings);
        expect(sameHead.input).toEqual(input);
        const fingerprint = await outputFingerprint(
          sameHead.input!,
          sameHead.packs,
          alternate.manifest,
        );
        expect(fingerprint).not.toBe(baselineFingerprint);

        await output(other)
          .getByRole("button", { name: "Update preview" })
          .click();
        await expect(
          output(other).getByText("Saved PDF · Revision 1", { exact: true }),
        ).toBeVisible({ timeout: 150_000 });
        await expect(
          output(other).getByRole("button", {
            name: "Search PDF",
            exact: true,
          }),
        ).toBeEnabled();
        await other.evaluate(
          (id) => navigator.locks.request(`verso-release-${id}`, () => {}),
          userId,
        );
        expect(uploadResponses).toHaveLength(0);
        expect(await releaseCount(userId)).toBe(1);
        expect(
          (await publicBytes(`${alternate.origin}${latest}`)).equals(
            originalPdf,
          ),
        ).toBe(true);

        await other
          .getByRole("navigation", { name: "Workspace navigation" })
          .getByRole("button", {
            name: `Actions for ${item.document.resumes[0].name}`,
            exact: true,
          })
          .click();
        await other
          .getByRole("menuitem", { name: "Edit name & color", exact: true })
          .click();
        await expect(
          other.getByRole("heading", { name: "Edit name & color" }),
        ).toBeVisible();
        const renamed = "Internal Arabic application name";
        await other
          .getByRole("textbox", { name: "Resume name", exact: true })
          .fill(renamed);
        // Chromium can omit file parts from response-side request metadata.
        const captured = Promise.withResolvers<Request>();
        await other.route(`**${RELEASE_ROUTES.releases}`, (route) => {
          if (route.request().method() === "POST")
            captured.resolve(route.request());
          return route.continue();
        });
        const uploaded = other.waitForResponse(isReleasePost, {
          timeout: 150_000,
        });
        const [{ receipt, request }, response] = await Promise.all([
          saveAccount(
            other,
            other.getByRole("button", { name: "Save", exact: true }),
          ),
          uploaded,
        ]);
        const after = await currentDocument(userId);
        expect(after).toEqual({
          ...item.document,
          resumes: item.document.resumes.map((resume) => ({
            ...resume,
            name: renamed,
          })),
        });
        expect(resolveResumeOutput(after, item.resumeId, 2).input).toEqual({
          ...input,
          revision: 2,
        });
        expect(receipt.automaticRelease).toEqual({
          workspaceId,
          resumeId: item.resumeId,
          revision: 2,
          generation: 0,
          saveOperationId: request.id,
          fingerprint,
        });

        expect(response.ok()).toBe(true);
        const created = (await response.json()) as CreateReleaseResponse;
        const upload = await readUpload(await captured.promise);
        expect(upload.metadata).toMatchObject({
          automatic: true,
          advance: true,
          fingerprint,
          resumeId: item.resumeId,
          saveOperationId: request.id,
        });
        expect((await inspect(other, upload.pdf)).info).toMatchObject({
          Title: item.expected[0],
          Language: "ar-SA",
          Subject: `Verso revision ${upload.metadata.revision}`,
        });
        expect(created).toMatchObject({ replayed: false, unchanged: false });
        expect(created.list.links[0].latestReleaseId).toBe(created.releaseId);
        expect(
          created.list.links[0].releases.find(
            ({ id }) => id === created.releaseId,
          ),
        ).toMatchObject({
          settingsSha256: release.settingsSha256,
          fingerprint,
          pdfSha256: sha256(upload.pdf),
        });
        expect(uploadResponses).toHaveLength(1);
        expect(await releaseCount(userId)).toBe(2);
        expect(
          (await publicBytes(`${baseline}${latest}`)).equals(upload.pdf),
        ).toBe(true);

        const headers = {
          origin: alternate.origin,
          [ACCOUNT_SESSION_HEADER]: sessionId,
        };
        const persisted = await other.request.get(
          `${ACCOUNT_ROUTES.operations}/${request.id}`,
          { headers },
        );
        expect(persisted.ok()).toBe(true);
        expect(
          (await persisted.json()) as AccountOperationStatus,
        ).toMatchObject({
          status: "committed",
          kind: "save",
          automaticRelease: receipt.automaticRelease,
        });
        const replay = await other.request.post(RELEASE_ROUTES.releases, {
          headers: { ...headers, "content-type": upload.contentType },
          data: upload.raw,
        });
        expect(replay.ok()).toBe(true);
        expect(await replay.json()).toMatchObject({
          releaseId: created.releaseId,
          replayed: true,
        });
        expect(await releaseCount(userId)).toBe(2);
        expect(
          (await publicBytes(`${alternate.origin}${latest}`)).equals(
            upload.pdf,
          ),
        ).toBe(true);
        expect((await publicBytes(pinned)).equals(originalPdf)).toBe(true);
        await writeEvidence(testInfo, "font-only-evidence", {
          baseline: {
            pdf: sha256(originalPdf),
            fingerprint: baselineFingerprint,
          },
          alternate: {
            pdf: sha256(alternatePdf),
            fingerprint,
            pack: alternate.manifest.packs.arabic,
          },
          automatic: {
            pdf: sha256(upload.pdf),
            revision: upload.metadata.revision,
          },
        });
      } finally {
        await context.close();
      }
    } finally {
      await alternate.close();
    }
  },
);

const hanSection = "Han specimen";
const hanPageCount = 18;
const sizeError = "This PDF is larger than the 4 MiB release limit.";
const hanTag = "zh-Hans-CN";
const hanBlocks = hanSpecimenBlocks();

function hanWorkspace() {
  const item = integrationCase(hanTag);
  const { document } = item;
  const sectionId = randomUUID();
  const entries = [false, true].map((emphasis) => {
    const entry = createEntry("custom");
    const title = emphasis ? "Emphasized Han specimen" : "Plain Han specimen";
    entry.name = title;
    entry.fields[0].wording[hanTag] = title;
    entry.achievements = hanBlocks.map((text) => ({
      id: randomUUID(),
      archived: false,
      wording: { [hanTag]: emphasis ? [{ text, emphasis, href: "" }] : text },
    }));
    return entry;
  });
  document.sections.push({
    id: sectionId,
    kind: "custom",
    icon: defaultSectionIcons.custom,
    name: hanSection,
    heading: { [hanTag]: "Han specimen appendix" },
    archived: false,
    entries,
  });
  document.resumes[0].layout.pageNumbering = "hidden";
  document.resumes[0].selection.push({
    sectionId,
    hidden: true,
    entryIds: entries.map(({ id }) => id),
    fieldIds: entries.map(({ fields }) => fields[0].id),
    achievementIds: entries.flatMap(({ achievements }) =>
      achievements.map(({ id }) => id),
    ),
    linkIds: [],
  });
  return { ...item, sectionId };
}

test("opens and downloads an oversized Han PDF while both publication paths preserve latest", async ({
  page,
}, testInfo) => {
  const origin = accountsTestEnv.BETTER_AUTH_URL;
  const { userId, sessionId } = await signIn(page.context());
  const { document, resumeId, sectionId } = hanWorkspace();
  const workspaceId = await seedWorkspace(userId, document);
  await page.goto(`/app/resume-overview/${resumeId}`);
  const compact = await downloadPdf(page);
  expect(compact.length).toBeLessThan(RELEASE_LIMITS.pdfBytes);
  const { latest } = await publishAndOptIn(page, userId);
  const unchanged = async () => {
    expect(await releaseCount(userId)).toBe(1);
    expect((await publicBytes(`${origin}${latest}`)).equals(compact)).toBe(
      true,
    );
  };
  await unchanged();

  const uploads: Response[] = [];
  page.on("response", (response) => {
    if (isReleasePost(response)) uploads.push(response);
  });
  await page.goto(`/app/resume-content/${resumeId}`);
  await page
    .getByRole("checkbox", { name: `Include ${hanSection}`, exact: true })
    .click();
  const { receipt, request } = await saveAccount(page);
  const saved = await currentDocument(userId);
  const selection = saved.resumes[0].selection.find(
    (item) => item.sectionId === sectionId,
  );
  expect(selection).toMatchObject({
    ...document.resumes[0].selection.at(-1),
    hidden: false,
  });
  const resolved = resolveResumeOutput(saved, resumeId, 2);
  expect(resolved.input).not.toBeNull();
  const fingerprint = await outputFingerprint(
    resolved.input!,
    resolved.packs,
    baselineLock,
  );
  expect(receipt.automaticRelease).toEqual({
    workspaceId,
    resumeId,
    revision: 2,
    generation: 0,
    saveOperationId: request.id,
    fingerprint,
  });

  const oversized = await downloadPdf(page);
  expect(oversized.length).toBeGreaterThan(4 * 1024 * 1024);
  await output(page).getByRole("button", { name: "Update preview" }).click();
  await expect(
    output(page).getByText("Saved PDF · Revision 2", { exact: true }),
  ).toBeVisible({ timeout: 150_000 });
  await expect(
    output(page).getByRole("region", { name: "PDF viewer" }),
  ).toBeVisible();
  await expect(
    output(page).getByRole("button", { name: "Search PDF", exact: true }),
  ).toBeEnabled();
  const inspected = await inspect(page, oversized);
  expect(inspected.info).toMatchObject({ Language: hanTag });
  expect(inspected.pageCount).toBe(hanPageCount);
  for (const [index, { text }] of inspected.pages.entries()) {
    expect(text, `Han text on page ${index + 1}`).toMatch(/[\u4e00-\u9fff]/u);
  }
  const allText = inspected.pages.map(({ text }) => text).join("");
  const specimens = allText.split(/(?:Plain|Emphasized)\s+Han\s+specimen/);
  expect(specimens).toHaveLength(3);
  for (const specimen of specimens.slice(1)) {
    expect(specimen.match(/[\u4e00-\u9fff]/gu)?.join("")).toBe(
      hanBlocks.join(""),
    );
  }

  async function assertRefused(automatic: boolean, response?: Response) {
    const metadata = {
      workspaceId,
      resumeId,
      revision: 2,
      generation: 0,
      fingerprint,
      templateId: CAREER_TEMPLATE,
      advance: true,
      automatic,
      ...(automatic ? { saveOperationId: request.id } : {}),
    };
    const rejected =
      response ??
      (await page.request.post(RELEASE_ROUTES.releases, {
        headers: { origin, [ACCOUNT_SESSION_HEADER]: sessionId },
        multipart: {
          metadata: JSON.stringify({ ...metadata, operationId: randomUUID() }),
          pdf: {
            name: "oversized.pdf",
            mimeType: "application/pdf",
            buffer: oversized,
          },
        },
      }));
    expect(rejected.status()).toBe(413);
    expect(await rejected.json()).toMatchObject({
      code: "payload_too_large",
      message: sizeError,
    });
    await unchanged();
  }

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "Settings" });
  await settings
    .getByRole("button", { name: "Public PDFs", exact: true })
    .click();
  await expect(settings.getByText(sizeError, { exact: true })).toBeVisible({
    timeout: 150_000,
  });
  const automaticResponse = uploads[0];
  await assertRefused(true, automaticResponse);
  await settings
    .getByRole("button", { name: "Close settings", exact: true })
    .click();

  const beforeReview = uploads.length;
  const review = await reviewPdf(page);
  await review
    .getByRole("button", { name: "Publish PDF", exact: true })
    .click();
  await expect(review.getByText(sizeError, { exact: true })).toBeVisible();
  const reviewedResponse = uploads[beforeReview];
  await assertRefused(false, reviewedResponse);
  await writeEvidence(testInfo, "oversized-evidence", {
    bytes: oversized.length,
    compactBytes: compact.length,
    pages: inspected.pageCount,
    pageTextLengths: inspected.pages.map(({ text }) => text.length),
    automatic: automaticResponse ? "UI upload" : "authenticated route fallback",
    reviewed: reviewedResponse ? "UI upload" : "authenticated route fallback",
  });
});

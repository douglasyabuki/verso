import { createHash, randomUUID } from "node:crypto";
import { brotliDecompressSync } from "node:zlib";

import { expect, type Page, type Request, test } from "@playwright/test";

import { validateDocument } from "@/lib/career/model";
import { outputFingerprint } from "@/lib/career/output";
import { resolveResumeOutput } from "@/lib/career/render-input";
import { accountsTestEnv } from "@/playwright.accounts.config";
import { alternateOrigin } from "@/playwright.renderer.config";
import {
  database,
  setupAccountTests,
  signIn,
} from "@/tests/support/e2e/accounts";
import { installPdfInspector } from "@/tests/support/e2e/career-harness";
import { shareVersion } from "@/tests/support/e2e/pdf-actions";
import { integrationCase } from "@/tools/compiler-proof/multiscript/app-entry";
import baselineLock from "@/tools/compiler-proof/renderer/assets.lock.json";
import { ACCOUNT_SESSION_HEADER } from "@/types-and-constants/account";
import type { VersionRequest } from "@/types-and-constants/versions";

// Runs only with `npm run test:e2e:renderer`, which starts a second production
// build whose renderer lock differs in the Arabic font pack alone.
setupAccountTests();

const baseline = accountsTestEnv.BETTER_AUTH_URL;
const sha256 = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");

/** Check that an origin serves exactly the renderer assets its lock pins. */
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
    const served = await fetch(`${origin}/renderer/${asset.path}`);
    expect(served.ok, asset.path).toBe(true);
    const buffer = Buffer.from(await served.arrayBuffer());
    expect(buffer.length, asset.path).toBe(asset.bytes);
    expect(sha256(buffer), asset.path).toBe(asset.sha256);
    if (asset.fontSha256 !== undefined) {
      const decoded = brotliDecompressSync(buffer);
      expect(decoded.length, asset.path).toBe(asset.fontBytes);
      expect(sha256(decoded), asset.path).toBe(asset.fontSha256);
    }
  }
}

/** Read the metadata and PDF of a version upload the page sent. */
async function readUpload(request: Request) {
  const form = await new globalThis.Response(
    new Uint8Array(request.postDataBuffer()!),
    { headers: { "content-type": request.headers()["content-type"] } },
  ).formData();
  return {
    metadata: JSON.parse(String(form.get("metadata"))) as VersionRequest,
    pdf: Buffer.from(await (form.get("pdf") as File).arrayBuffer()),
  };
}

/** Create a version from Overview and return the upload it sent. */
async function createVersion(page: Page) {
  const captured = Promise.withResolvers<Request>();
  await page.route("**/api/account/versions", (route) => {
    if (route.request().method() === "POST") captured.resolve(route.request());
    return route.continue();
  });
  await page.getByRole("button", { name: "Create version" }).click();
  const dialog = page.getByRole("dialog", { name: "Create version" });
  await expect(dialog).toContainText("created", { timeout: 90_000 });
  await dialog.getByRole("button", { name: "Close" }).click();
  await page.unroute("**/api/account/versions");
  return readUpload(await captured.promise);
}

async function storedVersions(userId: string) {
  const { rows } = await database.query<{
    versionId: string;
    fingerprint: string;
    pdf: Buffer;
  }>(
    `SELECT v."versionId", v.fingerprint, p.pdf
     FROM resume_version v
     JOIN version_pdf p ON p."userId" = v."userId" AND p."collectionId" = v."collectionId" AND p."versionId" = v."versionId"
     WHERE v."userId" = $1 ORDER BY v."capturedAt"`,
    [userId],
  );
  return rows;
}

async function pageText(page: Page, bytes: Buffer) {
  await installPdfInspector(page);
  const pdf = await page.evaluate(
    (base64) => window.careerPdf.inspectPdf(base64),
    bytes.toString("base64"),
  );
  return {
    text: pdf.pages
      .map(({ text }) => text)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim(),
    sizes: pdf.pages.map(({ width, height }) => [width, height]),
  };
}

test(
  "keeps stored versions exact across a renderer update and refuses a capture made for another renderer",
  { tag: "@renderer-gate" },
  async ({ page, browser }) => {
    test.setTimeout(120_000);
    const item = integrationCase("ar-SA");
    const { userId, sessionId } = await signIn(page.context());
    await database.query(
      `INSERT INTO account_workspace ("userId", "workspaceId", revision, generation, document, "updatedAt")
       VALUES ($1, $2, 1, 0, $3, now())`,
      [userId, randomUUID(), JSON.stringify(validateDocument(item.document))],
    );
    const { input, packs } = resolveResumeOutput(
      item.document,
      item.resumeId,
      1,
    );
    expect(packs).toEqual(["arabic"]);
    const alternateLock = (await (
      await fetch(`${alternateOrigin}/renderer/manifest.json`)
    ).json()) as typeof baselineLock;
    await verifyServedAssets(baseline, baselineLock);
    await verifyServedAssets(alternateOrigin, alternateLock);
    expect(alternateLock).toEqual({
      ...baselineLock,
      packs: { ...baselineLock.packs, arabic: alternateLock.packs.arabic },
    });
    expect(alternateLock.packs.arabic.sha256).not.toBe(
      baselineLock.packs.arabic.sha256,
    );
    const fingerprints = {
      baseline: await outputFingerprint(input!, packs, baselineLock),
      alternate: await outputFingerprint(input!, packs, alternateLock),
    };
    expect(fingerprints.alternate).not.toBe(fingerprints.baseline);

    // Capture and share on the baseline build.
    await page.goto(`/app/resume-overview/${item.resumeId}`);
    const original = await createVersion(page);
    expect(original.metadata.fingerprint).toBe(fingerprints.baseline);
    const rows = page
      .getByRole("list", { name: "Versions", exact: true })
      .getByRole("listitem");
    const shared = await shareVersion(page, rows.first());
    const [stored] = await storedVersions(userId);
    expect(stored.pdf.equals(original.pdf)).toBe(true);

    // The alternate build refuses a capture prepared for the baseline
    // renderer; the baseline accepts the same request.
    const context = await browser.newContext({ baseURL: alternateOrigin });
    try {
      const alternate = await signIn(context, userId, alternateOrigin);
      const other = await context.newPage();
      const retry = { ...original.metadata, operationId: randomUUID() };
      const upload = (origin: string, session: string) =>
        (origin === baseline ? page : other).request.post(
          "/api/account/versions",
          {
            headers: { origin, [ACCOUNT_SESSION_HEADER]: session },
            multipart: {
              metadata: JSON.stringify(retry),
              pdf: {
                name: "version.pdf",
                mimeType: "application/pdf",
                buffer: original.pdf,
              },
            },
          },
        );
      expect(
        (await upload(alternateOrigin, alternate.sessionId)).status(),
      ).toBe(409);
      expect(await storedVersions(userId)).toHaveLength(1);
      expect((await upload(baseline, sessionId)).status()).toBe(200);
      expect(await storedVersions(userId)).toHaveLength(2);

      // Stored bytes are served as captured, never re-rendered.
      const served = await fetch(`${alternateOrigin}${shared}`);
      expect(served.status).toBe(200);
      expect(Buffer.from(await served.arrayBuffer()).equals(original.pdf)).toBe(
        true,
      );

      // A capture on the alternate build records its own renderer and bytes.
      await other.goto(`/app/resume-overview/${item.resumeId}`);
      const updated = await createVersion(other);
      expect(updated.metadata.fingerprint).toBe(fingerprints.alternate);
      expect(sha256(updated.pdf)).not.toBe(sha256(original.pdf));
      const [before, after] = [
        await pageText(other, original.pdf),
        await pageText(other, updated.pdf),
      ];
      expect(after).toEqual(before);
      const versions = await storedVersions(userId);
      expect(versions.map(({ fingerprint }) => fingerprint)).toEqual([
        fingerprints.baseline,
        fingerprints.baseline,
        fingerprints.alternate,
      ]);
      expect(versions[0].pdf.equals(original.pdf)).toBe(true);
      expect(versions[2].pdf.equals(updated.pdf)).toBe(true);
    } finally {
      await context.close();
    }
  },
);

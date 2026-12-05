/** Integration proof of the application's output path in Chromium.
 *
 * Builds fictional workspaces in each tested language (and a private-use tag)
 * with the application's model, resolves them with `resolveResumeOutput` in Node
 * and in the browser, renders them with the shipped renderer, and checks:
 * browser and server fingerprints are equal; whole-page text in the shipped
 * PDF.js and in PyMuPDF contains every visible string; /Lang is the stored tag;
 * hidden unsupported text does not block output while visible unsupported text
 * and a missing required heading do, each naming its field.
 *
 * Usage: node tools/compiler-proof/multiscript/app.mjs
 *
 * Needs prepared compiler assets and the renderer cache, Playwright Chromium, and
 * VERSO_PROOF_PYTHON with PyMuPDF. Writes PDFs and results.json to
 * .cache/compiler-proof/multiscript/app-chromium-<random>/. */
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { build } from "esbuild";
import { chromium } from "playwright";

import { proofAssets, readerAssets } from "./assets.mjs";
import { startProofServer } from "./server.mjs";

const directory = ".cache/compiler-proof/multiscript";
const python =
  process.env.VERSO_PROOF_PYTHON ??
  (process.platform === "win32" ? "python" : "python3");
const root = resolve(".");

const bundled = await build({
  entryPoints: ["tools/compiler-proof/multiscript/app-entry.ts"],
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2023",
  write: false,
  plugins: [
    {
      name: "application-alias",
      setup(context) {
        context.onResolve({ filter: /^@\// }, ({ path }) => ({
          path: resolve(
            root,
            /\.(m?js|json|ts)$/.test(path)
              ? path.slice(2)
              : `${path.slice(2)}.ts`,
          ),
        }));
      },
    },
  ],
});
await mkdir(directory, { recursive: true });
const output = await mkdtemp(`${directory}/app-chromium-`);
const entry = `${output}/app-entry.mjs`;
await writeFile(entry, bundled.outputFiles[0].contents);
const app = await import(pathToFileURL(resolve(entry)).href);
const lock = JSON.parse(
  await readFile("tools/compiler-proof/renderer/assets.lock.json", "utf8"),
);

// Headings may be uppercased by the layout; compare without case.
const normalize = (value) =>
  value.normalize("NFC").replace(/\s+/g, " ").trim().toUpperCase();
const failures = [];
const results = [];

// Readiness: hidden unsupported text never blocks; visible text and headings do.
{
  const item = app.integrationCase("en-US");
  const job = item.document.sections.find((s) => s.kind === "experience")
    .entries[0];
  job.achievements.push({
    id: "hidden-emoji",
    archived: false,
    wording: { "en-US": "Shipped 🚀" },
  });
  const hidden = app.resolveCase(item, 1);
  results.push({ check: "hidden unsupported text", ready: hidden.ready });
  if (!hidden.ready) failures.push("hidden unsupported text blocked output");
  item.document.resumes[0].selection[0].achievementIds.push("hidden-emoji");
  const visible = app.resolveCase(item, 1);
  const issue = visible.issues.find(
    (value) => value.code === "unsupported-text",
  );
  results.push({ check: "visible unsupported text", issues: visible.issues });
  if (visible.ready || issue?.target?.fieldId !== "hidden-emoji")
    failures.push("visible unsupported text was not routed to its field");
  delete item.document.summary.heading["en-US"];
  item.document.resumes[0].selection[0].achievementIds.pop();
  const heading = app.resolveCase(item, 1);
  const missing = heading.issues.find(
    (value) => value.code === "missing-heading",
  );
  results.push({ check: "missing summary heading", issues: heading.issues });
  if (missing?.target?.fieldId !== "@summary-heading")
    failures.push("missing summary heading was not routed to its field");
}

const cases = app.integrationTags.map((tag) => ({
  ...app.integrationCase(tag),
  name: tag,
}));
// A left-to-right summary on a right-to-left page takes its own direction.
{
  const mixed = app.integrationCase("ar-SA");
  const summary = "Platform lead for Atlas, API, and publishing teams.";
  mixed.document.summary.wording["ar-SA"] = summary;
  mixed.expected = mixed.expected.map((value, index) =>
    index === 4 ? summary : value,
  );
  cases.push({ ...mixed, name: "ar-SA-ltr-summary" });
}
const assets = await proofAssets(directory, "verso", python);
await readerAssets(directory, assets);
assets.set("/app-entry.mjs", Buffer.from(bundled.outputFiles[0].contents));
assets.set(
  "/multiscript-browser.mjs",
  await readFile("tools/compiler-proof/multiscript/browser.mjs"),
);
const server = await startProofServer(assets);
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto(server.origin);
  const reader = await browser.newPage();
  await reader.goto(`${server.origin}/reader-shipped`);
  for (const item of cases) {
    const rendered = await page.evaluate(async (value) => {
      const app = await import("/app-entry.mjs");
      const { Renderer } = await import("/renderer/client.mjs");
      globalThis.proofRenderer ??= new Renderer(
        new URL("/renderer/", location.href),
      );
      const renderer = globalThis.proofRenderer;
      if (!renderer.manifest) await renderer.initialize();
      const resolved = app.resolveCase(value, 7);
      if (!resolved.input)
        return { issues: resolved.issues.map((issue) => issue.message) };
      const fingerprint = await app.fingerprintCase(value, renderer.manifest);
      const result = await renderer.render(
        { resume: resolved.input, passes: 2 },
        { packs: resolved.packs },
      );
      return {
        fingerprint,
        packs: resolved.packs,
        bytes: [...new Uint8Array(result.bytes)],
        pages: result.pageCount,
      };
    }, item);
    const record = {
      tag: item.tag,
      name: item.name,
      ...rendered,
      bytes: undefined,
    };
    results.push(record);
    if (!rendered.bytes) {
      failures.push(`${item.tag}: ${rendered.issues.join("; ")}`);
      continue;
    }
    const server = await app.fingerprintCase(item, lock);
    record.serverFingerprint = server;
    if (server !== rendered.fingerprint)
      failures.push(`${item.tag}: browser and server fingerprints differ`);
    const bytes = Buffer.from(rendered.bytes);
    const file = `${output}/${item.name}.pdf`;
    await writeFile(file, bytes);
    const extraction = spawnSync(
      python,
      ["tools/compiler-proof/multiscript/extract.py", file],
      { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
    );
    if (extraction.status !== 0) throw new Error(extraction.stderr);
    const independent = JSON.parse(extraction.stdout);
    const inspected = await reader.evaluate(async (data) => {
      const { inspect } = await import("/multiscript-browser.mjs");
      return inspect(data, false);
    }, rendered.bytes);
    const texts = {
      pymupdf: normalize(independent.pages.join(" ")),
      pdfjs: normalize(inspected.pages.map((value) => value.text).join(" ")),
    };
    record.language = independent.language;
    record.missing = {};
    for (const [reader, text] of Object.entries(texts)) {
      const missing = item.expected.filter(
        (value) => !text.includes(normalize(value)),
      );
      record.missing[reader] = missing;
      if (missing.length)
        failures.push(`${item.tag}: ${reader} lacks ${missing.join(" | ")}`);
    }
    if (independent.language !== item.tag)
      failures.push(`${item.tag}: /Lang is ${independent.language}`);
    console.log(
      `${item.name} · ${rendered.pages} page(s) · packs ${rendered.packs.join(",") || "none"} · fingerprint ${server === rendered.fingerprint ? "matches" : "differs"} · text ${Object.values(record.missing).every((value) => !value.length) ? "complete" : "incomplete"}`,
    );
  }
} finally {
  await browser.close();
  server.close();
  await writeFile(
    `${output}/results.json`,
    `${JSON.stringify({ browser: browser.version(), results, failures }, null, 2)}\n`,
  );
}
console.log(`${failures.length} failures. Results: ${output}`);
for (const failure of failures) console.log(`  ${failure}`);
if (failures.length) process.exitCode = 1;

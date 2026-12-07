/** Selection gate: render every fixture with one candidate, then check copied
 * text, reader text, links, and independently extracted text in one browser.
 *
 * Usage: node tools/compiler-proof/multiscript/fixture-gate.mjs [xetex|typst|xelatex|lualatex|verso] [chromium|firefox|webkit] [fixture]
 *
 * Defaults to verso in Chromium. Needs Playwright browsers, VERSO_PROOF_PYTHON
 * with PyMuPDF, prepared compiler assets, and for xelatex/lualatex a native TeX
 * Live tree (.cache/compiler-proof/multiscript/texlive or VERSO_PROOF_TEXLIVE). Writes PDFs, page renders, and results to
 * .cache/compiler-proof/multiscript/<candidate>-<engine>-<random>/. */
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";

import { chromium, firefox, webkit } from "playwright";

import { arabicFonts, proofAssets, readerAssets } from "./assets.mjs";
import { failedChecks, selectionFailures } from "./checks.mjs";
import { fixtureLinks, fixtures, targetColors } from "./fixtures.mjs";
import { nativeCompiler } from "./native.mjs";
import { startProofServer } from "./server.mjs";
import {
  luatexSource,
  typstInput,
  typstSource,
  xetexSource,
} from "./sources.mjs";

const candidates = ["xetex", "typst", "xelatex", "lualatex", "verso"];
const [candidate = "verso", engine = "chromium", only] = process.argv.slice(2);
const browserType = { chromium, firefox, webkit }[engine];
if (!candidates.includes(candidate) || !browserType)
  throw new Error(
    `Usage: node tools/compiler-proof/multiscript/fixture-gate.mjs [${candidates.join("|")}] [chromium|firefox|webkit] [fixture]`,
  );

const directory = ".cache/compiler-proof/multiscript";
const python =
  process.env.VERSO_PROOF_PYTHON ??
  (process.platform === "win32" ? "python" : "python3");
const dependency = spawnSync(python, ["-c", "import pymupdf"]);
if (dependency.status !== 0)
  throw new Error("Use a Python 3 interpreter with PyMuPDF installed");
await mkdir(directory, { recursive: true });
const native = ["xelatex", "lualatex"].includes(candidate);
const assets = await proofAssets(directory, candidate, python);
await readerAssets(directory, assets);
for (const name of ["candidates", "browser"])
  assets.set(
    `/multiscript-${name}.mjs`,
    await readFile(`tools/compiler-proof/multiscript/${name}.mjs`),
  );
assets.set(
  "/compiler.mjs",
  await readFile("tools/compiler-proof/compiler.mjs"),
);
const output = await mkdtemp(`${directory}/${candidate}-${engine}-`);
const compileNatively = native
  ? await nativeCompiler(candidate, directory, output, assets)
  : null;
const server = await startProofServer(assets);

function extract(...parameters) {
  const result = spawnSync(
    python,
    ["tools/compiler-proof/multiscript/extract.py", ...parameters],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  if (result.status !== 0)
    throw new Error(result.stderr || result.error?.message);
  return JSON.parse(result.stdout);
}

function request(fixture, marked) {
  const { tag, form } = fixture;
  return {
    tag,
    fonts: [
      ...arabicFonts,
      ...(candidate === "typst"
        ? [
            "Inter-Regular.otf",
            "Inter-Bold.otf",
            "Inter-Black.otf",
            "Inter-Italic.otf",
          ]
        : []),
      ...(form ? [`NotoSansCJK${form}-Regular.otf`] : []),
    ],
    source: ["xetex", "xelatex"].includes(candidate)
      ? xetexSource(fixture, marked)
      : candidate === "lualatex"
        ? luatexSource(fixture, marked)
        : undefined,
    input: candidate === "typst" ? typstInput(fixture, marked) : undefined,
    document:
      candidate === "verso"
        ? {
            ...fixture,
            blocks: fixture.blocks.map((block) => ({
              ...block,
              marks: marked ? targetColors(block) : [],
            })),
          }
        : undefined,
  };
}

async function openPage(context, path) {
  const page = await context.newPage();
  await page.goto(`${server.origin}${path}`);
  return page;
}

let browser;
try {
  browser = await browserType.launch();
  // Playwright can read Chromium's clipboard and paste in Firefox. WebKit on this
  // platform shares the system clipboard, so it uses a synthetic copy event.
  const nativeClipboard = { chromium: "read", firefox: "paste" }[engine] ?? "";
  const context = await browser.newContext({
    viewport: { width: 1000, height: 1300 },
    permissions:
      nativeClipboard === "read" ? ["clipboard-read", "clipboard-write"] : [],
  });
  const unexpected = new Set();
  await context.route("**/*", (route) => {
    if (new URL(route.request().url()).origin === server.origin)
      return route.continue();
    unexpected.add(route.request().url());
    return route.abort();
  });
  const compile = async (fixture, marked) => {
    if (compileNatively)
      return compileNatively(fixture, request(fixture, marked), marked);
    const page = await openPage(context, "/");
    try {
      const result = await page.evaluate(
        async ([name, value, source]) => {
          const { renderOnce } = await import("/multiscript-candidates.mjs");
          return renderOnce(name, value, source);
        },
        [candidate, request(fixture, marked), typstSource],
      );
      return result.bytes
        ? { ...result, bytes: Buffer.from(result.bytes) }
        : result;
    } finally {
      await page.close();
    }
  };

  const readers = {};
  for (const name of ["shipped", "fixed"]) {
    const page = await openPage(context, `/reader-${name}`);
    if (nativeClipboard)
      for (const [command, key] of [
        ["copy", "C"],
        ["paste", "V"],
      ])
        await page.exposeFunction(`${command}ProofSelection`, async () => {
          await page.bringToFront();
          await page.keyboard.press(`ControlOrMeta+${key}`);
        });
    readers[name] = page;
  }

  async function dragTargets(page, fixture, bytes, boxes) {
    const copied = {};
    for (const block of fixture.blocks.filter(({ targets }) => targets)) {
      const colors = Object.fromEntries(
        targetColors(block).map(([name, word, color]) => [
          name,
          boxes[color] ??
            boxes[targetColors(block).find(([, other]) => other === word)[2]],
        ]),
      );
      const rtl = block.dir === "rtl";
      const edge = (box, side) => {
        const inset = Math.min(2, (box.right - box.left) / 8);
        return (side === "start") === rtl
          ? box.right - inset
          : box.left + inset;
      };
      // Off center: a pixel between a base and its mark collapses Chromium drags.
      const center = (box) => box.left + (box.right - box.left) * 0.42;
      const drags = {
        word: [colors.word, "start", colors.word, "end"],
        partial: [colors.partialStart, null, colors.partialEnd, null],
        cross: [colors.crossStart, null, colors.crossEnd, null],
      };
      for (const [name, [from, fromSide, to, toSide]] of Object.entries(
        drags,
      )) {
        if (!from || !to) continue;
        const scale = await page.evaluate(
          async ([data, number]) => {
            const { openForSelection } =
              await import("/multiscript-browser.mjs");
            return openForSelection(data, number);
          },
          [[...bytes], from.page],
        );
        const at = (box, side) => [
          (side ? edge(box, side) : center(box)) * scale,
          (box.baseline - 4) * scale,
        ];
        await page.bringToFront();
        await page.mouse.move(...at(from, fromSide));
        await page.mouse.down();
        await page.mouse.move(...at(to, toSide), { steps: 12 });
        await page.mouse.up();
        copied[name] = await page.evaluate(async (clipboard) => {
          const { copyDragged } = await import("/multiscript-browser.mjs");
          return copyDragged(clipboard);
        }, nativeClipboard);
      }
      await page.evaluate(async () => {
        const { closeSelection } = await import("/multiscript-browser.mjs");
        await closeSelection();
      });
      return { copied, failures: selectionFailures(block, copied) };
    }
    return null;
  }

  for (const fixture of fixtures.filter(({ id }) => !only || id === only)) {
    const file = `${output}/${fixture.id}`;
    const { bytes, ...diagnostics } = await compile(fixture, false);
    const record = {
      candidate,
      fixture: fixture.id,
      engine,
      browser: browser.version(),
      ...diagnostics,
    };
    let failures = ["compilation"];
    if (bytes) {
      await writeFile(`${file}.pdf`, bytes);
      record.bytes = bytes.length;
      record.independent = extract(`${file}.pdf`);
      let boxes;
      if (fixture.blocks.some(({ targets }) => targets)) {
        const twin = await compile(fixture, true);
        if (twin.bytes) {
          await writeFile(`${file}.targets.pdf`, twin.bytes);
          boxes = extract("--targets", `${file}.targets.pdf`);
        }
      }
      record.readers = {};
      for (const [name, page] of Object.entries(readers)) {
        await page.bringToFront();
        const reader = await page.evaluate(
          async ([data, clipboard]) => {
            const { inspect } = await import("/multiscript-browser.mjs");
            return inspect(data, clipboard);
          },
          [[...bytes], nativeClipboard],
        );
        if (boxes) {
          const result = await dragTargets(page, fixture, bytes, boxes);
          reader.dragged = result?.copied;
          reader.selectionFailures = result?.failures;
        }
        record.readers[name] = reader;
      }
      failures = failedChecks(
        fixture,
        record,
        record.independent,
        bytes,
        record.readers,
      );
    }
    await writeFile(
      `${file}.json`,
      JSON.stringify(
        {
          ...record,
          clipboard:
            {
              read: "native keyboard copy, Clipboard API read",
              paste: "native keyboard copy and paste",
            }[nativeClipboard] ?? "synthetic copy event",
          expected: fixture.blocks.map(({ text }) => text),
          expectedLinks: fixtureLinks(fixture),
          failures,
        },
        null,
        2,
      ) + "\n",
    );
    console.log(
      `${candidate} · ${engine} · ${fixture.id} · ${failures.join(", ") || "passed"}`,
    );
    if (failures.length) process.exitCode = 1;
  }
  if (unexpected.size)
    throw new Error(
      `Unexpected third-party requests: ${[...unexpected].join(", ")}`,
    );
  console.log(`PDFs, page renders, and check results: ${output}`);
} finally {
  await browser?.close();
  server.close();
}

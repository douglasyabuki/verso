/** Verify partial selection where LTR and RTL runs touch without a space.
 * Painted glyph positions come from the PDF, never from the reader's text layer.
 * Readers run in Chromium.
 *
 * Arguments, in any order: a fixture id (or "all"), the reader ("shipped", the
 * default PDF.js 5.5.207 with the patched worker; "stock" for unpatched 5.5.207;
 * or "fixed" for the upstream 4dfe24f build), and "subpixel". A mouse
 * reports whole device pixels, so drags press and release on whole pixels inside
 * the aimed glyph. "subpixel" keeps the exact fractional aim, which reproduces
 * Chromium's floored drag start (see docs/reference/compilation-proof.md).
 *
 * Usage: node tools/compiler-proof/multiscript/adjacency.mjs [fixture|all] [shipped|stock|fixed] [subpixel]
 *
 * Needs prepared compiler assets and the renderer cache, Playwright browsers, and
 * VERSO_PROOF_PYTHON with PyMuPDF. "fixed" needs readers.mjs output.
 * Writes PDFs, page renders, and drag records to
 * .cache/compiler-proof/multiscript/adjacency-chromium-<random>/. */
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";

import { chromium } from "playwright";

import { arabicFonts, proofAssets, readerAssets, sha256 } from "./assets.mjs";
import { startProofServer } from "./server.mjs";

const options = process.argv.slice(2);
const readerName = options.find((value) =>
  /^(shipped|stock|fixed)$/.test(value),
);
const subpixel = options.includes("subpixel");
const only = options.find(
  (value) => !/^(shipped|stock|fixed|subpixel)$/.test(value),
);
const directory = ".cache/compiler-proof/multiscript";
const python =
  process.env.VERSO_PROOF_PYTHON ??
  (process.platform === "win32" ? "python" : "python3");
const sentinel = "verso-proof-sentinel";

/** "|" marks a direction boundary: nothing in a fixture, a space in its control. */
const cases = {
  before: "API|واجهة",
  after: "واجهة|API",
  both: "API|واجهة|Web",
  colon: "API:|واجهة",
  parentheses: "API|(واجهة)|Web",
  comma: "واجهة،|API",
  marks: "API|مُدَرِّسٌ|Web",
  hyphen: "Full-stack|فريق",
};
const sentences = {
  ltr: "Led API|فريق|Web teams",
  rtl: "قاد API|فريق|Web سريعا",
};

/** All-Latin lines: what the reader alone does with the same drags. */
const references = {
  before: "API|Team",
  both: "API|Team|Web",
  colon: "API:|Team",
  parentheses: "API|(Team)|Web",
  hyphen: "Full-stack|Team",
  sentence: "Led API|Team|Web teams",
};
/** The regression suite's drag, and a slower one that pauses at each end. */
const paces = {
  regression: { steps: 12, pause: 0 },
  slow: { steps: 40, pause: 150 },
};

/** Each fixture has its source lines and every selection to make in them. */
function fixture(id, dir, templates, spaced, group) {
  const selections = [];
  const rtl = group !== "reference";
  const blocks = templates.map((template, block) => {
    const parts = template.split("|");
    const text = parts.join(spaced ? " " : "");
    let at = 0;
    for (const [index, part] of parts.slice(0, -1).entries()) {
      at += part.length;
      const before = text.slice(0, at);
      const after = at + (spaced ? 1 : 0);
      const latinFirst = !/\p{Script=Arabic}/u.test(part.split(" ").at(-1));
      const latin = /[A-Za-z-]+/g;
      const other = rtl ? /[\p{Script=Arabic}\p{Mn}]+/gu : latin;
      const last = (pattern) => [...before.matchAll(pattern)].at(-1);
      const first = (pattern) => {
        const match = [...text.slice(after).matchAll(pattern)][0];
        match.index += after;
        return match;
      };
      selections.push({
        block,
        boundary: index,
        latinFirst,
        rtl,
        latin: latinFirst ? last(latin) : first(latin),
        other: latinFirst ? first(other) : last(other),
      });
      at += spaced ? 1 : 0;
    }
    return { dir, text };
  });
  return {
    id: `${id}${spaced ? "-spaced" : ""}`,
    group,
    tag: "en-US",
    form: null,
    title: "Mixed-direction boundaries",
    author: "Fictional Author",
    blocks,
    selections,
  };
}

function group(dir, name, all, spaced) {
  const kind = name === "reference" ? "latin" : dir;
  return [
    ...Object.entries(all).map(([id, template]) =>
      fixture(`${kind}-${id}`, dir, [template], spaced, name),
    ),
    // Neighboring lines compete for a drag that misses its own text.
    fixture(`${kind}-stacked`, dir, Object.values(all), spaced, name),
  ];
}

const fixtures = [
  ...["ltr", "rtl"].flatMap((dir) => {
    const all = { ...cases, sentence: sentences[dir] };
    return [
      ...group(dir, "touching", all, false),
      ...group(dir, "control", all, true),
    ];
  }),
  ...group("ltr", "reference", references, true),
];

/** Assign painted boxes to source characters. Both lists are in logical order. */
function painted({ blocks }, { glyphs, outlines }) {
  const texts = [...glyphs];
  const paths = [...outlines];
  const lines = blocks.map(({ text }) => {
    const line = [];
    for (const match of text.matchAll(/\S/gu)) {
      const [character] = match;
      if (/\p{Mn}/u.test(character)) {
        line.at(-1).end += character.length;
        continue;
      }
      const outlined = texts[0]?.character !== character;
      const glyph = (outlined ? paths : texts).shift();
      if (!glyph?.inked)
        throw new Error(`No painted glyph for ${character} in ${text}`);
      line.push({
        character,
        start: match.index,
        end: match.index + character.length,
        outlined,
        box: glyph.box,
        baseline: glyph.baseline,
      });
    }
    const baseline = line.find(
      ({ baseline }) => baseline !== undefined,
    ).baseline;
    for (const glyph of line)
      if (
        Math.abs((glyph.baseline ?? baseline) - baseline) > 0.1 ||
        glyph.box[1] > baseline + 2 ||
        glyph.box[3] < baseline - 12
      )
        throw new Error(`Misplaced glyph ${glyph.character} in ${text}`);
    return { text, baseline, glyphs: line };
  });
  if (texts.length || paths.length)
    throw new Error("Painted glyphs without a source character");
  return lines;
}

/** Aim inside the first and last painted glyph of each intended range. */
function plan({ block, boundary, latinFirst, rtl, latin, other }, lines) {
  const { text, baseline, glyphs } = lines[block];
  const of = (match) =>
    glyphs.filter(
      ({ start }) =>
        start >= match.index && start < match.index + match[0].length,
    );
  const latinGlyphs = of(latin);
  const otherGlyphs = of(other);
  // The edge of a glyph at which its text starts or ends, slightly inside.
  const edge = (glyph, side, leftward) => {
    const [left, , right] = glyph.box;
    const inset = Math.min(1.5, (right - left) / 8);
    return {
      character: glyph.character,
      outlined: glyph.outlined,
      x: (side === "start") === leftward ? right - inset : left + inset,
      y: baseline - 4,
      left,
      right,
    };
  };
  const middle = (list) => Math.max(1, Math.floor(list.length / 2));
  const [first, last] = latinFirst
    ? [latinGlyphs, otherGlyphs]
    : [otherGlyphs, latinGlyphs];
  const from = first[middle(first)];
  const to = last[middle(last) - 1];
  const ranges = {
    fragment: {
      from: edge(latinGlyphs[0], "start", false),
      to: edge(latinGlyphs.at(-1), "end", false),
      start: latin.index,
      end: latin.index + latin[0].length,
    },
    across: {
      from: edge(from, "start", rtl && !latinFirst),
      to: edge(to, "end", rtl && latinFirst),
      start: from.start,
      end: to.end,
      runs: [first[0].start, first.at(-1).end, last[0].start, last.at(-1).end],
    },
  };
  return Object.entries(ranges).flatMap(([kind, range]) =>
    ["forward", "backward"].map((direction) => ({
      name: `${text} · boundary ${boundary + 1} · ${kind} · ${direction}`,
      kind,
      direction,
      outlinedFragment: latinGlyphs.some(({ outlined }) => outlined),
      expected: text.slice(range.start, range.end),
      source: text,
      runs: range.runs,
      // A separator beside the range may come along. Nothing else may.
      separators: [text[range.start - 1] === " ", text[range.end] === " "],
      from: direction === "forward" ? range.from : range.to,
      to: direction === "forward" ? range.to : range.from,
    })),
  );
}

const collapse = (text) => text.normalize("NFC").replace(/\s+/gu, " ");

function matches({ expected, separators: [before, after] }, actual) {
  let value = collapse(actual);
  if (before) value = value.replace(/^ /, "");
  if (after) value = value.replace(/ $/, "");
  return value === collapse(expected);
}

/** The regression suite's looser rule: a contiguous source range that starts in
 * the first aimed run and ends in the second. */
function reaches({ source, runs }, actual) {
  if (!runs) return undefined;
  const value = collapse(actual).trim();
  const at = (offset) => collapse(source.slice(0, offset)).length;
  const [first, firstEnd, last, lastEnd] = runs.map(at);
  const offset = collapse(source).indexOf(value, first);
  const until = offset + value.length;
  return (
    Boolean(value) &&
    offset >= first &&
    offset < firstEnd &&
    until > last &&
    until <= lastEnd
  );
}

const matchesPage = ({ blocks }, actual) =>
  collapse(actual).trim() ===
  collapse(blocks.map(({ text }) => text).join("\n"));

await mkdir(directory, { recursive: true });
const assets = await proofAssets(directory, "verso", python);
await readerAssets(directory, assets);
for (const name of ["candidates", "browser"])
  assets.set(
    `/multiscript-${name}.mjs`,
    await readFile(`tools/compiler-proof/multiscript/${name}.mjs`),
  );
const output = await mkdtemp(`${directory}/adjacency-chromium-`);
const server = await startProofServer(assets);
let browser;
try {
  browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 1000, height: 1300 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const compilerPage = await context.newPage();
  await compilerPage.goto(server.origin);
  const reader = await context.newPage();
  await reader.goto(`${server.origin}/reader-${readerName ?? "shipped"}`);
  await reader.exposeFunction("copyProofSelection", async () => {
    await reader.bringToFront();
    await reader.keyboard.press("ControlOrMeta+C");
  });

  async function drag(bytes, selection, { steps, pause }) {
    const scale = await reader.evaluate(
      async (data) => {
        const { openForSelection } = await import("/multiscript-browser.mjs");
        return openForSelection(data, 1);
      },
      [...bytes],
    );
    // The whole device pixel nearest the aim and at least half a pixel inside
    // the aimed glyph. The page runs at a device scale factor of 1.
    const at = ({ x, y, left, right }) => {
      if (subpixel) return [x * scale, y * scale];
      const low = Math.ceil(left * scale + 0.5);
      const high = Math.floor(right * scale - 0.5);
      const aimed = Math.round(x * scale);
      return [
        low > high
          ? Math.round(((left + right) / 2) * scale)
          : Math.min(high, Math.max(low, aimed)),
        Math.round(y * scale),
      ];
    };
    await reader.bringToFront();
    const hits = await reader.evaluate(
      (positions) =>
        positions.map(([x, y]) => {
          const element = document.elementFromPoint(x, y);
          return element.className || element.textContent;
        }),
      [at(selection.from), at(selection.to)],
    );
    await reader.mouse.move(...at(selection.from));
    await reader.mouse.down();
    await reader.waitForTimeout(pause);
    await reader.mouse.move(...at(selection.to), { steps });
    await reader.waitForTimeout(pause);
    await reader.mouse.up();
    // The sentinel proves that this keyboard copy wrote the clipboard.
    const actual = await reader.evaluate(async (value) => {
      await navigator.clipboard.writeText(value);
      await window.copyProofSelection();
      const deadline = performance.now() + 500;
      do {
        const text = await navigator.clipboard.readText();
        if (text !== value) return text;
        await new Promise((resolve) => setTimeout(resolve, 25));
      } while (performance.now() < deadline);
      return null;
    }, sentinel);
    return {
      scale,
      pointer: [at(selection.from), at(selection.to)],
      hits,
      actual,
      passed: actual !== null && matches(selection, actual),
      reaches: actual !== null && reaches(selection, actual),
    };
  }

  /** The reader's own geometry, for attribution only. */
  async function textLayer(bytes) {
    return reader.evaluate(
      async (data) => {
        const { openForSelection } = await import("/multiscript-browser.mjs");
        const scale = await openForSelection(data, 1);
        return [...document.querySelectorAll(".textLayer span")]
          .filter(({ children }) => !children.length)
          .map((span) => {
            const { left, right } = span.getBoundingClientRect();
            return [span.textContent, left / scale, right / scale];
          });
      },
      [...bytes],
    );
  }

  const totals = {};
  for (const item of fixtures.filter(
    ({ id }) => !only || only === "all" || id === only,
  )) {
    const file = `${output}/${item.id}`;
    const result = await compilerPage.evaluate(
      async (request) => {
        const { renderOnce } = await import("/multiscript-candidates.mjs");
        return renderOnce("verso", request);
      },
      { document: item, tag: item.tag, fonts: arabicFonts },
    );
    if (!result.bytes) throw new Error(`${item.id}: ${result.error}`);
    const bytes = Buffer.from(result.bytes);
    await writeFile(`${file}.pdf`, bytes);
    const extraction = spawnSync(
      python,
      ["tools/compiler-proof/multiscript/adjacency.py", `${file}.pdf`],
      { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
    );
    if (extraction.status !== 0) throw new Error(extraction.stderr);
    const independent = JSON.parse(extraction.stdout);
    const lines = painted(item, independent);
    await reader.bringToFront();
    const inspected = await reader.evaluate(
      async (data) => {
        const { inspect } = await import("/multiscript-browser.mjs");
        return inspect(data, "read");
      },
      [...bytes],
    );
    const [page] = inspected.pages;
    const pageChecks = {
      pdfjs: { text: page.text, passed: matchesPage(item, page.text) },
      pymupdf: {
        text: independent.text,
        passed: matchesPage(item, independent.text),
      },
      pageCopy: { text: page.copy, passed: matchesPage(item, page.copy ?? "") },
    };
    const selections = [];
    for (const selection of item.selections.flatMap((entry) =>
      plan(entry, lines),
    )) {
      const drags = {};
      for (const [name, pace] of Object.entries(paces))
        drags[name] = await drag(bytes, selection, pace);
      selections.push({ ...selection, drags });
    }
    const failedReaders = Object.entries(pageChecks).flatMap(
      ([name, { passed }]) => (passed ? [] : [name]),
    );
    const label = `${item.blocks[0].dir} ${item.group}`;
    totals[label] ??= {};
    const failed = [];
    for (const selection of selections)
      for (const [pace, { actual, passed, reaches: reached }] of Object.entries(
        selection.drags,
      )) {
        const key = `${selection.kind} ${pace}`;
        totals[label][key] ??= { exact: 0, within: 0, drags: 0 };
        const total = totals[label][key];
        total.drags++;
        if (passed || reached) total.within++;
        if (passed) total.exact++;
        else failed.push({ ...selection, pace, actual });
      }
    await writeFile(
      `${file}.json`,
      JSON.stringify(
        {
          fixture: item.id,
          group: item.group,
          source: item.blocks,
          sha256: sha256(bytes),
          browser: `Chromium ${browser.version()}`,
          reader: inspected.reader,
          extractor: independent.extractor,
          clipboard: "native keyboard copy, Clipboard API read",
          pointer: subpixel
            ? "fractional CSS pixels at device scale 1"
            : "whole device pixels at device scale 1",
          outlined: lines.map(({ glyphs }) =>
            glyphs
              .filter(({ outlined }) => outlined)
              .map(({ character }) => character)
              .join(""),
          ),
          pageText: pageChecks,
          lines,
          textLayer: await textLayer(bytes),
          selections,
        },
        null,
        2,
      ) + "\n",
    );
    const attempts = selections.length * Object.keys(paces).length;
    console.log(
      `${item.id} · drags ${attempts - failed.length}/${attempts} · ${failedReaders.length ? `failed ${failedReaders.join(", ")}` : "extraction passed"}`,
    );
    for (const { name, pace, expected, actual } of failed)
      console.log(
        `  ${name} · ${pace}: expected ${JSON.stringify(expected)}, copied ${JSON.stringify(actual)}`,
      );
    if (item.group === "touching" && (failed.length || failedReaders.length))
      process.exitCode = 1;
  }
  console.log(`Chromium ${browser.version()}`);
  for (const [label, kinds] of Object.entries(totals))
    console.log(
      `${label} · ${Object.entries(kinds)
        .map(
          ([name, { exact, within, drags }]) =>
            `${name} ${exact}/${drags} exact, ${within}/${drags} within the aimed runs`,
        )
        .join(" · ")}`,
    );
  console.log(`PDFs, page renders, and drag records: ${output}`);
} finally {
  await browser?.close();
  server.close();
}

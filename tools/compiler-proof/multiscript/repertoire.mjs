/** Verify every repertoire entry in every weight, then write the manifest.
 *
 * Usage: node tools/compiler-proof/multiscript/repertoire.mjs [suite]
 *
 * Needs prepared compiler assets and the renderer cache, Playwright browsers, and
 * VERSO_PROOF_PYTHON with PyMuPDF.
 * Writes PDFs to .cache/compiler-proof/multiscript/repertoire-<random>/ and, when a
 * full run has no failures, tools/compiler-proof/renderer/repertoire.json. */
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";

import { chromium } from "playwright";

import { unsupportedSequences } from "../renderer/repertoire.mjs";
import { proofAssets, readerAssets } from "./assets.mjs";
import { textDifference } from "./checks.mjs";
import { startProofServer } from "./server.mjs";

const directory = ".cache/compiler-proof/multiscript";
const python = process.env.VERSO_PROOF_PYTHON ?? "python";
const [only] = process.argv.slice(2);
const assets = await proofAssets(directory, "verso", python);
await readerAssets(directory, assets);
assets.set(
  "/multiscript-browser.mjs",
  await readFile("tools/compiler-proof/multiscript/browser.mjs"),
);
const output = await mkdtemp(`${directory}/repertoire-`);
const core = new DataView(
  await new Response(
    new Blob([assets.get("/renderer/core.bundle")])
      .stream()
      .pipeThrough(new DecompressionStream("gzip")),
  ).arrayBuffer(),
);
await mkdir(`${output}/faces`);
for (let at = 0; at < core.byteLength;) {
  const nameLength = core.getUint16(at);
  const length = core.getUint32(at + 2);
  const name = new TextDecoder().decode(
    new Uint8Array(core.buffer, at + 6, nameLength),
  );
  at += 6 + nameLength;
  if (/^(Inter|SourceS).*\.otf$/.test(name))
    await writeFile(
      `${output}/faces/${name}`,
      new Uint8Array(core.buffer, at, length),
    );
  at += length;
}
const intersect = spawnSync(
  python,
  ["tools/compiler-proof/multiscript/repertoire.py", `${output}/faces`],
  { encoding: "utf8" },
);
if (intersect.status !== 0) throw new Error(intersect.stderr);
// PDF.js reports the micro sign as Greek mu.
const readerNormalized = new Set([0xb5]);
const latin = JSON.parse(intersect.stdout).filter(
  (code) => !readerNormalized.has(code),
);

const expand = (ranges) =>
  ranges.flatMap((range) => {
    const [low, high = low] = range.split("-").map((hex) => parseInt(hex, 16));
    return Array.from({ length: high - low + 1 }, (_, index) => low + index);
  });
const compact = (codes) => {
  const result = [];
  for (const code of [...new Set(codes)].sort((a, b) => a - b)) {
    const last = result.at(-1);
    if (last && code === last[1] + 1) last[1] = code;
    else result.push([code, code]);
  }
  const hex = (code) => code.toString(16).toUpperCase().padStart(4, "0");
  return result.map(([low, high]) =>
    low === high ? hex(low) : `${hex(low)}-${hex(high)}`,
  );
};
const char = (code) => String.fromCodePoint(code);
const isMark = (code) => /^\p{M}$/u.test(char(code));
const pack = async (script) =>
  expand(
    JSON.parse(await readFile(`${directory}/packs/${script}.json`)).codePoints,
  );
const chunk = (items, size) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  );

const arabicLetters = [
  ...Array.from({ length: 0x63a - 0x621 + 1 }, (_, index) => 0x621 + index),
  ...Array.from({ length: 0x64a - 0x641 + 1 }, (_, index) => 0x641 + index),
];
const arabicMarks = expand(["064B-0652"]);
const arabicDigits = expand(["0660-0669"]);
const arabicPunctuation = expand(["060C", "061B", "061F", "066A-066C"]);
const arabicCodes = [
  ...arabicLetters,
  ...arabicMarks,
  ...arabicDigits,
  ...arabicPunctuation,
  0xab,
  0xbb,
];
const cyrillicVowels = "аеёиоуыэюяАЕЁИОУЫЭЮЯ";
const latinLetters = latin.filter((code) => /^\p{L}$/u.test(char(code)));
const latinMarks = latin.filter(isMark);
const decomposed = latinLetters
  .map((code) => char(code).normalize("NFD"))
  .filter(
    (value) =>
      value.length > 1 &&
      Array.from(value).every((item) => latin.includes(item.codePointAt(0))),
  );
const fullHan = async (form) =>
  (await pack(form)).filter(
    (code) =>
      code >= 0x3400 && code <= 0x9fff && !(code > 0x4dbf && code < 0x4e00),
  );
const cjkCodes = async (form) =>
  (await pack(form)).filter(
    (code) =>
      code > 0x2fff &&
      code !== 0x3099 &&
      code !== 0x309a &&
      !(code >= 0x1100 && code <= 0x11ff) &&
      code !== 0x3164 &&
      !(code >= 0xffa0 && code <= 0xffdf) &&
      !(code >= 0xffe8) &&
      !(code >= 0xff65 && code <= 0xff9f) &&
      !(code >= 0x3131 && code <= 0x318e),
  );

const lines = (values, size, separator = " ") =>
  chunk(values, size).map((part) => part.join(separator));
const arabicLines = [
  ...lines(arabicLetters.map(char), 12),
  // Joined context: isolated, initial, medial, and final forms.
  ...lines(
    arabicLetters.map((code) => `ب${char(code)}ب`),
    10,
  ),
  ...lines(
    arabicLetters.map((code) => `س${char(code)}`),
    10,
  ),
  ...lines(
    arabicMarks.map((code) => `ب${char(code)}ت`),
    8,
  ),
  ...lines(
    arabicMarks
      .filter((code) => code !== 0x651)
      .map((code) => `بّ${char(code)}ت`),
    8,
  ),
  ...lines(
    arabicLetters.flatMap((code) =>
      [0x64e, 0x650, 0x651].map((mark) => char(code) + char(mark)),
    ),
    12,
  ),
  ...lines(
    [
      "لا",
      "لأ",
      "لإ",
      "لآ",
      "بلا",
      "بلأ",
      "بلإ",
      "بلآ",
      "لَا",
      "لاَ",
      "لًا",
      "اللّه",
    ],
    6,
  ),
  arabicDigits.map(char).join(""),
  "١٢٣٬٤٥٦٫٧٨ ٩٥٪ (٢٠٢٤) «نعم» هل؟ أولًا، ثانيًا؛",
];

const suites = {
  latin: {
    form: null,
    styles: [
      "regular",
      "bold",
      "heavy",
      "regular italic",
      "bold italic",
      "heavy italic",
    ],
    blocks: [
      ...lines(latin.filter((code) => !isMark(code)).map(char), 30),
      ...lines(decomposed, 20),
      ...lines(
        Array.from(cyrillicVowels, (vowel) => `${vowel}́`),
        12,
      ),
      ...lines(
        Array.from(cyrillicVowels.slice(0, 10), (vowel) => `т${vowel}́к`),
        10,
      ),
    ].map((text) => ({ dir: "ltr", text })),
    codes: latin,
    combining: latinMarks,
    marksPerBase: 2,
  },
  arabic: {
    form: null,
    styles: ["regular", "bold", "heavy"],
    blocks: arabicLines.map((text) => ({ dir: "rtl", text })),
    codes: arabicCodes,
    combining: arabicMarks,
    marksPerBase: 2,
  },
};
for (const form of ["sc", "tc", "jp", "kr"]) {
  const codes = await cjkCodes(form);
  const kana = ["が", "ぱ", "ガ", "パ"];
  suites[form] = {
    form,
    styles: ["regular", "bold", "heavy"],
    blocks: [
      ...lines(codes.map(char), 46, ""),
      kana.join(" "),
      "第一、二。「三」（四）・五：六；七？八！『九』【十】〈甲〉《乙》",
      ...(form === "kr"
        ? ["가각 한글 漢字와 한글 혼용, 공백 유지."]
        : []),
    ].map((text) => ({ dir: "ltr", text })),
    codes: [...codes, 0x3099, 0x309a],
    combining: [0x3099, 0x309a],
    marksPerBase: 1,
    han: (await fullHan(form)).length,
  };
}

const server = await startProofServer(assets);
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(server.origin);
const readers = {};
for (const name of ["shipped", "fixed"]) {
  readers[name] = await browser.newPage();
  await readers[name].goto(`${server.origin}/reader-${name}`);
}
let failures = 0;

async function verify(name, suite, style, blocks, index) {
  const [weight, italic] = style.split(" ");
  const fixture = {
    id: name,
    tag: name === "arabic" ? "ar-SA" : "en-US",
    form: suite.form,
    title: name,
    author: "Fictional Author",
    blocks: blocks.map((block) => ({
      ...block,
      weight,
      italic: Boolean(italic),
    })),
  };
  const base64 = await page.evaluate(async (document) => {
    const { Renderer, requiredPacks } = await import("/renderer/client.mjs");
    if (!globalThis.proofRenderer) {
      globalThis.proofRenderer = new Renderer();
      await globalThis.proofRenderer.initialize();
    }
    const { bytes } = await globalThis.proofRenderer.render(
      { document },
      {
        packs: requiredPacks(
          document,
          document.blocks.map(({ text }) => text).join(""),
        ),
        timeoutMs: 120_000,
      },
    );
    let binary = "";
    for (let at = 0; at < bytes.length; at += 32_768)
      binary += String.fromCharCode(...bytes.subarray(at, at + 32_768));
    return btoa(binary);
  }, fixture);
  const bytes = Buffer.from(base64, "base64");
  const file = `${output}/${name}-${style.replace(" ", "-")}-${index}.pdf`;
  await writeFile(file, bytes);
  const extracted = spawnSync(
    python,
    [
      "-c",
      "import sys,json,pymupdf\nwith pymupdf.open(sys.argv[1]) as d: print(json.dumps([p.get_text() for p in d]))",
      file,
    ],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  if (extracted.status !== 0) throw new Error(extracted.stderr);
  const texts = { PyMuPDF: JSON.parse(extracted.stdout).join("\n") };
  for (const [reader, view] of Object.entries(readers)) {
    texts[reader] = await view.evaluate(async (data) => {
      const { extractText } = await import("/multiscript-browser.mjs");
      return extractText(data);
    }, base64);
  }
  for (const [reader, text] of Object.entries(texts)) {
    const difference = textDifference(fixture, text);
    if (difference) {
      failures++;
      console.log(
        `FAIL · ${name} ${style} ${index} · ${reader} · ${JSON.stringify(difference)}`,
      );
    }
  }
}

const manifest = {
  version: "verso-repertoire@1",
  unicode: "17.0",
  normalization:
    "NFC-equivalent input; source code points are preserved in the PDF",
  scripts: {},
  excluded: {
    "reader-normalized": compact([...readerNormalized]),
    "vertical-text": ["FE10-FE1F", "FE30-FE4F", "3031-3035"],
    emoji: [
      "203C",
      "2049",
      "231A-23FF",
      "2600-27BF",
      "2B00-2BFF",
      "1F000-1FAFF",
      "E0020-E007F",
    ],
    "supplementary-han": ["20000-323AF", "F900-FAFF", "2E80-2FDF"],
    "variation-selectors": ["FE00-FE0F", "E0100-E01EF", "180B-180F"],
    "direction-and-joiner-controls": [
      "200B-200F",
      "202A-202E",
      "2060-206F",
      "061C",
      "FEFF",
    ],
    "presentation-forms": ["FB00-FDFF", "FE70-FEFC"],
    "unverified-arabic-extensions": [
      "0600-060B",
      "060E-061A",
      "0653-065F",
      "066D-066F",
      "0670-06FF",
      "0750-077F",
      "08A0-08FF",
    ],
    "halfwidth-and-fillers": ["3164", "FF65-FFDF", "FFE8-FFEF", "115F-1160"],
  },
};
for (const [name, suite] of Object.entries(suites)) {
  if (only && only !== name) continue;
  const parts = chunk(suite.blocks, 60);
  for (const style of suite.styles)
    for (const [index, blocks] of parts.entries())
      await verify(name, suite, style, blocks, index);
  manifest.scripts[name] = {
    codePoints: compact(suite.codes),
    count: new Set(suite.codes).size,
    ...(suite.han ? { han: suite.han } : {}),
    combining: compact(suite.combining),
    marksPerBase: suite.marksPerBase,
    weights: ["regular", "bold", "heavy"],
    italics: name === "latin",
    emphasis: name === "latin" ? "italic" : "upright, one weight heavier",
    pack: name === "latin" ? "core" : name,
  };
  console.log(
    `${name}: ${new Set(suite.codes).size} code points × ${suite.styles.length} styles, ${failures} failures so far`,
  );
}
if (!only) {
  const accepted =
    "ста́ж за́мок Café Café مُدَرِّسٌ حَقًّا لا ١٢٣٬٤٥ 项目 職務経歴 かが 한글 漢字";
  const rejected = [
    "👍",
    "\u{20000}",
    "a‍b",
    "‮abc",
    "ﻻ",
    "葛\u{e0100}",
    "字︀",
    "پ",
    "\u{1f1e7}\u{1f1f7}",
  ];
  if (unsupportedSequences(manifest, accepted, "jp").length) {
    failures++;
    console.log(
      "FAIL · readiness rejects verified text",
      unsupportedSequences(manifest, accepted, "jp"),
    );
  }
  for (const value of rejected)
    if (!unsupportedSequences(manifest, value, "jp").length) {
      failures++;
      console.log(`FAIL · readiness accepts ${JSON.stringify(value)}`);
    }
  if (!failures)
    await writeFile(
      "tools/compiler-proof/renderer/repertoire.json",
      JSON.stringify(manifest, null, 2) + "\n",
    );
}
await browser.close();
server.close();
console.log(`${failures} failures. PDFs: ${output}`);
if (failures) process.exitCode = 1;

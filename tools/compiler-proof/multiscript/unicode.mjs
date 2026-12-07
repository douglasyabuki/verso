/** Generate the renderer's UAX #14 line-break data and its conformance fixture.
 *
 * Usage: node tools/compiler-proof/multiscript/unicode.mjs
 *
 * Needs network access on the first run; the Unicode 17.0.0 Character Database
 * files are pinned by SHA-256 and cached in .cache/compiler-proof/unicode/.
 * Writes tools/compiler-proof/renderer/linebreak-data.mjs and
 * tests/fixtures/unicode/line-break-test-17.0.0.txt.gz. Rerun only for a Unicode
 * upgrade, then follow the renderer release gate. */
import { mkdir, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";

import { lockedDownload } from "./assets.mjs";

const version = "17.0.0";
const base = `https://www.unicode.org/Public/${version}/ucd`;
const directory = ".cache/compiler-proof/unicode";
const sources = {
  "LineBreak.txt": [
    `${base}/LineBreak.txt`,
    "e6a18fa91f8f6a6f8e534b1d3f128c21ada45bfe152eb6b1bcc5e15fd8ac92e6",
  ],
  "EastAsianWidth.txt": [
    `${base}/EastAsianWidth.txt`,
    "ea7ce50f3444a050333448dffef1cadd9325af55cbb764b4a2280faf52170a33",
  ],
  "UnicodeData.txt": [
    `${base}/UnicodeData.txt`,
    "2e1efc1dcb59c575eedf5ccae60f95229f706ee6d031835247d843c11d96470c",
  ],
  "emoji-data.txt": [
    `${base}/emoji/emoji-data.txt`,
    "2cb2bb9455cda83e8481541ecf5b6dfda66a3bb89efa3fa7c5297eccf607b72b",
  ],
  "LineBreakTest.txt": [
    `${base}/auxiliary/LineBreakTest.txt`,
    "e69884e0dde6a8724873f885d68c52dc14518abf9ae4ca9e2283b8773db3b752",
  ],
};
const dataOutput = "tools/compiler-proof/renderer/linebreak-data.mjs";
const testOutput = `tests/fixtures/unicode/line-break-test-${version}.txt.gz`;

// Flags packed above the six class bits; renderer/linebreak.mjs reads the same.
const eastAsian = 1;
const initialQuote = 2;
const finalQuote = 4;
const unassignedPictographic = 8;

const codePoints = 0x110000;

/** Data lines of a UCD file as [first, last, fields] with code points parsed. */
function* records(text) {
  for (const line of text.split("\n")) {
    const data = line.split("#")[0].trim();
    if (!data) continue;
    const [range, ...fields] = data.split(";").map((field) => field.trim());
    const [first, last = first] = range.split("..");
    yield [parseInt(first, 16), parseInt(last, 16), fields];
  }
}

/** General_Category per code point; unlisted code points are Cn. */
function generalCategories(text) {
  const categories = new Array(codePoints).fill("Cn");
  let rangeStart = null;
  for (const line of text.split("\n")) {
    if (!line) continue;
    const [hex, name, category] = line.split(";");
    const code = parseInt(hex, 16);
    if (name.endsWith(", First>")) rangeStart = code;
    else if (name.endsWith(", Last>")) {
      categories.fill(category, rangeStart, code + 1);
      rangeStart = null;
    } else categories[code] = category;
  }
  return categories;
}

/** Unsigned LEB128 bytes of a non-negative integer. */
function varint(value, bytes) {
  while (value > 0x7f) {
    bytes.push((value & 0x7f) | 0x80);
    value >>>= 7;
  }
  bytes.push(value);
}

await mkdir(directory, { recursive: true });
const files = {};
for (const [file, [url, hash]] of Object.entries(sources))
  files[file] = (await lockedDownload(directory, file, url, hash)).toString(
    "utf8",
  );

const categories = generalCategories(files["UnicodeData.txt"]);

// LB1: resolve AI, SG, and XX to AL; SA to CM for Mn and Mc, otherwise AL; and
// CJ to NS. CB stays unresolved, so LB20 applies.
const raw = new Array(codePoints).fill("XX");
for (const [first, last, [name]] of records(files["LineBreak.txt"]))
  raw.fill(name, first, last + 1);
const resolved = raw.map((name, code) => {
  if (name === "AI" || name === "SG" || name === "XX") return "AL";
  if (name === "SA")
    return categories[code] === "Mn" || categories[code] === "Mc" ? "CM" : "AL";
  if (name === "CJ") return "NS";
  return name;
});
const classes = [...new Set(resolved)].sort();
if (classes.length > 64) throw new Error("Too many line break classes");
const classIndex = new Map(classes.map((name, index) => [name, index]));

const flags = new Uint8Array(codePoints);
for (const [first, last, [width]] of records(files["EastAsianWidth.txt"]))
  if (width === "F" || width === "W" || width === "H")
    flags.fill(eastAsian, first, last + 1);
for (const [first, last, [property]] of records(files["emoji-data.txt"]))
  if (property === "Extended_Pictographic")
    for (let code = first; code <= last; code++)
      if (categories[code] === "Cn") flags[code] |= unassignedPictographic;
for (let code = 0; code < codePoints; code++)
  if (resolved[code] === "QU") {
    if (categories[code] === "Pi") flags[code] |= initialQuote;
    if (categories[code] === "Pf") flags[code] |= finalQuote;
  }

// Runs of equal (class | flags << 6), as delta-coded starts and values.
const bytes = [];
let previousStart = 0;
let previousValue = -1;
let runs = 0;
for (let code = 0; code < codePoints; code++) {
  const value = classIndex.get(resolved[code]) | (flags[code] << 6);
  if (value === previousValue) continue;
  varint(code - previousStart, bytes);
  varint(value, bytes);
  previousStart = code;
  previousValue = value;
  runs++;
}

const notice = files["LineBreak.txt"]
  .split("\n")
  .slice(0, 3)
  .map((line) => line.replace(/^# ?/, ""))
  .join(" ");
await writeFile(
  dataOutput,
  // One line, so the notice esbuild keeps has no line ending to vary.
  `/*! Derived from the Unicode Character Database ${version} (${notice}). Unicode License v3: tools/compiler-proof/licenses/Unicode-LICENSE.txt */
/** Line-break class and flag runs, written by multiscript/unicode.mjs. */
export const classes = ${JSON.stringify(classes)};

export const data = "${Buffer.from(bytes).toString("base64")}";
`,
);

// The conformance cases without their per-line comments, keeping the header.
const testLines = files["LineBreakTest.txt"].split("\n");
const firstCase = testLines.findIndex((line) => /^[×÷]/.test(line));
const cases = testLines
  .slice(firstCase)
  .map((line) => line.split("#")[0].trim())
  .filter(Boolean);
const fixture = gzipSync(
  [...testLines.slice(0, firstCase), ...cases, ""].join("\n"),
  { level: 9 },
);
fixture[9] = 0xff; // Unknown operating system, so every platform writes the same bytes.
await mkdir("tests/fixtures/unicode", { recursive: true });
await writeFile(testOutput, fixture);

console.log(
  `${dataOutput}: ${classes.length} classes, ${runs} runs, ${bytes.length} bytes`,
);
console.log(`${testOutput}: ${cases.length} cases, ${fixture.length} bytes`);

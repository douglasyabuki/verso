/** Renderer build: the pinned pdfTeX layout engine, subset font packs, the
 * renderer asset lock, and the assets the application serves from /renderer/.
 *
 * Usage: node tools/compiler-proof/multiscript/packs.mjs [all|engine|packs|lock|archive|publish|arabic-2.012]
 *
 * "all" (default), "engine", and "packs" write .cache/compiler-proof/multiscript/
 * engine/ and packs/. They need prepared compiler assets (npm run compiler:prepare),
 * Playwright Chromium, and VERSO_PROOF_PYTHON with fontTools and Brotli. "lock"
 * rewrites tools/compiler-proof/renderer/assets.lock.json from that cache.
 * "archive" checks the cache against the lock and writes the Git LFS archive
 * tools/compiler-proof/multiscript/renderer-cache.tar.gz and its cache.lock.json.
 * "publish" (npm run renderer:build) needs prepared compiler assets and Python 3
 * (VERSO_PROOF_PYTHON, else python3 or python). When the cache is incomplete it
 * verifies and unpacks the archive from the checkout. It then verifies the cache
 * against the lock and replaces public/renderer/. "arabic-2.012" builds the
 * earlier Noto Sans Arabic pack under .cache/compiler-proof/multiscript/ with
 * VERSO_PROOF_PYTHON (fontTools and Brotli) and writes the committed
 * alternate-renderer account test fixture tests/fixtures/renderer/arabic-2.012.*,
 * so that test needs neither Python nor the upstream download. */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants, gunzipSync, gzipSync } from "node:zlib";

import { build } from "esbuild";

import { latinFonts, lockedDownload, sha256, unpack } from "./assets.mjs";

const cjkVersion = "523d033d6cb47f4a80c58a35753646f5c3608a78";
const cjkSources = {
  sc: "2745e9681cb9d8a5c8901b62c9e1bd98c9c774365fc3b84dd467621013b51cd3",
  tc: "fb6fd590a4bcfe1b5d71b8bb0054719256b815e8fc700dd70fd171a3660a9e6b",
  jp: "ab2728702f90d2ae900309f299dc3c2b075010888a1a8a67fbd5b4c6aff713a0",
  kr: "828d8415c3e601d1b7b94c2a86f8609ce4f78abebb92773724f3f004269059e8",
};
const arabicArchives = {
  2.013: "1301aceaea84c501cf2e6dcfb3182e2328c8eae5725817fcb239672bda7154f1",
  2.012: "65bceb5106ca17e8e0b4660bacec4d362afd56e0251e71fedf83f76dfe9f4abe",
};
const arabicSource =
  "NotoSansArabic/unhinted/slim-variable-ttf/NotoSansArabic[wght].ttf";
const libraries = {
  "harfbuzzjs-1.6.4.tgz": [
    "https://registry.npmjs.org/harfbuzzjs/-/harfbuzzjs-1.6.4.tgz",
    "79451cab97566a87d0d9ed21127bea01e87361f8d8dbf76256cb018b05fdcfd0",
  ],
  "bidi-js-1.1.0.tgz": [
    "https://registry.npmjs.org/bidi-js/-/bidi-js-1.1.0.tgz",
    "8a89fce4e2b00c5141929ecde8336e955901e8fa2c7f01c6b5c9732639dd4175",
  ],
};
const brotliDecoder = [
  "https://raw.githubusercontent.com/google/brotli/v1.2.0/js/decode.js",
  "7fd3ecb658c9c7e389eaf0aaf7e0adcc8ba47e043c21bdefb8c3caa83d893d35",
];

const lockFile = "tools/compiler-proof/renderer/assets.lock.json";
const cacheLockFile = "tools/compiler-proof/multiscript/cache.lock.json";
const cacheArchive = "tools/compiler-proof/multiscript/renderer-cache.tar.gz";
const scripts = ["arabic", "sc", "tc", "jp", "kr"];
const families = ["Inter", "SourceSans3", "SourceSerif4"];
const extraLatinNames = families.flatMap((family) =>
  ["ExtraLight", "Light", family === "Inter" ? "SemiBold" : "Semibold"].map(
    (suffix) => `${family}-${suffix}`,
  ),
);
const extraLatinMetrics = extraLatinNames.map((name) => `verso-${name}.tfm`);
const keptFonts = new Set([
  ...families.flatMap((family) =>
    latinFonts.map((name) => name.replace("Inter", family)),
  ),
  ...extraLatinNames.map((name) => `${name}.otf`),
  "FontAwesome5Brands-Regular-400.otf",
  "FontAwesome5Free-Regular-400.otf",
  "FontAwesome5Free-Solid-900.otf",
  "FontAwesome6Brands-Regular-400.otf",
]);

function buildPack(python, source, output, script, hash) {
  const result = spawnSync(
    python,
    ["tools/compiler-proof/multiscript/packs.py", source, output, script, hash],
    { encoding: "utf8" },
  );
  if (result.status !== 0)
    throw new Error(result.stderr || result.stdout || result.error?.message);
  console.log(result.stdout.trim());
}

/** Build one Arabic pack from its pinned upstream release archive. */
export async function buildArabicPack(directory, python, version = "2.013") {
  const hash = arabicArchives[version];
  if (!hash) throw new Error(`Unknown Noto Sans Arabic release: ${version}`);
  const archive = `NotoSansArabic-v${version}.zip`;
  const sources = `${directory}/packs-src`;
  const output = `${directory}/packs`;
  await mkdir(sources, { recursive: true });
  await mkdir(output, { recursive: true });
  await lockedDownload(
    directory,
    archive,
    `https://github.com/notofonts/arabic/releases/download/NotoSansArabic-v${version}/${archive}`,
    hash,
  );
  const arabic = unpack(python, `${directory}/${archive}`, arabicSource, "zip");
  const source = `${sources}/NotoSansArabic-VF.ttf`;
  await writeFile(source, arabic);
  buildPack(python, source, output, "arabic", sha256(arabic));
}

/** Build the variable packs once; later runs only verify them. */
export async function buildPacks(directory, python) {
  await buildArabicPack(directory, python);
  const output = `${directory}/packs`;
  const sources = `${directory}/packs-src`;
  for (const [form, hash] of Object.entries(cjkSources)) {
    const file = `NotoSansCJK${form}-VF.otf`;
    await lockedDownload(
      sources,
      file,
      `https://raw.githubusercontent.com/notofonts/noto-cjk/${cjkVersion}/Sans/Variable/OTF/${file}`,
      hash,
    );
    buildPack(python, `${sources}/${file}`, output, form, hash);
  }
}

/** LaTeX files the resume template loads, beyond the prepared format. */
const supportFiles = new Set([
  "article.cls",
  "calc.sty",
  "enumitem.sty",
  "fancyhdr.sty",
  "geometry.sty",
  "iftex.sty",
  "ifvtex.sty",
  "keyval.sty",
  "needspace.sty",
  "size11.clo",
  "titlesec.sty",
  "xcolor.sty",
  "xkeyval",
  "xkeyval.sty",
  "xkeyval.tex",
  "xkvutils",
  "xspace.sty",
  "xhfill.sty",
]);

function run(python, ...parameters) {
  const result = spawnSync(python, parameters, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0)
    throw new Error(result.stderr || result.stdout || result.error?.message);
  return result.stdout;
}

/** Fonts from the application's verified resource bundle. */
async function coreFonts() {
  const bundle = await readFile("public/compiler/resources.bundle");
  const manifest = JSON.parse(await readFile("public/compiler/manifest.json"));
  if (sha256(bundle) !== manifest.bundleSha256)
    throw new Error("Invalid compiler resource bundle");
  return JSON.parse(gunzipSync(bundle).toString()).map(([name, data]) => [
    name,
    Buffer.from(data, "base64"),
  ]);
}

/** Build the pinned pdfTeX layout engine, then its format inside that engine. */
export async function buildEngine(directory, python) {
  const { chromium } = await import("playwright");
  const { startProofServer } = await import("./server.mjs");
  const output = `${directory}/engine`;
  const faces = `${directory}/core-faces`;
  await mkdir(faces, { recursive: true });
  for (const [name, data] of await coreFonts())
    if (keptFonts.has(name)) await writeFile(`${faces}/${name}`, data);
  await lockedDownload(
    directory,
    "unicode-data.tar.xz",
    "https://ftp.math.utah.edu/pub/tex/historic/systems/texlive/2021/tlnet-final/archive/unicode-data.tar.xz",
    "f02921270fc834dcbd0a455e777f6381c2a5dc58b076cbf5c343f9636ba5b596",
  );
  console.log(
    run(
      python,
      "tools/compiler-proof/multiscript/engine.py",
      ".cache/compiler-proof/downloads",
      faces,
      output,
    ).trim(),
  );
  const assets = new Map();
  // The format records its build date. A fixed clock keeps it reproducible.
  const clock =
    "{const Real=Date;const now=1764547200000;self.Date=class extends Real{constructor(...a){a.length?super(...a):super(now)}static now(){return now}}}\n";
  assets.set(
    "/renderer/layout.js",
    Buffer.concat([Buffer.from(clock), await readFile(`${output}/layout.js`)]),
  );
  assets.set("/renderer/layout.wasm", await readFile(`${output}/layout.wasm`));
  const names = await readdir(`${output}/sources`);
  for (const name of names)
    assets.set(
      `/renderer/source/${name}`,
      await readFile(`${output}/sources/${name}`),
    );
  const server = await startProofServer(assets);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(server.origin);
    const result = await page.evaluate(async (files) => {
      const worker = new Worker("/renderer/layout.js");
      const reply = () =>
        new Promise((resolve, reject) => {
          worker.onmessage = ({ data }) => resolve(data);
          worker.onerror = ({ message }) => reject(new Error(message));
        });
      await reply();
      worker.postMessage({
        cmd: "bundle",
        files: await Promise.all(
          files.map(async (name) => [
            name,
            await (await fetch(`/renderer/source/${name}`)).arrayBuffer(),
          ]),
        ),
      });
      await reply();
      worker.postMessage({ cmd: "compileformat" });
      const { result: status, log, pdf } = await reply();
      if (status !== "ok") return { log };
      const bytes = new Uint8Array(pdf);
      let binary = "";
      for (let at = 0; at < bytes.length; at += 32_768)
        binary += String.fromCharCode(...bytes.subarray(at, at + 32_768));
      return { log, format: btoa(binary) };
    }, names);
    if (!result.format) throw new Error(result.log);
    const format = Buffer.from(result.format, "base64");
    await writeFile(`${output}/pdflatex.fmt`, format);
    await writeFile(`${output}/format.log`, result.log);
    console.log(`pdflatex.fmt ${sha256(format)} ${format.length}`);
  } finally {
    await browser.close();
    server.close();
  }
}

function encodeBundle(files) {
  return Buffer.concat(
    files.flatMap(([name, data]) => {
      const header = Buffer.alloc(6);
      header.writeUInt16BE(Buffer.byteLength(name), 0);
      header.writeUInt32BE(data.length, 2);
      return [header, Buffer.from(name), data];
    }),
  );
}

async function bundleEngine(directory, python) {
  const modules = await mkdtemp(`${directory}/renderer-modules-`);
  const members = {
    "harfbuzz-index.mjs": ["harfbuzzjs-1.6.4.tgz", "package/dist/index.mjs"],
    "harfbuzz.js": ["harfbuzzjs-1.6.4.tgz", "package/dist/harfbuzz.js"],
    "harfbuzz.wasm": ["harfbuzzjs-1.6.4.tgz", "package/dist/harfbuzz.wasm"],
    "bidi.mjs": ["bidi-js-1.1.0.tgz", "package/dist/bidi.mjs"],
  };
  for (const [file, [url, hash]] of Object.entries(libraries))
    await lockedDownload(directory, file, url, hash);
  for (const [file, [archive, member]] of Object.entries(members))
    await writeFile(
      `${modules}/${file}`,
      unpack(python, `${directory}/${archive}`, member, "tar"),
    );
  const index = await readFile(`${modules}/harfbuzz-index.mjs`, "utf8");
  const start = "init(await createHarfBuzz());";
  if (!index.includes(start))
    throw new Error("Unexpected HarfBuzz initialization");
  // Initialize from bytes the client has already verified.
  await writeFile(
    `${modules}/harfbuzz-index.mjs`,
    index.replace(
      start,
      "init((globalThis.versoHarfBuzz = await createHarfBuzz({ wasmBinary: globalThis.versoHarfBuzzWasm, locateFile: (name) => name })));",
    ),
  );
  const root = resolve(".");
  const options = {
    bundle: true,
    format: "esm",
    target: "es2023",
    minify: true,
    write: false,
    legalComments: "inline",
    alias: {
      "bidi-js": resolve(`${modules}/bidi.mjs`),
      harfbuzzjs: resolve(`${modules}/harfbuzz-index.mjs`),
    },
    plugins: [
      {
        name: "application-alias",
        setup(context) {
          context.onResolve({ filter: /^@\// }, ({ path }) => ({
            path: resolve(root, `${path.slice(2)}.ts`),
          }));
          context.onResolve({ filter: /^module$/ }, () => ({
            path: "module",
            external: true,
          }));
        },
      },
    ],
  };
  const engine = await build({
    ...options,
    entryPoints: ["tools/compiler-proof/renderer/engine.mjs"],
  });
  const wasm = await readFile(`${modules}/harfbuzz.wasm`);
  await rm(modules, { recursive: true });
  return {
    "engine.mjs": Buffer.from(engine.outputFiles[0].contents),
    "harfbuzz.wasm": wasm,
  };
}

/** Assemble every served renderer asset and its integrity manifest. */
export async function rendererAssets(
  directory,
  assets,
  python = process.env.VERSO_PROOF_PYTHON ?? "python",
  verifyLock = true,
) {
  const engine = `${directory}/engine`;
  const runtime = await readdir(`${engine}/runtime`);
  const fonts = await coreFonts();
  for (const name of extraLatinNames)
    if (!fonts.some(([file]) => file === `${name}.otf`))
      throw new Error(`Missing ${name}.otf; run npm run compiler:build`);
  for (const name of extraLatinMetrics)
    if (!runtime.includes(name))
      throw new Error(`Missing ${name}; run packs.mjs engine`);
  const files = [
    ...fonts.filter(([name]) => supportFiles.has(name) || keptFonts.has(name)),
    ...(await Promise.all(
      runtime.map(async (name) => [
        name,
        await readFile(`${engine}/runtime/${name}`),
      ]),
    )),
    ["swiftlatexpdftex.fmt", await readFile(`${engine}/pdflatex.fmt`)],
  ];
  const served = { ...(await bundleEngine(directory, python)) };
  served["core.bundle"] = gzipSync(encodeBundle(files), { level: 9 });
  // Keep the gzip OS byte used by the locked bundle on every platform.
  served["core.bundle"][9] = 0x0a;
  for (const name of ["layout.js", "layout.wasm"])
    served[name] = await readFile(`${engine}/${name}`);
  for (const name of ["client.mjs", "repertoire.mjs", "text-worker.mjs"])
    // Line endings differ between checkouts; served bytes must not.
    served[name] = Buffer.from(
      (
        await readFile(`tools/compiler-proof/renderer/${name}`, "utf8")
      ).replaceAll("\r\n", "\n"),
    );
  const brotli = await lockedDownload(
    directory,
    "brotli-decode-1.2.0.js",
    brotliDecoder[0],
    brotliDecoder[1],
  );
  served["brotli.mjs"] = brotli;
  const packs = {};
  for (const script of ["arabic", "sc", "tc", "jp", "kr"]) {
    const entry = JSON.parse(
      await readFile(`${directory}/packs/${script}.json`),
    );
    const bytes = await readFile(`${directory}/packs/${script}.font.br`);
    if (sha256(bytes) !== entry.sha256)
      throw new Error(`Invalid ${script} pack`);
    assets.set(`/renderer/packs/${script}.font.br`, bytes);
    packs[script] = {
      path: entry.path,
      sha256: entry.sha256,
      bytes: bytes.length,
      fontBytes: entry.fontBytes,
      fontSha256: entry.fontSha256,
    };
  }
  const described = Object.fromEntries(
    Object.entries(served).map(([name, data]) => [
      name,
      { sha256: sha256(data), bytes: data.length },
    ]),
  );
  for (const [name, data] of Object.entries(served))
    assets.set(`/renderer/${name}`, data);
  const result = { version: "verso-dvi-proof@2", core: described, packs };
  if (verifyLock) {
    const locked = JSON.parse(await readFile(lockFile, "utf8"));
    if (JSON.stringify(locked) !== JSON.stringify(result))
      throw new Error(
        "Renderer assets differ from assets.lock.json; review them and run tools/compiler-proof/multiscript/packs.mjs lock",
      );
  }
  assets.set("/renderer/manifest.json", Buffer.from(JSON.stringify(result)));
  return result;
}

/** Actual bytes sent for each asset with Brotli content encoding. */
export function transferBytes(data) {
  return Math.min(
    data.length,
    brotliCompressSync(data, {
      params: {
        [constants.BROTLI_PARAM_QUALITY]: 11,
        [constants.BROTLI_PARAM_LGWIN]: 24,
      },
    }).length,
  );
}

/** Prepared cache files that renderer:build reads, relative to the cache directory. */
function preparedFiles(directory) {
  const runtime = existsSync(`${directory}/engine/runtime`)
    ? [
        ...new Set([
          ...readdirSync(`${directory}/engine/runtime`),
          ...extraLatinMetrics,
        ]),
      ]
        .sort()
        .map((name) => `engine/runtime/${name}`)
    : ["engine/runtime"];
  return [
    ...runtime,
    "engine/layout.js",
    "engine/layout.wasm",
    "engine/pdflatex.fmt",
    ...scripts.flatMap((script) => [
      `packs/${script}.font.br`,
      `packs/${script}.json`,
    ]),
  ].sort();
}

/** SHA-256 of the renderer lock, independent of checkout line endings. */
async function assetsLockDigest() {
  return sha256(
    Buffer.from((await readFile(lockFile, "utf8")).replaceAll("\r\n", "\n")),
  );
}

/** A gzipped ustar archive with fixed metadata, so equal files give equal bytes. */
async function writeTar(directory, names) {
  const blocks = [];
  for (const name of names) {
    const data = await readFile(`${directory}/${name}`);
    const header = Buffer.alloc(512);
    if (Buffer.byteLength(name) > 99) throw new Error(`Name too long: ${name}`);
    header.write(name, 0);
    header.write("0000644\0", 100);
    header.write("0000000\0", 108);
    header.write("0000000\0", 116);
    header.write(`${data.length.toString(8).padStart(11, "0")}\0`, 124);
    header.write("00000000000\0", 136);
    header.fill(" ", 148, 156);
    header.write("0", 156);
    header.write("ustar\0" + "00", 257);
    const sum = header.reduce((total, byte) => total + byte, 0);
    header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
    blocks.push(header, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  const archive = gzipSync(Buffer.concat(blocks), { level: 9 });
  archive[9] = 0xff; // Unknown operating system, so every platform writes the same bytes.
  return archive;
}

/** Regular files of an archive written by writeTar, by relative path. */
function readTar(archive) {
  const tar = gunzipSync(archive);
  const files = new Map();
  for (let offset = 0; offset + 512 <= tar.length;) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const field = (start, end) =>
      header.toString("utf8", start, end).replace(/\0.*$/s, "").trim();
    const name = field(0, 100);
    const size = parseInt(field(124, 136), 8);
    if (
      header[156] !== 0x30 ||
      !/^(engine|packs)\/[\w./-]+$/.test(name) ||
      name.includes("..")
    )
      throw new Error(`Unexpected ${name} in ${cacheArchive}`);
    offset += 512;
    files.set(name, tar.subarray(offset, offset + size));
    offset += Math.ceil(size / 512) * 512;
  }
  return files;
}

/** Verify and unpack the Git LFS archive from the checkout. */
async function restorePreparedCache(directory, missing) {
  const pin = JSON.parse(await readFile(cacheLockFile, "utf8"));
  if (pin.assetsLockSha256 !== (await assetsLockDigest()))
    throw new Error(
      `The prepared renderer cache is missing ${missing.join(", ")}, and ${cacheLockFile} pins an archive for a different renderer lock. Rebuild the engine and packs, run "node tools/compiler-proof/multiscript/packs.mjs archive", and commit the archive and its lock.`,
    );

  const fetchLfs = `Run "git lfs pull" locally or enable Git LFS in the Vercel project's Git settings.`;
  let archive;
  try {
    archive = await readFile(cacheArchive);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    throw new Error(`Missing ${cacheArchive}. ${fetchLfs}`, { cause: error });
  }
  if (
    archive
      .subarray(0, 64)
      .toString("utf8")
      .startsWith("version https://git-lfs.github.com/spec/v1")
  )
    throw new Error(`${cacheArchive} contains a Git LFS pointer. ${fetchLfs}`);
  if (archive.length !== pin.bytes || sha256(archive) !== pin.sha256)
    throw new Error(
      `${cacheArchive} does not match ${cacheLockFile}. ${fetchLfs}`,
    );

  for (const [name, bytes] of readTar(archive)) {
    const file = `${directory}/${name}`;
    await mkdir(file.slice(0, file.lastIndexOf("/")), { recursive: true });
    await writeFile(file, bytes);
  }
  console.log(`Restored the prepared renderer cache from ${cacheArchive}`);
}

/** VERSO_PROOF_PYTHON, else the first of python3 and python on PATH. */
function defaultPython() {
  if (process.env.VERSO_PROOF_PYTHON) return process.env.VERSO_PROOF_PYTHON;
  return (
    ["python3", "python"].find(
      (command) =>
        spawnSync(command, ["-c", "import sys"], { stdio: "ignore" }).status ===
        0,
    ) ?? "python"
  );
}

if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  const directory = ".cache/compiler-proof/multiscript";
  const python = defaultPython();
  const part = process.argv[2] ?? "all";
  if (["all", "engine"].includes(part)) await buildEngine(directory, python);
  if (["all", "packs"].includes(part)) await buildPacks(directory, python);
  if (part === "arabic-2.012") {
    const build = `${directory}/arabic-2.012`;
    const fixtures = "tests/fixtures/renderer";
    await buildArabicPack(build, python, "2.012");
    await mkdir(fixtures, { recursive: true });
    await copyFile(
      `${build}/packs/arabic.font.br`,
      `${fixtures}/arabic-2.012.font.br`,
    );
    await copyFile(
      `${build}/packs/arabic.json`,
      `${fixtures}/arabic-2.012.json`,
    );
    console.log(`Wrote ${fixtures}/arabic-2.012.font.br and arabic-2.012.json`);
  }
  if (part === "lock") {
    await writeFile(
      lockFile,
      `${JSON.stringify(await rendererAssets(directory, new Map(), python, false), null, 2)}\n`,
    );
    console.log(
      `Rewrote ${lockFile}; run "node tools/compiler-proof/multiscript/packs.mjs archive" before deploying.`,
    );
  }
  if (part === "archive") {
    // Only a cache that matches the lock is archived.
    await rendererAssets(directory, new Map(), python, true);
    const archive = await writeTar(directory, preparedFiles(directory));
    const pin = {
      assetsLockSha256: await assetsLockDigest(),
      sha256: sha256(archive),
      bytes: archive.length,
    };
    await writeFile(cacheArchive, archive);
    await writeFile(cacheLockFile, `${JSON.stringify(pin, null, 2)}\n`);
    console.log(
      `Wrote ${cacheArchive} (${archive.length} bytes) and ${cacheLockFile}. Commit both files together.`,
    );
  }
  if (part === "publish") {
    // The application serves exactly the locked assets from /renderer/.
    const absent = () =>
      preparedFiles(directory).filter(
        (name) => !existsSync(`${directory}/${name}`),
      );
    const missing = absent();
    if (missing.length) await restorePreparedCache(directory, missing);
    if (absent().length)
      throw new Error(`${cacheArchive} did not contain ${absent().join(", ")}`);
    const assets = new Map();
    await rendererAssets(directory, assets, python, true);
    await rm("public/renderer", { recursive: true, force: true });
    for (const [path, bytes] of assets) {
      const file = `public${path}`;
      await mkdir(file.slice(0, file.lastIndexOf("/")), { recursive: true });
      await writeFile(file, bytes);
    }
    console.log(`Published ${assets.size} renderer assets to public/renderer`);
  }
}

/** Renderer build: the pinned pdfTeX layout engine, subset font packs, the
 * renderer asset lock, and the assets the application serves from /renderer/.
 *
 * Usage: node tools/compiler-proof/multiscript/packs.mjs [all|engine|packs|lock|publish]
 *        node tools/compiler-proof/multiscript/packs.mjs arabic-2.012 <output dir>
 *
 * "all" (default), "engine", and "packs" write .cache/compiler-proof/multiscript/
 * engine/ and packs/. They need prepared compiler assets (npm run compiler:prepare),
 * Playwright Chromium, and VERSO_PROOF_PYTHON with fontTools and Brotli. "lock"
 * rewrites tools/compiler-proof/renderer/assets.lock.json from that cache.
 * "publish" (npm run renderer:build) verifies the cache against the lock and
 * replaces public/renderer/. "arabic-2.012" builds the earlier Noto Sans Arabic
 * pack into the given directory for the alternate-renderer account test. */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import {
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
const families = ["Inter", "SourceSans3", "SourceSerif4"];
const keptFonts = new Set([
  ...families.flatMap((family) =>
    latinFonts.map((name) => name.replace("Inter", family)),
  ),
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
  const files = [
    ...(await coreFonts()).filter(
      ([name]) => supportFiles.has(name) || keptFonts.has(name),
    ),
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
  const result = { version: "verso-dvi-proof@1", core: described, packs };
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

if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  const directory = ".cache/compiler-proof/multiscript";
  const python = process.env.VERSO_PROOF_PYTHON ?? "python";
  const part = process.argv[2] ?? "all";
  if (["all", "engine"].includes(part)) await buildEngine(directory, python);
  if (["all", "packs"].includes(part)) await buildPacks(directory, python);
  if (part === "arabic-2.012") {
    const destination = process.argv[3];
    if (!destination)
      throw new Error("Provide an output directory for Noto Sans Arabic 2.012");
    await buildArabicPack(destination, python, "2.012");
  }
  if (part === "lock")
    await writeFile(
      lockFile,
      `${JSON.stringify(await rendererAssets(directory, new Map(), python, false), null, 2)}\n`,
    );
  if (part === "publish") {
    // The application serves exactly the locked assets from /renderer/.
    const missing = [
      `${directory}/engine/runtime`,
      `${directory}/engine/pdflatex.fmt`,
      ...["arabic", "sc", "tc", "jp", "kr"].map(
        (script) => `${directory}/packs/${script}.font.br`,
      ),
    ].filter((path) => !existsSync(path));
    if (missing.length)
      throw new Error(
        `The prepared renderer cache is missing ${missing.join(", ")}. Restore ${directory}/engine and ${directory}/packs from a prepared build, or produce them with "node tools/compiler-proof/multiscript/packs.mjs" (needs Playwright Chromium and VERSO_PROOF_PYTHON with fontTools and Brotli).`,
      );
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

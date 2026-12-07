/** Pinned proof inputs: SHA-256-verified downloads, archive extraction, and the
 * font, candidate, and reader asset maps that proof pages are served from. */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";

const arabicVersion = "NotoSansArabic-v2.013";
const cjkVersion = "523d033d6cb47f4a80c58a35753646f5c3608a78";
const cjkRoot = `https://raw.githubusercontent.com/notofonts/noto-cjk/${cjkVersion}/Sans/OTF`;

export const arabicFonts = [
  "NotoSansArabic-Regular.otf",
  "NotoSansArabic-Bold.otf",
  "NotoSansArabic-Black.otf",
];

export const latinFonts = [
  "Inter-Regular.otf",
  "Inter-Bold.otf",
  "Inter-Black.otf",
  "Inter-Italic.otf",
  "Inter-BoldItalic.otf",
  "Inter-BlackItalic.otf",
];

const cjkAssets = {
  sc: [
    "SimplifiedChinese",
    "2c76254f6fc379fddfce0a7e84fb5385bb135d3e399294f6eeb6680d0365b74b",
  ],
  tc: [
    "TraditionalChinese",
    "dce08bd4fd91aa8aa76ed8fea4b694c2dfb8550f67871e326843212ddbeb88b4",
  ],
  jp: [
    "Japanese",
    "68a3fc98800b2a27b371f2fb79991daf3633bd89309d4ffaa6946fd587f375b5",
  ],
  kr: [
    "Korean",
    "6bcb2a0703aa137e874fc2dffa85f6c21ba9a67fa329e81b8c801663af7e992a",
  ],
};

const typstArchives = {
  "typst-wasm-1.0.0.tgz": [
    "https://registry.npmjs.org/typst-wasm/-/typst-wasm-1.0.0.tgz",
    "e56879d24b8f897900276bdaec797411f0798490ae9c26524d2442832d901ef0",
  ],
  "nanotar-0.2.0.tgz": [
    "https://registry.npmjs.org/nanotar/-/nanotar-0.2.0.tgz",
    "e9324f8f966725c1ba36bafc6e008dbcbf077f53c923127b173594671576cb9d",
  ],
  "pdf-lib-1.17.1.tgz": [
    "https://registry.npmjs.org/pdf-lib/-/pdf-lib-1.17.1.tgz",
    "a7cc1eaf12e41e612a7be581162a63b18118aefc01e90f6a1f35347b1f324a1c",
  ],
};

export const typstFiles = [
  "index.js",
  "worker/browser.js",
  "worker/web-worker.js",
  "engine/engine.core.wasm",
  "engine/engine.core2.wasm",
  "engine/engine.core3.wasm",
];

/** Lowercase hexadecimal SHA-256 digest of the given bytes. */
export const sha256 = (bytes) =>
  createHash("sha256").update(bytes).digest("hex");

/** Read `directory/file`, downloading it from `url` when absent. A download is
 * stored only when it matches `expected`; a missing or mismatched file throws.
 * @returns {Promise<Buffer>} The verified bytes. */
export async function lockedDownload(directory, file, url, expected) {
  const path = `${directory}/${file}`;
  let bytes;
  try {
    bytes = await readFile(path);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    const response = await fetch(url);
    if (!response.ok)
      throw new Error(`Could not download ${file} (HTTP ${response.status})`);
    bytes = Buffer.from(await response.arrayBuffer());
    if (!expected || sha256(bytes) === expected) await writeFile(path, bytes);
  }
  if (expected && sha256(bytes) !== expected)
    throw new Error(`Invalid SHA-256 for ${file}`);
  return bytes;
}

/** Read one archive member through Python's zipfile or tarfile modules.
 * @param {"zip" | "tar"} format Archive type.
 * @returns {Buffer} The member's bytes; throws when Python fails. */
export function unpack(python, archive, member, format) {
  const script =
    format === "zip"
      ? "import sys, zipfile; print_bytes = sys.stdout.buffer.write; print_bytes(zipfile.ZipFile(sys.argv[1]).read(sys.argv[2]))"
      : "import sys, tarfile; print_bytes = sys.stdout.buffer.write; print_bytes(tarfile.open(sys.argv[1]).extractfile(sys.argv[2]).read())";
  const result = spawnSync(python, ["-c", script, archive, member], {
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr.toString());
  return result.stdout;
}

/** Collect the proof fonts plus the selected candidate's engine assets.
 * @returns {Promise<Map<string, Buffer>>} Served path to bytes. */
export async function proofAssets(directory, candidate, python) {
  const assets = new Map();
  const archive = `${directory}/${arabicVersion}.zip`;
  await lockedDownload(
    directory,
    `${arabicVersion}.zip`,
    `https://github.com/notofonts/arabic/releases/download/${arabicVersion}/${arabicVersion}.zip`,
    "1301aceaea84c501cf2e6dcfb3182e2328c8eae5725817fcb239672bda7154f1",
  );
  for (const file of arabicFonts) {
    assets.set(
      `/font/${file}`,
      unpack(python, archive, `NotoSansArabic/full/otf/${file}`, "zip"),
    );
  }
  await Promise.all(
    Object.entries(cjkAssets).map(async ([form, [region, hash]]) => {
      const file = `NotoSansCJK${form}-Regular.otf`;
      assets.set(
        `/font/${file}`,
        await lockedDownload(
          directory,
          file,
          `${cjkRoot}/${region}/${file}`,
          hash,
        ),
      );
    }),
  );

  const core = "public/compiler";
  const manifestBytes = await readFile(`${core}/manifest.json`);
  const manifest = JSON.parse(manifestBytes);
  const bundle = await readFile(`${core}/resources.bundle`);
  if (sha256(bundle) !== manifest.bundleSha256)
    throw new Error("Invalid compiler resource bundle");
  for (const [name, data] of JSON.parse(gunzipSync(bundle).toString())) {
    if (latinFonts.includes(name))
      assets.set(`/font/${name}`, Buffer.from(data, "base64"));
  }

  if (candidate === "xetex") {
    assets.set("/core/manifest.json", manifestBytes);
    assets.set("/core/resources.bundle", bundle);
    for (const engine of ["xetex", "dvipdfm"]) {
      for (const extension of ["js", "wasm"]) {
        const name = `swiftlatex${engine}.${extension}`;
        const data = await readFile(`${core}/${name}`);
        if (sha256(data) !== manifest.assets[name]?.sha256)
          throw new Error(`Invalid compiler asset ${name}`);
        assets.set(`/core/${name}`, data);
      }
    }
  } else if (candidate === "typst") {
    await Promise.all(
      Object.entries(typstArchives).map(([file, [url, hash]]) =>
        lockedDownload(directory, file, url, hash),
      ),
    );
    for (const file of typstFiles) {
      assets.set(
        `/typst/${file}`,
        unpack(
          python,
          `${directory}/typst-wasm-1.0.0.tgz`,
          `package/dist/${file}`,
          "tar",
        ),
      );
    }
    assets.set(
      "/nanotar.mjs",
      unpack(
        python,
        `${directory}/nanotar-0.2.0.tgz`,
        "package/dist/index.mjs",
        "tar",
      ),
    );
    assets.set(
      "/pdf-lib.mjs",
      unpack(
        python,
        `${directory}/pdf-lib-1.17.1.tgz`,
        "package/dist/pdf-lib.esm.min.js",
        "tar",
      ),
    );
  } else if (candidate === "verso") {
    const { rendererAssets } = await import("./packs.mjs");
    await rendererAssets(directory, assets, python);
  }
  return assets;
}

const fixedReader = {
  "pdf.mjs": "6b4a928b00c2f3d6ad9526243951d4a0d0c7cf0818300844f34818f739819fcf",
  "pdf.worker.mjs":
    "d04851107369a5dd6ddf64d298dc82aaf6390408544417114a94bf347d0e9cc1",
  "pdf_viewer.css":
    "8a9f3d8cffe9ae7d9418a518a29f72b30d9333d6dc61b5b060fe341723c55c36",
  "pdf_viewer.mjs":
    "f4a207c293bf4bca77a5f64e86e81984547287a8da2ada3ca68d3d6f401fa032",
};

/** Add the shipped PDF.js (5.5.207 with the patched worker), the stock 5.5.207
 * build it replaces, and the upstream 4dfe24f build the patch comes from. */
export async function readerAssets(directory, assets) {
  const fixed = process.env.VERSO_PROOF_PDFJS ?? `${directory}/pdfjs-4dfe24f`;
  for (const [file, hash] of Object.entries(fixedReader)) {
    const bytes = await readFile(`${fixed}/${file}`);
    if (sha256(bytes) !== hash) throw new Error(`Unexpected PDF.js ${file}`);
    assets.set(`/reader-fixed/${file}`, bytes);
  }
  const { patchedWorker } = await import("../pdfjs-worker.mjs");
  const patched = (await patchedWorker()).bytes;
  for (const [name, file] of Object.entries({
    "pdf.mjs": "build/pdf.mjs",
    "pdf.worker.mjs": "build/pdf.worker.mjs",
    "pdf_viewer.css": "web/pdf_viewer.css",
    "pdf_viewer.mjs": "web/pdf_viewer.mjs",
  })) {
    const bytes = await readFile(`node_modules/pdfjs-dist/${file}`);
    assets.set(`/reader-stock/${name}`, bytes);
    assets.set(
      `/reader-shipped/${name}`,
      name === "pdf.worker.mjs" ? patched : bytes,
    );
  }
}

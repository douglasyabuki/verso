/**
 * Build the shipped PDF.js worker: pdfjs-dist 5.5.207 with the text-content
 * changes described in `pdfjs-worker.patch.json`. The input and output are both
 * pinned by SHA-256, so the result is reproducible from the lockfile alone.
 * `prepare.py` applies the same patch file when it writes `public/compiler`.
 *
 * Usage: node tools/compiler-proof/pdfjs-worker.mjs [output file]
 * Prints the patched worker's SHA-256 and writes it when an output file is given.
 *
 * @example
 * node tools/compiler-proof/pdfjs-worker.mjs .cache/pdf.worker.mjs
 */
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** Apply the pinned patch; every replacement must match exactly once. */
export async function patchedWorker() {
  const patch = JSON.parse(
    await readFile(resolve(here, "pdfjs-worker.patch.json"), "utf8"),
  );
  const input = await readFile(
    resolve(root, "node_modules/pdfjs-dist", patch.file),
  );
  if (sha256(input) !== patch.inputSha256)
    throw new Error(
      `${patch.package} ${patch.file} differs from the pinned input`,
    );
  let text = input.toString("utf8");
  for (const { find, replace } of patch.replacements) {
    const at = text.indexOf(find);
    if (at < 0 || text.indexOf(find, at + 1) >= 0)
      throw new Error(`PDF.js patch does not match once: ${find.slice(0, 60)}`);
    text = text.slice(0, at) + replace + text.slice(at + find.length);
  }
  const output = Buffer.from(text, "utf8");
  if (patch.outputSha256 && sha256(output) !== patch.outputSha256)
    throw new Error("Patched PDF.js worker differs from the pinned output");
  return { bytes: output, sha256: sha256(output) };
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const { bytes, sha256: digest } = await patchedWorker();
  if (process.argv[2]) await writeFile(process.argv[2], bytes);
  console.log(digest);
}

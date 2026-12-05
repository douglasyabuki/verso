/** Build the pinned PDF.js commit that contains Mozilla's cluster bidi fix.
 *
 * Usage: node tools/compiler-proof/multiscript/readers.mjs
 *
 * Downloads the hash-pinned source archive, builds it with its own npm lockfile,
 * and writes the reader to .cache/compiler-proof/multiscript/pdfjs-4dfe24f/. */
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp } from "node:fs/promises";
import { resolve } from "node:path";

import { lockedDownload } from "./assets.mjs";

const commit = "4dfe24fc43232a9b808d301f60764688c5631eeb";
const directory = resolve(".cache/compiler-proof/multiscript");
await mkdir(directory, { recursive: true });
await lockedDownload(
  directory,
  `pdfjs-${commit}.tgz`,
  `https://codeload.github.com/mozilla/pdf.js/tar.gz/${commit}`,
  "299de43f14f68010f7a85573dd135f2175bdd9650c6dc344601a33a251c1f2f0",
);
const source = await mkdtemp(`${directory}/pdfjs-source-`);

function run(command, parameters) {
  const result = spawnSync(command, parameters, {
    cwd: source,
    stdio: "inherit",
    shell: process.platform === "win32",
    env: {
      ...process.env,
      // Keep the build label independent of an enclosing repository.
      GIT_CEILING_DIRECTORIES: directory,
      PUPPETEER_SKIP_DOWNLOAD: "1",
    },
  });
  if (result.status !== 0) throw new Error(`${command} failed`);
}

run("tar", ["xzf", `../pdfjs-${commit}.tgz`, "--strip-components=1"]);
run("npm", ["ci", "--ignore-scripts"]);
run("npx", ["--no-install", "gulp", "generic"]);
run("npx", ["--no-install", "gulp", "components"]);
const output = `${directory}/pdfjs-4dfe24f`;
await mkdir(output, { recursive: true });
for (const file of [
  "generic/build/pdf.mjs",
  "generic/build/pdf.worker.mjs",
  "components/pdf_viewer.mjs",
  "components/pdf_viewer.css",
])
  await cp(`${source}/build/${file}`, `${output}/${file.split("/").at(-1)}`);
console.log(output);

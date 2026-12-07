/** Manual proof on a physical Android phone in Chrome, with the shipped PDF.js.
 *
 * Usage: node tools/compiler-proof/multiscript/device.mjs <adjacency dir> <fixtures dir> <contract dir>
 *
 * The directories are outputs of adjacency.mjs, fixture-gate.mjs verso chromium,
 * and contract.mjs. The server binds loopback. With adb on
 * PATH and one authorized device, it runs `adb reverse` and records the device
 * model, Android release, and Chrome version. Otherwise it prints the manual steps.
 * Open the printed address in Chrome on the phone, follow each task, and paste
 * what Chrome copied. Results are written to
 * .cache/compiler-proof/multiscript/evidence/device/<time>.json. */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { basename } from "node:path";

import { readerAssets } from "./assets.mjs";
import { expectedText, fixtures } from "./fixtures.mjs";

const [adjacency, fixtureRun, contract] = process.argv.slice(2);
if (!adjacency || !fixtureRun || !contract)
  throw new Error(
    "Usage: node tools/compiler-proof/multiscript/device.mjs <adjacency dir> <fixtures dir> <contract dir>",
  );
const directory = ".cache/compiler-proof/multiscript";
const port = Number(process.env.VERSO_DEVICE_PORT ?? 3207);
const python =
  process.env.VERSO_PROOF_PYTHON ??
  (process.platform === "win32" ? "python" : "python3");
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** The documented specimens, with what each must copy. */
const specimens = [];
for (const id of [
  "ltr-before",
  "ltr-after",
  "ltr-sentence",
  "ltr-marks",
  "rtl-parentheses",
  "rtl-sentence",
  "rtl-marks",
]) {
  const record = JSON.parse(await readFile(`${adjacency}/${id}.json`, "utf8"));
  const bytes = await readFile(`${adjacency}/${id}.pdf`);
  if (sha256(bytes) !== record.sha256) throw new Error(`${id} changed`);
  specimens.push({
    id,
    bytes,
    expected: record.source.map(({ text }) => text).join("\n"),
    mixed: true,
  });
}
const wrap = fixtures.find(({ id }) => id === "ar-wrap");
specimens.push({
  id: "ar-wrap",
  bytes: await readFile(`${fixtureRun}/ar-wrap.pdf`),
  expected: expectedText(wrap),
  mixed: true,
});
// The contract already proved this PDF's extraction equals its source.
const mixed = `${contract}/broadest-mixed.pdf`;
const extraction = spawnSync(
  python,
  ["tools/compiler-proof/multiscript/extract.py", mixed],
  { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
);
if (extraction.status !== 0) throw new Error(extraction.stderr);
specimens.push({
  id: "broadest-mixed",
  bytes: await readFile(mixed),
  expected: JSON.parse(extraction.stdout).pages.join("\n"),
  mixed: true,
});

function adb(...parameters) {
  const result = spawnSync("adb", parameters, { encoding: "utf8" });
  return result.status === 0 ? result.stdout.trim() : undefined;
}
const devices = adb("devices")
  ?.split("\n")
  .slice(1)
  .filter((line) => /\tdevice$/.test(line));
let device;
if (devices?.length === 1) {
  adb("reverse", `tcp:${port}`, `tcp:${port}`);
  device = {
    model: adb("shell", "getprop", "ro.product.model"),
    android: adb("shell", "getprop", "ro.build.version.release"),
    chrome: adb("shell", "dumpsys", "package", "com.android.chrome")?.match(
      /versionName=(\S+)/,
    )?.[1],
  };
}

const assets = new Map();
await readerAssets(directory, assets);
const page = await readFile(new URL("./device.html", import.meta.url));
const results = [];
const evidence = `${directory}/evidence/device`;
await mkdir(evidence, { recursive: true });
const file = `${evidence}/${new Date().toISOString().replaceAll(":", "-")}.json`;

const types = {
  mjs: "text/javascript",
  css: "text/css",
  json: "application/json",
};
const server = createServer(async (request, response) => {
  const path = new URL(request.url, "http://localhost").pathname;
  response.setHeader("Cache-Control", "no-store");
  if (request.method === "POST" && path === "/result") {
    let body = "";
    for await (const chunk of request) body += chunk;
    results.push({ ...JSON.parse(body), received: new Date().toISOString() });
    await writeFile(
      file,
      `${JSON.stringify({ device, specimens: specimens.map(({ id, bytes }) => ({ id, sha256: sha256(bytes) })), results }, null, 2)}\n`,
    );
    return response.writeHead(204).end();
  }
  if (path === "/")
    return response.writeHead(200, { "Content-Type": "text/html" }).end(page);
  if (path === "/specimens.json")
    return response.writeHead(200, { "Content-Type": types.json }).end(
      JSON.stringify(
        specimens.map(({ id, expected, mixed: both }) => ({
          id,
          expected,
          mixed: both,
        })),
      ),
    );
  const pdf = /^\/pdf\/([a-z-]+)\.pdf$/.exec(path);
  const specimen = pdf && specimens.find(({ id }) => id === pdf[1]);
  if (specimen)
    return response
      .writeHead(200, { "Content-Type": "application/pdf" })
      .end(specimen.bytes);
  const bytes = assets.get(path.replace(/^\/reader\//, "/reader-shipped/"));
  if (!bytes || !path.startsWith("/reader/"))
    return response.writeHead(404).end();
  response
    .writeHead(200, {
      "Content-Type": types[basename(path).split(".").at(-1)] ?? "text/plain",
    })
    .end(bytes);
});
server.listen(port, "127.0.0.1", () => {
  console.log(`Specimens: ${specimens.map(({ id }) => id).join(", ")}`);
  if (device)
    console.log(
      `Device: ${device.model}, Android ${device.android}, Chrome ${device.chrome}. adb reverse is set.`,
    );
  else
    console.log(
      `No single authorized adb device was found. Connect the phone with USB debugging, run\n  adb reverse tcp:${port} tcp:${port}\nand restart this command, or open the page another way that keeps it on loopback.`,
    );
  console.log(`Open http://127.0.0.1:${port}/ in Chrome on the phone.`);
  console.log(`Results: ${file}`);
});

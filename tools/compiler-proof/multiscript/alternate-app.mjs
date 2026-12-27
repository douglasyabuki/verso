/** Second production server for the version-capture renderer gate. Copies the
 * application into a fixed temporary folder, swaps in the committed Noto Sans
 * Arabic 2.012 pack so the renderer lock differs only in that pack, builds it,
 * and serves it on 127.0.0.1:3102. The copy lives outside the repository so
 * Next.js treats it as its own workspace root; each run replaces it.
 *
 * Usage: node tools/compiler-proof/multiscript/alternate-app.mjs (started by playwright.renderer.config.ts)
 * Prerequisites: a completed `npm run build` in the repository (the copy reuses
 * its prepared `public/` assets), DATABASE_URL and the account test variables in
 * the environment, and `tests/fixtures/renderer/arabic-2.012.*` matching the
 * hashes in docs/reference/compilation-proof.md.
 * Writes: `<os tmpdir>/verso-alternate-renderer/`.
 */
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { cp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { brotliDecompressSync } from "node:zlib";

const run = promisify(execFile);
const port = 3102;
const fixtures = "tests/fixtures/renderer";
const project = path.join(tmpdir(), "verso-alternate-renderer");
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const projectInputs = [
  ".gitignore",
  "app",
  "components",
  "contexts",
  "hooks",
  "lib",
  "next.config.ts",
  "package-lock.json",
  "package.json",
  "proxy.ts",
  "public",
  "stores",
  "tools/compiler-proof",
  "tsconfig.json",
  "types",
  "types-and-constants",
];

/** The 2.012 pack hashes recorded in docs/reference/compilation-proof.md. */
const arabic2012 = {
  sha256: "e545f61864279948db223ba111b5de4dd517ed10c2529f1c9aa616c233e03c6c",
  fontSha256:
    "dee8c6ec78654cd05ca29486e34bb4c7631e9cc7b0b40d8ad3f0adf8ac0ccd31",
};

/** Read the committed 2.012 pack and check it against its recorded hashes. */
async function arabicFixture() {
  const entry = JSON.parse(
    await readFile(path.join(fixtures, "arabic-2.012.json"), "utf8"),
  );
  const pack = await readFile(path.join(fixtures, "arabic-2.012.font.br"));
  const font = brotliDecompressSync(pack);
  if (
    entry.sha256 !== arabic2012.sha256 ||
    entry.fontSha256 !== arabic2012.fontSha256 ||
    pack.length !== entry.bytes ||
    digest(pack) !== entry.sha256 ||
    font.length !== entry.fontBytes ||
    digest(font) !== entry.fontSha256
  )
    throw new Error(
      `${fixtures}/arabic-2.012.font.br does not match the 2.012 hashes in docs/reference/compilation-proof.md; regenerate it with "node tools/compiler-proof/multiscript/packs.mjs arabic-2.012"`,
    );
  const { path: packPath, sha256, bytes, fontBytes, fontSha256 } = entry;
  return {
    entry: { path: packPath, sha256, bytes, fontBytes, fontSha256 },
    bytes: pack,
  };
}

if (!process.env.DATABASE_URL)
  throw new Error("DATABASE_URL must name the account test database.");
// Verify the fixture before the slow copy and build.
const pack = await arabicFixture();
const root = process.cwd();
await rm(project, { recursive: true, force: true, maxRetries: 3 });
await Promise.all(
  projectInputs.map((input) =>
    cp(path.join(root, input), path.join(project, input), { recursive: true }),
  ),
);
// A junction would cross the copy's compiler root and can make Turbopack
// traverse the original workspace while resolving dependencies.
await cp(path.join(root, "node_modules"), path.join(project, "node_modules"), {
  recursive: true,
  mode: constants.COPYFILE_FICLONE,
});

const manifestPath = path.join(project, "public/renderer/manifest.json");
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
manifest.packs.arabic = pack.entry;
await writeFile(
  path.join(project, "public/renderer", pack.entry.path),
  pack.bytes,
);
await writeFile(manifestPath, JSON.stringify(manifest));
await writeFile(
  path.join(project, "tools/compiler-proof/renderer/assets.lock.json"),
  JSON.stringify(manifest),
);

const next = path.join(project, "node_modules/next/dist/bin/next");
await run(process.execPath, [next, "build"], {
  cwd: project,
  env: process.env,
  maxBuffer: 64 * 1024 * 1024,
}).catch((error) => {
  throw new Error(
    `Alternate production build failed\n${error.stdout ?? ""}\n${error.stderr ?? error.message}`,
  );
});

const server = spawn(
  process.execPath,
  [next, "start", "--hostname", "127.0.0.1", "--port", String(port)],
  { cwd: project, env: process.env, stdio: "inherit" },
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => server.kill(signal));
server.on("exit", (code) => process.exit(code ?? 0));

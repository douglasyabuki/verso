import { execFile, spawn } from "node:child_process";
import { constants } from "node:fs";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { accountsTestEnv } from "@/playwright.accounts.config";
import type rendererLock from "@/tools/compiler-proof/renderer/assets.lock.json";

type RendererManifest = typeof rendererLock;

const run = promisify(execFile);
const port = 3102;
const origin = `http://127.0.0.1:${port}`;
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

/** Start a second production build from the same sources with its own assets and lock. */
export async function alternateRenderer() {
  const connectionString = process.env.ACCOUNTS_E2E_DATABASE_URL;
  if (!connectionString) throw new Error("Account test database did not start");
  const root = process.cwd();
  const project = await mkdtemp(path.join(tmpdir(), "verso-account-renderer-"));
  const env = {
    ...process.env,
    ...accountsTestEnv,
    BETTER_AUTH_URL: origin,
    DATABASE_URL: connectionString,
  };
  const next = path.join(project, "node_modules/next/dist/bin/next");
  let server: ReturnType<typeof spawn> | undefined;
  let serverClosed: Promise<unknown> | undefined;
  const close = async () => {
    server?.kill();
    await serverClosed;
    await rm(project, { recursive: true, force: true, maxRetries: 3 });
  };
  try {
    const packBuild = path.join(project, ".cache", "pack-build");
    await run(process.execPath, [
      "tools/compiler-proof/multiscript/packs.mjs",
      "arabic-2.012",
      packBuild,
    ]);
    await Promise.all(
      projectInputs.map((input) =>
        cp(path.join(root, input), path.join(project, input), {
          recursive: true,
        }),
      ),
    );
    // A junction crosses the temporary project's compiler root and can make
    // Turbopack traverse the original workspace while resolving dependencies.
    await cp(
      path.join(root, "node_modules"),
      path.join(project, "node_modules"),
      {
        recursive: true,
        mode: constants.COPYFILE_FICLONE,
      },
    );

    const manifestPath = path.join(project, "public/renderer/manifest.json");
    const lockPath = path.join(
      project,
      "tools/compiler-proof/renderer/assets.lock.json",
    );
    const manifest = JSON.parse(
      await readFile(manifestPath, "utf8"),
    ) as RendererManifest;
    const {
      path: packPath,
      sha256,
      bytes,
      fontBytes,
      fontSha256,
    } = JSON.parse(
      await readFile(path.join(packBuild, "packs/arabic.json"), "utf8"),
    ) as RendererManifest["packs"]["arabic"];
    manifest.packs.arabic = {
      path: packPath,
      sha256,
      bytes,
      fontBytes,
      fontSha256,
    };
    await cp(
      path.join(packBuild, packPath),
      path.join(project, "public/renderer", packPath),
    );
    await writeFile(manifestPath, JSON.stringify(manifest));
    await writeFile(lockPath, JSON.stringify(manifest));
    await run(process.execPath, [next, "build"], {
      cwd: project,
      env,
      timeout: 180_000,
    }).catch((error: Error & { stdout?: string; stderr?: string }) => {
      throw new Error(
        `Alternate production build failed\n${error.stdout ?? ""}\n${error.stderr ?? error.message}`,
      );
    });

    const child = spawn(
      process.execPath,
      [next, "start", "--hostname", "127.0.0.1", "--port", String(port)],
      {
        cwd: project,
        env,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    server = child;
    serverClosed = new Promise((resolve) => child.once("close", resolve));
    await new Promise<void>((resolve, reject) => {
      let logs = "";
      const timeout = setTimeout(
        () => reject(new Error(`Alternate app did not start\n${logs}`)),
        30_000,
      );
      const fail = (error: Error) => {
        clearTimeout(timeout);
        reject(error);
      };
      child.stderr.on("data", (chunk) => {
        logs += chunk;
      });
      child.stdout.on("data", (chunk) => {
        logs += chunk;
        if (logs.includes("Ready in")) {
          clearTimeout(timeout);
          resolve();
        }
      });
      child.once("exit", () =>
        fail(new Error(`Alternate app exited\n${logs}`)),
      );
      child.once("error", fail);
    });
    return { origin, manifest, close };
  } catch (error) {
    await close();
    throw error;
  }
}

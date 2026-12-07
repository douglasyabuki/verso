/** Native TeX Live compilation for the xelatex and lualatex candidates. */
import { spawnSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const executable = process.platform === "win32" ? ".exe" : "";

/** Compile with the pinned native TeX Live tree using only the proof fonts. */
export async function nativeCompiler(engine, directory, output, assets) {
  const bin =
    process.env.VERSO_PROOF_TEXLIVE ??
    resolve(`${directory}/texlive/bin/windows`);
  const version = spawnSync(`${bin}/${engine}${executable}`, ["--version"], {
    encoding: "utf8",
  });
  if (version.status !== 0)
    throw new Error(
      "Install the pinned TeX Live tree or set VERSO_PROOF_TEXLIVE",
    );
  const fonts = resolve(`${output}/fonts`);
  await mkdir(fonts);
  for (const [path, bytes] of assets)
    if (path.startsWith("/font/"))
      await writeFile(`${fonts}/${path.slice("/font/".length)}`, bytes);
  return async (fixture, request, marked) => {
    const name = `${fixture.id}${marked ? ".targets" : ""}`;
    const build = resolve(`${output}/build`);
    await mkdir(build, { recursive: true });
    await writeFile(`${build}/${name}.tex`, request.source);
    const result = spawnSync(
      `${bin}/${engine}${executable}`,
      ["-interaction=nonstopmode", "-halt-on-error", `${name}.tex`],
      {
        cwd: build,
        encoding: "utf8",
        timeout: 300_000,
        env: {
          ...process.env,
          OPENTYPEFONTS: `${fonts};`,
          TTFONTS: `${fonts};`,
        },
      },
    );
    const writer = version.stdout.split("\n")[0].trim();
    if (result.status !== 0)
      return {
        writer,
        error: "Compilation failed",
        diagnostics: result.stdout,
      };
    return { writer, bytes: await readFile(`${build}/${name}.pdf`) };
  };
}

/** Transfer, timing, memory, teardown, caching, and offline measurements.
 *
 * Usage: node tools/compiler-proof/multiscript/measure.mjs [--han-only] [--production-url <origin>]
 *
 * Run with nothing else active. Needs the renderer cache and Playwright Chromium;
 * --production-url also reads .next/BUILD_ID from a production build served there.
 * Writes measurements.json to .cache/compiler-proof/multiscript/measure-<random>/. */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";

import { chromium } from "playwright";

import { proofAssets } from "./assets.mjs";
import { transferBytes } from "./packs.mjs";
import { broadestResume, resume } from "./resumes.mjs";
import { startProofServer } from "./server.mjs";

const directory = ".cache/compiler-proof/multiscript";
const python = process.env.VERSO_PROOF_PYTHON ?? "python";
const assets = await proofAssets(directory, "verso", python);
const output = await mkdtemp(`${directory}/measure-`);
const MiB = 1024 * 1024;
const failures = [];
const record = {
  machine: {
    cpu: os.cpus()[0].model,
    logicalProcessors: os.cpus().length,
    memoryGiB: +(os.totalmem() / 1024 ** 3).toFixed(1),
    system: `${os.type()} ${os.release()}`,
    node: process.version,
  },
  percentile: "nearest rank: sorted[ceil(0.95 × n) − 1]",
};
const check = (name, passed, detail = "") => {
  if (!passed) failures.push(`${name} ${detail}`);
  console.log(`${passed ? "pass" : "FAIL"} · ${name} ${detail}`);
};
const hanOnly = process.argv.includes("--han-only");
const productionFlag = process.argv.indexOf("--production-url");
const production =
  productionFlag < 0 ? null : new URL(process.argv[productionFlag + 1]);
if (production && (!hanOnly || production.hostname !== "127.0.0.1"))
  throw new Error("Use --han-only with the loopback production server.");
if (production) {
  record.production = {
    buildId: (await readFile(".next/BUILD_ID", "utf8")).trim(),
  };
  const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
  for (const [path, locked] of assets) {
    if (!path.startsWith("/renderer/")) continue;
    const response = await fetch(new URL(path, production));
    const bytes = Buffer.from(await response.arrayBuffer());
    check(`production ${path}`, response.ok && hash(bytes) === hash(locked));
  }
  const readerPatch = JSON.parse(
    await readFile("tools/compiler-proof/pdfjs-worker.patch.json", "utf8"),
  );
  const readerWorker = await fetch(
    new URL("/compiler/pdf.worker.mjs", production),
  );
  check(
    "production pinned PDF.js worker",
    readerWorker.ok &&
      hash(Buffer.from(await readerWorker.arrayBuffer())) ===
        readerPatch.outputSha256,
  );
  if (failures.length)
    throw new Error("Production renderer assets differ from the lock");
}
const p95 = (values) =>
  values.toSorted((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1];

const manifest = JSON.parse(assets.get("/renderer/manifest.json"));
const core = Object.fromEntries(
  Object.keys(manifest.core).map((name) => [
    name,
    transferBytes(assets.get(`/renderer/${name}`)),
  ]),
);
const coreTotal = Object.values(core).reduce((sum, value) => sum + value, 0);
const packs = Object.fromEntries(
  Object.entries(manifest.packs).map(([name, { bytes }]) => [name, bytes]),
);
record.transfer = { core, coreTotal, packs };
check(
  "core transfer ≤ 24 MiB",
  coreTotal <= 24 * MiB,
  `${(coreTotal / MiB).toFixed(2)} MiB`,
);
check(
  "Arabic transfer ≤ 1.5 MiB",
  packs.arabic <= 1.5 * MiB,
  `${(packs.arabic / MiB).toFixed(3)} MiB`,
);
for (const form of ["sc", "tc", "jp", "kr"])
  check(
    `${form} transfer ≤ 12 MiB`,
    packs[form] <= 12 * MiB,
    `${(packs[form] / MiB).toFixed(2)} MiB`,
  );
const broadest = packs.arabic + packs.jp + packs.kr;
record.transfer.broadestFonts = broadest;
record.transfer.fourPackFonts = {
  traditional: broadest + packs.tc,
  simplified: broadest + packs.sc,
};
check(
  "broadest mixed fonts ≤ 36 MiB",
  broadest <= 36 * MiB,
  `${(broadest / MiB).toFixed(2)} MiB`,
);

let disabled = new Set();
let corrupted = new Set();
const served = new Map(assets);
const server = await startProofServer(served, {
  onRequest: (path) => (disabled.has(path) ? 503 : 0),
});
const browser = await chromium.launch();
record.browser = `Chromium ${browser.version()}`;
const context = await browser.newContext();

const fixtures = {
  "latin-2-pages": resume("en-US", { entries: 6 }),
  "cyrillic-2-pages": resume("ru-RU", { entries: 6 }),
  "arabic-3-pages": resume("ar-SA", { entries: 13 }),
  "zh-Hans-2-pages": resume("zh-Hans-CN", { entries: 6 }),
  "zh-Hant-2-pages": resume("zh-Hant-TW", { entries: 6 }),
  "japanese-3-pages": resume("ja-JP", { entries: 13 }),
  "korean-3-pages": resume("ko-KR", { entries: 13 }),
  "broadest-mixed": broadestResume(),
};

async function openPage() {
  const page = await context.newPage();
  await page.goto(server.origin);
  return page;
}

/** Render in a page-scoped renderer. `cold` measures from construction. */
async function run(page, value, { keep = true } = {}) {
  return page.evaluate(
    async ([request, reuse]) => {
      const { Renderer, requiredPacks } = await import("/renderer/client.mjs");
      const started = performance.now();
      const existing = globalThis.proofRenderer;
      const renderer = existing ?? new Renderer();
      try {
        if (!existing) await renderer.initialize();
        const initialized = performance.now();
        const { bytes, pageCount, timings } = await renderer.render(
          { resume: request, passes: 2 },
          { packs: requiredPacks(request) },
        );
        globalThis.proofRenderer = renderer;
        const finished = performance.now();
        if (!reuse) {
          renderer.close();
          globalThis.proofRenderer = undefined;
        }
        return {
          total: finished - started,
          initialize: initialized - started,
          timings,
          bytes: bytes.length,
          pageCount,
          packs: [...renderer.packs],
        };
      } catch (error) {
        globalThis.proofRenderer = renderer.closed ? undefined : renderer;
        return { error: error.message, code: error.code };
      }
    },
    [value, keep],
  );
}

const requested = async (value) => {
  // A fresh context has neither Cache Storage nor HTTP cache entries.
  const fresh = await browser.newContext();
  const page = await fresh.newPage();
  await page.goto(server.origin);
  server.requests.length = 0;
  const result = await run(page, value, { keep: false });
  await fresh.close();
  if (result.error) throw new Error(result.error);
  return new Set(
    server.requests
      .map(({ path }) => path)
      .filter((path) => path.includes("/packs/"))
      .map((path) => path.split("/").at(-1).split(".")[0]),
  );
};
if (!hanOnly)
  for (const [name, wanted] of [
    ["latin-2-pages", []],
    ["cyrillic-2-pages", []],
    ["arabic-3-pages", ["arabic"]],
    ["zh-Hans-2-pages", ["sc"]],
    ["zh-Hant-2-pages", ["tc"]],
    ["japanese-3-pages", ["jp"]],
    ["korean-3-pages", ["kr"]],
    ["broadest-mixed", ["arabic", "jp", "kr"]],
  ]) {
    const found = [...(await requested(fixtures[name]))].sort();
    check(
      `${name} requests only [${wanted}]`,
      String(found) === String(wanted),
      `requested [${found}]`,
    );
  }

record.timings = {};
if (!hanOnly) {
  const page = await openPage();
  for (const value of Object.values(fixtures)) await run(page, value);
  for (const [name, value] of Object.entries(fixtures)) {
    const warm = [];
    let last;
    for (let index = 0; index < 11; index++) {
      last = await run(page, value);
      if (last.error) throw new Error(`${name}: ${last.error}`);
      if (index) warm.push(last.total);
    }
    record.timings[name] = {
      pages: last.pageCount,
      bytes: last.bytes,
      warm,
      warmP95: p95(warm),
    };
    check(
      `${name} warm p95 ≤ 5 s`,
      p95(warm) <= 5000,
      `${p95(warm).toFixed(0)} ms, ${last.pageCount} pages, ${last.bytes} bytes`,
    );
    check(`${name} ≤ 4 MiB`, last.bytes <= 4 * MiB);
  }
  await page.evaluate(() => globalThis.proofRenderer.close());
  await page.close();
}
if (!hanOnly)
  for (const [name, value] of Object.entries(fixtures)) {
    const cold = [];
    for (let index = 0; index < 6; index++) {
      const page = await openPage();
      const result = await run(page, value, { keep: false });
      if (result.error) throw new Error(`${name}: ${result.error}`);
      cold.push(result.total);
      await page.close();
    }
    record.timings[name].cold = cold;
    record.timings[name].coldP95 = p95(cold);
    check(
      `${name} cached-cold p95 ≤ 20 s`,
      p95(cold) <= 20_000,
      `${p95(cold).toFixed(0)} ms`,
    );
  }

/** Sum private bytes of every renderer process while `work` runs. */
async function memoryOf(page, isolated, work) {
  const session = await isolated.newBrowserCDPSession();
  const { processInfo } = await session.send("SystemInfo.getProcessInfo");
  const ids = processInfo
    .filter(({ type }) => type === "renderer")
    .map(({ id }) => id);
  const samples = [];
  const sampler =
    process.platform === "win32"
      ? spawn("powershell", [
          "-NoProfile",
          "-Command",
          `while($true){ $s=0; foreach($p in (Get-Process -Id ${ids.join(",")} -ErrorAction SilentlyContinue)){ $s+=$p.PrivateMemorySize64 }; Write-Output $s; Start-Sleep -Milliseconds 20 }`,
        ])
      : spawn("sh", [
          "-c",
          `while true; do awk '/Private_(Clean|Dirty)/ {s+=$2} END {print s*1024}' ${ids.map((id) => `/proc/${id}/smaps_rollup`).join(" ")}; sleep 0.02; done`,
        ]);
  sampler.stdout.on("data", (chunk) =>
    samples.push(
      ...String(chunk).trim().split(/\s+/).map(Number).filter(Boolean),
    ),
  );
  const wait = (milliseconds) =>
    new Promise((resolve) => setTimeout(resolve, milliseconds));
  await wait(2500);
  const idle = samples.at(-1);
  const from = samples.length;
  const between = [];
  const result = await work(async () => {
    await wait(250);
    between.push(samples.at(-1) - idle);
  });
  const peak = Math.max(...samples.slice(from));
  const heaps = {};
  for (const worker of page.workers()) {
    const measured = await worker.evaluate(() =>
      globalThis.versoHarfBuzz
        ? { name: "text", bytes: globalThis.versoHarfBuzz.HEAPU8.length }
        : { name: "layout", bytes: globalThis.HEAPU8?.length ?? 0 },
    );
    heaps[measured.name] = measured.bytes;
  }
  const workersBefore = page.workers().length;
  await page.evaluate(() => {
    globalThis.proofRenderer?.close();
    globalThis.proofRenderer = undefined;
  });
  for (let turn = 0; turn < 20 && page.workers().length; turn++)
    await wait(250);
  const workersAfter = page.workers().length;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("HeapProfiler.collectGarbage");
  await wait(6000);
  await cdp.send("HeapProfiler.collectGarbage");
  await wait(1500);
  const after = samples.at(-1);
  sampler.kill();
  return {
    idle,
    peak,
    above: peak - idle,
    after,
    retained: after - idle,
    heaps,
    workersBefore,
    workersAfter,
    samples: samples.length,
    result,
    between,
  };
}
record.memory = {};
const fourPack = (form) => {
  const value = broadestResume();
  value.form = form;
  value.sections[0].entries[0].achievements.push("漢字履歷：資料管理");
  return value;
};
for (const [name, forms] of [
  ["four-pack", ["tc", "tc", "tc", "tc"]],
  ["alternating-four-packs", ["tc", "sc", "tc", "sc", "tc", "sc"]],
]) {
  const isolated = await chromium.launch();
  try {
    const page = await (await isolated.newContext()).newPage();
    await page.goto(production?.origin ?? server.origin);
    const measured = await memoryOf(page, isolated, async (sample) => {
      const jobs = [];
      for (const form of forms) {
        const result = await run(page, fourPack(form));
        if (result.error) throw new Error(result.error);
        jobs.push({ form, packs: result.packs });
        await sample();
      }
      return jobs;
    });
    record.memory[name] = measured;
    const wanted = (form) => ["arabic", "jp", "kr", form].sort().join(",");
    check(
      `${name} loaded the expected packs`,
      measured.result.every(
        ({ form, packs }) => packs.toSorted().join(",") === wanted(form),
      ),
    );
    check(
      `${name} peak above idle ≤ 384 MiB`,
      measured.above <= 384 * MiB,
      `${(measured.above / MiB).toFixed(0)} MiB; between jobs ${measured.between.map((value) => Math.round(value / MiB)).join(", ")} MiB; ${JSON.stringify(measured.result)}`,
    );
    check(
      `${name} teardown`,
      measured.workersBefore === 2 && measured.workersAfter === 0,
      `${measured.workersBefore}→${measured.workersAfter} workers; ${(measured.retained / MiB).toFixed(0)} MiB above idle after close`,
    );
  } finally {
    await isolated.close();
  }
}
if (hanOnly) {
  if (production) {
    const offlineContext = await browser.newContext();
    try {
      const page = await offlineContext.newPage();
      await page.goto(production.origin);
      const initial = await run(page, fixtures["arabic-3-pages"], {
        keep: false,
      });
      await offlineContext.setOffline(true);
      const cached = await run(page, fixtures["arabic-3-pages"], {
        keep: false,
      });
      const uncached = await run(page, fixtures["korean-3-pages"]);
      await offlineContext.setOffline(false);
      const retry = await run(page, fixtures["korean-3-pages"], {
        keep: false,
      });
      record.production.offline = { initial, cached, uncached, retry };
      check(
        "production verified pack reused offline",
        !initial.error &&
          !cached.error &&
          cached.pageCount === initial.pageCount,
      );
      check(
        "production uncached pack reports offline and allows retry",
        uncached.code === "offline" && !retry.error,
      );
    } finally {
      await offlineContext.close();
    }
  }
  await writeFile(
    `${output}/measure.json`,
    JSON.stringify({ ...record, failures }, null, 2),
  );
  console.log(output);
  await browser.close();
  await server.close();
  process.exit(failures.length ? 1 : 0);
}
for (const name of [
  "latin-2-pages",
  "arabic-3-pages",
  "japanese-3-pages",
  "korean-3-pages",
  "broadest-mixed",
]) {
  const isolated = await chromium.launch();
  const page = await (await isolated.newContext()).newPage();
  await page.goto(server.origin);
  const measured = await memoryOf(page, isolated, async () => {
    const first = await run(page, fixtures[name]);
    if (first.error) throw new Error(first.error);
    for (let index = 0; index < 4; index++) await run(page, fixtures[name]);
    return first;
  });
  record.memory[name] = measured;
  check(
    `${name} peak above idle ≤ 384 MiB`,
    measured.above <= 384 * MiB,
    `${(measured.above / MiB).toFixed(0)} MiB (${measured.samples} samples), WASM ${JSON.stringify(Object.fromEntries(Object.entries(measured.heaps).map(([key, value]) => [key, `${(value / MiB).toFixed(1)} MiB`])))}`,
  );
  check(
    `${name} teardown`,
    measured.workersBefore === 2 && measured.workersAfter === 0,
    `${measured.workersBefore}→${measured.workersAfter} workers, ${(measured.retained / MiB).toFixed(0)} MiB above idle after close`,
  );
  await isolated.close();
}

{
  const isolated = await chromium.launch();
  const page = await (await isolated.newContext()).newPage();
  await page.goto(server.origin);
  const retained = [];
  for (let cycle = 0; cycle < 6; cycle++) {
    const { after, workersAfter } = await memoryOf(page, isolated, () =>
      run(page, fixtures["korean-3-pages"]),
    );
    retained.push(after);
    if (workersAfter) throw new Error("Workers survived close");
  }
  record.memory.repeatedTeardown = retained;
  const growth = retained.at(-1) - retained[0];
  check(
    "six open and close cycles do not accumulate",
    growth < 48 * MiB,
    `${(growth / MiB).toFixed(0)} MiB growth after the first cycle`,
  );
  await isolated.close();
}

{
  const offline = await browser.newContext();
  const page = await offline.newPage();
  await page.goto(server.origin);
  const first = await run(page, fixtures["arabic-3-pages"], { keep: false });
  check("online render fills the cache", !first.error, first.error ?? "");
  await offline.setOffline(true);
  const cached = await run(page, fixtures["arabic-3-pages"], { keep: false });
  check("cached offline reuse", !cached.error, cached.error ?? "");
  const missing = await run(page, fixtures["korean-3-pages"]);
  check(
    "uncached offline request is reported",
    missing.code === "offline",
    `${missing.code}: ${missing.error}`,
  );
  const stillWorks = await run(page, fixtures["arabic-3-pages"]);
  check(
    "renderer survives the offline failure",
    !stillWorks.error,
    stillWorks.error ?? "",
  );
  await offline.setOffline(false);
  const retried = await run(page, fixtures["korean-3-pages"], { keep: false });
  check("retry after reconnecting", !retried.error, retried.error ?? "");
  await offline.close();
}
{
  const context2 = await browser.newContext();
  const page = await context2.newPage();
  await page.goto(server.origin);
  const path = "/renderer/packs/arabic.font.br";
  const original = served.get(path);
  const damaged = Buffer.from(original);
  damaged[1000] ^= 1;
  served.set(path, damaged);
  corrupted.add(path);
  const rejected = await run(page, fixtures["arabic-3-pages"]);
  check(
    "modified pack is rejected",
    rejected.code === "integrity",
    `${rejected.code}`,
  );
  served.set(path, original);
  const recovered = await run(page, fixtures["arabic-3-pages"], {
    keep: false,
  });
  check(
    "integrity failure is not cached",
    !recovered.error,
    recovered.error ?? "",
  );
  disabled = new Set(["/renderer/packs/sc.font.br"]);
  const unavailable = await run(page, fixtures["zh-Hans-2-pages"]);
  check(
    "server failure is reported",
    unavailable.code === "offline",
    `${unavailable.code}`,
  );
  disabled = new Set();
  const again = await run(page, fixtures["zh-Hans-2-pages"], { keep: false });
  check("retry after a server failure", !again.error, again.error ?? "");
  const timedOut = await page.evaluate(async (request) => {
    const { Renderer } = await import("/renderer/client.mjs");
    const renderer = new Renderer();
    await renderer.initialize();
    try {
      await renderer.render({ resume: request, passes: 2 }, { timeoutMs: 5 });
      return "completed";
    } catch (error) {
      return error.code;
    }
  }, fixtures["latin-2-pages"]);
  for (let wait = 0; wait < 20 && page.workers().length; wait++)
    await new Promise((resolve) => setTimeout(resolve, 250));
  check(
    "timeout terminates both workers",
    timedOut === "timeout" && page.workers().length === 0,
    `${timedOut}, ${page.workers().length} workers`,
  );
  await context2.close();
}
record.failures = failures;
await writeFile(
  `${output}/measurements.json`,
  JSON.stringify(record, null, 2) + "\n",
);
await browser.close();
server.close();
console.log(
  `${failures.length} failures. Measurements: ${output}/measurements.json`,
);
if (failures.length) process.exitCode = 1;

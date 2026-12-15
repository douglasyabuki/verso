import { packsFor } from "./repertoire.mjs";

/** Browser client: cached same-origin assets, two terminable workers, one job. */
const cacheName = "verso-multiscript-proof-1";

async function sha256(bytes) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
  )
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export class RendererError extends Error {
  constructor(message, log = "", code = "failed") {
    super(message);
    this.name = "RendererError";
    this.log = log;
    this.code = code;
  }
}

/** Fetch one pinned asset. Cached bytes are verified on every read. */
async function loadAsset(base, name, entry) {
  const url = new URL(entry.path ?? name, base);
  if (url.origin !== location.origin)
    throw new RendererError("Renderer assets must be hosted on this origin");
  const key = `${url.href}?sha256=${entry.sha256}`;
  const cache = await caches.open(cacheName);
  const cached = await cache.match(key);
  if (cached) {
    const bytes = await cached.arrayBuffer();
    if ((await sha256(bytes)) === entry.sha256) return bytes;
    await cache.delete(key);
  }
  const download = async (mode) => {
    let response;
    try {
      response = await fetch(url, { cache: mode });
    } catch {
      throw new RendererError(`${name} is unavailable offline`, "", "offline");
    }
    if (!response.ok)
      throw new RendererError(`${name} is unavailable`, "", "offline");
    return response.arrayBuffer();
  };
  let bytes = await download("default");
  // A damaged response may sit in the HTTP cache; ask the server once more.
  if ((await sha256(bytes)) !== entry.sha256) bytes = await download("reload");
  if ((await sha256(bytes)) !== entry.sha256)
    throw new RendererError(
      `${name} failed its integrity check`,
      "",
      "integrity",
    );
  await cache.put(
    key,
    new Response(bytes, {
      headers: { "Content-Type": "application/octet-stream" },
    }),
  );
  return bytes;
}

/** Free a large buffer now instead of at the next collection. */
function release(buffer) {
  buffer.transfer?.(0);
}

const families = {
  inter: "Inter-",
  "source-sans-3": "SourceSans3-",
  "source-serif-4": "SourceSerif4-",
};

function documentFamily({ resume }) {
  return families[resume?.settings.fontFamily ?? "inter"];
}

/** Prefer the deployed manifest; fall back to the last verified one offline. */
async function loadManifest(base, signal) {
  const url = new URL("manifest.json", base);
  const cache = await caches.open(cacheName);
  let response;
  try {
    response = await fetch(url, { signal, cache: "no-cache" });
  } catch {
    response = await cache.match(url);
  }
  if (!response?.ok)
    throw new RendererError(
      "The renderer is unavailable offline",
      "",
      "offline",
    );
  await cache.put(url, response.clone());
  return response.json();
}

export class Renderer {
  constructor(base = new URL("/renderer/", location.href)) {
    this.base = base;
    this.manifest = null;
    this.packs = new Set();
    this.families = new Set();
    this.workers = [];
    this.objectUrls = [];
    this.pending = new Map();
    this.sequence = 0;
  }

  async initialize() {
    this.controller = new AbortController();
    this.manifest ??= await loadManifest(this.base, this.controller.signal);
    const core = {};
    await Promise.all(
      Object.entries(this.manifest.core).map(async ([name, entry]) => {
        core[name] = await loadAsset(this.base, name, entry);
      }),
    );
    if (this.closed) throw new RendererError("Renderer closed");
    const bundle = await new Response(
      new Blob([core["core.bundle"]])
        .stream()
        .pipeThrough(new DecompressionStream("gzip")),
    ).arrayBuffer();
    release(core["core.bundle"]);
    const files = readBundle(bundle);
    release(bundle);
    const font = ([name]) => name.endsWith(".otf");
    this.fonts = new Map(files.filter(font));
    this.text = new Worker(this.scriptURL(core["text-worker.mjs"]), {
      type: "module",
    });
    this.workers.push(this.text);
    this.text.onmessage = ({ data }) => {
      const entry = this.pending.get(data.id);
      this.pending.delete(data.id);
      if (data.error) entry?.reject(new RendererError(data.error, data.stack));
      else entry?.resolve(data.result);
    };
    this.text.onerror = (event) =>
      this.fail(new RendererError(event.message || "Text worker crashed"));
    const initialized = await this.call(
      "initialize",
      {
        wasm: core["harfbuzz.wasm"],
        engineURL: this.scriptURL(core["engine.mjs"]),
        decoderURL: this.scriptURL(core["brotli.mjs"]),
      },
      [core["harfbuzz.wasm"]],
    );
    this.harfBuzz = initialized.harfBuzz;
    const layoutScript = new TextDecoder().decode(core["layout.js"]);
    // Pass the verified WASM buffer to Emscripten's initialization hook.
    const marker = 'const WORKROOT="/work";var Module={};';
    if (!layoutScript.includes(marker))
      throw new RendererError("Unexpected layout worker initialization");
    // Use a classic script for the engine's global Worker and Emscripten bindings.
    const entry = this.scriptURL(
      layoutScript.replace(
        marker,
        'const WORKROOT="/work";var Module={wasmBinary:self.versoLayoutWasm};self.versoLayoutWasm=undefined;',
      ),
    );
    this.tex = new Worker(
      this.scriptURL(
        `self.onmessage=({data})=>{self.versoLayoutWasm=data;importScripts(${JSON.stringify(entry)});};`,
      ),
    );
    this.workers.push(this.tex);
    this.tex.onerror = (event) =>
      this.fail(new RendererError(event.message || "TeX worker crashed"));
    const ready = this.texReply(undefined);
    this.tex.postMessage(core["layout.wasm"], [core["layout.wasm"]]);
    await ready;
    const support = files.filter((entry) => !font(entry));
    await this.texCall(
      "bundle",
      { files: support },
      support.map(([, data]) => data),
    );
  }

  scriptURL(source) {
    const url = URL.createObjectURL(
      new Blob([source], { type: "text/javascript" }),
    );
    this.objectUrls.push(url);
    return url;
  }

  /** Give the text worker only the faces a document can use. */
  async loadFonts(families) {
    for (const family of families) {
      if (this.families.has(family)) continue;
      const files = [...this.fonts].filter(([name]) => name.startsWith(family));
      await this.call(
        "files",
        { files },
        files.map(([, data]) => data),
      );
      for (const [name] of files) this.fonts.delete(name);
      this.families.add(family);
    }
  }

  fail(error) {
    for (const { reject } of this.pending.values()) reject(error);
    this.pending.clear();
    this.texPending?.reject(error);
    this.close();
  }

  call(command, values = {}, transfer = []) {
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.text.postMessage({ id, command, ...values }, transfer);
    });
  }

  texReply(command) {
    return new Promise((resolve, reject) => {
      this.texPending = { reject };
      this.tex.onmessage = ({ data }) => {
        if (command !== undefined && data.cmd !== command) return;
        if (data.result && data.result !== "ok")
          reject(new RendererError("Layout failed", data.log ?? ""));
        else resolve(data);
      };
    });
  }

  texCall(cmd, values = {}, transfer = []) {
    const reply = this.texReply(cmd.startsWith("compile") ? "compile" : cmd);
    this.tex.postMessage({ cmd, ...values }, transfer);
    return reply;
  }

  async loadPack(script) {
    if (this.packs.has(script)) return;
    const entry = this.manifest.packs[script];
    if (!entry) throw new RendererError(`Unknown font pack ${script}`);
    const bytes = await loadAsset(this.base, script, entry);
    await this.call(
      "pack",
      { script, bytes, fontBytes: entry.fontBytes, sha256: entry.fontSha256 },
      [bytes],
    );
    this.packs.add(script);
  }

  /** Render one frozen request. `packs` lists the scripts readiness requires. */
  async render(request, { packs = [], timeoutMs = 30_000 } = {}) {
    if (this.busy) throw new RendererError("Another render is running");
    this.busy = true;
    let timer;
    try {
      return await Promise.race([
        (async () => {
          const started = performance.now();
          // Four CJK faces accumulated across jobs exceed the memory budget.
          // Drop resident workers before adding the fourth; use the same manifest
          // and the hash-verified cache to recreate them for the next job.
          const cjkCount = (values) =>
            new Set([...values].filter((value) => value !== "arabic")).size;
          if (
            cjkCount([...this.packs, ...packs]) > Math.max(3, cjkCount(packs))
          ) {
            this.stopWorkers();
            await this.initialize();
          }
          await this.loadFonts(["FontAwesome", documentFamily(request)]);
          for (const script of packs) await this.loadPack(script);
          const { source } = await this.call("prepare", { request });
          const prepared = performance.now();
          this.tex.postMessage({ cmd: "flushcache" });
          await this.texCall("writefile", { url: "main.tex", src: source });
          this.tex.postMessage({ cmd: "setmainfile", url: "main.tex" });
          let pass;
          for (let index = 0; index < (request.passes ?? 1); index++)
            pass = await this.texCall("compilelatex");
          // Every visible character must come from a shaped atom.
          if (/Missing character/.test(pass.log))
            throw new RendererError("Layout left text out", pass.log);
          const placed = performance.now();
          const dvi = new Uint8Array(pass.pdf).slice().buffer;
          const { bytes, pageCount, layout } = await this.call(
            "export",
            { dvi, diagnostics: request.diagnostics },
            [dvi],
          );
          return {
            bytes,
            pageCount,
            layout,
            keepOverflow: keepOverflow(request.resume, pass.log),
            log: pass.log,
            source,
            timings: {
              prepare: prepared - started,
              layout: placed - prepared,
              export: performance.now() - placed,
              total: performance.now() - started,
            },
          };
        })(),
        new Promise((_, reject) => {
          timer = setTimeout(
            () =>
              reject(new RendererError("Rendering timed out", "", "timeout")),
            timeoutMs,
          );
        }),
      ]);
    } catch (error) {
      if (!["offline", "integrity"].includes(error.code)) this.close();
      throw error;
    } finally {
      clearTimeout(timer);
      this.busy = false;
    }
  }

  close() {
    this.closed = true;
    this.controller?.abort();
    this.stopWorkers();
  }

  stopWorkers() {
    for (const worker of this.workers) worker.terminate();
    this.workers = [];
    for (const url of this.objectUrls) URL.revokeObjectURL(url);
    this.objectUrls = [];
    this.text = this.tex = this.fonts = null;
    this.packs.clear();
    this.families.clear();
  }
}

/** Kept blocks taller than a page, in print order, named by printed text: the
 * section heading and, for an entry, its 1-based position and its title, lead,
 * or first row field when it has one. */
function keepOverflow(resume, log) {
  if (!resume) return [];
  const ids = new Set(log.match(/verso-keep-overflow:s\d+(?:e\d+)?/g));
  return [...ids].map((id) => {
    const [, section, entry] = /s(\d+)(?:e(\d+))?$/.exec(id);
    const owner = resume.sections[Number(section)];
    if (entry === undefined) return { section: owner.heading };
    const value = owner.entries[Number(entry)];
    const row = value.rows?.find(({ type }) => type === "inline");
    const label = value.title || value.lead || row?.start.fields[0]?.text;
    return {
      section: owner.heading,
      position: Number(entry) + 1,
      ...(label && { entry: label }),
    };
  });
}

/** Length-prefixed names and bytes; avoids a base64 copy of every font. */
function readBundle(buffer) {
  const view = new DataView(buffer);
  const decoder = new TextDecoder();
  const files = [];
  let at = 0;
  while (at < buffer.byteLength) {
    const nameLength = view.getUint16(at);
    const length = view.getUint32(at + 2);
    at += 6;
    const name = decoder.decode(new Uint8Array(buffer, at, nameLength));
    at += nameLength;
    files.push([name, buffer.slice(at, at + length)]);
    at += length;
  }
  return files;
}

/** Collect proof input's text in shaping units, joining style spans. */
export function requiredPacks(source) {
  const rich = (value) =>
    typeof value === "string" ? value : value.map(({ text }) => text).join("");
  const run = (value) =>
    typeof value === "string"
      ? value
      : value.text || value.label || value.url || "";
  const paragraphs = source.sections
    ? [
        source.name,
        ...source.contacts.map(run),
        ...(source.summary
          ? [source.summary.heading, rich(source.summary.text)]
          : []),
        ...source.sections.flatMap(({ heading, entries }) => [
          heading,
          ...entries.flatMap((entry) => [
            entry.title,
            entry.subtitle,
            entry.lead,
            ...(entry.details ?? []).map(run),
            ...(entry.notes ?? []).flat().map(run),
            ...(entry.achievements ?? []).map(rich),
            ...(entry.links ?? []).map(run),
          ]),
        ]),
      ]
    : (source.blocks ?? []).map(run);
  if (source.numbering === "arabic") paragraphs.push("١");
  return packsFor(paragraphs.filter(Boolean), source.form);
}

/** Adapter for the shared candidate runner. */
export async function openRenderer() {
  const renderer = new Renderer();
  await renderer.initialize();
  return {
    renderer,
    async compile(request) {
      const source = request.document ?? request.resume;
      const { bytes } = await renderer.render(request, {
        packs: requiredPacks(source),
      });
      return bytes;
    },
    close: () => renderer.close(),
  };
}

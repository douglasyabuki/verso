/** Browser renderers for the stock WASM candidates and the Verso XDV exporter. */

async function loadFont(file) {
  const response = await fetch(`/font/${file}`);
  if (!response.ok) throw new Error(`Unavailable proof font ${file}`);
  return new Uint8Array(await response.arrayBuffer());
}

/** Open the stock Typst WASM compiler with a local-only resource resolver.
 * @returns {Promise<{compile: Function, close: Function}>} A renderer whose
 * `compile` returns PDF bytes tagged with the fixture language. */
export async function openTypst(source) {
  const { createTypstCompiler } = await import("/typst/index.js");
  const { createWebWorker } = await import("/typst/worker/browser.js");
  const { PDFDocument } = await import("/pdf-lib.mjs");
  const modules = [
    "engine.core.wasm",
    "engine.core2.wasm",
    "engine.core3.wasm",
  ];
  const compiler = await createTypstCompiler({
    backend: "worker",
    worker: () => createWebWorker("/typst/worker/web-worker.js"),
    coreModules: Object.fromEntries(
      modules.map((module) => [
        module,
        WebAssembly.compileStreaming(fetch(`/typst/engine/${module}`)),
      ]),
    ),
    fetch: async () => {
      throw new Error("Typst proof attempted a nonlocal resource request");
    },
  });
  try {
    await compiler.addSource("main.typ", source);
  } catch (error) {
    await compiler.dispose();
    throw error;
  }
  return {
    async compile({ input, tag }, fonts) {
      await compiler.addFonts(...fonts.map(loadFont));
      const result = await compiler.compile({
        main: "main.typ",
        format: "pdf",
        inputs: { content: JSON.stringify(input) },
      });
      // Typst derives /Lang from language and region, which omits script subtags.
      const pdf = await PDFDocument.load(result.output, {
        updateMetadata: false,
      });
      pdf.setLanguage(tag);
      return pdf.save({ updateFieldAppearances: false });
    },
    close: () => compiler.dispose(),
  };
}

/** Open the pinned SwiftLaTeX XeTeX compiler from the /core/ assets.
 * @returns {Promise<{compile: Function, close: Function}>} A renderer whose
 * `compile` returns PDF bytes. */
export async function openXeTeX() {
  const { BrowserCompiler } = await import("/compiler.mjs");
  const compiler = new BrowserCompiler({ assetBase: "/core/" });
  await compiler.initialize();
  return {
    async compile({ source, tag }, fonts) {
      const files = await Promise.all(
        fonts.map(async (font) => [font, (await loadFont(font)).buffer]),
      );
      for (const worker of compiler.workers) {
        await compiler.send(worker, "bundle", { files });
      }
      const result = await compiler.compile({
        source,
        locale: tag,
        snapshotId: tag,
      });
      return result.bytes;
    },
    close: () => compiler.close(),
  };
}

/** Compile one request in a fresh renderer and release it. */
export async function renderOnce(candidate, request, typstSource) {
  let renderer;
  try {
    if (candidate === "typst") renderer = await openTypst(typstSource);
    else if (candidate === "xetex") renderer = await openXeTeX();
    else {
      const { openRenderer } = await import("/renderer/client.mjs");
      renderer = await openRenderer();
    }
    return { bytes: [...(await renderer.compile(request, request.fonts))] };
  } catch (error) {
    return {
      error: error.message,
      diagnostics: error.log || error.diagnostics,
    };
  } finally {
    await renderer?.close();
  }
}

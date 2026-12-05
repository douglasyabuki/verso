/** Text worker: verified assets in, TeX source and PDF bytes out. */
let engine;
let decodeBrotli;

async function sha256(bytes) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
  )
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/** Fill one bounded font buffer when the browser provides streaming Brotli. */
async function decompressFont(bytes, fontBytes) {
  let stream;
  try {
    stream = new DecompressionStream("brotli");
  } catch {
    return decodeBrotli(new Int8Array(bytes));
  }
  const input = new ReadableStream({
    start(controller) {
      const source = new Uint8Array(bytes);
      for (let offset = 0; offset < source.length; offset += 65536)
        controller.enqueue(source.subarray(offset, offset + 65536));
      controller.close();
    },
  });
  const font = new Uint8Array(fontBytes);
  let offset = 0;
  for await (const chunk of input.pipeThrough(stream)) {
    font.set(chunk, offset);
    offset += chunk.length;
  }
  if (offset !== fontBytes)
    throw new Error("Decoded font size differs from its manifest");
  return font;
}

const handlers = {
  async initialize({ wasm, engineURL, decoderURL }) {
    globalThis.versoHarfBuzzWasm = wasm;
    const [{ Engine }, brotli] = await Promise.all([
      import(engineURL),
      import(decoderURL),
    ]);
    decodeBrotli = brotli.BrotliDecode;
    engine = new Engine();
    return { harfBuzz: engine.version };
  },
  async files({ files }) {
    engine.addFiles(files);
  },
  async pack({ script, bytes, fontBytes, sha256: expected }) {
    const decoded = await decompressFont(bytes, fontBytes);
    bytes.transfer?.(0);
    const font = new Uint8Array(
      decoded.buffer,
      decoded.byteOffset,
      decoded.length,
    );
    if ((await sha256(font)) !== expected)
      throw new Error(
        `Decoded ${script} font does not match its manifest hash`,
      );
    engine.addPack(script, font);
    font.buffer.transfer?.(0);
  },
  memory: async () => ({
    harfBuzz: globalThis.versoHarfBuzz?.HEAPU8.length,
  }),
  async prepare({ request }) {
    return { source: engine.prepare(request) };
  },
  async export({ dvi, diagnostics }) {
    const result = await engine.export(new Uint8Array(dvi), diagnostics);
    return { ...result, transfer: [result.bytes.buffer] };
  },
};

self.onmessage = async ({ data: { id, command, ...values } }) => {
  try {
    const { transfer = [], ...result } =
      (await handlers[command](values)) ?? {};
    self.postMessage({ id, result }, transfer);
  } catch (error) {
    self.postMessage({ id, error: error.message, stack: error.stack });
  }
};

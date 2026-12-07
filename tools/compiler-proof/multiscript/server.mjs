/** Loopback HTTP server for proof pages, serving an in-memory asset map. */
import { createServer } from "node:http";

const types = {
  css: "text/css",
  html: "text/html",
  js: "text/javascript",
  json: "application/json",
  mjs: "text/javascript",
  wasm: "application/wasm",
};

function readerPage(name) {
  return `<!doctype html>
<meta charset="utf-8">
<title>Verso multiscript proof</title>
<link rel="stylesheet" href="/reader-${name}/pdf_viewer.css">
<style>body { margin: 0; } .page { background: #fff; }</style>
<script>globalThis.proofReader = "reader-${name}";</script>
<main>Verso multiscript proof</main>`;
}

const compilerPage = `<!doctype html>
<meta charset="utf-8">
<title>Verso multiscript proof</title>
<script type="importmap">{"imports":{"nanotar":"/nanotar.mjs"}}</script>
<main>Verso multiscript proof</main>`;

/** Serve in-memory proof assets on loopback under the application's isolation
 * headers. `onRequest` may replace a response to simulate an unavailable asset. */
export async function startProofServer(assets, { onRequest } = {}) {
  const requests = [];
  const server = createServer((request, response) => {
    response.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    response.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self' blob: 'wasm-unsafe-eval' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; font-src 'self' blob: data:; connect-src 'self'",
    );
    if (request.method !== "GET") return response.writeHead(405).end();
    const path = new URL(request.url, "http://localhost").pathname;
    const reader = /^\/reader-(shipped|stock|fixed)$/.exec(path);
    if (path === "/" || reader)
      return response
        .writeHead(200, { "Content-Type": types.html })
        .end(reader ? readerPage(reader[1]) : compilerPage);
    const status = onRequest?.(path);
    const bytes = assets.get(path);
    if (status || !bytes) return response.writeHead(status || 404).end();
    if (path.startsWith("/renderer/"))
      response.setHeader(
        "Cache-Control",
        path.endsWith("manifest.json")
          ? "no-cache"
          : "public, max-age=31536000, immutable",
      );
    requests.push({ path, bytes: bytes.length });
    response
      .writeHead(200, {
        "Content-Type":
          types[path.split(".").at(-1)] ?? "application/octet-stream",
      })
      .end(bytes);
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    requests,
    close: () => server.close(),
  };
}

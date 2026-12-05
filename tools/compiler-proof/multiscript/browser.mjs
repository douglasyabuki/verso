/** Reader checks for one PDF.js build. The page that imports this module sets
 * globalThis.proofReader to the build's asset directory. */
const base = `/${globalThis.proofReader}`;
const { getDocument, GlobalWorkerOptions, version, build } = await import(
  `${base}/pdf.mjs`
);
const { TextLayerBuilder } = await import(`${base}/pdf_viewer.mjs`);

GlobalWorkerOptions.workerSrc = `${base}/pdf.worker.mjs`;
const scale = 1.5;

async function showPage(page, language) {
  document.body.replaceChildren();
  const viewport = page.getViewport({ scale });
  const host = document.createElement("div");
  host.className = "page";
  // PDFViewer exposes /Lang to the text layer, which selects fallback fonts.
  host.lang = language ?? "";
  host.style.cssText = `position:absolute;left:0;top:0;width:${viewport.width}px;height:${viewport.height}px`;
  for (const name of ["--scale-factor", "--user-unit", "--total-scale-factor"])
    host.style.setProperty(name, name === "--user-unit" ? "1" : String(scale));
  document.body.append(host);
  const layer = new TextLayerBuilder({
    pdfPage: page,
    onAppend: (div) => host.append(div),
  });
  await layer.render({ viewport });
  return layer;
}

async function copySelection(layer, nativeClipboard) {
  if (nativeClipboard === "paste") {
    // A sentinel proves that the pasted value came from this keyboard copy.
    const field = document.createElement("textarea");
    field.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px";
    const selection = window.getSelection();
    const range = selection.getRangeAt(0).cloneRange();
    document.body.append(field);
    field.value = "verso-proof-sentinel";
    field.select();
    await window.copyProofSelection();
    field.blur();
    selection.removeAllRanges();
    selection.addRange(range);
    await window.copyProofSelection();
    field.value = "";
    field.focus();
    await window.pasteProofSelection();
    const { value } = field;
    field.remove();
    if (!value || value === "verso-proof-sentinel")
      throw new Error("PDF.js did not copy any text to the native clipboard");
    return value;
  }
  if (nativeClipboard) {
    await navigator.clipboard.writeText("");
    await window.copyProofSelection();
    const deadline = performance.now() + 1000;
    do {
      const text = await navigator.clipboard.readText();
      if (text) return text;
      await new Promise((resolve) => setTimeout(resolve, 25));
    } while (performance.now() < deadline);
    throw new Error("PDF.js did not copy any text to the native clipboard");
  }
  const clipboardData = new DataTransfer();
  let copied = "";
  layer.div.addEventListener(
    "copy",
    (event) => {
      copied = event.clipboardData.getData("text/plain");
    },
    { once: true },
  );
  layer.div.dispatchEvent(
    new ClipboardEvent("copy", { clipboardData, bubbles: true }),
  );
  return copied;
}

/** Inspect every page's extraction, copy, links, and metadata. */
export async function inspect(bytes, nativeClipboard) {
  const task = getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
  });
  try {
    const pdf = await task.promise;
    const { info } = await pdf.getMetadata();
    const pages = [];
    for (let index = 1; index <= pdf.numPages; index++) {
      const page = await pdf.getPage(index);
      const { items } = await page.getTextContent();
      const layer = await showPage(page, info.Language);
      const selection = window.getSelection();
      let copy = "";
      let copyError;
      try {
        const range = document.createRange();
        range.selectNodeContents(layer.div);
        selection.removeAllRanges();
        selection.addRange(range);
        copy = await copySelection(layer, nativeClipboard);
      } catch (error) {
        copyError = error.message;
      }
      selection.removeAllRanges();
      layer.cancel();
      pages.push({
        text: items
          .map(({ str, hasEOL }) => str + (hasEOL ? "\n" : ""))
          .join(""),
        copy,
        copyError,
        links: (await page.getAnnotations())
          .filter(({ subtype }) => subtype === "Link")
          .map(({ unsafeUrl }) => unsafeUrl),
      });
    }
    return { reader: `PDF.js ${version} (${build})`, info, pages };
  } finally {
    await task.destroy();
  }
}

let opened;

/** Open a page for real mouse drags from the runner. */
export async function openForSelection(bytes, pageNumber) {
  await opened?.task.destroy();
  const task = getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
  });
  const pdf = await task.promise;
  const { info } = await pdf.getMetadata();
  const layer = await showPage(await pdf.getPage(pageNumber), info.Language);
  opened = { task, layer };
  window.scrollTo(0, 0);
  return scale;
}

/** Copy what the runner's drag selected. */
export async function copyDragged(nativeClipboard) {
  try {
    if (!String(window.getSelection())) return "";
    return await copySelection(opened.layer, nativeClipboard);
  } catch (error) {
    return `[${error.message}]`;
  }
}

/** Return the page to idle after the last drag. */
export async function closeSelection() {
  await opened?.task.destroy();
  opened = undefined;
  document.body.replaceChildren();
}

/** Extract every page's text without rendering it. */
export async function extractText(base64) {
  const binary = atob(base64);
  const data = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  const task = getDocument({ data, isEvalSupported: false });
  try {
    const pdf = await task.promise;
    const pages = [];
    for (let index = 1; index <= pdf.numPages; index++) {
      const { items } = await (await pdf.getPage(index)).getTextContent();
      pages.push(
        items.map(({ str, hasEOL }) => str + (hasEOL ? "\n" : "")).join(""),
      );
    }
    return pages.join("\n");
  } finally {
    await task.destroy();
  }
}

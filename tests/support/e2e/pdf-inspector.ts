import { getDocument, GlobalWorkerOptions, OPS } from "pdfjs-dist";

/** Extract PDF acceptance evidence without rendering or inspecting screenshots. */
export async function inspectPdf(source: string | Blob) {
  GlobalWorkerOptions.workerSrc = "/compiler/pdf.worker.mjs";
  const task = getDocument({
    data:
      typeof source === "string"
        ? Uint8Array.from(atob(source), (c) => c.charCodeAt(0))
        : new Uint8Array(await source.arrayBuffer()),
    fontExtraProperties: true,
  });
  const pdf = await task.promise;
  try {
    const metadata = await pdf.getMetadata();
    const pages = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const { width, height } = page.getViewport({ scale: 1 });
      const text = await page.getTextContent();
      const operators = await page.getOperatorList();
      const paintedText: { text: string; color: string }[] = [];
      let color = "#000000";
      const fills: string[] = [];
      for (const [index, operator] of operators.fnArray.entries()) {
        if (operator === OPS.save) fills.push(color);
        if (operator === OPS.restore) color = fills.pop() ?? "#000000";
        if (operator === OPS.setFillRGBColor)
          color = String(operators.argsArray[index][0]).toUpperCase();
        if (operator === OPS.showText) {
          const glyphs: (number | { unicode: string })[] =
            operators.argsArray[index][0];
          const value = glyphs
            .map((glyph) => (typeof glyph === "number" ? "" : glyph.unicode))
            .join("");
          const previous = paintedText.at(-1);
          if (previous?.color === color) previous.text += value;
          else paintedText.push({ text: value, color });
        }
      }
      const fontIds = [
        ...new Set(
          text.items.flatMap((item) =>
            "fontName" in item ? [item.fontName] : [],
          ),
        ),
      ];
      const fonts = fontIds.map((id) => {
        const font = page.commonObjs.get(id) as {
          name: string;
          missingFile: boolean;
          data?: Uint8Array;
        };
        return {
          id,
          name: font.name,
          missingFile: font.missingFile,
          embeddedBytes: font.data?.length ?? 0,
        };
      });
      const faceNames = new Map(fonts.map(({ id, name }) => [id, name]));
      const runs: { text: string; face: string }[] = [];
      for (const item of text.items) {
        if (!("str" in item)) continue;
        const face = faceNames.get(item.fontName) ?? "";
        const value = item.str + (item.hasEOL ? "\n" : "");
        const last = runs.at(-1);
        if (last?.face === face) last.text += value;
        else runs.push({ text: value, face });
      }
      // Letters drawn one by one arrive as separate items, so join them by size.
      const sizes: { text: string; size: number }[] = [];
      for (const item of text.items) {
        if (!("str" in item) || !item.str) continue;
        const size: number = item.transform[3];
        const last = sizes.at(-1);
        if (last && (!item.str.trim() || Math.abs(last.size - size) < 0.01))
          last.text += item.str;
        else sizes.push({ text: item.str, size });
      }
      const linkRects = (await page.getAnnotations()).flatMap((annotation) => {
        if (!annotation.url) return [];
        const [left, bottom, right, top] = annotation.rect as number[];
        return [{ url: annotation.url as string, left, bottom, right, top }];
      });
      const links = linkRects.map(({ url, left, bottom, right, top }) => {
        const label = text.items
          .flatMap((item) => {
            if (!("str" in item)) return [];
            const [, , , , x, baseline] = item.transform;
            return x < right &&
              x + item.width > left &&
              baseline >= bottom &&
              baseline <= top
              ? [item.str]
              : [];
          })
          .join(" ")
          .replace(/\s+/g, " ")
          .trim();
        return { url, label };
      });
      pages.push({
        width,
        height,
        // PDF.js marks word gaps with its own space items and line ends with
        // hasEOL; joining items with spaces would split words drawn per letter.
        text: runs.map(({ text }) => text).join(""),
        urls: links.map(({ url }) => url),
        links,
        linkRects,
        fonts,
        runs,
        sizes,
        positions: text.items.flatMap((item) => {
          if (!("str" in item) || !item.str.trim()) return [];
          const [, , , , left, baseline] = item.transform;
          return [{ text: item.str, left, right: left + item.width, baseline }];
        }),
        paintedText,
      });
      page.cleanup();
    }
    // Bookmarks with the 0-based page their destination lands on.
    const outline: { title: string; page: number }[] = [];
    const visit = async (
      items: Awaited<ReturnType<typeof pdf.getOutline>> | undefined,
    ) => {
      for (const item of items ?? []) {
        const dest =
          typeof item.dest === "string"
            ? await pdf.getDestination(item.dest)
            : item.dest;
        const [target] = dest ?? [];
        outline.push({
          title: item.title,
          page:
            typeof target === "number"
              ? target
              : target
                ? await pdf.getPageIndex(target)
                : -1,
        });
        await visit(item.items);
      }
    };
    await visit(await pdf.getOutline());
    return { pageCount: pdf.numPages, info: metadata.info, pages, outline };
  } finally {
    await task.destroy();
  }
}

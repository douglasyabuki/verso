import bidiFactory from "bidi-js";

import { buildCff, charstring } from "./cff.mjs";
import { readDvi } from "./dvi.mjs";

const bidi = bidiFactory();
const points = (value) => (value / 65536 / 72.27) * 72;
const number = (value) => {
  const text = value.toFixed(4).replace(/\.?0+$/, "");
  return text === "-0" ? "0" : text;
};
const utf16 = (text) =>
  Array.from({ length: text.length }, (_, index) =>
    text.charCodeAt(index).toString(16).padStart(4, "0"),
  ).join("");
const isMark = (char) => /^\p{Mn}$/u.test(char);
/** Below any reader's text-layer hit area. Carries source, never ink. */
const tiny = 1;
/** Advance of a code that carries source away from its paint. */
const carried = 0.02;
/** PDF.js fits a one-character text span to its painted width only when the text
 * matrix stretches it by more than 1.5. The font's outlines and advances divide
 * by the same factor, so paint and geometry are unchanged. */
const letterStretch = 1.51;
/** A space inferred at a size change keeps each Latin word its own text span. */
const separatorSize = 0.002;
/** PDF.js infers a space when the next glyph starts more than 0.102 of the font
 * size of its latest text item past the pen. Joined text stays below this
 * fraction. */
const trackingLimit = 0.08;
/** The shipped PDF.js worker skips a code whose text is only whitespace or only
 * format controls. */
const startsItem = (text) => Boolean(text) && !/^(?:\s+|\p{Cf}+)$/u.test(text);
/** It moves the pen for the others that have width and are not only nonspacing
 * marks. */
const movesPen = (code) =>
  code.width > 0 && startsItem(code.text) && !/^\p{Mn}+$/u.test(code.text);

/** The one dvips name the template uses, at the value XeTeX painted it. */
const namedColors = { Sepia: "0 0.83 1 0.7 k" };

/** Strong, weak, and neutral classes as MuPDF's content interpreter groups them. */
function guessedLevel(char, current) {
  const type = bidi.getBidiCharTypeName(char);
  if (["L", "EN", "ES", "ET"].includes(type)) return 0;
  if (["R", "AL", "AN"].includes(type)) return 1;
  return current;
}

/** A code that also carries the source separator. The shipped PDF.js reorders
 * whole codes when every character resolves to one level, so a letter keeps the
 * space after it. Arabic-Indic digits resolve one level above that space, so a
 * digit's code instead carries enough spaces to stay below PDF.js's
 * right-to-left threshold, which keeps the item unreversed. */
function withSeparator(text) {
  const numbers = Array.from(text).filter(
    (char) => bidi.getBidiCharTypeName(char) === "AN",
  ).length;
  return numbers
    ? text + " ".repeat(Math.max(5, Math.ceil(numbers / 0.3)) - text.length)
    : `${text} `;
}

class OutputFont {
  constructor(face, resource) {
    this.face = face;
    this.resource = resource;
    this.codes = new Map();
    this.glyphs = [];
    this.bounds = [0, 0, 0, 0];
  }

  /** One code per painted cluster, advance, and logical source string. */
  code(parts, advance, text, { shift = 0, stretch = 1, carrier = false } = {}) {
    const width = Math.round((advance / stretch) * 1e6) / 1e3;
    const key = JSON.stringify([
      stretch,
      carrier,
      parts.map(({ glyph, x, y }) => [glyph, x.toFixed(5), y.toFixed(5)]),
      width,
      shift.toFixed(5),
      text,
    ]);
    let code = this.codes.get(key);
    if (!code) {
      const commands = parts.flatMap(({ glyph, x, y }) =>
        this.face
          .outline(glyph)
          .map(([type, ...values]) => [
            type,
            ...values.map((value, at) =>
              at % 2
                ? value + y * 1000
                : (value + (x + shift) * 1000) / stretch,
            ),
          ]),
      );
      // PDFium discards a blank code. A speck below any device pixel keeps the
      // source character: 0.02 pt at carrier size and 0.001 em at text size.
      if (!commands.length && text.trim()) {
        const speck = carrier ? 20 : 1;
        commands.push(
          ["M", 0, 0],
          ["L", speck, 0],
          ["L", speck, speck],
          ["L", 0, speck],
          ["Z"],
        );
      }
      for (const [, ...values] of commands)
        for (const [at, value] of values.entries()) {
          const low = at % 2;
          this.bounds[low] = Math.min(this.bounds[low], Math.floor(value));
          this.bounds[low + 2] = Math.max(
            this.bounds[low + 2],
            Math.ceil(value),
          );
        }
      code = { cid: this.glyphs.length + 1, width, text };
      this.glyphs.push({ ...code, data: charstring(commands, width) });
      this.codes.set(key, code);
    }
    return code;
  }
}

class PageText {
  constructor() {
    this.operators = [];
    this.run = null;
    this.level = 0;
    this.color = null;
    /** The position after the last code that moved the reader's pen. */
    this.pen = null;
    /** The run holding the reader's latest text item, which sets its thresholds. */
    this.item = null;
    this.joining = false;
  }

  flush() {
    if (!this.run) return;
    this.operators.push(this.run);
    this.run = null;
  }

  /** The text object's operators. A reaching run sets its font size `reach` times
   * larger and scales it back with Tz and the text matrix, so its paint, advances,
   * and the reader's text-layer geometry are unchanged. */
  content() {
    this.flush();
    let scaled = false;
    return this.operators
      .map((operator) => {
        if (typeof operator === "string") return operator;
        const {
          font,
          size,
          stretch,
          x,
          y,
          items,
          reach = 1,
          marked,
        } = operator;
        const scale =
          reach > 1 ? `${100 / reach} Tz ` : scaled ? "100 Tz " : "";
        scaled = reach > 1;
        const show = `${scale}/${font.resource} ${number(size * reach)} Tf ${stretch} 0 0 ${1 / reach} ${number(x)} ${number(y)} Tm [${items.join("")}] TJ`;
        return marked ? `${marked} BDC ${show} EMC` : show;
      })
      .join("\n");
  }

  /** The next measured code joins the previous text without a separator, or
   * after a separator that the previous text already carries. */
  join() {
    this.joining = true;
  }

  /** Make the reader treat a forward jump to `x` as tracking rather than an
   * inferred space. PDF.js judges the jump from the pen against the font size of
   * its latest text item, so that item's run reaches by a power of two that keeps
   * every operand exact. It divides the jump by a text matrix scale that may
   * already be the next run's. */
  reach(x, y, stretch) {
    const { pen, item } = this;
    if (!pen || !item || Math.abs(pen.y - y) > 0.01) return;
    const jump = (x - pen.x) / Math.min(item.stretch, stretch);
    const limit = trackingLimit * item.size;
    if (jump <= limit) return;
    // 2^16 keeps 1/reach a plain decimal, enough for a page-wide jump at 1 pt.
    item.reach = Math.max(
      item.reach ?? 1,
      2 ** Math.min(16, Math.ceil(Math.log2(jump / limit))),
    );
    if (this.run === item) this.flush();
  }

  /** Show one code at an absolute position, keeping forward runs contiguous. */
  show(font, size, code, x, y, level, color, stretch = 1) {
    if (color !== this.color) {
      this.flush();
      this.operators.push(color);
      this.color = color;
    }
    const first = code.text[0]
      ? String.fromCodePoint(code.text.codePointAt(0))
      : "";
    if (guessedLevel(first, this.level) !== level)
      this.directionMark(font, level, x, y);
    this.level = guessedLevel(first, this.level);
    const measured = movesPen(code);
    if (measured && this.joining) {
      this.reach(x, y, stretch);
      this.joining = false;
    }
    const run = this.run;
    if (
      run &&
      run.font === font &&
      run.size === size &&
      run.stretch === stretch &&
      run.y === y &&
      x >= run.pen - 0.15 * size
    ) {
      const adjust = ((run.pen - x) / (size * stretch)) * 1000;
      if (Math.abs(adjust) >= 0.05) run.items.push(number(adjust));
    } else {
      this.flush();
      this.run = { font, size, stretch, x, y, items: [] };
    }
    this.run.items.push(`<${code.cid.toString(16).padStart(4, "0")}>`);
    this.run.pen = x + (code.width / 1000) * size * stretch;
    if (measured) this.pen = { x: this.run.pen, y };
    if (startsItem(code.text)) this.item = this.run;
  }

  /** Empty ActualText removes the mark from logical text while its ToUnicode
   * value resets the direction that readers infer for following neutrals. */
  directionMark(font, level, x, y) {
    this.flush();
    const code = font.code([], 0, level ? "‏" : "‎");
    this.operators.push({
      font,
      size: tiny,
      stretch: 1,
      x,
      y,
      items: [`<${code.cid.toString(16).padStart(4, "0")}>`],
      marked: "/Span <</ActualText <FEFF>>>",
    });
    this.level = level;
  }
}

/** Export one DVI document using the atoms registered before TeX ran. */
export async function exportPdf(dvi, job, diagnostics = false) {
  const { pages: source } = readDvi(dvi);
  const { width, height, mirrored } = job.page;
  const fonts = new Map();
  const fontFor = (face) => {
    if (!fonts.has(face))
      fonts.set(face, new OutputFont(face, `F${fonts.size + 1}`));
    return fonts.get(face);
  };
  const mirror = (x, extent) => (mirrored ? width - x - extent : x);
  const outlines = [];
  let linkColor;
  const layout = [];
  const pages = source.map((items, pageIndex) => {
    const graphics = [];
    const text = new PageText();
    const links = [];
    const colors = ["0 g"];
    const lines = [];
    const rules = [];
    let icons = 0;
    const path = (commands, x, y, size, color) => {
      const scale = size / 1000;
      graphics.push(
        `q ${color} ${commands
          .map(([type, ...values]) =>
            [
              ...values.map((value, at) =>
                number((at % 2 ? y : x) + value * scale),
              ),
              { M: "m", L: "l", C: "c", Z: "h" }[type],
            ].join(" "),
          )
          .join(" ")} f Q`,
      );
    };
    for (const item of items) {
      const x = 72 + points(item.x);
      const y = height - 72 - points(item.y);
      if (item.type === "rule") {
        const extent = points(item.width);
        const left = mirror(x, extent);
        rules.push({
          height: points(item.height),
          left,
          right: left + extent,
          color: colors.at(-1),
        });
        graphics.push(
          `q ${colors.at(-1)} ${number(mirror(x, extent))} ${number(y)} ${number(extent)} ${number(points(item.height))} re f Q`,
        );
      } else if (item.value.startsWith("color push ")) {
        const [model, ...values] = item.value.slice(11).trim().split(/[ ]+/);
        const operator = { rgb: "rg", gray: "g", cmyk: "k" }[model];
        const color = operator
          ? `${values.join(" ")} ${operator}`
          : namedColors[model];
        if (!color) throw new Error(`Unsupported color ${item.value}`);
        colors.push(color);
      } else if (item.value === "color pop") {
        if (colors.length > 1) colors.pop();
      } else if (item.value === "verso:linkcolor") {
        // TeX color groups reverse inside an R segment, so atoms own link color.
        linkColor = colors.at(-1);
      } else if (item.value.startsWith("verso:outline:")) {
        outlines.push({
          title: job.outlines[Number(item.value.slice(14))],
          page: pageIndex,
          y: y + 14,
        });
      } else if (item.value.startsWith("verso:")) {
        const [, id, style, points_] = item.value.split(":");
        const atom = job.atoms[Number(id)];
        const size = (Number(points_) / 72.27) * 72;
        const shaped = job.shape(atom, style);
        const extent = shaped.width * size;
        const left = mirror(atom.reversed ? x - extent : x, extent);
        if (atom.icon) {
          icons++;
          for (const cluster of shaped.clusters)
            for (const part of cluster.glyphs)
              path(
                shaped.face.outline(part.glyph),
                left + (cluster.x + part.x) * size,
                y + part.y * size,
                size,
                colors.at(-1),
              );
          if (atom.link !== undefined)
            links.push({
              link: atom.link,
              y,
              x0: left,
              x1: left + extent,
              y0: y + shaped.bottom * size,
              y1: y + shaped.top * size,
            });
          continue;
        }
        const placed = {
          ...atom,
          id: Number(id),
          shaped,
          font: fontFor(shaped.face),
          size,
          x: left,
          y,
          extent,
          color:
            atom.color ??
            (atom.link === undefined || atom.ownColor
              ? undefined
              : linkColor) ??
            colors.at(-1),
        };
        const line = lines.at(-1);
        if (line && Math.abs(line[0].y - y) < 0.01) line.push(placed);
        else lines.push([placed]);
      }
    }
    for (const line of lines) {
      // The mirrored TeX footer is painted in reverse insertion order. Numeric
      // labels are an isolated LTR line in both paint and extraction.
      if (line.every(({ numericFooter }) => numericFooter))
        line.sort((left, right) => left.x - right.x);
      // TeX places fields in reading order. Atoms inside one may be reordered.
      let group = 0;
      for (const [index, atom] of line.entries()) {
        if (index && line[index - 1].field !== atom.field) group++;
        atom.group = group;
      }
      line.sort(
        (left, right) => left.group - right.group || left.id - right.id,
      );
      showLine(line, text);
      for (const atom of line) {
        if (atom.link === undefined) continue;
        const last = links.at(-1);
        const box = {
          link: atom.link,
          y: atom.y,
          x0: atom.x,
          x1: atom.x + atom.extent,
          y0: atom.y + Math.min(-0.2, atom.shaped.face.descender) * atom.size,
          y1:
            atom.y +
            Math.max(0.75, Math.min(1, atom.shaped.face.ascender)) * atom.size,
        };
        if (last && last.link === box.link && last.y === box.y) {
          last.x0 = Math.min(last.x0, box.x0);
          last.x1 = Math.max(last.x1, box.x1);
          last.y0 = Math.min(last.y0, box.y0);
          last.y1 = Math.max(last.y1, box.y1);
        } else links.push(box);
      }
    }
    if (diagnostics)
      layout.push({
        rules,
        icons,
        lines: lines.map((line) => ({
          atoms: line.map(
            ({ x, extent, field, color, font, link, ownColor }) => ({
              link,
              ownColor,
              left: x,
              right: x + extent,
              field,
              color,
              face: font.face.name,
            }),
          ),
          y: line[0].y,
          left: Math.min(...line.map(({ x }) => x)),
          right: Math.max(...line.map(({ x, extent }) => x + extent)),
          top: Math.max(
            ...line.map(({ y, size, shaped }) => y + shaped.top * size),
          ),
          bottom: Math.min(
            ...line.map(({ y, size, shaped }) => y + shaped.bottom * size),
          ),
          size: Math.max(...line.map(({ size }) => size)),
          ink: line.flatMap((atom) =>
            atom.shaped.clusters.flatMap((cluster) =>
              cluster.glyphs.flatMap(({ glyph, x, y }) => {
                const box = atom.font.face.ink(glyph);
                if (!box) return [];
                const left = atom.x + (cluster.x + x) * atom.size;
                const base = atom.y + y * atom.size;
                return [
                  [
                    left + box[0] * atom.size,
                    base + box[1] * atom.size,
                    left + box[2] * atom.size,
                    base + box[3] * atom.size,
                  ],
                ];
              }),
            ),
          ),
          face: line[0].font.face.name,
          color: line[0].color,
          field: line[0].field,
          text: line
            .map(
              ({ text: value, start, end, separated }) =>
                value.slice(start, end) + (separated ? " " : ""),
            )
            .join(""),
        })),
      });
    return {
      content: `${graphics.join("\n")}\nBT\n${text.content()}\nET`,
      links,
    };
  });
  const bytes = await writePdf({
    pages,
    outlines,
    fonts: [...fonts.values()],
    job,
  });
  return { bytes, pageCount: pages.length, layout };
}

/** Visual gap between two atoms, signed forward (left to right). */
const forwardGap = (from, to) => to.x - (from.x + from.extent);

/** Decide where the source has a separator between neighboring atoms. */
function planLine(line) {
  for (const [index, atom] of line.entries()) {
    const next = line[index + 1];
    if (!next) continue;
    const gap = Math.max(forwardGap(atom, next), forwardGap(next, atom));
    atom.separated =
      atom.field === next.field
        ? Boolean(atom.spaceAfter)
        : (atom.contact && next.contact) ||
          gap > 0.12 * Math.min(atom.size, next.size);
    atom.forward = forwardGap(atom, next) > -0.05 * atom.size;
    // The painted separator: the space up to the nearest ink on the right.
    const right = atom.x + atom.extent;
    const ahead = line
      .filter((other) => other !== atom && other.x > right - 0.05 * atom.size)
      .map((other) => other.x - right);
    atom.gapAhead = ahead.length ? Math.max(0, Math.min(...ahead)) : 0;
  }
}

/** Write one line's text in logical order, each code at its painted position.
 * Where a direction change makes the next atom start far past the previous pen,
 * readers would infer a space. Text that touches, or whose separator is already
 * in its codes, joins the previous text instead. */
function showLine(line, text) {
  planLine(line);
  for (const [index, atom] of line.entries()) {
    const next = line[index + 1];
    const previous = line[index - 1];
    if (previous && (!previous.separated || previous.carriesSeparator))
      text.join();
    const { font, size, x, y, color } = atom;
    const { clusters, width } = atom.shaped;
    const suffix = Boolean(next && atom.separated);
    if (atom.arabicNumber) {
      const value = Array.from(
        clusters.map((cluster) => cluster.text).join(""),
      );
      const last = value.pop();
      if (value.length)
        text.show(
          font,
          tiny,
          font.code([], carried, value.join(""), { carrier: true }),
          x + width * size,
          y,
          1,
          color,
        );
      text.flush();
      const parts = clusters.flatMap((cluster) =>
        cluster.glyphs.map((part) => ({ ...part, x: part.x + cluster.x })),
      );
      text.show(
        font,
        size,
        font.code(parts, width, suffix ? withSeparator(last) : last),
        x,
        y,
        1,
        color,
      );
      text.flush();
      atom.carriesSeparator = suffix;
      continue;
    }
    if (!atom.rtl) {
      for (const [at, cluster] of clusters.entries()) {
        const final = at === clusters.length - 1;
        const attach = final && suffix && (next.rtl || !atom.forward);
        if (attach) atom.carriesSeparator = true;
        // A forward separator carried by the final code also takes its painted
        // width, so readers do not squeeze it into the cluster.
        text.show(
          font,
          size,
          font.code(
            cluster.glyphs,
            cluster.advance +
              (attach && atom.forward ? atom.gapAhead / size : 0),
            attach ? withSeparator(cluster.text) : cluster.text,
          ),
          x + cluster.x * size,
          y,
          0,
          color,
        );
        if (final && suffix && !attach) {
          const space = font.face.space;
          text.show(
            font,
            size + separatorSize,
            font.code([], space, " "),
            x + (cluster.x + cluster.advance) * size,
            y,
            0,
            color,
          );
        }
      }
      continue;
    }
    for (const [at, cluster] of clusters.entries()) {
      const groups = [];
      for (const char of Array.from(cluster.text))
        if (isMark(char) && groups.length) groups.at(-1).marks.push(char);
        else groups.push({ base: char, marks: [] });
      const share = cluster.advance / groups.length;
      const finalCluster = at === clusters.length - 1;
      for (const [order, { base, marks }] of groups.entries()) {
        const final = finalCluster && order === groups.length - 1;
        const left = cluster.x + share * (groups.length - 1 - order);
        const origin = x + left * size;
        text.flush();
        if (final && suffix) atom.carriesSeparator = true;
        // A letter and its marks share one code, so a partial selection never
        // separates them.
        const letter = base + marks.join("");
        const value = final && suffix ? withSeparator(letter) : letter;
        const stretch = value.length === 1 && share < 0.9 ? letterStretch : 1;
        text.show(
          font,
          size,
          font.code(order === 0 ? cluster.glyphs : [], share, value, {
            shift: order === 0 ? -share * (groups.length - 1) : 0,
            stretch,
          }),
          origin,
          y,
          1,
          color,
          stretch,
        );
        text.flush();
      }
    }
  }
  text.flush();
}

async function deflate(bytes) {
  const stream = new Blob([bytes])
    .stream()
    .pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const encoder = new TextEncoder();

async function writePdf({ pages, outlines, fonts, job }) {
  const objects = [null];
  const reserve = () => objects.push(null) - 1;
  const set = (id, body) => {
    objects[id] = typeof body === "string" ? [encoder.encode(body)] : body;
    return id;
  };
  const add = (body) => set(reserve(), body);
  const stream = async (dictionary, bytes) => {
    const data = await deflate(bytes);
    return add([
      encoder.encode(
        `<<${dictionary}/Filter/FlateDecode/Length ${data.length}>>\nstream\n`,
      ),
      data,
      encoder.encode("\nendstream"),
    ]);
  };
  const catalog = reserve();
  const tree = reserve();
  const resources = [];
  for (const [index, font] of fonts.entries()) {
    const tag = String.fromCharCode(
      ...Array.from(
        { length: 6 },
        (_, at) => 65 + (Math.floor(index / 26 ** at) % 26),
      ),
    );
    const name = `${tag}+${font.face.name}`;
    if (!font.glyphs.length) continue;
    if (font.glyphs.length > 65000)
      throw new Error("Too many distinct clusters");
    const bounds = font.bounds.map((value) =>
      Math.max(-32000, Math.min(32000, value)),
    );
    const file = await stream(
      "/Subtype/CIDFontType0C",
      buildCff(
        name,
        font.glyphs.map(({ data }) => data),
        bounds,
      ),
    );
    const descriptor = add(
      `<</Type/FontDescriptor/FontName/${name}/Flags 4/FontBBox[${bounds.join(" ")}]/ItalicAngle 0/Ascent ${Math.round(Math.min(font.face.ascender, 1) * 1000)}/Descent ${Math.round(font.face.descender * 1000)}/CapHeight 720/StemV 80/FontFile3 ${file} 0 R>>`,
    );
    const widths = font.glyphs.map(({ width }) => number(width)).join(" ");
    const descendant = add(
      `<</Type/Font/Subtype/CIDFontType0/BaseFont/${name}/CIDSystemInfo<</Registry(Adobe)/Ordering(Identity)/Supplement 0>>/FontDescriptor ${descriptor} 0 R/DW 0/W[1[${widths}]]>>`,
    );
    const blocks = [];
    for (let at = 0; at < font.glyphs.length; at += 100) {
      const part = font.glyphs.slice(at, at + 100);
      blocks.push(
        `${part.length} beginbfchar\n${part
          .map(
            ({ cid, text }) =>
              `<${cid.toString(16).padStart(4, "0")}> <${utf16(text)}>`,
          )
          .join("\n")}\nendbfchar`,
      );
    }
    const unicode = await stream(
      "",
      encoder.encode(
        `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo <</Registry (Adobe) /Ordering (UCS) /Supplement 0>> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n${blocks.join("\n")}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`,
      ),
    );
    const id = add(
      `<</Type/Font/Subtype/Type0/BaseFont/${name}/Encoding/Identity-H/DescendantFonts[${descendant} 0 R]/ToUnicode ${unicode} 0 R>>`,
    );
    resources.push(`/${font.resource} ${id} 0 R`);
  }
  const ids = pages.map(reserve);
  for (const [index, page] of pages.entries()) {
    const content = await stream("", encoder.encode(page.content));
    const annotations = page.links.map(({ link, x0, y0, x1, y1 }) => {
      const uri = job.links[link].replace(/[\\()]/g, "\\$&");
      return add(
        `<</Type/Annot/Subtype/Link/Border[0 0 0]/Rect[${[x0, y0, x1, y1].map(number).join(" ")}]/A<</Type/Action/S/URI/URI(${uri})>>>>`,
      );
    });
    set(
      ids[index],
      `<</Type/Page/Parent ${tree} 0 R/MediaBox[0 0 ${number(job.page.width)} ${number(job.page.height)}]/Resources<</Font<<${resources.join("")}>>>>/Contents ${content} 0 R${annotations.length ? `/Annots[${annotations.map((id) => `${id} 0 R`).join(" ")}]` : ""}>>`,
    );
  }
  set(
    tree,
    `<</Type/Pages/Count ${ids.length}/Kids[${ids.map((id) => `${id} 0 R`).join(" ")}]>>`,
  );
  let outlineRoot;
  if (outlines.length) {
    outlineRoot = reserve();
    const entries = outlines.map(reserve);
    for (const [index, { title, page, y }] of outlines.entries())
      set(
        entries[index],
        `<</Title<FEFF${utf16(title)}>/Parent ${outlineRoot} 0 R/Dest[${ids[page]} 0 R/XYZ null ${number(y)} null]${index ? `/Prev ${entries[index - 1]} 0 R` : ""}${entries[index + 1] ? `/Next ${entries[index + 1]} 0 R` : ""}>>`,
      );
    set(
      outlineRoot,
      `<</Type/Outlines/Count ${entries.length}/First ${entries[0]} 0 R/Last ${entries.at(-1)} 0 R>>`,
    );
  }
  const { title, author, subject, language } = job.metadata;
  const info = add(
    `<</Title<FEFF${utf16(title)}>/Author<FEFF${utf16(author)}>${subject ? `/Subject<FEFF${utf16(subject)}>` : ""}/Producer(Verso DVI proof exporter 1)>>`,
  );
  set(
    catalog,
    `<</Type/Catalog/Pages ${tree} 0 R/Lang(${language})/ViewerPreferences<</DisplayDocTitle true${job.page.mirrored ? "/Direction/R2L" : ""}>>${outlineRoot ? `/Outlines ${outlineRoot} 0 R` : ""}>>`,
  );
  const chunks = [encoder.encode("%PDF-1.7\n%âãÏÓ\n")];
  let length = chunks[0].length;
  const push = (chunk) => {
    chunks.push(chunk);
    length += chunk.length;
  };
  const offsets = [];
  for (let id = 1; id < objects.length; id++) {
    offsets.push(length);
    push(encoder.encode(`${id} 0 obj\n`));
    for (const part of objects[id]) push(part);
    push(encoder.encode("\nendobj\n"));
  }
  const start = length;
  push(
    encoder.encode(
      `xref\n0 ${objects.length}\n0000000000 65535 f \n${offsets
        .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
        .join(
          "",
        )}trailer\n<</Size ${objects.length}/Root ${catalog} 0 R/Info ${info} 0 R>>\nstartxref\n${start}\n%%EOF\n`,
    ),
  );
  const result = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    result.set(chunk, at);
    at += chunk.length;
  }
  return result;
}

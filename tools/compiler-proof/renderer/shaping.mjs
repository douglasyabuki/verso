import bidiFactory from "bidi-js";
import * as hb from "harfbuzzjs";

import { lineBreakOffsets } from "./linebreak.mjs";
import { scriptGraphemes } from "./repertoire.mjs";

const bidi = bidiFactory();
const spacePattern = /^[ \t\n ]+$/u;

/** A pinned face: static bytes or one named instance of a variable pack. */
export class ProofFace {
  constructor(name, source, weight) {
    this.name = name;
    this.face = source instanceof hb.Face ? source : ProofFace.load(source);
    this.font = new hb.Font(this.face);
    if (weight) this.font.setVariations([new hb.Variation("wght", weight)]);
    this.upem = this.face.upem;
    this.outlines = new Map();
    const extents = this.font.hExtents();
    this.ascender = extents.ascender / this.upem;
    this.descender = extents.descender / this.upem;
    this.space =
      this.font.glyphHAdvance(this.font.nominalGlyph(32) ?? 0) / this.upem;
  }

  /** One copy of a variable pack serves every named instance. */
  static load(bytes) {
    return new hb.Face(new hb.Blob(bytes));
  }

  has(codePoint) {
    return Boolean(this.font.nominalGlyph(codePoint));
  }

  /** Painted box in em, or null for a blank glyph. */
  ink(glyph) {
    const extents = this.font.glyphExtents(glyph);
    if (!extents || !extents.width || !extents.height) return null;
    const { xBearing, yBearing, width, height } = extents;
    return [xBearing, yBearing + height, xBearing + width, yBearing].map(
      (value) => value / this.upem,
    );
  }

  /** Outline commands in 1/1000 em. */
  outline(glyph) {
    let commands = this.outlines.get(glyph);
    if (!commands) {
      commands = parsePath(this.font.glyphToPath(glyph), 1000 / this.upem);
      this.outlines.set(glyph, commands);
    }
    return commands;
  }
}

function parsePath(path, scale) {
  const commands = [];
  let x = 0;
  let y = 0;
  for (const [, type, values] of path.matchAll(/([MLQCZ])([^MLQCZ]*)/g)) {
    const numbers = (values.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(
      (value) => Number(value) * scale,
    );
    if (type === "Q") {
      const [cx, cy, ex, ey] = numbers;
      commands.push([
        "C",
        x + (2 / 3) * (cx - x),
        y + (2 / 3) * (cy - y),
        ex + (2 / 3) * (cx - ex),
        ey + (2 / 3) * (cy - ey),
        ex,
        ey,
      ]);
    } else commands.push([type, ...numbers]);
    if (type !== "Z") [x, y] = numbers.slice(-2);
  }
  return commands;
}

const tags = {
  arabic: ["Arab", "ar"],
  latin: ["Latn", "en"],
  sc: ["Hani", "zh-Hans"],
  tc: ["Hani", "zh-Hant"],
  jp: ["Hani", "ja"],
  kr: ["Hang", "ko"],
};

/** Shape one atom with its paragraph as context, so joins survive style spans. */
export function shapeAtom(face, text, atom) {
  const buffer = new hb.Buffer();
  buffer.addText(text, atom.start, atom.end - atom.start);
  buffer.setDirection(atom.rtl ? hb.Direction.RTL : hb.Direction.LTR);
  const value = text.slice(atom.start, atom.end);
  const script =
    atom.script === "latin" && /\p{Script=Cyrillic}/u.test(value)
      ? "Cyrl"
      : /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(value)
        ? "Kana"
        : (tags[atom.script] ?? tags.latin)[0];
  buffer.setScript(script);
  buffer.setLanguage((tags[atom.script] ?? tags.latin)[1]);
  buffer.setClusterLevel(hb.ClusterLevel.MONOTONE_GRAPHEMES);
  hb.shape(face.font, buffer, [
    new hb.Feature("liga", 0),
    new hb.Feature("dlig", 0),
  ]);
  const scale = 1 / face.upem;
  const infos = buffer.getGlyphInfos();
  const positions = buffer.getGlyphPositions();
  const clusters = new Map();
  let pen = 0;
  for (const [index, { codepoint, cluster }] of infos.entries()) {
    if (codepoint === 0)
      throw new Error(`No glyph for ${JSON.stringify(value)} in ${face.name}`);
    const { xAdvance, xOffset, yOffset } = positions[index];
    const entry = clusters.get(cluster) ?? {
      start: cluster,
      x: pen,
      advance: 0,
      glyphs: [],
    };
    entry.glyphs.push({
      glyph: codepoint,
      x: pen + xOffset * scale - entry.x,
      y: yOffset * scale,
    });
    entry.advance += xAdvance * scale;
    pen += xAdvance * scale;
    clusters.set(cluster, entry);
  }
  const ordered = [...clusters.values()].sort((a, b) => a.start - b.start);
  for (const [index, entry] of ordered.entries())
    entry.text = text.slice(entry.start, ordered[index + 1]?.start ?? atom.end);
  let top = 0;
  let bottom = 0;
  for (const { glyphs } of ordered)
    for (const { glyph, y } of glyphs) {
      const extents = face.font.glyphExtents(glyph);
      if (!extents) continue;
      top = Math.max(top, y + extents.yBearing * scale);
      bottom = Math.min(
        bottom,
        y + (extents.yBearing + extents.height) * scale,
      );
    }
  return { clusters: ordered, width: pen, top, bottom };
}

/** Resolve direction, breaks, and faces across a whole field, then split it into
 * unbreakable atoms. Spans only add style boundaries; they never hide a break.
 * A field is isolated from neighboring fields, like a Unicode isolate. */
export function itemize(
  value,
  { direction, form, supports, extraBreaks, spans = [] },
) {
  const text = value.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/gu, " ");
  const { levels, paragraphs } = bidi.getEmbeddingLevels(
    text,
    direction === "auto" ? undefined : direction,
  );
  const base =
    direction === "auto"
      ? (paragraphs[0]?.level ?? 0)
      : direction === "rtl"
        ? 1
        : 0;
  const breaks = new Set(lineBreakOffsets(text));
  // An unlabeled URL may wrap after its delimiters, as in the current template.
  if (extraBreaks) {
    let offset = 0;
    for (const char of text) {
      offset += char.length;
      if (extraBreaks.test(char)) breaks.add(offset);
    }
  }
  const styleAt = (index) =>
    spans.findIndex(({ start, end }) => index >= start && index < end);
  const items = scriptGraphemes(text, form, supports);
  const parts = [];
  for (const { index, segment, script } of items) {
    const end = index + segment.length;
    const space = spacePattern.test(segment);
    const level = levels[index];
    const style = styleAt(index);
    const arabicNumber = level % 2 === 0 && /[٠-٩٫٬]/u.test(segment);
    const last = parts.at(-1);
    if (space) {
      if (last?.space) last.end = end;
      else parts.push({ space: true, start: index, end, breaks: false });
      parts.at(-1).breaks = breaks.has(end);
      parts.at(-1).fixed = !breaks.has(end) && / /u.test(segment);
      parts.at(-1).newline ||= /\n/u.test(segment);
      continue;
    }
    if (
      last &&
      !last.space &&
      last.level === level &&
      last.script === script &&
      last.style === style &&
      last.arabicNumber === arabicNumber &&
      !breaks.has(index)
    )
      last.end = end;
    else
      parts.push({
        start: index,
        end,
        level,
        script,
        style,
        arabicNumber,
        rtl: level % 2 === 1,
        breakBefore: breaks.has(index),
      });
  }
  // ASCII separators between Arabic-Indic digits resolve to the number's level.
  for (const [index, part] of parts.entries()) {
    const before = parts[index - 1];
    if (
      part.space ||
      !before ||
      before.space ||
      part.rtl ||
      before.rtl ||
      part.level !== before.level ||
      part.script !== before.script ||
      part.style !== before.style ||
      part.breakBefore ||
      part.arabicNumber === before.arabicNumber
    )
      continue;
    part.start = before.start;
    part.arabicNumber = true;
    part.breakBefore = before.breakBefore;
    before.merged = true;
  }
  return { text, base, parts: parts.filter(({ merged }) => !merged) };
}

export const harfBuzzVersion = () => hb.versionString();

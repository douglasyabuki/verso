import { itemize, shapeAtom } from "./shaping.mjs";

const command = String.raw;
const millimeters = 72 / 25.4;
const styles = ["r", "b", "k", "ri", "bi", "ki"];
const extraWeightStyles = { "extra-light": "el", light: "l", semibold: "sb" };
const graphemes = new Intl.Segmenter("und", { granularity: "grapheme" });
const paper = { a4: [210, 297], letter: [215.9, 279.4] };

export function pageSize(name) {
  const [width, height] = paper[name];
  return { width: width * millimeters, height: height * millimeters };
}

/** Macros shared by every document. Boxes carry measured extents; TeX breaks
 * and places them without loading the script fonts. */
export const preamble = command`
\makeatletter
\TeXXeTstate=1
\def\V@style#1{\csname VS@#1\endcsname}
\@namedef{VS@mn}{r}\@namedef{VS@mit}{ri}\@namedef{VS@msl}{ri}
\@namedef{VS@bn}{b}\@namedef{VS@bit}{bi}\@namedef{VS@bsl}{bi}
\@namedef{VS@bxn}{b}\@namedef{VS@bxit}{bi}\@namedef{VS@bxsl}{bi}
\@namedef{VS@kn}{k}\@namedef{VS@kit}{ki}\@namedef{VS@ksl}{ki}
\@namedef{VS@eln}{el}\@namedef{VS@ln}{l}\@namedef{VS@sbn}{sb}
\DeclareRobustCommand\VA[2]{\leavevmode\edef\V@face{\V@style{\f@series\f@shape}}%
  \edef\V@metric{\csname VM@#2\ifcsname VM@#2\endcsname\else @\V@face\fi\endcsname}\expandafter\V@box\V@metric{#1}}
\def\V@box#1#2#3#4{\hbox to#1\dimexpr\f@size pt\relax{\vrule width0pt height#2\dimexpr\f@size pt\relax depth#3\dimexpr\f@size pt\relax\special{verso:#4:\V@face:\f@size}\hss}}
\def\VB{\penalty50\relax}
\def\VJ{\penalty0\hskip0pt plus.06em\relax}
\def\VN{\nobreak\space}
\tracinglostchars=2 \hyphenpenalty=10000 \exhyphenpenalty=10000
\emergencystretch=3em
\lineskiplimit=0pt \lineskip=0.6pt
\makeatother`;

/** Collect typed text and emit only trusted TeX. No user character reaches TeX. */
export class DocumentJob {
  constructor({ language, form, direction, page, metadata, faces, iconFace }) {
    this.language = language;
    this.form = form;
    this.direction = direction;
    this.page = { ...page, mirrored: direction === "rtl" };
    this.metadata = { ...metadata, language };
    this.faces = faces;
    this.iconFace = iconFace;
    this.atoms = [];
    this.links = [];
    this.outlines = [];
    this.metrics = new Map();
    this.fields = 0;
  }

  face(script, style) {
    // Arabic and CJK emphasis stays upright and moves one weight up.
    const upright = style.endsWith("i")
      ? { r: "b", b: "k", k: "k" }[style[0]]
      : style;
    const weight =
      script === "arabic" && (upright === "el" || upright === "l")
        ? "r"
        : upright;
    const face =
      script === "latin"
        ? this.faces.latin[style]
        : this.faces[script]?.[weight];
    if (!face) throw new Error(`Missing font pack for ${script}`);
    return face;
  }

  shape(atom, style) {
    atom.shaped ??= {};
    if (atom.icon) {
      atom.shaped.icon ??= {
        face: this.iconFace(atom.icon),
        ...shapeAtom(this.iconFace(atom.icon), atom.text, atom),
      };
      return atom.shaped.icon;
    }
    if (!atom.shaped[style]) {
      const face = this.face(atom.script, style);
      atom.shaped[style] = { face, ...shapeAtom(face, atom.text, atom) };
    }
    return atom.shaped[style];
  }

  /** Register one measured atom and return its metric key. */
  metric(atom, id, extraStyle) {
    const value = atom.text.slice(atom.start, atom.end);
    const key =
      atom.script === "arabic"
        ? `a${id}`
        : `${atom.script}|${atom.rtl}|${extraStyle ?? ""}|${value}`;
    const known = this.metrics.get(key);
    if (known) return known.id;
    const entry = { id: this.metrics.size, values: {} };
    for (const style of extraStyle ? [extraStyle] : styles) {
      const { width, top, bottom } = this.shape(atom, style);
      entry.values[style] = [width, top, -bottom].map((v) => v.toFixed(5));
    }
    this.metrics.set(key, entry);
    return entry.id;
  }

  /** Register one decorative glyph with an optional PDF link. */
  icon(name, codePoint, link) {
    const text = String.fromCodePoint(codePoint);
    const id = this.atoms.length;
    const atom = {
      text,
      start: 0,
      end: text.length,
      script: name,
      icon: name,
      link,
      rtl: false,
      // Contact rows and list labels set icons in the page direction.
      reversed: false,
    };
    this.atoms.push(atom);
    return `\\VA{${id}}{${this.metric(atom, id)}}`;
  }

  link(url) {
    this.links.push(url);
    return this.links.length - 1;
  }

  /** Encode one literal field. Spans carry structured emphasis and links. */
  text(value, options = {}) {
    if (!value) return "";
    // The established styles can be selected by TeX context. New upright
    // weights are explicit and only need their own metrics.
    const extraStyle = extraWeightStyles[options.weight];
    const paragraph = options.paragraph ?? this.direction;
    const direction = options.direction ?? "auto";
    const { text, base, parts } = itemize(value, {
      direction,
      form: this.form,
      spans: options.spans,
      extraBreaks: options.breakUrl ? /[/@.?&=_-]/ : undefined,
      supports: (script, code) => this.face(script, "r").has(code),
    });
    const field = this.fields++;
    const pageParity = this.page.mirrored ? 1 : 0;
    let level = paragraph === "rtl" ? 1 : 0;
    if (level < pageParity) level += 2;
    const start = level;
    const shift =
      base % 2 === level % 2
        ? level - base
        : level < base
          ? base - base
          : level + 1 - base;
    const out = [];
    const opened = [];
    const enter = (target) => {
      while (level > target) {
        out.push(opened.pop() === "R" ? "\\endR{}" : "\\endL{}");
        level--;
      }
      while (level < target) {
        level++;
        const side = level % 2 === pageParity ? "L" : "R";
        opened.push(side);
        out.push(`\\begin${side}{}`);
      }
    };
    const linkStyles = new Map();
    for (const [index, part] of parts.entries()) {
      if (part.space) {
        const before = parts[index - 1];
        const after = parts[index + 1];
        if (!before || !after) continue;
        if (part.newline) {
          enter(start);
          out.push(options.segments ? " " : "\\newline{}");
          options.segments?.push({ kind: "space", body: "\\space{}" });
          continue;
        }
        enter(Math.min(before.level, after.level) + shift);
        const breakable = part.breaks && !part.fixed;
        out.push(breakable ? " " : "\\VN{}");
        options.segments?.push(
          breakable
            ? { kind: "space", body: "\\space{}" }
            : { kind: "measure", body: "\\VN{}" },
        );
        continue;
      }
      const previous = parts[index - 1];
      const target = part.level + shift;
      if (part.breakBefore && previous && !previous.space) {
        enter(Math.min(previous.level, part.level) + shift);
        out.push(
          part.script === "latin" || part.script === "arabic"
            ? "\\VB{}"
            : "\\VJ{}",
        );
        options.segments?.push({ kind: "boundary" });
      } else if (options.segments && previous && !previous.space) {
        out.push("\\VersoEntryBreak{}");
      }
      enter(target);
      const span = part.style >= 0 ? options.spans[part.style] : undefined;
      const url = span?.url ?? options.url;
      let link = options.linkId;
      if (url) {
        const key = span?.url ? (span.linkRun ?? part.style) : "field";
        if (!linkStyles.has(key)) linkStyles.set(key, this.link(url));
        link = linkStyles.get(key);
      }
      const mark = options.marks?.find(([, word]) => {
        const at = text.indexOf(word);
        return at >= 0 && part.start < at + word.length && part.end > at;
      });
      const hex = mark ? mark[2] : options.color?.slice(1);
      const id = this.atoms.length;
      const atom = {
        text,
        start: part.start,
        end: part.end,
        field,
        rtl: part.rtl,
        script: part.script,
        arabicNumber: part.arabicNumber,
        numericFooter: options.numericFooter,
        // TeX--XeT sets a box's contents from its right edge in an R segment.
        reversed: target % 2 !== pageParity,
        spaceAfter: Boolean(parts[index + 1]?.space),
        contact: options.contact === true,
        link,
        // Header contacts never take the link color.
        ownColor: options.ownColor === true,
        color: hex
          ? `${hex
              .match(/../g)
              .map((hex) => (parseInt(hex, 16) / 255).toFixed(4))
              .join(" ")} rg`
          : undefined,
      };
      this.atoms.push(atom);
      const box = `\\VA{${id}}{${this.metric(atom, id, extraStyle)}}`;
      const italic = span?.italic ?? options.italic;
      const style = `${span?.bold ? "\\bfseries" : ""}${italic ? "\\itshape" : ""}`;
      let body = box;
      let measure = [box];
      if (options.segments && part.end - part.start > 1) {
        const width = Math.max(
          ...(extraStyle ? [extraStyle] : ["r", "b", "k"]).map(
            (style) => this.shape(atom, style).width,
          ),
        );
        // Ordinary breaks preserve the original shaped token. The alternate
        // boxes are used only when its group has an oversized unbreakable span.
        if (width > 12) {
          const alternate = [
            ...graphemes.segment(text.slice(part.start, part.end)),
          ].map(({ index, segment }) => {
            const fragment = {
              ...atom,
              shaped: undefined,
              start: part.start + index,
              end: part.start + index + segment.length,
              spaceAfter:
                atom.spaceAfter &&
                part.start + index + segment.length === part.end,
            };
            const id = this.atoms.push(fragment) - 1;
            return `\\VA{${id}}{${this.metric(fragment, id, extraStyle)}}`;
          });
          body = `\\ifVersoEntryEmergency ${alternate.join("\\VersoEntryBreak{}")}\\else${box}\\fi`;
          // Measure extremely long tokens in fragments to stay inside TeX's
          // dimension limit. These tokens already require emergency breaks.
          if (width > 500) measure = alternate;
        }
      }
      out.push(style ? `{${style}${body}}` : body);
      if (options.segments)
        for (const box of measure)
          options.segments.push({
            kind: "measure",
            body: style ? `{${style}${box}}` : box,
          });
    }
    enter(start);
    return out.join("");
  }

  /** Put a paragraph in its own base direction and physical alignment. */
  paragraph(body, { direction = this.direction, align } = {}) {
    const physical = align ?? (direction === "rtl" ? "right" : "left");
    const start = this.page.mirrored ? "right" : "left";
    const alignment = physical === start ? "\\raggedright" : "\\raggedleft";
    const flipped = (direction === "rtl") !== this.page.mirrored;
    return flipped
      ? command`{${alignment}\noindent\beginR{}${body}\endR\par}`
      : command`{${alignment}\noindent ${body}\par}`;
  }

  definitions() {
    const lines = [];
    for (const { id, values } of this.metrics.values()) {
      const all = Object.values(values);
      const tallest = (at) =>
        Math.max(...all.map((value) => Number(value[at]))).toFixed(5);
      // Full-width glyphs advance alike in every weight, so one entry serves all.
      const shared = all.every(([width]) => width === all[0][0])
        ? { "": [all[0][0], tallest(1), tallest(2)] }
        : Object.fromEntries(
            Object.entries(values).map(([style, value]) => [
              `@${style}`,
              value,
            ]),
          );
      for (const [style, [width, top, bottom]] of Object.entries(shared))
        lines.push(
          command`\expandafter\def\csname VM@${id}${style}\endcsname{{${width}}{${top}}{${bottom}}}`,
        );
    }
    return command`\makeatletter${"\n"}${lines.join("\n")}${"\n"}\makeatother`;
  }
}

/** Empty metric files. TeX needs only the em, ex, and space of each face. */
export function metricFonts(family) {
  const shapes = {
    ExtraLight: "el}{n",
    Light: "l}{n",
    [family === "Inter" ? "SemiBold" : "Semibold"]: "sb}{n",
    Regular: "m}{n",
    Bold: "b}{n",
    Black: "k}{n",
    Italic: "m}{it",
    BoldItalic: "b}{it",
    BlackItalic: "k}{it",
  };
  return command`\DeclareFontFamily{T1}{verso}{\hyphenchar\font=-1}
${Object.entries(shapes)
  .map(
    ([suffix, shape]) =>
      command`\DeclareFontShape{T1}{verso}{${shape}}{<->verso-${family}-${suffix}}{}`,
  )
  .join("\n")}
\renewcommand\encodingdefault{T1}
\renewcommand\rmdefault{verso}
\renewcommand\sfdefault{verso}
\renewcommand\bfdefault{b}
\fontencoding{T1}\fontfamily{verso}\selectfont
\newcommand{\versoblack}{\fontseries{k}\selectfont}
\newcommand{\versoextralight}{\fontseries{el}\selectfont}
\newcommand{\versolight}{\fontseries{l}\selectfont}
\newcommand{\versosemibold}{\fontseries{sb}\selectfont}`;
}

const weight = {
  regular: "",
  bold: "\\fontseries{b}\\selectfont ",
  heavy: "\\fontseries{k}\\selectfont ",
};

/** Build the shared candidate fixture as TeX. */
export function fixtureSource(job, fixture) {
  const margins = job.page.mirrored ? [21, 24] : [24, 21];
  const blocks = fixture.blocks.map((block) => {
    const body = job.text(block.text, {
      direction: block.dir,
      paragraph: block.dir,
      url: block.url,
      italic: block.italic,
      marks: block.marks,
    });
    const before = block.before ? command`\vspace*{${block.before}mm}` : "";
    const measure = block.width
      ? command`\hsize=${block.width}mm\linewidth=\hsize `
      : "";
    return command`${before}{${measure}${weight[block.weight ?? "regular"]}${job.paragraph(body, { direction: block.dir, align: block.align })}}`;
  });
  return command`\documentclass[11pt,a4paper]{article}
\usepackage[left=${margins[0]}mm,right=${margins[1]}mm,top=20mm,bottom=20mm]{geometry}
${metricFonts("Inter")}
${preamble}
\pagestyle{empty}
\setlength{\parindent}{0pt}
${job.definitions()}
\begin{document}
\fontsize{14}{20}\selectfont
${blocks.join("\n")}
\end{document}
`;
}

/** XeTeX, LuaTeX, and Typst candidate sources generated from the fixtures. */
import { escapeLatex, escapeLatexUrl } from "../../../lib/output/encoding.ts";
import { lineBreakOffsets } from "../renderer/linebreak.mjs";
import { faceRuns, targetColors } from "./fixtures.mjs";

const command = String.raw;

function latexText(text) {
  return escapeLatex(text).replaceAll("`", "\\textasciigrave{}");
}

function utf16PdfHex(text) {
  return `<FEFF${Buffer.from(text, "utf16le").swap16().toString("hex")}>`;
}

function cjkLatex(text) {
  return lineBreakOffsets(text)
    .map((end, index, offsets) =>
      // A TeX glue space is too narrow for some readers to infer between Hangul
      // glyphs. Emit the font's space glyph so it also survives extraction.
      latexText(text.slice(offsets[index - 1] ?? 0, end)).replaceAll(
        " ",
        "\\char32{}",
      ),
    )
    .join("\\allowbreak{}");
}

/** Split a block's text around its target words, for the geometry twin. */
function coloredSegments(block, marked, text = block.text) {
  const remaining = new Map();
  for (const [, word, color] of marked ? targetColors(block) : [])
    if (!remaining.has(word)) remaining.set(word, color);
  const segments = [];
  let rest = text;
  while (rest) {
    const [next] = [...remaining]
      .map(([word, color]) => ({ index: rest.indexOf(word), word, color }))
      .filter(({ index }) => index >= 0)
      .sort((left, right) => left.index - right.index);
    if (!next) break;
    if (next.index) segments.push([rest.slice(0, next.index), "000000"]);
    segments.push([next.word, next.color]);
    rest = rest.slice(next.index + next.word.length);
    remaining.delete(next.word);
  }
  return rest ? [...segments, [rest, "000000"]] : segments;
}

function colored(text, block, marked, encode) {
  return coloredSegments(block, marked, text)
    .map(([value, color]) =>
      color === "000000"
        ? encode(value)
        : command`\textcolor[HTML]{${color}}{${encode(value)}}`,
    )
    .join("");
}

function paragraph(block, body) {
  const wrapped = block.url
    ? command`\href{${escapeLatexUrl(block.url)}}{${body}}`
    : body;
  const before = block.before ? command`\vspace*{${block.before}mm}` : "";
  return block.width
    ? command`${before}{\hsize=${block.width}mm\linewidth=\hsize ${wrapped}\par}`
    : command`${before}{${wrapped}\par}`;
}

const weight = {
  regular: "",
  bold: command`\bfseries `,
  heavy: command`\versoheavy `,
};

/** Current or SwiftLaTeX XeLaTeX with explicit TeX--XeT direction groups. */
export function xetexSource(fixture, marked = false) {
  const { tag, form, title, author, blocks } = fixture;
  const body = blocks.map((block) => {
    const style = weight[block.weight ?? "regular"];
    const runs = faceRuns(block, form).map(({ face, text }) => {
      const encode = face === "cjk" ? cjkLatex : latexText;
      const value = colored(text, block, marked, encode);
      // The regular CJK specimen also serves the weighted headings. Regional
      // weight coverage is measured separately with the font packs.
      const font = `${{ latin: "\\versolatin", arabic: "\\versoarabic", cjk: "\\versocjk" }[face]}${
        face === "cjk" ? "" : style
      }${block.italic && face === "latin" ? "\\itshape " : ""}`;
      if (face === "arabic" && block.dir === "ltr")
        return command`\beginR {${font} ${value}}\endR{}`;
      if (face === "latin" && block.dir === "rtl")
        return command`\beginL {${font} ${value}}\endL{}`;
      return `{${font} ${value}}`;
    });
    const joined = runs.join("");
    return paragraph(
      block,
      block.dir === "rtl"
        ? command`${block.align === "left" ? "\\raggedright" : "\\raggedleft"}\beginR ${joined}\endR`
        : command`\raggedright ${joined}`,
    );
  });
  const font = (family, name, options) =>
    command`\newfontfamily\verso${family}{${name}-Regular.otf}[BoldFont=${name}-Bold.otf,FontFace={x}{n}{${name}-Black.otf}${options}]`;
  return command`\documentclass[11pt,a4paper]{article}
\usepackage[left=24mm,right=21mm,top=20mm,bottom=20mm]{geometry}
\usepackage{fontspec}
\usepackage[xetex]{xcolor}
\usepackage[unicode,hidelinks,pdflang={${tag}}]{hyperref}
\setmainfont{Inter-Regular.otf}
${font("latin", "Inter", ",ItalicFont=Inter-Italic.otf")}
${font("arabic", "NotoSansArabic", ",Script=Arabic")}
${form ? command`\newfontfamily\versocjk{NotoSansCJK${form}-Regular.otf}` : ""}
\newcommand\versoheavy{\fontseries{x}\selectfont}
\TeXXeTstate=1
\XeTeXgenerateactualtext=1
\hyphenpenalty=10000 \exhyphenpenalty=10000
\emergencystretch=3em
\pagestyle{empty}
\setlength{\parindent}{0pt}
\begin{document}
\special{pdf:docinfo << /Title ${utf16PdfHex(title)} /Author ${utf16PdfHex(author)} >>}
\fontsize{14}{20}\selectfont
${body.join("\n")}
\end{document}
`;
}

/** Current LuaHBTeX with Babel's algorithmic bidi and HarfBuzz shaping. */
export function luatexSource(fixture, marked = false) {
  const { tag, form, title, author, blocks } = fixture;
  const language = tag.split("-")[0];
  const main = { ar: "arabic", en: "english", ru: "russian" }[language];
  const body = blocks.map((block) => {
    const style = weight[block.weight ?? "regular"];
    const value = faceRuns(block, form)
      .map(({ face, text }) =>
        face === "cjk"
          ? `{\\versocjk ${colored(text, block, marked, cjkLatex)}}`
          : `${style}${block.italic ? "\\itshape " : ""}${colored(text, block, marked, latexText)}`,
      )
      .join("");
    const locale = block.dir === "rtl" ? "arabic" : "english";
    const align =
      block.dir === "rtl"
        ? block.align === "left"
          ? "\\raggedleft"
          : "\\raggedright"
        : "\\raggedright";
    return paragraph(
      block,
      command`\selectlanguage{${locale}}${align} ${value}`,
    );
  });
  return command`\documentclass[11pt,a4paper]{article}
\usepackage[left=24mm,right=21mm,top=20mm,bottom=20mm]{geometry}
\usepackage[bidi=basic]{babel}
\babelprovide[import,onchar=ids fonts]{arabic}
\babelprovide[import${main === "english" || !main || main === "arabic" ? ",main" : ""}]{english}
\usepackage{fontspec}
\usepackage{xcolor}
\babelfont{rm}[Renderer=HarfBuzz,Extension=.otf,UprightFont=*-Regular,BoldFont=*-Bold,ItalicFont=*-Italic,FontFace={x}{n}{*-Black}]{Inter}
\babelfont[arabic]{rm}[Renderer=HarfBuzz,Extension=.otf,UprightFont=*-Regular,BoldFont=*-Bold,ItalicFont=*-Regular,FontFace={x}{n}{*-Black}]{NotoSansArabic}
${form ? command`\newfontfamily\versocjk{NotoSansCJK${form}-Regular.otf}[Renderer=HarfBuzz]` : ""}
\newcommand\versoheavy{\fontseries{x}\selectfont}
\usepackage[unicode,hidelinks]{hyperref}
\makeatletter\let\PDF@FinishDoc\relax\makeatother
\pdfextension catalog{/Lang (${tag})}
\hyphenpenalty=10000 \exhyphenpenalty=10000
\emergencystretch=3em
\pagestyle{empty}
\setlength{\parindent}{0pt}
\begin{document}
\pdfextension info{/Title ${utf16PdfHex(title)} /Author ${utf16PdfHex(author)}}
\fontsize{14}{20}\selectfont
${body.join("\n")}
\end{document}
`;
}

export const typstSource = command`#let content = json(bytes(sys.inputs.at("content")))
#set page(paper: "a4", margin: (left: 24mm, right: 21mm, top: 20mm, bottom: 20mm))
#set document(title: content.title, author: (content.author,), date: none)
#let locale = content.tag.split("-")
#set text(font: content.fonts, lang: locale.first(), region: locale.last(), size: 14pt, hyphenate: false)
#let weights = (regular: "regular", bold: "bold", heavy: "black")
#for block in content.blocks {
  if "before" in block { v(block.before * 1mm, weak: false) }
  let body = text(
    dir: if block.dir == "rtl" { rtl } else { ltr },
    weight: weights.at(block.at("weight", default: "regular")),
    style: if block.at("italic", default: false) { "italic" } else { "normal" },
    for (value, fill) in block.segments { text(fill: rgb(fill), value) },
  )
  let body = if "url" in block { link(block.url, body) } else { body }
  let side = if block.dir == "rtl" and block.at("align", default: none) != "left" { right } else { left }
  let body = if "width" in block { box(width: block.width * 1mm, par(body)) } else { body }
  std.block(align(side, body))
}
`;

/** The JSON input for the Typst source: blocks with colored segments (marked
 * selection targets when `marked`), metadata, and the font fallback list. */
export function typstInput(fixture, marked = false) {
  const { title, author, tag, form } = fixture;
  return {
    blocks: fixture.blocks.map((block) => ({
      ...block,
      segments: coloredSegments(block, marked),
    })),
    title,
    author,
    tag,
    fonts: [
      "Inter",
      "Noto Sans Arabic",
      ...(form ? [`Noto Sans CJK ${form.toUpperCase()}`] : []),
    ],
  };
}

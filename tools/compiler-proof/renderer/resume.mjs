import bidiFactory from "bidi-js";

import { coloredField, fieldColorCommand } from "@/lib/output/field-color";
import { renderTemplate, weightCommands } from "@/lib/output/template";
import { urlError } from "@/lib/url-validation";

import { DocumentJob, metricFonts, pageSize, preamble } from "./document.mjs";

const command = String.raw;
const fontNames = {
  inter: "Inter",
  "source-sans-3": "SourceSans3",
  "source-serif-4": "SourceSerif4",
};
const digits = {
  arabic: (value) =>
    value.replace(/\d/g, (digit) => String.fromCharCode(0x660 + Number(digit))),
};
const solid = "FontAwesome5Free-Solid-900";
const icons = {
  email: [solid, 0xf0e0],
  phone: [solid, 0xf095],
  place: [solid, 0xf3c5],
  link: [solid, 0xf0c1],
};
const tokens = {
  name: "VERSONAMETOKEN",
  page: "VERSOPAGETOKEN",
  of: "VERSOOFTOKEN",
};

// Measure the actual shaped boxes at the current font size and line width.
// Keep each contact intact while it fits. An oversized contact can still break
// at its paragraph's existing word or URL boundaries.
const contactLineCommands = command`
\newbox\VersoContactLine
\newbox\VersoContactBox
\newdimen\VersoContactSeparatorWidth
\newcount\VersoContactCount
\newif\ifVersoSpreadContacts
\def\VersoContactFlush{%
  \ifnum\VersoContactCount>0
    \noindent
    \ifVersoSpreadContacts
      \ifnum\VersoContactCount>1
        \hbox to\linewidth{\unhbox\VersoContactLine}%
      \else\box\VersoContactLine\fi
    \else\box\VersoContactLine\fi
    \par
    \VersoContactCount=0\relax
  \fi
}
\def\VersoContactParagraph#1{\VersoContactFlush\noindent#1\par}
\def\VersoContactItem#1{%
  \setbox\VersoContactBox=\hbox{#1}%
  \ifdim\wd\VersoContactBox>\linewidth
    \VersoContactParagraph{#1}%
  \else
    \ifnum\VersoContactCount>0
      \ifdim\dimexpr\wd\VersoContactLine+\VersoContactSeparatorWidth+\wd\VersoContactBox\relax>\linewidth
        \VersoContactFlush
      \fi
    \fi
    \setbox\VersoContactLine=\hbox{%
      \ifnum\VersoContactCount>0
        \unhbox\VersoContactLine\VersoContactSeparator
      \fi
      \box\VersoContactBox}%
    \advance\VersoContactCount by 1\relax
  \fi
}
\def\VersoContactRow#1{%
  \begingroup
  \parskip=0pt\relax
  \VersoContactCount=0\relax
  \setbox\VersoContactLine=\hbox{\VersoContactSeparator}%
  \VersoContactSeparatorWidth=\wd\VersoContactLine
  #1\VersoContactFlush
  \endgroup
}`;

// Keep whole links in a line box. Oversized links use the same measured word
// boundaries and emergency grapheme breaks as custom entry fields.
const entryLinkCommands = command`
\newbox\VersoLinkLine
\newbox\VersoLinkBox
\newdimen\VersoLinkSpace
\def\VersoLinkFlush{%
  \ifvoid\VersoLinkLine\else\noindent\box\VersoLinkLine\par\fi}
\def\VersoLinkParagraph#1{%
  \VersoLinkFlush
  \begingroup
  \ifnum\VersoEntryMaxSpan>\numexpr\number\linewidth/16\relax\VersoEntryEmergencytrue\fi
  \noindent#1\par
  \endgroup}
\def\VersoLinkItem#1#2{%
  \VersoEntryMeasureGroup{#2}%
  % Avoid boxing a potentially huge URL or label before checking its width.
  \ifnum\VersoEntryNatural>\numexpr\number\dimexpr\linewidth+1pt\relax/16\relax
    \VersoLinkParagraph{#1}%
  \else
    \setbox\VersoLinkBox=\hbox{#1}%
    \ifdim\wd\VersoLinkBox>\linewidth
      \VersoLinkParagraph{#1}%
    \else
      \ifdim\dimexpr\wd\VersoLinkLine+\VersoLinkSpace+\wd\VersoLinkBox\relax>\linewidth
        \VersoLinkFlush
      \fi
      \setbox\VersoLinkLine=\hbox{%
        \ifvoid\VersoLinkLine\else\unhbox\VersoLinkLine\hskip\VersoLinkSpace\relax\fi
        \box\VersoLinkBox}%
    \fi
  \fi}
% #1 is the gap between links on one line; empty uses one space.
\def\VersoLinkRow#1#2{%
  \begingroup
  \if\relax\detokenize{#1}\relax
    \setbox\VersoLinkBox=\hbox{\space}\VersoLinkSpace=\wd\VersoLinkBox
  \else
    \VersoLinkSpace=#1\relax
  \fi
  #2\VersoLinkFlush
  \endgroup}`;

// TeX measures the boxes with the same NFSS styles and spacing used to place
// them. Coordinates stay in logical order on the mirrored DVI page.
const entryRowCommands = command`
\newbox\VersoEntryMeasureBox
\newbox\VersoEntryStartBox
\newbox\VersoEntryEndBox
\newbox\VersoEntryPairBox
\newdimen\VersoEntryStartWidth
\newdimen\VersoEntryEndWidth
\newdimen\VersoEntryLongest
\newdimen\VersoEntryMinimum
\newdimen\VersoEntryRoom
\newdimen\VersoEntryNeeded
\newdimen\VersoEntryGap
\newcount\VersoEntrySpan
\newcount\VersoEntryNatural
\newcount\VersoEntryMaxSpan
\newcount\VersoEntryStartNatural
\newcount\VersoEntryEndNatural
\newcount\VersoEntryLineLimit
\newif\ifVersoEntryEmergency
\def\VersoEntryBreak{\ifVersoEntryEmergency\penalty9000\relax\fi}
\def\VersoEntryMeasure#1{%
  \setbox\VersoEntryMeasureBox=\hbox{#1}%
  \advance\VersoEntrySpan by \numexpr\number\wd\VersoEntryMeasureBox/16\relax}
\def\VersoEntryBoundary{%
  \advance\VersoEntryNatural by \VersoEntrySpan
  \ifnum\VersoEntrySpan>\VersoEntryMaxSpan\VersoEntryMaxSpan=\VersoEntrySpan\fi
  \VersoEntrySpan=0\relax}
\def\VersoEntrySpace#1{%
  \VersoEntryBoundary\VersoEntryMeasure{#1}%
  \advance\VersoEntryNatural by \VersoEntrySpan
  \VersoEntrySpan=0\relax}
\def\VersoEntryMeasureGroup#1{%
  \VersoEntrySpan=0 \VersoEntryNatural=0 \VersoEntryMaxSpan=0
  #1\VersoEntryBoundary}
\def\VersoEntryLine#1#2{%
  \begingroup
  \ifcase#1\raggedright\or\centering\or\raggedleft\fi
  \noindent#2\par
  \endgroup}
\def\VersoEntrySingle#1#2#3{%
  \begingroup
  \VersoEntryMeasureGroup{#3}%
  \ifnum\VersoEntryMaxSpan>\numexpr\number\linewidth/16\relax\VersoEntryEmergencytrue\fi
  \VersoEntryLine{#1}{#2}%
  \endgroup}
\def\VersoEntryReserve#1#2#3{%
  \VersoEntryMeasureGroup{#3}%
  #2=\VersoEntryNatural
  \VersoEntryLineLimit=\numexpr\number\linewidth/16\relax
  #1=\linewidth
  \ifnum\VersoEntryNatural<\VersoEntryLineLimit
    #1=\dimexpr\VersoEntryNatural sp*16\relax
  \fi
  \VersoEntryLongest=\linewidth
  \ifnum\VersoEntryMaxSpan<\VersoEntryLineLimit
    \VersoEntryLongest=\dimexpr\VersoEntryMaxSpan sp*16\relax
  \fi
  \ifdim\VersoEntryLongest<12em\VersoEntryLongest=12em\fi
  \ifdim#1<\VersoEntryLongest\VersoEntryLongest=#1\fi
  \advance\VersoEntryRoom by -\VersoEntryLongest
  \advance#1 by -\VersoEntryLongest}
\def\VersoEntryAllocate#1#2{%
  \VersoEntryNeeded=#1%
  \ifdim\VersoEntryNeeded>\VersoEntryRoom\VersoEntryNeeded=\VersoEntryRoom\fi
  \advance\VersoEntryRoom by -\VersoEntryNeeded
  #1=\dimexpr#2-#1+\VersoEntryNeeded\relax}
\def\VersoEntryStack#1#2#3#4{%
  \VersoEntrySingle{0}{#1}{#2}\VersoEntrySingle{2}{#3}{#4}}
\def\VersoEntryPair#1#2#3#4{%
  \begingroup
  \VersoEntryGap=1em
  \VersoEntryRoom=\dimexpr\linewidth-\VersoEntryGap\relax
  \VersoEntryReserve\VersoEntryStartWidth\VersoEntryStartNatural{#2}%
  \VersoEntryMinimum=\VersoEntryLongest
  \VersoEntryReserve\VersoEntryEndWidth\VersoEntryEndNatural{#4}%
  \ifdim\VersoEntryRoom<0pt
    \VersoEntryStack{#1}{#2}{#3}{#4}%
  \else
    \ifnum\VersoEntryStartNatural>\VersoEntryEndNatural
      \VersoEntryAllocate\VersoEntryEndWidth{\dimexpr\VersoEntryEndWidth+\VersoEntryLongest\relax}%
      \VersoEntryAllocate\VersoEntryStartWidth{\dimexpr\VersoEntryStartWidth+\VersoEntryMinimum\relax}%
    \else
      \VersoEntryAllocate\VersoEntryStartWidth{\dimexpr\VersoEntryStartWidth+\VersoEntryMinimum\relax}%
      \VersoEntryAllocate\VersoEntryEndWidth{\dimexpr\VersoEntryEndWidth+\VersoEntryLongest\relax}%
    \fi
    \setbox\VersoEntryStartBox=\vtop{\hsize=\VersoEntryStartWidth\VersoEntryLine{0}{#1}}%
    \setbox\VersoEntryEndBox=\vtop{\hsize=\VersoEntryEndWidth\VersoEntryLine{2}{#3}}%
    \setbox\VersoEntryPairBox=\hbox to\linewidth{\box\VersoEntryStartBox\hfil\box\VersoEntryEndBox}%
    \ifdim\dimexpr\ht\VersoEntryPairBox+\dp\VersoEntryPairBox\relax>\textheight
      \VersoEntryStack{#1}{#2}{#3}{#4}%
    \else
      \noindent\box\VersoEntryPairBox\par
    \fi
  \fi
  \endgroup}
`;

// A protected block is set once in a box with the glue and depth it would
// meet in the page list, so a block that stays prints where normal flow puts
// it. It is placed whole on this page or at the top of the next, as one box
// whose list and heading penalties no longer offer breaks. A block taller
// than a page is set again in normal flow and named in the log.
const keepCommands = command`
\makeatletter
\newbox\VersoKeepBox
\newbox\VersoKeepTop
\newskip\VersoKeepSkip
\newdimen\VersoKeepDepth
\newdimen\VersoKeepNeed
\newif\ifVersoKeepInner\VersoKeepInnertrue
\def\VersoKeepEndDepth{0pt}
\def\VersoKeepMeasure{%
  \VersoKeepNeed=\dp\VersoKeepBox
  \advance\VersoKeepNeed-\maxdepth
  \ifdim\VersoKeepNeed<\z@\VersoKeepNeed=\z@\fi
  \advance\VersoKeepNeed\ht\VersoKeepBox}
\long\def\VersoKeep#1#2{\par
  \VersoKeepSkip=\lastskip
  \VersoKeepDepth=\prevdepth
  \penalty\@M
  \global\let\VersoKeepSavedNobreak\if@nobreak
  \global\let\VersoKeepSavedRemVS\ifRemVS
  \setbox\VersoKeepBox=\vbox{\hbox{}\penalty-\@M
    \vskip\VersoKeepSkip\prevdepth=\VersoKeepDepth\relax
    #2\par\xdef\VersoKeepEndDepth{\the\prevdepth}}%
  \let\VersoKeepNext\VersoKeepOverflow
  \VersoKeepMeasure
  \advance\VersoKeepNeed-\VersoKeepSkip
  \ifdim\pagegoal<\maxdimen
    \ifdim\dimexpr\pagetotal+\pagedepth+\VersoKeepNeed\relax>\pagegoal\else
      \let\VersoKeepNext\VersoKeepHere
    \fi
  \fi
  \ifx\VersoKeepNext\VersoKeepHere\else
    \splittopskip=\topskip
    \splitmaxdepth=\maxdepth
    \setbox\VersoKeepTop=\vsplit\VersoKeepBox to\z@
    \VersoKeepMeasure
    \ifdim\VersoKeepNeed>\vsize\else\let\VersoKeepNext\VersoKeepFresh\fi
  \fi
  \VersoKeepNext{#1}{#2}}
\long\def\VersoKeepHere#1#2{%
  \ifdim\VersoKeepSkip=\z@\else\vskip-\VersoKeepSkip\fi
  \nointerlineskip\box\VersoKeepBox
  \prevdepth=\VersoKeepEndDepth\relax}
\long\def\VersoKeepFresh#1#2{%
  \ifdim\pagegoal<\maxdimen\vfil\penalty-\@M\fi
  \nointerlineskip\box\VersoKeepBox
  \prevdepth=\VersoKeepEndDepth\relax}
\long\def\VersoKeepOverflow#1#2{%
  \global\let\if@nobreak\VersoKeepSavedNobreak
  \global\let\ifRemVS\VersoKeepSavedRemVS
  \typeout{verso-keep-overflow:#1}%
  \ifdim\VersoKeepSkip=\z@\else\vskip-\VersoKeepSkip\vskip\VersoKeepSkip\fi
  \global\VersoKeepInnertrue
  #2\par}
\long\def\VersoKeepPart#1#2{\ifVersoKeepInner
  \expandafter\@firstoftwo\else\expandafter\@secondoftwo\fi
  {\VersoKeep{#1}{#2}}{#2}}
\long\def\VersoKeepSection#1#2{\global\VersoKeepInnerfalse
  \VersoKeep{#1}{#2}\global\VersoKeepInnertrue}
\makeatother
`;

/** Reject anything the application's link validation rejects. */
function validLink(url) {
  const error = url ? urlError(url) : "Enter a complete link.";
  if (error) throw new Error(`Invalid link ${JSON.stringify(url)}. ${error}`);
  return url.replace(/[^\u0021-\u007e]/gu, encodeURIComponent);
}

const bidi = bidiFactory();

/** The direction of a text's first strong character, or undefined without one. */
function firstStrong(value) {
  for (const char of value) {
    const type = bidi.getBidiCharTypeName(char);
    if (type === "L") return "ltr";
    if (type === "R" || type === "AL") return "rtl";
  }
}

function replaceOnce(source, pattern, value) {
  const next = source.replace(pattern, () => value);
  if (next === source)
    throw new Error(`The template no longer contains ${pattern}`);
  return next;
}

/** Render typed resume content through the application's actual template. The
 * transformation is part of the proof's handoff; the follow-up makes it native. */
export function buildResume(resume, facesFor, iconFace) {
  const rtl = resume.direction === "rtl";
  const family = fontNames[resume.settings.fontFamily];
  const job = new DocumentJob({
    language: resume.language,
    form: resume.form,
    direction: resume.direction,
    page: pageSize(resume.settings.pageSize),
    metadata: {
      title: resume.name,
      author: resume.name,
      subject:
        resume.revision === null
          ? "Verso unsaved draft"
          : `Verso revision ${resume.revision}`,
    },
    faces: facesFor(family),
    iconFace,
  });
  const text = (value, options) => job.text(value, options);
  const weighted = (weight, body) =>
    weight ? `{${weightCommands[weight]}${body}}` : body;
  const plainText = (value) =>
    typeof value === "string" ? value : value.map((span) => span.text).join("");
  /** Formatted prose. List items and detail lines keep the page's paragraph
   * direction; their runs still follow their own strong characters. */
  const rich = (value, paragraph = resume.direction) => {
    const plain = plainText(value);
    if (typeof value === "string") return text(value, { paragraph });
    let offset = 0;
    let previousUrl;
    let linkRun;
    const spans = value.map((span) => {
      const url = span.href ? validLink(span.href) : undefined;
      if (url !== previousUrl) linkRun = offset;
      previousUrl = url;
      return {
        start: offset,
        end: (offset += span.text.length),
        bold: span.bold,
        italic: span.emphasis,
        url,
        linkRun,
      };
    });
    return text(plain, { spans, paragraph });
  };
  const link = ({ url, label }, options) =>
    text(label?.trim() || url, {
      url: validLink(url),
      breakUrl: !label?.trim() || label === url,
      direction: !label?.trim() || label === url ? "ltr" : "auto",
      ...options,
    });
  // The application cases headings with pinned Unicode data before rendering.
  const casing = (value) =>
    resume.settings.sectionCasing === "uppercase" && !resume.headingsCased
      ? value.toLocaleUpperCase(resume.language)
      : value;
  /** Shape captions and values separately and measure the same space they print. */
  const literalField = (value, segments, weight = value.weight) => {
    let caption = "";
    if (value.caption) {
      caption = text(value.caption, { segments, weight }) + command`\space{}`;
      segments?.push({ kind: "space", body: command`\space{}` });
    }
    const contents = text(value.text, {
      direction: value.direction ?? "auto",
      segments: value.keepTogether ? undefined : segments,
      weight,
    });
    if (!value.keepTogether) return caption + contents;
    const box = command`\hbox{${contents}}`;
    segments?.push({ kind: "measure", body: box });
    return caption + box;
  };
  /** One detail value with its optional caption, direction, or link. */
  const run = (value) =>
    typeof value === "string"
      ? text(value)
      : weighted(
          value.weight,
          value.url
            ? link(
                { url: value.url, label: value.text },
                {
                  weight: value.weight,
                },
              )
            : coloredField(value.color, literalField(value)),
        );
  const dot = ` ${text("·")} `;
  const rowWeight = ({ style, weight }) =>
    weight ??
    (style === "title"
      ? resume.settings.entryTitleWeight
      : style === "subtitle"
        ? resume.settings.entrySubtitleWeight
        : undefined);
  const rowTypography = (style, weight) => {
    if (style === "secondary") return weight ? weightCommands[weight] : "";
    const title = style === "title";
    const size = title
      ? resume.settings.entryTitleSize
      : resume.settings.entrySubtitleSize;
    return (
      (title ? "" : command`\color{roleclr}`) +
      (size === "template-default"
        ? ""
        : command`\fontsize{${size}}{${(size * 1.2).toFixed(3)}}\selectfont`) +
      weightCommands[weight]
    );
  };
  const styledGroup = (group) => {
    const fields = [];
    const measures = [];
    for (const [index, field] of group.fields.entries()) {
      if (index > 0) {
        if (group.separator === "comma") {
          const comma = text(",");
          fields.push(comma);
          measures.push(command`\VersoEntryMeasure{${comma}}`);
        } else if (group.separator !== "space") {
          const separator = text(group.separator === "dot" ? "·" : "|");
          fields.push(` ${separator}`);
          measures.push(
            command`\VersoEntrySpace{\space{}}\VersoEntryMeasure{${separator}}`,
          );
        }
        fields.push(" ");
        measures.push(command`\VersoEntrySpace{\space{}}`);
      }
      const segments = [];
      const url = field.url ? validLink(field.url) : undefined;
      const rawUrl = url && (!field.text || field.text === field.url);
      const weight = rowWeight(field);
      const style = rowTypography(field.style, weight);
      // A field color follows the style's own color so it overrides roleclr.
      // Measures omit it: color has no width, and \color ends with
      // \ignorespaces, which would drop a measured space segment.
      const typography =
        style +
        (field.color === undefined || url
          ? ""
          : fieldColorCommand(field.color));
      const contents = url
        ? text(field.text || field.url, {
            direction: rawUrl ? "ltr" : (field.direction ?? "auto"),
            breakUrl: rawUrl,
            segments,
            url,
            weight,
          })
        : literalField(field, segments, weight);
      fields.push(`{${typography}${contents}}`);
      for (const segment of segments) {
        if (segment.kind === "boundary")
          measures.push(command`\VersoEntryBoundary{}`);
        else {
          const measure = segment.kind === "space" ? "Space" : "Measure";
          measures.push(
            command`\VersoEntry${measure}{{${style}${segment.body}}}`,
          );
        }
      }
    }
    return [fields.join(""), measures.join("")];
  };
  const detailBlock = (items) =>
    command`\begin{achievements}${"\n"}${items
      .map((value) => command`\item ${rich(value)}`)
      .join("\n")}${"\n"}\end{achievements}`;
  const evidenceLine = (note) =>
    command`\noindent\hspace*{1em}{\small ${note.map(run).join(dot)}}\par`;
  const linkLine = (item) => command`\noindent ${link(item)}\par`;
  let entryLinks = false;
  const linksBlock = (items, { linkArrangement, linkGapPt }) => {
    if (!items.length) return [];
    const sideBySide = linkArrangement === "side-by-side";
    if (!sideBySide && !items.some(({ glyph }) => glyph))
      return items.map(linkLine);
    entryLinks = true;
    const links = items.map((item) => {
      const linkId = job.link(validLink(item.url));
      const segments = [];
      const label = link(item, { url: undefined, linkId, segments });
      const icon = item.glyph
        ? command`{\color{icnclr}${job.icon(...item.glyph, linkId)}}\VN{}`
        : "";
      const measure = [
        ...(icon ? [command`\VersoEntryMeasure{${icon}}`] : []),
        ...segments.map(({ kind, body }) =>
          kind === "boundary"
            ? command`\VersoEntryBoundary{}`
            : command`\VersoEntry${kind === "space" ? "Space" : "Measure"}{${body}}`,
        ),
      ].join("");
      return sideBySide
        ? command`\VersoLinkItem{${icon}${label}}{${measure}}`
        : command`\VersoEntrySingle{0}{${icon}${label}}{${measure}}`;
    });
    const gap =
      typeof linkGapPt === "number" && Number.isFinite(linkGapPt)
        ? `${linkGapPt}pt`
        : "";
    return sideBySide
      ? [command`\VersoLinkRow{${gap}}{${links.join("")}}`]
      : links;
  };
  const gap = (section) => {
    const { entryGap } = resume.settings;
    return command`\par\vspace{${entryGap === "template-default" ? (section.compact ? "0.3em" : "0.7em") : `${entryGap}pt`}}`;
  };
  const heading = (value) => {
    const id = job.outlines.push(value) - 1;
    return command`\section{\VersoOutline{${id}}${text(casing(value), { weight: resume.settings.sectionWeight })}}`;
  };
  const body = [];
  if (resume.summary) {
    // A summary paragraph takes the direction of its first strong character. One
    // that differs from the page sets its own embedding and physical alignment.
    const direction =
      firstStrong(plainText(resume.summary.text)) ?? resume.direction;
    const prose = rich(resume.summary.text, direction);
    body.push(
      `${heading(resume.summary.heading)}\n${
        direction === resume.direction
          ? `${prose}\\par`
          : job.paragraph(prose, { direction })
      }`,
    );
  }
  let entryRows = false;
  let kept = false;
  /** One entry's paragraphs, without the gap that follows it. */
  const entryParts = (entry, section) => {
    const parts = [];
    if (entry.rows) {
      entryRows = true;
      for (const row of entry.rows) {
        if (row.type === "inline") {
          const [start, startMeasures] = styledGroup(row.start);
          if (row.end) {
            const [end, endMeasures] = styledGroup(row.end);
            parts.push(
              command`\VersoEntryPair{${start}}{${startMeasures}}{${end}}{${endMeasures}}`,
            );
          } else {
            const alignment = { start: 0, center: 1, end: 2 }[row.alignment];
            parts.push(
              command`\VersoEntrySingle{${alignment}}{${start}}{${startMeasures}}`,
            );
          }
        } else if (row.type === "details") parts.push(detailBlock(row.items));
        else if (row.type === "evidence")
          parts.push(...row.items.map(evidenceLine));
        else parts.push(...linksBlock(row.items, section));
      }
      return parts;
    }
    if (entry.lead !== undefined || entry.notes) {
      // A Standard language name defaults to Bold independently of Title.
      const name = coloredField(
        entry.leadColor,
        text(entry.lead, { weight: entry.leadWeight }),
      );
      const lead = [
        entry.lead &&
          (entry.leadWeight
            ? weighted(entry.leadWeight, name)
            : command`\textbf{${name}}`),
        ...(entry.details ?? []).map(run),
      ].filter(Boolean);
      if (lead.length) parts.push(command`\noindent ${lead.join(dot)}\par`);
      parts.push(...(entry.notes ?? []).map(evidenceLine));
    } else {
      if (entry.title)
        parts.push(
          command`\subsection{${weighted(entry.titleWeight, coloredField(entry.titleColor, text(entry.title, { weight: entry.titleWeight ?? resume.settings.entryTitleWeight })))}}`,
        );
      if (entry.subtitle)
        parts.push(
          command`\subsubsection{${weighted(entry.subtitleWeight, coloredField(entry.subtitleColor, text(entry.subtitle, { weight: entry.subtitleWeight ?? resume.settings.entrySubtitleWeight })))}}`,
        );
      if (entry.details?.length)
        parts.push(command`\noindent ${entry.details.map(run).join(dot)}\par`);
    }
    const { beforeDetailsGap } = resume.settings;
    if (
      (entry.achievements?.length || entry.links?.length) &&
      beforeDetailsGap !== "template-default"
    )
      parts.push(command`\vspace{${beforeDetailsGap}pt}`);
    if (entry.achievements?.length) parts.push(detailBlock(entry.achievements));
    parts.push(...linksBlock(entry.links ?? [], section));
    return parts;
  };
  for (const [sectionIndex, section] of resume.sections.entries()) {
    const head = heading(section.heading);
    const entries = section.entries.map((entry) => entryParts(entry, section));
    if (!section.keep || !entries.length) {
      body.push(head);
      for (const parts of entries) body.push(...parts, gap(section));
      continue;
    }
    // The heading always travels with the first entry. The gap after an entry
    // stays outside its block, so a page can still break between entries.
    kept = true;
    const blocks = entries.map((parts, index) => [
      `${sectionIndex}e${index}`,
      (index ? parts : [head, ...parts]).join("\n\n"),
    ]);
    if (section.keep === "section") {
      const inner = blocks.flatMap(([id, block], index) => [
        command`\VersoKeepPart{s${id}}{${block}}`,
        ...(index < blocks.length - 1 ? [gap(section)] : []),
      ]);
      body.push(
        command`\VersoKeepSection{s${sectionIndex}}{${inner.join("\n\n")}}`,
        gap(section),
      );
    } else
      for (const [id, block] of blocks)
        body.push(command`\VersoKeep{s${id}}{${block}}`, gap(section));
  }
  const { layout = {} } = resume;
  const itemGap = layout.contactItemGap;
  const measured =
    layout.contactAlignment !== undefined || itemGap !== undefined;
  // Validate before the color reaches the PDF.
  if (layout.contactColor !== undefined) fieldColorCommand(layout.contactColor);
  const contactText = {
    contact: measured,
    color: layout.contactColor,
    ownColor: true,
  };
  const contacts = resume.contacts.map((item) => {
    const phoneUrl =
      item.kind === "phone" && item.url ? validLink(item.url) : undefined;
    const icon =
      resume.settings.contactIcons === "on"
        ? command`{\color{icnclr}${job.icon(...(item.icon ?? icons[item.kind]), phoneUrl ? job.link(phoneUrl) : undefined)}}\enspace `
        : "";
    const value = phoneUrl
      ? text(item.text, { url: phoneUrl, direction: "ltr", ...contactText })
      : item.url
        ? link({ url: item.url, label: item.text }, contactText)
        : text(item.text, {
            direction: item.kind === "place" ? "auto" : "ltr",
            ...contactText,
          });
    return icon + value;
  });
  const mark =
    layout.contactSeparator === "dot"
      ? text("·", contactText)
      : layout.contactSeparator === "bar"
        ? text("|", contactText)
        : "";
  const spread = layout.contactAlignment === "space-between";
  const stretch = spread ? command`\hskip0pt plus1fil\relax` : "";
  const separator =
    itemGap === undefined
      ? mark
        ? command` \enspace ${stretch}${mark} \enspace ${stretch}`
        : command` \quad ${stretch}`
      : mark
        ? command`\hskip${(itemGap / 2).toFixed(5)}pt\relax${stretch}${mark}\hskip${(itemGap / 2).toFixed(5)}pt\relax${stretch}`
        : command`\hskip${itemGap.toFixed(5)}pt\relax${stretch}`;
  // Row sizes in order (the application's layout), or one size for every row.
  const sizes = Array.isArray(layout.contactRows)
    ? layout.contactRows
    : [layout.contactRows ?? contacts.length];
  const rows = [];
  for (let at = 0, index = 0; at < contacts.length; index++) {
    const size = sizes[Math.min(index, sizes.length - 1)] || contacts.length;
    const row = contacts.slice(at, at + size);
    rows.push(
      measured
        ? command`\VersoContactRow{${row
            .map((item) =>
              item.includes(command`\newline{}`)
                ? command`\VersoContactParagraph{${item}}`
                : command`\VersoContactItem{${item}}`,
            )
            .join("")}}`
        : row.join(separator),
    );
    at += size;
  }
  const flip = { left: "right", center: "center", right: "left" };
  const settings = rtl
    ? {
        ...resume.settings,
        marginLeft: resume.settings.marginRight,
        marginRight: resume.settings.marginLeft,
        headerAlignment: flip[resume.settings.headerAlignment],
        pageNumberAlignment: flip[resume.settings.pageNumberAlignment],
      }
    : resume.settings;
  const contactAlignment = spread ? undefined : layout.contactAlignment;
  let source = renderTemplate({
    settings,
    name: tokens.name,
    resumeName: "resume",
    revision: resume.revision,
    locale: resume.language,
    languageNumber: 0,
    pageLabel: tokens.page,
    ofLabel: tokens.of,
    contacts: rows,
    contactAlignment: rtl ? flip[contactAlignment] : contactAlignment,
    fontSetup: metricFonts(family),
    contactRowGap:
      !measured && layout.contactRows === undefined
        ? undefined
        : (layout.contactRowGap ?? 0),
    body,
  });
  const number = (value) =>
    digits[resume.numbering]?.(String(value)) ?? String(value);
  const numericFooter = !resume.labels.page && resume.labels.of === "/";
  const footerText = (value) =>
    numericFooter
      ? text(value, { paragraph: "ltr", direction: "ltr", numericFooter: true })
      : text(value);
  const numbers = Array.from({ length: 30 }, (_, index) => index + 1).map(
    (value) =>
      command`\expandafter\def\csname VN@${value}\endcsname{${footerText(number(value))}}`,
  );
  const digitCommands = numericFooter
    ? Array.from(
        { length: 10 },
        (_, value) =>
          command`\expandafter\def\csname VD@${value}\endcsname{${footerText(String(value))}}`,
      )
    : [];
  const counterCommands = numericFooter
    ? command`\def\VersoDigits#1{\ifx#1\relax\else\csname VD@#1\endcsname\expandafter\VersoDigits\fi}
\DeclareRobustCommand\VersoNumber[1]{\ifcsname VN@\number#1\endcsname\csname VN@\number#1\endcsname\else\edef\VersoDigitList{\number#1}\expandafter\VersoDigits\VersoDigitList\relax\fi}`
    : command`\DeclareRobustCommand\VersoNumber[1]{\csname VN@\number#1\endcsname}`;
  const bullet = text("•");
  const dash = text("–");
  const name = text(resume.name, { weight: resume.settings.nameWeight });
  const pageLabel = text(resume.labels.page);
  const ofLabel = footerText(resume.labels.of);
  const circle = job.icon("FontAwesome5Free-Regular-400", 0xf111);
  source = replaceOnce(source, "\\usepackage[T1]{fontenc}\n", "");
  source = replaceOnce(
    source,
    /\\usepackage\{fontawesome5\}\n\\newfontfamily.*\n\\newcommand.*\n/,
    `${command`\newcommand\faCircle[1][]{${circle}}`}\n`,
  );
  source = replaceOnce(source, "[xetex,dvipsnames]", "[dvips,dvipsnames]");
  source = replaceOnce(
    source,
    /\\usepackage\[bookmarks[^\n]*\n\\hypersetup[^\n]*\n/,
    "",
  );
  source = replaceOnce(
    source,
    "\\begin{document}",
    command`\newenvironment{NoHyper}{}{}
${preamble}
\DeclareRobustCommand\VersoOutline[1]{\leavevmode\special{verso:outline:#1}}
${counterCommands}
\DeclareRobustCommand\VersoBullet{${bullet}}
\DeclareRobustCommand\VersoDash{${dash}}
\renewcommand\labelitemi{\VersoBullet}
${numbers.join("\n")}
${digitCommands.join("\n")}
${job.definitions()}
${entryRows || entryLinks ? entryRowCommands : ""}${entryLinks ? entryLinkCommands : ""}${kept ? keepCommands : ""}
${
  measured
    ? command`${contactLineCommands}
\def\VersoContactSeparator{${separator}}
${spread ? command`\VersoSpreadContactstrue` : ""}`
    : ""
}
\begin{document}
{\color{linkclr}\special{verso:linkcolor}}%
\sloppy\emergencystretch=3em
\parfillskip=0pt plus1fil`,
  );
  if (source.includes(tokens.page)) {
    // A numeric label has no word before the page number.
    if (!resume.labels.page) source = source.replaceAll(`${tokens.page} `, "");
    const counter = command`{\thepage}`;
    const total =
      resume.settings.pageNumberFormat === "page-x-of-y"
        ? command` ${tokens.of} {\VersoTotalPages}`
        : "";
    if (rtl && numericFooter) {
      // TeX lays out RTL pages on a mirrored physical axis. Reverse the whole
      // numeric label on that axis so page, slash, and total read left to right.
      source = replaceOnce(
        source,
        `${counter}${total}`,
        command`\hbox{\beginR{}${counter}${total}\endR{}}`,
      );
    }
    source = source
      .replaceAll(tokens.page, () => pageLabel)
      .replaceAll(tokens.of, () => ofLabel);
    source = replaceOnce(
      source,
      "{\\thepage}",
      "{\\VersoNumber{\\value{page}}}",
    );
    source = source
      .replace("{\\VersoTotalPages}}", "{\\VersoNumber{\\VersoTotalPages}}}")
      .replace(" {\\VersoTotalPages}", " {\\VersoNumber{\\VersoTotalPages}}");
  }
  source = source.replaceAll(tokens.name, () => name);
  source = source
    .replaceAll("\\textbullet", "\\VersoBullet")
    .replaceAll("\\widthof{--}", "\\widthof{\\VersoDash}")
    .replaceAll("label=--", "label=\\VersoDash");
  // The optical correction under a section heading overlaps taller scripts and,
  // at some sizes, Latin descenders.
  source = source.replace(
    command`\vspace{-1.5ex}`,
    rtl || resume.form ? "" : command`\vspace{-1.1ex}`,
  );
  // By default titlesec drops a subtitle's leading gap directly after a title.
  if (resume.settings.headingSubtitleGap !== "template-default")
    source = replaceOnce(
      source,
      command`\usepackage{titlesec}`,
      command`\usepackage[largestsep]{titlesec}`,
    );
  return { job, source };
}

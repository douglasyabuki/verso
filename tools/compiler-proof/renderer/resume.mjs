import bidiFactory from "bidi-js";

import { renderTemplate } from "@/lib/output/template";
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
  const link = ({ url, label }, contact = false) =>
    text(label?.trim() || url, {
      url: validLink(url),
      breakUrl: !label?.trim() || label === url,
      direction: !label?.trim() || label === url ? "ltr" : "auto",
      contact,
    });
  // The application cases headings with pinned Unicode data before rendering.
  const casing = (value) =>
    resume.settings.sectionCasing === "uppercase" && !resume.headingsCased
      ? value.toLocaleUpperCase(resume.language)
      : value;
  /** One detail run: literal text, a left-to-right run, or a clickable value. */
  const run = (value) =>
    typeof value === "string"
      ? text(value)
      : value.url
        ? link({ url: value.url, label: value.text })
        : text(value.text, { direction: value.direction ?? "auto" });
  const dot = ` ${text("·")} `;
  const gap = (section) => {
    const { entryGap } = resume.settings;
    return command`\par\vspace{${entryGap === "template-default" ? (section.compact ? "0.3em" : "0.7em") : `${entryGap}pt`}}`;
  };
  const heading = (value) => {
    const id = job.outlines.push(value) - 1;
    return command`\section{\VersoOutline{${id}}${text(casing(value))}}`;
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
  for (const section of resume.sections) {
    body.push(heading(section.heading));
    for (const entry of section.entries) {
      if (entry.lead !== undefined || entry.notes) {
        // A spoken language: bold name, its level, then attached certificates.
        const lead = [
          entry.lead && command`\textbf{${text(entry.lead)}}`,
          ...(entry.details ?? []).map(run),
        ].filter(Boolean);
        if (lead.length) body.push(command`\noindent ${lead.join(dot)}\par`);
        for (const note of entry.notes ?? [])
          body.push(
            command`\noindent\hspace*{1em}{\small ${note.map(run).join(dot)}}\par`,
          );
        body.push(gap(section));
        continue;
      }
      if (entry.title) body.push(command`\subsection{${text(entry.title)}}`);
      if (entry.subtitle)
        body.push(command`\subsubsection{${text(entry.subtitle)}}`);
      if (entry.details?.length)
        body.push(command`\noindent ${entry.details.map(run).join(dot)}\par`);
      const { beforeDetailsGap } = resume.settings;
      if (
        (entry.achievements?.length || entry.links?.length) &&
        beforeDetailsGap !== "template-default"
      )
        body.push(command`\vspace{${beforeDetailsGap}pt}`);
      if (entry.achievements?.length)
        body.push(
          command`\begin{achievements}${"\n"}${entry.achievements
            .map((value) => command`\item ${rich(value)}`)
            .join("\n")}${"\n"}\end{achievements}`,
        );
      for (const item of entry.links ?? [])
        body.push(command`\noindent ${link(item)}\par`);
      body.push(gap(section));
    }
  }
  const { layout = {} } = resume;
  const itemGap = layout.contactItemGap;
  const measured =
    layout.contactAlignment !== undefined || itemGap !== undefined;
  const contacts = resume.contacts.map((item) => {
    const phoneUrl =
      item.kind === "phone" && item.url ? validLink(item.url) : undefined;
    const icon =
      resume.settings.contactIcons === "on"
        ? command`{\color{icnclr}${job.icon(...(item.icon ?? icons[item.kind]), phoneUrl ? job.link(phoneUrl) : undefined)}}\enspace `
        : "";
    const value = phoneUrl
      ? text(item.text, { url: phoneUrl, direction: "ltr", contact: measured })
      : item.url
        ? link({ url: item.url, label: item.text }, measured)
        : text(item.text, {
            direction: item.kind === "place" ? "auto" : "ltr",
            contact: measured,
          });
    return icon + value;
  });
  const mark =
    layout.contactSeparator === "dot"
      ? text("·", { contact: measured })
      : layout.contactSeparator === "bar"
        ? text("|", { contact: measured })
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
  const name = text(resume.name);
  const pageLabel = text(resume.labels.page);
  const ofLabel = footerText(resume.labels.of);
  const fonts = metricFonts(family);
  const circle = job.icon("FontAwesome5Free-Regular-400", 0xf111);
  source = replaceOnce(source, "\\usepackage[T1]{fontenc}\n", "");
  source = replaceOnce(
    source,
    resume.settings.fontFamily === "inter"
      ? /\\usepackage\{inter\}[\s\S]*?\\newcommand\{\\versoblack\}\{\\interheavy\}/
      : /\\usepackage\{fontspec\}\n\\setmainfont[\s\S]*?\\newfontfamily\\versoblack.*\n/,
    `${fonts}\n`,
  );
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

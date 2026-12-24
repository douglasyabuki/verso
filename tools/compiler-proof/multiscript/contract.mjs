/** Full renderer contract: typed resumes through the application template.
 *
 * Usage: node tools/compiler-proof/multiscript/contract.mjs [all|contents|boundaries|layouts|entryRows|entryLinks|linkGaps|contactColors|fieldColors|fieldWeights|oversized|numericFooters|pagination] [chromium|firefox|webkit] [language tag]
 *
 * Needs prepared compiler assets and the renderer cache, Playwright browsers, and
 * VERSO_PROOF_PYTHON with PyMuPDF. The fieldWeights check also needs fontTools.
 * Writes PDFs and results.json to .cache/compiler-proof/multiscript/contract-<engine>-<random>/. */
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { brotliDecompressSync } from "node:zlib";

import { chromium, firefox, webkit } from "playwright";

import { proofAssets, readerAssets } from "./assets.mjs";
import { textDifference } from "./checks.mjs";
import { rejectedLinks } from "./fixtures.mjs";
import {
  baseSettings,
  broadestResume,
  hanSpecimenBlocks,
  resume,
  resumeLanguages,
  resumeLinks,
  resumeText,
} from "./resumes.mjs";
import { startProofServer } from "./server.mjs";

const [part = "all", engine = "chromium", only] = process.argv.slice(2);
const browserType = { chromium, firefox, webkit }[engine];
const directory = ".cache/compiler-proof/multiscript";
const python = process.env.VERSO_PROOF_PYTHON ?? "python";
await mkdir(directory, { recursive: true });
const assets = await proofAssets(directory, "verso", python);
await readerAssets(directory, assets);
assets.set(
  "/multiscript-browser.mjs",
  await readFile("tools/compiler-proof/multiscript/browser.mjs"),
);
const output = await mkdtemp(`${directory}/contract-${engine}-`);
const server = await startProofServer(assets);
const browser = await browserType.launch();
const context = await browser.newContext({
  viewport: { width: 1000, height: 1300 },
});
const compiler = await context.newPage();
await compiler.goto(server.origin);
const readers = {};
for (const name of ["shipped", "fixed"]) {
  readers[name] = await context.newPage();
  await readers[name].goto(`${server.origin}/reader-${name}`);
}
const failures = [];
const results = {};
const report = (name, passed, detail = "") => {
  results[name] = passed ? "passed" : detail || "failed";
  if (!passed) failures.push(`${name}: ${detail}`);
  console.log(
    `${passed ? "pass" : "FAIL"} · ${name}${passed ? "" : ` · ${detail}`}`,
  );
};

async function render(value, withLayout = true, layoutProbe = "") {
  const result = await compiler.evaluate(
    async ([request, keep, probe]) => {
      const { Renderer, requiredPacks } = await import("/renderer/client.mjs");
      try {
        if (!globalThis.proofRenderer) {
          globalThis.proofRenderer = new Renderer();
          await globalThis.proofRenderer.initialize();
        }
        const { bytes, pageCount, layout, timings, source, keepOverflow } =
          await globalThis.proofRenderer.render(
            { resume: request, passes: 2, diagnostics: keep },
            { packs: requiredPacks(request, JSON.stringify(request)) },
          );
        if (probe) {
          await globalThis.proofRenderer.texCall("writefile", {
            url: "main.tex",
            src: source.replace(
              "\\end{document}",
              () => probe + "\\end{document}",
            ),
          });
          await globalThis.proofRenderer.texCall("compilelatex");
        }
        let binary = "";
        for (let at = 0; at < bytes.length; at += 32_768)
          binary += String.fromCharCode(...bytes.subarray(at, at + 32_768));
        return {
          bytes: btoa(binary),
          layout: keep ? layout : Array.from({ length: pageCount }),
          timings,
          keepOverflow,
          source,
        };
      } catch (error) {
        globalThis.proofRenderer?.close();
        globalThis.proofRenderer = undefined;
        return { error: error.message, log: error.log?.slice(-2000) };
      }
    },
    [value, withLayout, layoutProbe],
  );
  if (result.error) throw new Error(`${result.error}\n${result.log ?? ""}`);
  return { ...result, bytes: Buffer.from(result.bytes, "base64") };
}

async function inspect(name, bytes) {
  return readers[name].evaluate(
    async (data) => {
      const { inspect: read } = await import("/multiscript-browser.mjs");
      return read(data, false);
    },
    [...bytes],
  );
}

function extract(file, ...options) {
  const result = spawnSync(
    python,
    ["tools/compiler-proof/multiscript/extract.py", ...options, file],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  if (result.status !== 0) throw new Error(result.stderr);
  return JSON.parse(result.stdout);
}

const mm = 72 / 25.4;
const pt = 72 / 72.27;
const flat = (layout) =>
  layout.flatMap((page, index) =>
    page.lines.map((line) => ({ ...line, page: index })),
  );

/** Geometry invariants that hold for every resume. */
function layoutProblems(value, layout) {
  const { settings } = value;
  const [width, height] =
    settings.pageSize === "a4"
      ? [210 * mm, 297 * mm]
      : [215.9 * mm, 279.4 * mm];
  const left = settings.marginLeft * mm;
  const right = width - settings.marginRight * mm;
  const problems = [];
  const headings = new Set(
    [
      value.summary?.heading,
      ...value.sections.flatMap(({ heading, entries }) => [
        heading,
        ...entries.flatMap(({ title, subtitle }) => [title, subtitle]),
      ]),
    ]
      .filter(Boolean)
      .flatMap((text) => [text, text.toLocaleUpperCase(value.language)]),
  );
  const atoms = layout.flatMap(({ lines }) =>
    lines
      .filter(({ text }) => !headings.has(text.trim()))
      .flatMap((line) => line.atoms)
      .filter(({ ownColor }) => !ownColor),
  );
  const linkColors = new Set(
    atoms.filter(({ link }) => link !== undefined).map(({ color }) => color),
  );
  if (linkColors.size > 1) problems.push(`link colors ${[...linkColors]}`);
  if (
    settings.linkColor !== settings.bodyColor &&
    atoms.some(({ link, color }) => link === undefined && linkColors.has(color))
  )
    problems.push("link color reached other text");
  for (const [index, { lines }] of layout.entries()) {
    const body = lines.filter(({ y }) => y >= settings.marginBottom * mm - 1);
    if (!body.length) problems.push(`page ${index + 1} is blank`);
    for (const line of lines) {
      if (line.left < left - 0.6 || line.right > right + 0.6)
        problems.push(`page ${index + 1} crosses a side margin: ${line.text}`);
      if (line.top > height - 8 || line.bottom < 8)
        problems.push(`page ${index + 1} clips: ${line.text}`);
    }
    for (const line of body)
      if (line.bottom < settings.marginBottom * mm - line.size * 0.5)
        problems.push(
          `page ${index + 1} crosses the bottom margin: ${line.text}`,
        );
    const ordered = body.toSorted((a, b) => b.y - a.y);
    for (const [at, line] of ordered.entries()) {
      for (const other of ordered.slice(at + 1, at + 3))
        if (
          line.ink.some(([x0, y0, x1, y1]) =>
            other.ink.some(
              (box) =>
                box[0] < x1 - 0.1 &&
                box[2] > x0 + 0.1 &&
                box[3] > y0 + 0.1 &&
                box[1] < y1 - 0.1,
            ),
          )
        )
          problems.push(
            `page ${index + 1} overlaps: ${line.text} / ${other.text}`,
          );
    }
    if (index < layout.length - 1 && headings.has(ordered.at(-1)?.text.trim()))
      problems.push(
        `page ${index + 1} ends with a detached heading: ${ordered.at(-1).text}`,
      );
  }
  return problems;
}

async function verify(name, value, { textBlocks = resumeText(value) } = {}) {
  const { bytes, layout } = await render(value);
  const file = `${output}/${name}.pdf`;
  await writeFile(file, bytes);
  const independent = extract(file);
  const fixture = { blocks: textBlocks.map((text) => ({ text })) };
  const problems = layoutProblems(value, layout);
  const difference = (label, text) => {
    const found = textDifference(fixture, text);
    if (found) problems.push(`${label} text ${JSON.stringify(found)}`);
  };
  difference("PyMuPDF", independent.pages.join("\n"));
  for (const reader of Object.keys(readers)) {
    const { pages, info } = await inspect(reader, bytes);
    difference(`${reader}`, pages.map(({ text }) => text).join("\n"));
    difference(`${reader} copy`, pages.map(({ copy }) => copy).join("\n"));
    const links = [...new Set(pages.flatMap((page) => page.links))].sort();
    if (JSON.stringify(links) !== JSON.stringify(resumeLinks(value)))
      problems.push(`${reader} links ${links}`);
    if (
      info.Language !== value.language ||
      info.Title !== value.name ||
      info.Author !== value.name ||
      info.Subject !==
        (value.revision === null
          ? "Verso unsaved draft"
          : `Verso revision ${value.revision}`)
    )
      problems.push(`${reader} metadata`);
  }
  const [pageLeft, pageRight] = [
    value.settings.marginLeft * mm,
    value.settings.marginRight * mm,
  ];
  for (const [index, extent] of independent.extents.entries())
    if (
      extent.left < pageLeft - 1.5 ||
      extent.right > extent.width - pageRight + 1.5
    )
      problems.push(`PyMuPDF measured page ${index + 1} outside a side margin`);
  if (independent.language !== value.language) problems.push("/Lang");
  if (bytes.length > 4 * 1024 * 1024) problems.push(`${bytes.length} bytes`);
  report(name, !problems.length, problems.slice(0, 4).join("; "));
  return { layout, bytes };
}

async function contents() {
  for (const language of resumeLanguages.filter((tag) => !only || tag === only))
    for (const entries of [1, 5, 13]) {
      const { layout } = await verify(
        `${language}-${entries}-entries`,
        resume(language, { entries }),
      );
      results[`${language}-${entries}-entries pages`] = layout.length;
    }
  await verify("broadest-mixed", broadestResume());
  for (const url of rejectedLinks) {
    const value = resume("en-US");
    value.contacts[3].url = url;
    let message = "";
    try {
      await render(value);
    } catch (error) {
      message = error.message;
    }
    report(
      `rejects ${url}`,
      message.startsWith("Invalid link"),
      message || "rendered",
    );
  }
}

/** Sweep content one line at a time across page boundaries. */
async function boundaries() {
  for (const language of ["en-US", "ar-SA", "ja-JP", "ko-KR"].filter(
    (tag) => !only || tag === only,
  )) {
    const counts = new Set();
    const problems = [];
    for (let top = 10; top <= 34; top += 1.5) {
      const value = resume(language, {
        entries: 5,
        settings: {
          marginTop: top,
          pageNumbering: "shown",
          pageNumberFormat: "page-x-of-y",
        },
      });
      const { layout } = await render(value);
      counts.add(layout.length);
      problems.push(
        ...layoutProblems(value, layout).map((text) => `top ${top}: ${text}`),
      );
    }
    for (let bottom = 12; bottom <= 34; bottom += 2) {
      const value = resume(language, {
        entries: 12,
        settings: { marginBottom: bottom },
      });
      const { layout } = await render(value);
      counts.add(layout.length);
      problems.push(
        ...layoutProblems(value, layout).map(
          (text) => `bottom ${bottom}: ${text}`,
        ),
      );
    }
    report(
      `${language} boundaries (${[...counts].sort().join(", ")} pages)`,
      !problems.length,
      problems.slice(0, 4).join("; "),
    );
  }
}

const finder = (value, layout) => {
  const lines = flat(layout);
  const find = (text, from = 0) => {
    const at = lines.findIndex(
      (line, index) => index >= from && line.text.trim() === text.trim(),
    );
    if (at < 0) throw new Error(`Line not found: ${text}`);
    return { ...lines[at], at };
  };
  const section = value.sections[0];
  const entry = section.entries[0];
  const bullets = lines
    .map((line, at) => ({ ...line, at }))
    .filter(({ text }) => /^[•–]/.test(text));
  return {
    lines,
    name: find(value.name),
    contacts: lines[1],
    heading: find(section.heading),
    title: find(entry.title),
    subtitle: find(entry.subtitle),
    details: find(entry.details.join(" · ")),
    bullets,
    after: (line) => lines[line.at + 1],
    before: (line) => lines[line.at - 1],
  };
};

/** Each control: two values and an independent measurement of their effect. */
function controls(rtl, cjk) {
  const start = (line) => (rtl ? -line.right : line.left);
  const size = (pick) => (view) => pick(view).size / pt;
  const gap = (from, to) => (view) => from(view).y - to(view).y;
  const bulletText = (view) => view.bullets[0].atoms[1];
  return [
    ["marginTop", 14, 24, (v) => -v.name.y, mm],
    [
      "marginBottom",
      11,
      34,
      (v) => -v.lines.filter(({ page }) => page === 0).length,
      null,
    ],
    [
      "marginLeft",
      18,
      28,
      (v, l) =>
        Math.min(
          ...v.lines.map(({ left }) => left),
          ...l[0].rules.map(({ left }) => left),
        ),
      mm,
    ],
    [
      "marginRight",
      18,
      28,
      (v, l) =>
        -Math.max(
          ...v.lines.map(({ right }) => right),
          ...l[0].rules.map(({ right }) => right),
        ),
      mm,
    ],
    ["fontSize", 10, 12, size((v) => v.details), 1],
    // Title struts set a 1.24 floor under CJK titles.
    [
      "lineHeight",
      cjk ? 1.25 : 1.1,
      1.4,
      gap(
        (v) => v.subtitle,
        (v) => v.details,
      ),
      11 * pt,
    ],
    [
      "sectionGap",
      2,
      7,
      gap(
        (v) => v.before(v.heading),
        (v) => v.heading,
      ),
      mm,
    ],
    ["nameSize", 16, 32, size((v) => v.name), 1],
    [
      "nameContactGap",
      4,
      20,
      gap(
        (v) => v.name,
        (v) => v.contacts,
      ),
      pt,
    ],
    [
      "headerGap",
      4,
      30,
      gap(
        (v) => v.contacts,
        (v) => v.lines[2],
      ),
      pt,
    ],
    ["sectionSize", 10, 18, size((v) => v.heading), 1],
    [
      "sectionBelow",
      1,
      7,
      gap(
        (v) => v.heading,
        (v) => v.title,
      ),
      mm,
    ],
    ["entryTitleSize", 10, 15, size((v) => v.title), 1],
    ["entrySubtitleSize", 10, 15, size((v) => v.subtitle), 1],
    [
      "headingSubtitleGap",
      2,
      11,
      gap(
        (v) => v.title,
        (v) => v.subtitle,
      ),
      pt,
    ],
    [
      "beforeDetailsGap",
      2,
      11,
      gap(
        (v) => v.details,
        (v) => v.bullets[0],
      ),
      pt,
    ],
    [
      "entryGap",
      4,
      22,
      (v) =>
        v.title.y -
        v.lines.filter(({ text }) => text.trim() === v.title.text.trim())[1].y,
      pt,
    ],
    [
      "paragraphGap",
      1,
      15,
      gap(
        (v) => v.subtitle,
        (v) => v.details,
      ),
      pt,
    ],
    ["bulletIndent", 2, 11, (v) => start(v.bullets[0]), mm],
    [
      "bulletTextGap",
      1,
      4,
      (v) =>
        rtl
          ? v.bullets[0].atoms[0].left - bulletText(v).right
          : bulletText(v).left - v.bullets[0].atoms[0].right,
      mm,
    ],
    [
      "bulletGap",
      1,
      11,
      gap(
        (v) => v.bullets[0],
        (v) => v.bullets[1],
      ),
      pt,
    ],
    [
      "listAbove",
      3,
      21,
      gap(
        (v) => v.details,
        (v) => v.bullets[0],
      ),
      pt,
    ],
    ["listBelow", 3, 21, (v) => v.bullets[2].y - v.after(v.bullets[2]).y, pt],
    [
      "dividerThickness",
      0.5,
      2,
      (v, l) => Math.max(...l[0].rules.map(({ height }) => height)),
      pt,
    ],
  ];
}

const hex = {
  black: "#000000",
  "dark-navy": "#1E3A5F",
  "dark-teal": "#115E59",
  "dark-burgundy": "#701A32",
  "dark-gray": "#404040",
};
const hasColor = (color, preset) => {
  const values = color.split(" ");
  const rgb = hex[preset] ?? preset;
  const wanted = [1, 3, 5].map(
    (start) => Number.parseInt(rgb.slice(start, start + 2), 16) / 255,
  );
  return (
    values.at(-1) === "rg" &&
    wanted.every(
      (channel, at) => Math.abs(channel - Number(values[at])) < 0.004,
    )
  );
};

function choices() {
  const area = (value) => {
    const width = 210 * mm;
    return [
      value.settings.marginLeft * mm,
      width - value.settings.marginRight * mm,
    ];
  };
  const footer = (layout) =>
    layout[0].lines.find(({ y }) => y < baseSettings.marginBottom * mm - 5);
  const near = (a, b, tolerance = 1.2) => Math.abs(a - b) < tolerance;
  const weights = {
    regular: /Regular|-400$/,
    bold: /Bold$|-700$/,
    black: /Black$|-900$/,
  };
  const weight = (pick) => (choice) => (value, layout, view) =>
    weights[choice].test(pick(view).face);
  const color = (pick) => (choice) => (value, layout, view) =>
    hasColor(pick(view, layout, value), choice);
  const pair = (key, values, test, extra = {}) =>
    values.map((choice) => [key, choice, test(choice), extra]);
  const page = { pageNumbering: "shown" };
  const aligned = {
    left: (line, [l]) => near(line.left, l),
    right: (line, [, r]) => near(line.right, r),
    center: (line, [l, r]) => near((line.left + line.right) / 2, (l + r) / 2),
  };
  return [
    ...pair(
      "nameWeight",
      ["regular", "bold"],
      weight((v) => v.name),
    ),
    ...pair(
      "sectionWeight",
      ["regular", "black"],
      weight((v) => v.heading),
    ),
    ...pair(
      "entryTitleWeight",
      ["regular", "black"],
      weight((v) => v.title),
    ),
    ...pair(
      "entrySubtitleWeight",
      ["regular", "bold"],
      weight((v) => v.subtitle),
    ),
    ...pair(
      "headerAlignment",
      ["left", "center", "right"],
      (choice) => (value, layout, view) =>
        aligned[choice](view.name, area(value)),
    ),
    ...pair(
      "sectionCasing",
      ["original", "uppercase"],
      (choice) => (value, layout) =>
        flat(layout).some(
          ({ text }) =>
            text.trim() ===
            (choice === "uppercase"
              ? value.sections[0].heading.toLocaleUpperCase(value.language)
              : value.sections[0].heading),
        ),
      { skipView: true },
    ),
    ...pair(
      "sectionDivider",
      ["on", "off"],
      (choice) => (value, layout) =>
        layout[0].rules.length > 0 === (choice === "on"),
    ),
    ...pair(
      "contactIcons",
      ["on", "off"],
      (choice) => (value, layout) => layout[0].icons > 0 === (choice === "on"),
    ),
    ...pair(
      "bulletMarker",
      ["disc", "dash", "hollow-circle"],
      (choice) => (value, layout) =>
        choice === "hollow-circle"
          ? layout[0].icons > 4
          : flat(layout).some(({ text }) =>
              text.startsWith(choice === "disc" ? "•" : "–"),
            ),
    ),
    ...pair(
      "fontFamily",
      ["source-sans-3", "source-serif-4"],
      (choice) => (value, layout) =>
        flat(layout).some(({ atoms }) =>
          atoms.some(({ face }) =>
            face.startsWith(
              choice === "source-sans-3" ? "SourceSans3" : "SourceSerif4",
            ),
          ),
        ),
    ),
    ...pair(
      "headingColor",
      ["dark-navy", "dark-teal", "#31546d"],
      color((v) => v.heading.color),
    ),
    ...pair(
      "bodyColor",
      ["black", "dark-gray", "#252525"],
      color((v) => v.details.color),
    ),
    ...pair(
      "secondaryColor",
      ["dark-navy", "dark-burgundy", "#31546D"],
      color((v) => v.subtitle.color),
    ),
    ...pair(
      "linkColor",
      ["dark-navy", "dark-teal", "#225EA8"],
      color(
        (v) =>
          v.lines
            .flatMap(({ atoms }) => atoms)
            .find(({ link, ownColor }) => link !== undefined && !ownColor)
            .color,
      ),
    ),
    ...pair(
      "dividerColor",
      ["dark-navy", "dark-teal", "#808080"],
      (choice) => (value, layout) =>
        layout[0].rules.some((rule) => hasColor(rule.color, choice)),
    ),
    ...pair(
      "iconColor",
      ["dark-navy", "dark-teal", "#525A64"],
      () => (value, layout) => layout[0].icons > 0,
    ),
    ...pair(
      "pageNumbering",
      ["hidden", "shown"],
      (choice) => (value, layout) =>
        Boolean(footer(layout)) === (choice === "shown"),
    ),
    ...pair(
      "pageNumberAlignment",
      ["left", "center", "right"],
      (choice) => (value, layout) =>
        aligned[choice](footer(layout), area(value)),
      page,
    ),
    ...pair(
      "pageNumberFormat",
      ["page-x", "page-x-of-y"],
      (choice) => (value, layout) =>
        footer(layout).text.includes(value.labels.of) ===
        (choice === "page-x-of-y"),
      page,
    ),
    ...pair(
      "pageSize",
      ["letter", "a4"],
      (choice) => (value, layout, view) =>
        near(
          view.name.y,
          (choice === "a4" ? 297 : 279.4) * mm - 18 * mm - 18,
          14,
        ),
    ),
    ...pair(
      "targetPages",
      [1, 3],
      (choice) => (value, layout) =>
        layout.length > value.settings.targetPages === (choice === 1),
    ),
  ];
}

async function layouts() {
  for (const language of ["en-US", "ar-SA", "ja-JP"].filter(
    (tag) => !only || tag === only,
  )) {
    const rtl = language === "ar-SA";
    for (const [key, low, high, measure, factor] of controls(
      rtl,
      language === "ja-JP",
    )) {
      const measured = [];
      const problems = [];
      for (const value of [low, high]) {
        // Short content keeps page glue at its natural size while gaps change.
        const source = resume(language, {
          entries: key === "marginBottom" ? 5 : 2,
          settings: { [key]: value },
        });
        const { layout } = await render(source);
        problems.push(...layoutProblems(source, layout));
        measured.push(measure(finder(source, layout), layout));
      }
      const delta = measured[1] - measured[0];
      const wanted = factor === null ? null : (high - low) * factor;
      const passed =
        wanted === null
          ? delta > 0
          : Math.abs(delta - wanted) < Math.max(0.35, Math.abs(wanted) * 0.03);
      report(
        `${language} ${key} ${low}→${high}`,
        passed && !problems.length,
        `measured ${delta.toFixed(3)}, expected ${wanted?.toFixed(3) ?? "increase"}; ${problems.slice(0, 2).join("; ")}`,
      );
    }
    for (const [key, choice, test, { skipView, ...extra }] of choices()) {
      const source = resume(language, {
        entries: 5,
        settings: { ...extra, [key]: choice },
      });
      const { layout, bytes } = await render(source);
      const problems = layoutProblems(source, layout);
      if (key === "iconColor") {
        const file = `${output}/${language}-icons-${choice.replace("#", "")}.pdf`;
        await writeFile(file, bytes);
        const fills = extract(file, "--fills");
        if (!fills.includes(hex[choice] ?? choice.toUpperCase()))
          problems.push(
            `expected icon fill ${choice}, found ${fills.join(", ")}`,
          );
      }
      const passed = test(
        source,
        layout,
        skipView || source.settings.bulletMarker === "hollow-circle"
          ? null
          : finder(source, layout),
      );
      report(
        `${language} ${key}=${choice}`,
        passed && !problems.length,
        problems.slice(0, 2).join("; "),
      );
    }
    for (const layout of [
      { contactRows: 2, contactRowGap: 2, contactSeparator: "dot" },
      { contactRows: 2, contactRowGap: 14, contactSeparator: "bar" },
    ]) {
      const source = resume(language, { entries: 2, layout });
      const result = await render(source);
      const lines = flat(result.layout);
      const mark = layout.contactSeparator === "dot" ? "·" : "|";
      report(
        `${language} contact rows ${layout.contactSeparator} ${layout.contactRowGap}`,
        lines[1].text.includes(mark) &&
          lines[2].text.includes(mark) &&
          !layoutProblems(source, result.layout).length,
        lines
          .slice(1, 3)
          .map(({ text }) => text)
          .join(" / "),
      );
      results[`${language} contact gap ${layout.contactRowGap}`] =
        lines[1].y - lines[2].y;
    }
    const delta =
      results[`${language} contact gap 14`] -
      results[`${language} contact gap 2`];
    report(
      `${language} contactRowGap 2→14`,
      Math.abs(delta - 12 * pt) < 0.4,
      `measured ${delta}`,
    );
    await contactLayouts(language);
    let rejection = "";
    try {
      await render(
        resume(language, { entries: 1, settings: { linkColor: "#1234567" } }),
      );
    } catch (error) {
      rejection = error.message;
    }
    report(
      `${language} rejects malformed hex`,
      rejection.includes("Invalid PDF color for linkColor"),
      rejection,
    );
  }
}

/** Verify the contact line geometry with asymmetric margins in both directions. */
async function contactLayouts(language) {
  const near = (a, b) => Math.abs(a - b) < 0.35;
  const left = baseSettings.marginLeft * mm;
  const right = (210 - baseSettings.marginRight) * mm;
  const center = (left + right) / 2;
  const source = resume(language, {
    settings: { contactIcons: "off", headerAlignment: "right", headerGap: 12 },
    layout: {
      contactRows: [2, 1],
      contactAlignment: "left",
      contactItemGap: 12,
      contactSeparator: "bar",
    },
  });
  source.contacts.splice(1, 1);
  const [name, first, last] = flat((await render(source)).layout);
  const fields = first.atoms.reduce((groups, atom) => {
    if (groups.at(-1)?.[0].field !== atom.field) groups.push([]);
    groups.at(-1).push(atom);
    return groups;
  }, []);
  const bounds = fields
    .map((atoms) => [
      Math.min(...atoms.map((atom) => atom.left)),
      Math.max(...atoms.map((atom) => atom.right)),
    ])
    .sort(([a], [b]) => a - b);
  report(
    `${language} independent right name, left contacts and symmetric separator spacing`,
    near(name.right, right) &&
      near(first.left, left) &&
      near(last.left, left) &&
      bounds.length === 3 &&
      near(bounds[1][0] - bounds[0][1], 6 * pt) &&
      near(bounds[2][0] - bounds[1][1], 6 * pt),
    JSON.stringify({
      name: name.right,
      contacts: [first.left, last.left],
      bounds,
    }),
  );

  source.settings.headerAlignment = "left";
  source.layout.contactAlignment = "right";
  const [leftName, rightContacts] = flat((await render(source)).layout);
  report(
    `${language} independent left name and right contacts`,
    near(leftName.left, left) && near(rightContacts.right, right),
  );

  source.settings.headerAlignment = "center";
  source.layout.contactAlignment = "space-between";
  source.layout.contactItemGap = 0;
  source.layout.contactSeparator = "space";
  const spread = await verify(`${language}-contacts-spread`, source);
  const [, full, single] = flat(spread.layout);
  const rtl = source.direction === "rtl";
  report(
    `${language} spread to both margins with centered singleton and reading order`,
    near(full.left, left) &&
      near(full.right, right) &&
      near((single.left + single.right) / 2, center) &&
      full.text.trim() ===
        source.contacts
          .slice(0, 2)
          .map(({ text }) => text)
          .join(" ") &&
      near(rtl ? full.atoms[0].right : full.atoms[0].left, rtl ? right : left),
    JSON.stringify([
      full.left,
      full.right,
      single.left,
      single.right,
      full.text,
    ]),
  );

  source.layout.contactAlignment = "center";
  source.settings.headerAlignment = "right";
  const [, compact] = flat((await render(source)).layout);
  report(
    `${language} center override with zero horizontal space and separated text`,
    near((compact.left + compact.right) / 2, center) &&
      compact.text.trim() === full.text.trim(),
    compact.text,
  );

  const url = `https://example.com/${"research-notes/".repeat(10)}archive`;
  source.contacts[1] = { kind: "link", text: url, url };
  source.settings.marginLeft = 35;
  source.settings.marginRight = 35;
  source.settings.contactIcons = "on";
  source.layout.contactRows = [source.contacts.length];
  source.layout.contactAlignment = "space-between";
  source.layout.contactItemGap = 24;
  source.layout.contactSeparator = "dot";
  const wrapped = await verify(`${language}-contacts-wrap`, source);
  const lines = flat(wrapped.layout);
  const contacts = lines.slice(
    1,
    lines.findIndex(({ text }) => text.trim() === source.summary.heading),
  );
  report(
    `${language} wraps oversized linked contact without dangling separators`,
    contacts.length >= 4 &&
      contacts.every(({ text }) => !text.includes("·")) &&
      contacts[0].text.trim() === source.contacts[0].text &&
      contacts.at(-1).text.trim() === source.contacts.at(-1).text,
    contacts.map(({ text }) => text).join(" / "),
  );

  source.settings.contactIcons = "off";
  source.contacts = [1, 2, 3].map((index) => ({
    kind: "place",
    text: `Contact item with a long label ${index}`,
  }));
  const [, packed, remainder] = flat((await render(source)).layout);
  report(
    `${language} wraps whole items when the minimum gap would exceed the row width`,
    near(packed.left, 35 * mm) &&
      near(packed.right, (210 - 35) * mm) &&
      packed.text.trim() ===
        source.contacts
          .slice(0, 2)
          .map(({ text }) => text)
          .join(" · ") &&
      remainder.text.trim() === source.contacts[2].text,
    [packed.text, remainder.text].join(" / "),
  );
}

/** Verify styled placement, fallback stacking, and extraction in logical order. */
async function entryRows() {
  const group = (text, style = "secondary") => ({
    separator: "dot",
    fields: [{ text, style }],
  });
  const pair = (start, end) => ({
    type: "inline",
    alignment: "paired",
    start: group(start, "title"),
    end: group(end),
  });
  const allocation = resume("en-US", { entries: 1 });
  allocation.sections[0].entries[0] = { rows: [pair("Start", "End")] };
  await render(
    allocation,
    false,
    String.raw`
\begingroup
\hsize=32em \linewidth=32em
\def\CheckVersoWidth#1{%
  \ifdim\hsize>\dimexpr#1em+0.01pt\relax\errmessage{Allocation too wide}\fi
  \ifdim\hsize<\dimexpr#1em-0.01pt\relax\errmessage{Allocation too narrow}\fi}
\def\TwentyOne{\VersoEntryMeasure{\kern10em}\VersoEntryBoundary{}
  \VersoEntryMeasure{\kern11em}}
\def\Forty{\VersoEntryMeasure{\kern10em}\VersoEntryBoundary{}
  \VersoEntryMeasure{\kern10em}\VersoEntryBoundary{}
  \VersoEntryMeasure{\kern10em}\VersoEntryBoundary{}
  \VersoEntryMeasure{\kern10em}}
\def\VersoEntryLine#1#2{\CheckVersoWidth{#2}\hbox{}}
\VersoEntryPair{19}{\TwentyOne}{12}{\Forty}
\VersoEntryPair{12}{\Forty}{19}{\TwentyOne}
\VersoEntryPair{19}{\Forty}{12}{\Forty}
\endgroup
`,
  );
  report(
    "32 em allocation, including reversed priorities and a logical-start tie",
    true,
  );
  const tokens = [
    ["Company", "Recife", true],
    [`Northwind ${"publishing studio ".repeat(9)}Finished`, "Salvador", true],
    [
      `Institute ${"technical course ".repeat(7)}Training`,
      `Online ${"evening lessons ".repeat(18)}Format`,
      true,
    ],
    ["M".repeat(36), "W".repeat(36), false],
    ["F".repeat(144), "Oversized token fallback", false],
  ];
  const samples = [
    {
      tag: "en-US",
      rows: tokens.map(([start, end]) => pair(start, end)),
      pairs: tokens,
    },
    {
      tag: "ar-SA",
      rows: [pair(`الشركة ${"تطوير البرامج ".repeat(16)}النتيجة`, "المدينة")],
      pairs: [["النتيجة", "المدينة", true]],
    },
    {
      tag: "ja-JP",
      rows: [pair(`会社概要${"研究開発と計画".repeat(21)}成果`, "東京")],
      pairs: [["成果", "東京", true]],
    },
    {
      tag: "en-US",
      name: "tall",
      rows: [
        pair(
          `Tall row ${"workshop training ".repeat(150)}Last line`,
          "Review date",
        ),
        {
          type: "details",
          items: ["Detailed report", "Preserved item order"],
        },
      ],
      pairs: [["Last line", "Review date", false]],
    },
  ];
  for (const { tag, name = tag, rows, pairs } of samples) {
    const value = resume(tag, {
      entries: 1,
      settings: { marginLeft: 35, marginRight: 35, entryTitleSize: 13 },
    });
    delete value.summary;
    value.contacts = [];
    value.sections = [
      {
        heading: value.sections[0].heading,
        entries: [
          {
            rows: [
              ...rows,
              {
                type: "links",
                items: [
                  { label: "Documentation", url: "https://example.com/docs" },
                ],
              },
            ],
          },
        ],
      },
    ];
    const { bytes, layout } = await render(value);
    const file = `${output}/entry-rows-${name}.pdf`;
    await writeFile(file, bytes);
    const independent = extract(file);
    const shipped = await inspect("shipped", bytes);
    const problems = layoutProblems(
      { ...value, summary: { heading: "" } },
      layout,
    );
    const lines = flat(layout);
    for (const [start, end, paired] of pairs) {
      const first = lines.findIndex((line) =>
        line.text.includes(start.split(" ")[0]),
      );
      const last = lines.findIndex((line) =>
        line.text.includes(end.split(" ")[0]),
      );
      if (last < 0) problems.push(`No end group for ${end}`);
      if (
        first >= 0 &&
        last >= 0 &&
        !paired &&
        lines[first].page === lines[last].page &&
        lines[first].y <= lines[last].y
      )
        problems.push(`Expected ${end} to stack below the start group`);
    }
    if (name === "en-US") {
      const line = (word) => lines.find((line) => line.text.includes(word));
      if (
        line("Company")?.y !== line("Recife")?.y ||
        line("Northwind")?.y !== line("Salvador")?.y ||
        line("Institute")?.y !== line("Online")?.y
      )
        problems.push("Paired groups must share their first baseline");
    }
    const texts = [
      independent.pages.join(" "),
      shipped.pages.map(({ text }) => text).join(" "),
    ];
    for (const text of texts) {
      const compact = text.normalize("NFC").replace(/\s+/g, "");
      for (const [start, end] of pairs) {
        const a = compact.indexOf(start.replace(/\s+/g, ""));
        const b = compact.indexOf(end.replace(/\s+/g, ""));
        if (a < 0 || b <= a)
          problems.push(
            `Logical order for ${start.slice(0, 20)} / ${end.slice(0, 20)}: ${compact.slice(0, 350)}`,
          );
      }
    }
    if (
      !shipped.pages.some(({ links }) =>
        links.includes("https://example.com/docs"),
      )
    )
      problems.push("Full-width link annotation was lost");
    report(
      `entry rows ${name}`,
      !problems.length,
      problems.slice(0, 5).join("; "),
    );
  }
}

/** Verify that every contact and separator shares one color, clickable or not,
 * while body links keep Link color and geometry does not change. */
async function contactColors() {
  const teal = "#115E59";
  const url = `https://example.com/${"research-notes/".repeat(10)}archive`;
  for (const language of ["en-US", "ar-SA"].filter(
    (tag) => !only || tag === only,
  ))
    for (const whatsApp of [false, true])
      for (const wrapped of [false, true]) {
        const geometry = [];
        for (const contactColor of [undefined, teal]) {
          const value = resume(language, {
            entries: 1,
            settings: { bodyColor: "#252525", linkColor: "#225EA8" },
            layout: {
              contactRows: 2,
              contactRowGap: 2,
              contactSeparator: "bar",
              ...(contactColor && { contactColor }),
            },
          });
          const phone = value.contacts.find(({ kind }) => kind === "phone");
          if (whatsApp)
            phone.url = "https://api.whatsapp.com/send?phone=12025550147";
          if (wrapped) value.contacts.push({ kind: "link", text: url, url });
          const name = `${language} contacts ${contactColor ?? "automatic"}${whatsApp ? " WhatsApp" : ""}${wrapped ? " wrapped" : ""}`;
          // Separators print between contacts on a row, never at its end.
          const rows = [];
          for (let at = 0; at < value.contacts.length; at += 2)
            rows.push(
              value.contacts
                .slice(at, at + 2)
                .map(({ text }) => text)
                .join(" | "),
            );
          const { layout } = await verify(
            name.replaceAll(/[ #]+/g, "-"),
            value,
            { textBlocks: resumeText(value).toSpliced(1, 1, ...rows) },
          );
          geometry.push(
            JSON.stringify(
              flat(layout).map(({ left, right, y }) => [left, right, y]),
            ),
          );
          const atoms = flat(layout).flatMap((line) => line.atoms);
          const contacts = atoms.filter(({ ownColor }) => ownColor);
          const links = atoms.filter(
            ({ link, ownColor }) => link !== undefined && !ownColor,
          );
          report(
            name,
            contacts.some(({ link }) => link !== undefined) &&
              contacts.some(({ link }) => link === undefined) &&
              contacts.every(({ color }) =>
                hasColor(color, contactColor ?? "#252525"),
              ) &&
              links.length > 0 &&
              links.every(({ color }) => hasColor(color, "#225EA8")),
            JSON.stringify([
              ...new Set(contacts.map(({ color }) => color)),
              "links",
              ...new Set(links.map(({ color }) => color)),
            ]),
          );
        }
        report(
          `${language} contact color keeps geometry${whatsApp ? " WhatsApp" : ""}${wrapped ? " wrapped" : ""}`,
          geometry[0] === geometry[1],
        );
      }
}

/** Verify per-field colors: each colored field's glyphs take its fill, while
 * neighbors, separators, and the following line keep theirs, and geometry is
 * identical to the uncolored render. */
async function fieldColors() {
  const navy = "#1E3A5F";
  const teal = "#115E59";
  const burgundy = "#701A32";
  const field = (text, style, color) => ({
    text,
    style,
    ...(color && { color }),
  });
  const standard = {
    title: "Product Manager",
    titleColor: burgundy,
    subtitle: "Northwind Group",
    subtitleColor: teal,
    details: [
      { text: "2021-04", direction: "ltr" },
      { text: "Porto", color: navy },
      { text: "2024-07", direction: "ltr" },
    ],
    achievements: ["Following line keeps the body color"],
  };
  const wrapping = `Harbor ${"evening workshop ".repeat(14)}Wrapped`;
  const custom = {
    rows: [
      {
        type: "inline",
        alignment: "paired",
        start: {
          separator: "dot",
          fields: [
            field("Analyst", "title"),
            field("Contoso Works", "subtitle", navy),
            field("Remote", "secondary"),
          ],
        },
        end: {
          separator: "bar",
          // A colored field with spaces must keep its measured width.
          fields: [
            field("2019 – 2023", "secondary", teal),
            field("Hybrid", "secondary"),
          ],
        },
      },
      {
        type: "inline",
        alignment: "start",
        start: {
          separator: "dot",
          fields: [
            field(wrapping, "secondary", burgundy),
            field("Trailing", "subtitle"),
          ],
        },
      },
      { type: "details", items: ["Following line keeps the body color"] },
    ],
  };
  const colored = [
    [standard.title, burgundy],
    [standard.subtitle, teal],
    ["Porto", navy],
    ["Contoso Works", navy],
    ["2019 – 2023", teal],
    [wrapping, burgundy],
  ];
  const strip = (value) =>
    JSON.parse(
      JSON.stringify(value, (key, item) =>
        ["color", "titleColor", "subtitleColor", "leadColor"].includes(key)
          ? undefined
          : item,
      ),
    );
  const value = resume("en-US", {
    entries: 1,
    settings: { marginLeft: 30, marginRight: 30 },
  });
  delete value.summary;
  value.contacts = [];
  value.sections = [
    { heading: value.sections[0].heading, entries: [standard, custom] },
  ];
  const glyphs = async (name, input) => {
    const { bytes } = await render(input);
    const file = `${output}/field-colors-${name}.pdf`;
    await writeFile(file, bytes);
    return extract(file, "--glyphs");
  };
  const plain = await glyphs("plain", strip(value));
  const painted = await glyphs("colored", value);
  const problems = [];
  if (painted.length !== plain.length)
    problems.push(`${painted.length} glyphs, expected ${plain.length}`);
  const lines = (list) => new Set(list.map((glyph) => glyph.baseline)).size;
  if (lines(painted) !== lines(plain))
    problems.push(`${lines(painted)} lines, expected ${lines(plain)}`);
  for (const [index, glyph] of plain.entries()) {
    const other = painted[index];
    if (
      other &&
      (other.char !== glyph.char ||
        other.page !== glyph.page ||
        Math.abs(other.x - glyph.x) > 0.01 ||
        Math.abs(other.baseline - glyph.baseline) > 0.01)
    ) {
      problems.push(`Glyph ${index} ${glyph.char} moved`);
      break;
    }
  }
  // Every glyph whose fill changed must belong, in order, to a colored field.
  const expected = colored.flatMap(([text, hex]) =>
    [...text.replace(/\s+/g, "")].map((char) => ({ char, hex })),
  );
  const changed = painted.filter(
    (glyph, index) => glyph.fill !== plain[index]?.fill && glyph.char.trim(),
  );
  const found = changed.map(({ char }) => char).join("");
  if (found !== expected.map(({ char }) => char).join(""))
    problems.push(`Changed fills on ${JSON.stringify(found.slice(0, 120))}`);
  for (const [index, glyph] of changed.entries())
    if (expected[index] && glyph.fill !== expected[index].hex) {
      problems.push(`${glyph.char} filled ${glyph.fill}`);
      break;
    }
  const separators = painted.filter(({ char }) => char === "·" || char === "|");
  if (separators.length < 3) problems.push("Separators were not extracted");
  // The paired row stays paired: its end group shares the start baseline.
  for (const [name, list] of [
    ["plain", plain],
    ["colored", painted],
  ]) {
    const chars = list.map(({ char }) => char).join("");
    const word = (text) => list[chars.indexOf(text)]?.baseline;
    if (word("Analyst") === undefined || word("Analyst") !== word("Hybrid"))
      problems.push(`The ${name} paired row did not pair`);
  }
  // The wrapped field spans more than one line and keeps its color on each.
  const wrapped = changed.filter(({ fill }) => fill === burgundy);
  if (new Set(wrapped.map(({ baseline }) => baseline)).size < 3)
    problems.push(
      "The wrapped colored field did not wrap in the narrow column",
    );
  try {
    await render({
      ...value,
      sections: [
        {
          ...value.sections[0],
          entries: [{ ...standard, titleColor: "#701a32" }],
        },
      ],
    });
    problems.push("Lowercase hex was accepted");
  } catch (error) {
    if (!/Invalid field color/.test(error.message))
      problems.push(`Unexpected rejection: ${error.message.slice(0, 120)}`);
  }
  report(
    "field colors stay on their own glyphs without moving any line",
    !problems.length,
    problems.slice(0, 5).join("; "),
  );
}

/** A valid PDF above the publication limit for the follow-up's application tests. */
async function oversized() {
  const value = resume("zh-Hans-CN", { entries: 1 });
  const chunks = hanSpecimenBlocks();
  value.sections[0].entries[0].achievements = chunks;
  value.sections[1].entries[0].achievements = chunks.map((text) => [
    { text, emphasis: true, href: "" },
  ]);
  const { bytes, layout, timings } = await render(value, false);
  results["oversized timings"] = timings;
  await writeFile(`${output}/oversized.pdf`, bytes);
  const { pages } = extract(`${output}/oversized.pdf`);
  report(
    `oversized fixture ${bytes.length} bytes, ${layout.length} pages`,
    bytes.length > 4 * 1024 * 1024 && pages.length === layout.length,
    `${bytes.length} bytes`,
  );
}

/** Verify numeric footer direction and extraction on a mirrored long document. */
async function numericFooters() {
  const value = resume("en-US", {
    entries: 210,
    settings: { pageNumbering: "shown", pageNumberFormat: "page-x-of-y" },
  });
  // Repeated Latin metrics allow this specimen to exercise pagination without
  // exhausting TeX's fixed table with thousands of contextual Arabic atoms.
  value.language = "ar-SA";
  value.direction = "rtl";
  value.labels = { page: "", of: "/" };
  delete value.numbering;
  const { bytes, layout } = await render(value);
  const source = `${output}/ar-numeric-footers.pdf`;
  await writeFile(source, bytes);
  const published = extract(source);
  const center =
    ((210 + value.settings.marginLeft - value.settings.marginRight) * mm) / 2;
  const expected = (index) => `${index + 1} / ${layout.length}`;
  const problems = layout.flatMap(({ lines }, index) => {
    const footer = lines.at(-1);
    const text = published.pages[index].trim().replace(/\s+/g, " ");
    return footer?.text === expected(index) &&
      text.endsWith(expected(index)) &&
      Math.abs((footer.left + footer.right) / 2 - center) < 1.2
      ? []
      : [`page ${index + 1}: ${footer?.text}`];
  });
  report(
    "RTL physical alignment and LTR numeric labels past page 30",
    layout.length > 30 && !problems.length,
    problems.slice(0, 5).join(", ") || `${layout.length} pages`,
  );
}

/** Fictional entries with distinct titles, links, and wrapping bullets. */
const keepWording = {
  "en-US": {
    headings: ["Experience", "Projects"],
    title: (index) => `Role ${index}`,
    subtitle: "Example Publishing Company",
    bullet: (index, at) =>
      `Bullet ${index}.${at} coordinated accessible publishing releases across several international editorial teams and reviewed their results.`,
    link: (index) => `Role ${index} site`,
  },
  "pt-BR": {
    headings: ["Experiência", "Projetos"],
    title: (index) => `Cargo ${index}`,
    subtitle: "Editora Exemplo Ltda.",
    bullet: (index, at) =>
      `Item ${index}.${at} coordenou lançamentos de publicações acessíveis com várias equipes editoriais internacionais e revisou os resultados obtidos.`,
    link: (index) => `Página do cargo ${index}`,
  },
};

/** A two-section resume whose entries are easy to find in the layout. */
function keepResume(
  language,
  {
    counts = [4, 4],
    bullets = 4,
    long = {},
    keep = [],
    rows = false,
    settings = {},
  } = {},
) {
  const words = keepWording[language];
  const value = resume("en-US", { entries: 2, settings });
  value.language = language;
  if (language === "pt-BR") value.labels = { page: "Página", of: "de" };
  let index = 0;
  value.sections = words.headings.map((heading, section) => ({
    heading,
    ...(keep[section] && { keep: keep[section] }),
    entries: Array.from({ length: counts[section] }, () => {
      index++;
      const achievements = Array.from(
        { length: long[index] ?? bullets },
        (_, at) => words.bullet(index, at + 1),
      );
      const links = [
        { url: `https://example.com/role-${index}`, label: words.link(index) },
      ];
      if (!rows)
        return {
          title: words.title(index),
          subtitle: words.subtitle,
          details: [{ text: "2020–2024", keepTogether: true }],
          achievements,
          links,
        };
      return {
        rows: [
          {
            type: "inline",
            alignment: "paired",
            start: {
              separator: "dot",
              fields: [
                { text: words.title(index), style: "title" },
                { text: words.subtitle, style: "subtitle" },
              ],
            },
            end: {
              separator: "dot",
              fields: [
                { text: "2020–2024", style: "secondary", keepTogether: true },
              ],
            },
          },
          { type: "details", items: achievements },
          { type: "links", items: links },
        ],
      };
    }),
  }));
  return value;
}

/** Body lines in print order with their page, without footers. */
function bodyLines(layout, value) {
  const footer = /^(Page|Página) \d+/;
  return flat(layout).filter(
    (line) =>
      !(value.settings.pageNumbering === "shown" && footer.test(line.text)),
  );
}

/** The lines of each entry, keyed by entry number, from its title line until
 * the next title or heading. */
function entryGroups(lines, value) {
  const headings = new Set(value.sections.map(({ heading }) => heading));
  const groups = new Map();
  let current;
  for (const line of lines) {
    // Custom rows print the title and subtitle on one line.
    const title = /^(?:Role|Cargo) (\d+)(?: ·|$)/.exec(line.text.trim());
    if (title) {
      current = Number(title[1]);
      groups.set(current, []);
    } else if (headings.has(line.text.trim())) current = undefined;
    if (current !== undefined) groups.get(current).push(line);
  }
  return groups;
}

const position = ({ page, y, text }) => `${page}:${y.toFixed(3)}:${text}`;
const placement = ({ page, text }) => `${page}:${text}`;
const split = (group) => new Set(group.map(({ page }) => page)).size > 1;

/** Shared problems for a protected layout compared with its Automatic twin. */
function keepProblems(value, kept, automatic) {
  const problems = layoutProblems(value, kept);
  for (const [index, page] of kept.entries())
    if (!page.lines.length) problems.push(`blank page ${index + 1}`);
  const keptLines = bodyLines(kept, value);
  const autoLines = bodyLines(automatic, value);
  // Everything before the first difference must print exactly as Automatic.
  const first = keptLines.findIndex(
    (line, at) => !autoLines[at] || position(line) !== position(autoLines[at]),
  );
  return { problems, keptLines, autoLines, first };
}

/** Outline destination pages and link annotations from the shipped reader. */
async function readerPages(bytes) {
  return readers.shipped.evaluate(
    async (data) => {
      // The reader module sets the worker for its PDF.js build.
      await import("/multiscript-browser.mjs");
      const { getDocument } = await import(
        `/${globalThis.proofReader}/pdf.mjs`
      );
      const task = getDocument({
        data: new Uint8Array(data),
        isEvalSupported: false,
      });
      try {
        const pdf = await task.promise;
        const outline = await Promise.all(
          ((await pdf.getOutline()) ?? []).map(async ({ title, dest }) => ({
            title,
            page: await pdf.getPageIndex(
              (Array.isArray(dest) ? dest : await pdf.getDestination(dest))[0],
            ),
          })),
        );
        const links = [];
        for (let page = 1; page <= pdf.numPages; page++)
          for (const { url } of await (
            await pdf.getPage(page)
          ).getAnnotations())
            if (url) links.push({ url, page: page - 1 });
        return { outline, links };
      } catch (error) {
        return { error: String(error) };
      } finally {
        await task.destroy();
      }
    },
    [...bytes],
  );
}

/** Keep together: exact fit, moves, oversized blocks, sections, and readers. */
async function pagination() {
  const both = async (name, value) => {
    const automatic = await render({
      ...value,
      sections: value.sections.map((section) => ({
        ...section,
        keep: undefined,
      })),
    });
    const kept = await render(value);
    await writeFile(`${output}/${name}-automatic.pdf`, automatic.bytes);
    await writeFile(`${output}/${name}.pdf`, kept.bytes);
    return { automatic, kept };
  };

  // Automatic output is unchanged: the same source never names a keep macro.
  const { source: plainSource } = await render(
    keepResume("en-US", { counts: [2, 1] }),
    false,
  );
  report(
    "keep: Automatic source has no keep commands",
    !plainSource.includes("VersoKeep"),
  );

  // A weighted paired row wraps at real shaped widths and travels as one entry.
  {
    const value = keepResume("en-US", {
      counts: [5, 5],
      rows: true,
      keep: ["entries", "entries"],
    });
    const continuation = "End of weighted subtitle";
    for (const section of value.sections)
      for (const entry of section.entries) {
        const row = entry.rows[0];
        Object.assign(row.start.fields[1], {
          text: `${"International publishing operations ".repeat(5)}${continuation}`,
          weight: "semibold",
        });
        row.end.fields[0].weight = "extra-light";
      }
    const { automatic, kept } = await both("keep-weighted-rows", value);
    const { problems, keptLines, autoLines } = keepProblems(
      value,
      kept.layout,
      automatic.layout,
    );
    const autoGroups = entryGroups(autoLines, value);
    const groups = entryGroups(keptLines, value);
    if (![...autoGroups.values()].some(split))
      problems.push("Automatic has no split");
    if (groups.size !== 10 || [...groups.values()].some(split))
      problems.push("a protected entry is missing or split");
    if (
      keptLines.filter(
        ({ text, face }) =>
          text.includes(continuation) && face === "Inter-SemiBold",
      ).length !== 10
    )
      problems.push("weighted continuations missing");
    report(
      "keep: a wrapping weighted pair travels with its entry",
      !problems.length,
      problems.join("; "),
    );
  }

  // A block that fits stays exactly where normal flow puts it.
  {
    const value = keepResume("en-US", {
      counts: [2, 1],
      keep: ["entries", "section"],
    });
    const { automatic, kept } = await both("keep-no-move", value);
    const { problems, keptLines, autoLines } = keepProblems(
      value,
      kept.layout,
      automatic.layout,
    );
    if (
      keptLines.map(position).join("\n") !== autoLines.map(position).join("\n")
    )
      problems.push("positions differ from Automatic");
    report(
      "keep: blocks that fit print as Automatic",
      !problems.length,
      problems.join("; "),
    );
  }

  // Entries that straddle a page move whole; earlier lines do not move.
  for (const [language, rows] of [
    ["en-US", false],
    ["pt-BR", false],
    ["en-US", true],
  ]) {
    const name = `keep-move-${language}${rows ? "-rows" : ""}`;
    const value = keepResume(language, {
      counts: [5, 5],
      rows,
      keep: ["entries", "entries"],
    });
    const { automatic, kept } = await both(name, value);
    const { problems, keptLines, autoLines } = keepProblems(
      value,
      kept.layout,
      automatic.layout,
    );
    const autoGroups = entryGroups(autoLines, value);
    const keptGroups = entryGroups(keptLines, value);
    const straddled = [...autoGroups].filter(([, group]) => split(group));
    if (!straddled.length)
      problems.push("no entry straddles a page in Automatic");
    for (const [index, group] of keptGroups)
      if (split(group)) problems.push(`entry ${index} still splits`);
    const [moved] = straddled[0] ?? [];
    const title = keptGroups.get(moved)?.[0];
    const pageTop = autoLines.find((line) => line.page === title?.page);
    if (!title || keptLines.find((line) => line.page === title.page) !== title)
      problems.push(`entry ${moved} does not start its page`);
    else if (Math.abs(title.y - pageTop.y) > 0.01)
      problems.push(`entry ${moved} title baseline ${title.y} != ${pageTop.y}`);
    // Earlier lines stay on their pages. Spacing may differ by the glue TeX
    // shrinks on an overfull Automatic page; a kept block never shrinks.
    const autoTitle = autoGroups.get(moved)?.[0];
    for (const [at, line] of autoLines
      .slice(0, autoLines.indexOf(autoTitle))
      .entries())
      if (placement(line) !== placement(keptLines[at]))
        problems.push(`line ${at} before entry ${moved} moved: ${line.text}`);
    if (kept.keepOverflow.length) problems.push("unexpected overflow");
    // Links and bookmarks follow the moved block.
    const { outline, links, error } = await readerPages(kept.bytes);
    if (error) problems.push(error);
    const link = links?.find(
      ({ url }) => url === `https://example.com/role-${moved}`,
    );
    if (link?.page !== title?.page) problems.push(`link on page ${link?.page}`);
    for (const { heading } of value.sections) {
      const line = keptLines.find(({ text }) => text.trim() === heading);
      const mark = outline?.find(({ title: label }) => label === heading);
      if (!line || mark?.page !== line.page)
        problems.push(`bookmark ${heading} on page ${mark?.page}`);
    }
    report(
      `${name}: straddling entries move whole`,
      !problems.length,
      problems.join("; "),
    );
  }

  // Exact fit: at the threshold where a kept entry still fits, its last line
  // sits on the bottom of the text area; a hair more margin moves it whole.
  {
    const base = keepResume("en-US", {
      counts: [5, 5],
      keep: ["entries", "entries"],
    });
    const target = 2;
    const at = async (margin) => {
      const value = structuredClone(base);
      value.settings.marginBottom = margin;
      const { layout } = await render(value);
      return entryGroups(bodyLines(layout, value), value).get(target);
    };
    let low = 5;
    let high = 150;
    for (let step = 0; step < 16; step++) {
      const middle = (low + high) / 2;
      if ((await at(middle))[0].page === 0) low = middle;
      else high = middle;
    }
    const problems = [];
    const fits = await at(low);
    const moves = await at(high);
    const tolerance = (high - low) * mm + 0.01;
    if (split(fits) || fits[0].page !== 0) problems.push("does not fit");
    else if (Math.abs(fits.at(-1).y - low * mm) > tolerance)
      problems.push(
        `last baseline ${fits.at(-1).y} is not on the bottom margin ${low * mm}`,
      );
    if (split(moves) || moves[0].page !== 1) problems.push("does not move");
    results["keep exact fit"] = { low, high };
    report(
      `keep: an entry that fits exactly stays (within ${tolerance.toFixed(3)} pt)`,
      !problems.length,
      problems.join("; "),
    );
  }

  // A heading near the bottom moves with the first entry.
  {
    const base = keepResume("en-US", {
      counts: [3, 3],
      keep: [undefined, "entries"],
    });
    const headingPage = (layout, value) =>
      bodyLines(layout, value).find(({ text }) => text.trim() === "Projects")
        .page;
    let low = 5;
    let high = 150;
    const automaticAt = async (margin) => {
      const value = structuredClone(base);
      value.settings.marginBottom = margin;
      delete value.sections[1].keep;
      return { value, ...(await render(value)) };
    };
    for (let step = 0; step < 16; step++) {
      const middle = (low + high) / 2;
      const { value, layout } = await automaticAt(middle);
      if (headingPage(layout, value) === 0) low = middle;
      else high = middle;
    }
    const value = structuredClone(base);
    value.settings.marginBottom = low;
    const automatic = await automaticAt(low);
    const kept = await render(value);
    const problems = layoutProblems(value, kept.layout);
    const autoLines = bodyLines(automatic.layout, value);
    const keptLines = bodyLines(kept.layout, value);
    const autoFirst = entryGroups(autoLines, value).get(4);
    if (headingPage(automatic.layout, value) !== 0 || !split(autoFirst))
      problems.push("Automatic does not leave the heading at the bottom");
    const heading = keptLines.find(({ text }) => text.trim() === "Projects");
    if (
      heading.page !== 1 ||
      keptLines.find(({ page }) => page === 1) !== heading
    )
      problems.push("heading stays behind");
    if (split(entryGroups(keptLines, value).get(4)))
      problems.push("first entry splits");
    report(
      "keep: a heading near the bottom moves with its first entry",
      !problems.length,
      problems.join("; "),
    );
  }

  // An entry taller than a page breaks as Automatic and is named.
  {
    const value = keepResume("en-US", {
      counts: [3, 2],
      long: { 2: 40 },
      keep: ["entries", "entries"],
    });
    const { automatic, kept } = await both("keep-oversized-entry", value);
    const { problems, keptLines, autoLines } = keepProblems(
      value,
      kept.layout,
      automatic.layout,
    );
    const autoGroup = entryGroups(autoLines, value).get(2);
    const keptGroup = entryGroups(keptLines, value).get(2);
    if (!split(keptGroup)) problems.push("oversized entry does not break");
    if (keptGroup.map(placement).join() !== autoGroup.map(placement).join())
      problems.push("oversized entry breaks unlike Automatic");
    for (const [index, group] of entryGroups(keptLines, value))
      if (index !== 2 && split(group)) problems.push(`entry ${index} splits`);
    const expected = [{ section: "Experience", position: 2, entry: "Role 2" }];
    if (JSON.stringify(kept.keepOverflow) !== JSON.stringify(expected))
      problems.push(`overflow ${JSON.stringify(kept.keepOverflow)}`);
    report(
      "keep: an oversized entry breaks and is named",
      !problems.length,
      problems.join("; "),
    );
  }

  // Keep section together: a section moves whole, or breaks between entries
  // when it is taller than a page.
  {
    const value = keepResume("en-US", {
      counts: [4, 3],
      keep: [undefined, "section"],
    });
    const { automatic, kept } = await both("keep-section", value);
    const { problems, keptLines, autoLines } = keepProblems(
      value,
      kept.layout,
      automatic.layout,
    );
    const section = (lines) => {
      const start = lines.findIndex(({ text }) => text.trim() === "Projects");
      return lines.slice(start);
    };
    if (!split(section(autoLines))) problems.push("section fits in Automatic");
    if (split(section(keptLines))) problems.push("kept section splits");
    const [heading] = section(keptLines);
    if (
      heading.page !== section(autoLines)[0].page + 1 ||
      keptLines.find(({ page }) => page === heading.page) !== heading
    )
      problems.push("section does not start the next page");
    report(
      "keep: a section that fits a page moves whole",
      !problems.length,
      problems.join("; "),
    );
  }
  {
    const value = keepResume("en-US", {
      counts: [1, 9],
      keep: [undefined, "section"],
    });
    const { automatic, kept } = await both("keep-section-oversized", value);
    const { problems, keptLines } = keepProblems(
      value,
      kept.layout,
      automatic.layout,
    );
    const groups = entryGroups(keptLines, value);
    for (const [index, group] of groups)
      if (split(group)) problems.push(`entry ${index} splits`);
    const start = keptLines.findIndex(({ text }) => text.trim() === "Projects");
    if (new Set(keptLines.slice(start).map(({ page }) => page)).size < 2)
      problems.push("section did not need to break");
    if (keptLines[start].page !== groups.get(2)[0].page)
      problems.push("heading is apart from its first entry");
    if (
      JSON.stringify(kept.keepOverflow) !==
      JSON.stringify([{ section: "Projects" }])
    )
      problems.push(`overflow ${JSON.stringify(kept.keepOverflow)}`);
    report(
      "keep: an oversized section breaks only between entries and is named",
      !problems.length,
      problems.join("; "),
    );
  }

  // Page numbers count the pages the moved blocks produce.
  {
    const value = keepResume("en-US", {
      counts: [6, 6],
      keep: ["entries", "section"],
      settings: { pageNumbering: "shown", pageNumberFormat: "page-x-of-y" },
    });
    const { kept } = await both("keep-page-numbers", value);
    const problems = layoutProblems(value, kept.layout);
    for (const [index, page] of kept.layout.entries())
      if (
        !page.lines.some(
          ({ text }) =>
            text.trim() === `Page ${index + 1} of ${kept.layout.length}`,
        )
      )
        problems.push(`page ${index + 1} footer`);
    report(
      "keep: Page X of Y counts the moved pages",
      !problems.length,
      problems.join("; "),
    );
  }
}

/** Check whole project links, wrapped fragments, and their clickable areas. */
async function entryLinks() {
  const home = "https://example.com/showcase";
  const repository = "https://github.com/example/showcase";
  const raw = `https://example.com/${"wide".repeat(65)}/final`;
  const chain = ["FontAwesome5Free-Solid-900", 0xf0c1];
  const github = ["FontAwesome6Brands-Regular-400", 0xf09b];
  const iconColor = "#234567";
  const longLabel = `Guide ${"and project documentation ".repeat(9)}Complete`;
  const cases = [
    { name: "English default", labels: ["Website", "GitHub"] },
    { name: "English icons", labels: ["Website", "GitHub"], icons: true },
    { name: "English side by side", labels: ["Website", "GitHub"], side: true },
    {
      name: "English both",
      labels: ["Website", "GitHub"],
      icons: true,
      side: true,
    },
    {
      name: "Portuguese custom",
      tag: "pt-BR",
      labels: ["Site", "GitHub"],
      icons: true,
      side: true,
      custom: true,
    },
    {
      name: "Portuguese narrow",
      tag: "pt-BR",
      labels: ["M".repeat(26), "W".repeat(26)],
      icons: true,
      side: true,
      custom: true,
      narrow: true,
      wraps: true,
    },
    {
      name: "English long label",
      labels: [longLabel, "GitHub"],
      icons: true,
      side: true,
      wraps: true,
      oversize: true,
    },
    {
      name: "English raw URL",
      labels: ["", "GitHub"],
      icons: true,
      side: true,
      custom: true,
      wraps: true,
      oversize: true,
    },
    {
      name: "Arabic mixed label",
      tag: "ar-SA",
      labels: ["موقع Atlas", "GitHub"],
      icons: true,
      side: true,
      custom: true,
    },
  ];
  for (const [
    index,
    {
      name,
      tag = "en-US",
      labels,
      icons,
      side,
      custom,
      narrow,
      wraps,
      oversize,
    },
  ] of cases.entries()) {
    const value = resume(tag === "pt-BR" ? "en-US" : tag, {
      entries: 1,
      settings: {
        iconColor,
        linkColor: "#154E9C",
        ...(narrow && { fontSize: 12, marginLeft: 35, marginRight: 35 }),
      },
    });
    value.language = tag;
    delete value.summary;
    value.contacts = [];
    const url = labels[0] ? home : raw;
    const items = [
      { label: labels[0], url, ...(icons && { glyph: chain }) },
      { label: labels[1], url: repository, ...(icons && { glyph: github }) },
    ];
    const entries = [
      custom
        ? {
            rows: [
              {
                type: "inline",
                alignment: "start",
                start: {
                  separator: "space",
                  fields: [{ text: "Atlas", style: "title" }],
                },
              },
              { type: "links", items },
              { type: "details", items: ["Following detail"] },
            ],
          }
        : { title: "Atlas", links: items },
    ];
    value.sections = [
      {
        heading: tag === "ar-SA" ? "المشاريع" : "Showcase",
        entries,
        ...(side && { linkArrangement: "side-by-side" }),
      },
    ];
    const result = await render(value);
    const file = `${output}/links-${index}.pdf`;
    await writeFile(file, result.bytes);
    const independent = extract(file);
    const [geometry] = extract(file, "--link-geometry");
    const [read] = (await inspect("shipped", result.bytes)).pages;
    const problems = layoutProblems(value, result.layout);
    const [page] = result.layout;
    const linkedLines = page.lines.filter(({ atoms }) =>
      atoms.some(({ link }) => link !== undefined),
    );
    const [first, second] = items.map((_, id) =>
      linkedLines.filter(({ atoms }) => atoms.some(({ link }) => link === id)),
    );
    if (
      (oversize ? first.length < 2 : first.length !== 1) ||
      second.length !== 1
    )
      problems.push(
        `unexpected lines per link: ${first.length}, ${second.length}`,
      );
    if ((first.at(-1) === second[0]) !== Boolean(side && !wraps))
      problems.push("wrong shared baseline");
    if (
      first.at(-1)?.y < second[0]?.y ||
      (custom &&
        !page.lines.some(
          ({ text, y }) =>
            text.trim().endsWith("Following detail") && y < second[0]?.y,
        ))
    )
      problems.push("Links block order");
    const expected = labels[0] || raw;
    const normalize = (text) => text.replace(/\s+/gu, " ").trim();
    const joined = (text) => normalize(text).replaceAll(" ", "");
    for (const [kind, text] of [
      ["reader", read.text],
      ["selection", read.copy],
      ["extractor", independent.pages[0]],
    ]) {
      if (
        !(oversize
          ? joined(text).includes(joined(`${expected}${labels[1]}`))
          : normalize(text).includes(`${expected} ${labels[1]}`))
      )
        problems.push(`${kind} link wording or order: ${JSON.stringify(text)}`);
    }
    const contains = ([left, bottom, right, top], x, y) =>
      left <= x && x <= right && bottom <= y && y <= top;
    const destinations = (x, y) =>
      geometry.links
        .filter(({ rect }) => contains(rect, x, y))
        .map(({ url }) => url);
    for (const { atoms, y } of linkedLines)
      for (const { left, right, link } of atoms) {
        if (link === undefined) continue;
        const expectedUrl = items[link].url;
        for (const fraction of [0.05, 0.5, 0.95]) {
          const hits = destinations(left + (right - left) * fraction, y);
          if (hits.length !== 1 || hits[0] !== expectedUrl) {
            problems.push("label fragment hit target");
            break;
          }
        }
      }
    const paths = geometry.paths.filter(({ fill }) => fill === iconColor);
    if (paths.length !== (icons ? 2 : 0))
      problems.push("unexpected icon count or color");
    const rtl = tag === "ar-SA";
    for (const [
      id,
      {
        rect: [left, bottom, right, top],
      },
    ] of paths.entries()) {
      const hits = destinations((left + right) / 2, (bottom + top) / 2);
      if (hits.length !== 1 || hits[0] !== items[id].url)
        problems.push("icon hit target");
      const line = [first, second][id][0];
      const label = line?.atoms.filter(({ link }) => link === id) ?? [];
      if (!(
        bottom <= line?.y + 3 &&
        top >= line?.y &&
        (rtl
          ? left >= Math.max(...label.map(({ right }) => right))
          : right <= Math.min(...label.map(({ left }) => left)))
      ))
        problems.push("icon must lead its label on the first line");
    }
    if (side && !wraps && first[0] && second[0]) {
      const bounds = items.map(({ url }) => {
        const boxes = geometry.links
          .filter((link) => link.url === url)
          .map(({ rect }) => rect);
        return [
          Math.min(...boxes.map(([left]) => left)),
          Math.max(...boxes.map(([, , right]) => right)),
        ];
      });
      const [left, right] = rtl ? bounds.slice().reverse() : bounds;
      if (
        !(left[1] < right[0]) ||
        destinations((left[1] + right[0]) / 2, first[0].y).length
      )
        problems.push("link order or clickable separator");
    }
    report(`entry links: ${name}`, !problems.length, problems.join("; "));
  }
}

/** Check side-by-side link gaps: the shared minimum across fonts and sizes, exact
 * placement, inert gaps, and one destination per icon and label fragment. */
async function linkGaps() {
  const home = "https://example.com/showcase";
  const repository = "https://github.com/example/showcase";
  const chain = ["FontAwesome5Free-Solid-900", 0xf0c1];
  const github = ["FontAwesome6Brands-Regular-400", 0xf09b];
  const iconColor = "#234567";
  const shipped = Number(
    /\bmin:\s*([\d.]+)/u.exec(
      await readFile("types-and-constants/layout.ts", "utf8"),
    )?.[1],
  );
  const fonts = ["inter", "source-sans-3", "source-serif-4"];
  const sizes = [10, 12];
  const matrix = fonts.flatMap((fontFamily) =>
    sizes.map((fontSize) => ({ fontFamily, fontSize })),
  );
  let index = 0;
  /** Render one Links block and return its problems and measured gap. */
  const probe = async ({
    gap,
    fontFamily = "inter",
    fontSize = 10,
    tag = "en-US",
    labels = ["Website", "GitHub"],
    icons = false,
    custom = false,
    shape = "projects",
    narrow = false,
    wraps = false,
    oversize = false,
  }) => {
    const value = resume(tag, {
      entries: 1,
      settings: {
        fontFamily,
        fontSize,
        iconColor,
        linkColor: "#154E9C",
        ...(narrow && { marginLeft: 35, marginRight: 35 }),
      },
    });
    delete value.summary;
    value.contacts = [];
    const glyphs = [chain, github];
    const items = labels.map((label, at) => ({
      label,
      url: [home, repository][at],
      ...(icons && { glyph: glyphs[at] }),
    }));
    const entry = custom
      ? {
          rows: [
            {
              type: "inline",
              alignment: "start",
              start: {
                separator: "space",
                fields: [{ text: "Atlas", style: "title" }],
              },
            },
            { type: "links", items },
            { type: "details", items: ["Following detail"] },
          ],
        }
      : shape === "language"
        ? // A spoken language: bold lead, level, an evidence note, then links.
          {
            lead: "Portuguese",
            details: [{ text: "Native" }],
            notes: [[{ text: "Language certificate" }]],
            links: items,
          }
        : shape === "experience"
          ? {
              title: "Designer",
              subtitle: "Northwind",
              details: [{ text: "Recife" }],
              achievements: ["Led research"],
              links: items,
            }
          : { title: "Atlas", links: items };
    value.sections = [
      {
        heading: tag === "ar-SA" ? "المشاريع" : "Showcase",
        ...(shape === "language" && { compact: true }),
        linkArrangement: "side-by-side",
        ...(gap !== undefined && { linkGapPt: gap }),
        entries: [entry],
      },
    ];
    const result = await render(value);
    const file = `${output}/link-gap-${index++}.pdf`;
    await writeFile(file, result.bytes);
    const independent = extract(file);
    const [geometry] = extract(file, "--link-geometry");
    const [read] = (await inspect("shipped", result.bytes)).pages;
    const problems = layoutProblems(value, result.layout);
    const [page] = result.layout;
    const linked = page.lines.filter(({ atoms }) =>
      atoms.some(({ link }) => link !== undefined),
    );
    const lines = items.map((_, id) =>
      linked.filter(({ atoms }) => atoms.some(({ link }) => link === id)),
    );
    const [first, second = []] = lines;
    if (
      (oversize ? first.length < 2 : first.length !== 1) ||
      (items.length > 1 && second.length !== 1)
    )
      problems.push(`lines per link: ${lines.map(({ length }) => length)}`);
    if (items.length > 1 && (first.at(-1) === second[0]) === wraps)
      problems.push(wraps ? "pair did not wrap" : "pair is not on one line");
    const normalize = (text) => text.replace(/\s+/gu, " ").trim();
    const joined = (text) => normalize(text).replaceAll(" ", "");
    const expected = labels.join(" ");
    for (const [kind, text] of [
      ["reader", read.text],
      ["selection", read.copy],
      ["extractor", independent.pages[0]],
    ])
      if (
        !(oversize
          ? joined(text).includes(joined(expected)) &&
            normalize(text).includes(` ${labels.at(-1)}`)
          : normalize(text).includes(expected))
      )
        problems.push(`${kind} labels: ${JSON.stringify(normalize(text))}`);
    const contains = ([left, bottom, right, top], x, y) =>
      left <= x && x <= right && bottom <= y && y <= top;
    const destinations = (x, y) =>
      geometry.links
        .filter(({ rect }) => contains(rect, x, y))
        .map(({ url }) => url);
    for (const { atoms, y } of linked)
      for (const { left, right, link } of atoms) {
        if (link === undefined) continue;
        for (const fraction of [0.05, 0.5, 0.95]) {
          const hits = destinations(left + (right - left) * fraction, y);
          if (hits.length !== 1 || hits[0] !== items[link].url) {
            problems.push("label hit area");
            break;
          }
        }
      }
    const paths = geometry.paths.filter(({ fill }) => fill === iconColor);
    if (paths.length !== (icons ? items.length : 0))
      problems.push("icon count or color");
    for (const [
      id,
      {
        rect: [left, bottom, right, top],
      },
    ] of paths.entries()) {
      const hits = destinations((left + right) / 2, (bottom + top) / 2);
      if (hits.length !== 1 || hits[0] !== items[id].url)
        problems.push("icon hit area");
    }
    const rtl = tag === "ar-SA";
    const bounds = items.map(({ url }) => {
      const boxes = geometry.links
        .filter((link) => link.url === url)
        .map(({ rect }) => rect);
      return [
        Math.min(...boxes.map(([left]) => left)),
        Math.max(...boxes.map(([, , right]) => right)),
      ];
    });
    let measured;
    if (items.length > 1 && !wraps) {
      const [left, right] = rtl ? bounds.slice().reverse() : bounds;
      measured = right[0] - left[1];
      if (measured < -0.01) problems.push("hit areas overlap");
      if (
        measured > 0.01 &&
        destinations((left[1] + right[0]) / 2, first[0].y).length
      )
        problems.push("clickable gap");
      if (gap !== undefined && Math.abs(measured - gap * pt) > 0.02)
        problems.push(`gap ${measured.toFixed(3)} bp, expected ${gap} pt`);
    }
    if (wraps && second[0]) {
      // A wrapped link starts at the printable start edge, with no gap before it.
      const [start] = bounds[1];
      const edge = rtl
        ? (value.settings.pageSize === "a4" ? 210 : 215.9) * mm -
          value.settings.marginRight * mm
        : value.settings.marginLeft * mm;
      const lead = rtl ? bounds[1][1] : start;
      if (Math.abs(lead - edge) > 0.6)
        problems.push(`wrapped link starts ${(lead - edge).toFixed(2)} bp off`);
    }
    return { problems, measured };
  };

  // The minimum: every font and size, both links on one line, no icons.
  const candidates = [0, 0.5, 1, 1.5, 2];
  const passed = new Map();
  for (let at = 0; at < candidates.length; at++) {
    const gap = candidates[at];
    const failures = [];
    for (const combination of matrix) {
      const { problems } = await probe({ gap, ...combination });
      if (problems.length)
        failures.push(
          `${combination.fontFamily} ${combination.fontSize} pt: ${problems.join("; ")}`,
        );
    }
    passed.set(gap, !failures.length);
    console.log(
      `${failures.length ? "fails" : "passes"} · link gap ${gap} pt${failures.length ? ` · ${failures.join(" | ")}` : ""}`,
    );
    if (gap === candidates.at(-1) && failures.length && gap < 6)
      candidates.push(gap + 0.5);
  }
  const minimum = candidates.find((gap) =>
    candidates
      .filter((other) => other >= gap)
      .every((other) => passed.get(other)),
  );
  report(
    "link gaps: shared minimum",
    minimum !== undefined && minimum === shipped,
    `lowest passing ${minimum ?? "none through 6"} pt; LINK_GAP.min is ${shipped} pt`,
  );

  // Every font and size at a typed decimal just above the minimum, 6, and 24 pt.
  for (const gap of [Number((shipped + 0.05).toFixed(2)), 6, 24])
    for (const combination of matrix) {
      const { problems } = await probe({ gap, ...combination });
      report(
        `link gaps: ${gap} pt ${combination.fontFamily} ${combination.fontSize} pt`,
        !problems.length,
        problems.join("; "),
      );
    }

  const cases = [
    ...[undefined, 6].flatMap((gap) =>
      [false, true].flatMap((icons) =>
        [false, true].map((custom) => ({
          name: `${gap === undefined ? "Auto" : `${gap} pt`}${icons ? " icons" : ""}${custom ? " custom" : ""}`,
          gap,
          icons,
          custom,
        })),
      ),
    ),
    { name: "single link", gap: 6, labels: ["Website"], icons: true },
    // Link settings apply to every section kind; the renderer sees two entry
    // shapes besides Projects: titled entries (Experience, Education,
    // Certifications, Custom) and compact spoken languages.
    ...["experience", "language"].flatMap((shape) =>
      [undefined, shipped, 6].flatMap((gap) =>
        [false, true].map((icons) => ({
          name: `${shape} ${gap === undefined ? "Auto" : `${gap} pt`}${icons ? " icons" : ""}`,
          shape,
          gap,
          icons,
        })),
      ),
    ),
    {
      name: "Arabic",
      gap: 6,
      tag: "ar-SA",
      labels: ["موقع Atlas", "GitHub"],
      icons: true,
      custom: true,
    },
    {
      name: "near-margin pair wraps flush",
      gap: 6,
      fontSize: 12,
      labels: ["M".repeat(26), "W".repeat(26)],
      icons: true,
      custom: true,
      narrow: true,
      wraps: true,
    },
    {
      name: "oversized link",
      gap: 6,
      labels: [
        `Guide ${"and project documentation ".repeat(9)}Complete`,
        "GitHub",
      ],
      icons: true,
      wraps: true,
      oversize: true,
    },
  ];
  for (const { name, ...options } of cases) {
    const { problems } = await probe(options);
    report(`link gaps: ${name}`, !problems.length, problems.join("; "));
  }
}

/** Verify the faces and Arabic outlines actually embedded in the PDF. */
async function fieldWeights() {
  const weights = {
    "extra-light": "ExtraLight",
    light: "Light",
    regular: "Regular",
    semibold: "Semibold",
    bold: "Bold",
    black: "Black",
  };
  for (const [fontFamily, family] of [
    ["inter", "Inter"],
    ["source-sans-3", "SourceSans3"],
    ["source-serif-4", "SourceSerif4"],
  ]) {
    for (const language of ["en-US", "pt-BR"]) {
      for (const [weight, suffix] of Object.entries(weights)) {
        const heading =
          language === "pt-BR" ? "Seção de atuação" : "Work history";
        const value = resume("en-US", {
          settings: {
            fontFamily,
            nameWeight: weight,
            sectionWeight: weight,
            entryTitleWeight: weight,
            entrySubtitleWeight: weight,
          },
        });
        value.language = language;
        if (language === "pt-BR") {
          value.name = "João Gonçalves";
          value.summary = {
            heading: "Sobre mim",
            text: "Produção de soluções acessíveis.",
          };
        }
        value.sections = [
          {
            heading,
            entries: [
              { title: "Standard title", subtitle: "Standard subtitle" },
              { lead: "Language name", details: [{ text: "Fluent" }] },
              {
                rows: [
                  {
                    type: "inline",
                    alignment: "paired",
                    start: {
                      separator: "space",
                      fields: [{ text: "Arranged title", style: "title" }],
                    },
                    end: {
                      separator: "space",
                      fields: [
                        { text: "Weighted field", style: "secondary", weight },
                      ],
                    },
                  },
                ],
              },
            ],
          },
        ];
        const { bytes, layout } = await render(value);
        const file = `${output}/${fontFamily}-${language}-${weight}.pdf`;
        await writeFile(file, bytes);
        const face = `${family}-${family === "Inter" && weight === "semibold" ? "SemiBold" : suffix}`;
        const lines = flat(layout);
        const fonts = extract(file).fonts;
        const checks = [
          value.name,
          value.summary.heading,
          heading,
          "Standard title",
          "Standard subtitle",
        ].every((text) =>
          lines.some((line) => line.text === text && line.face === face),
        );
        const languageBold = lines.some(
          (line) =>
            line.text.startsWith("Language name") &&
            line.face === `${family}-Bold`,
        );
        // Both sides of the arranged pair share one line in diagnostics.
        const arranged = lines.some(
          (line) =>
            line.text.includes("Arranged title") &&
            line.text.includes("Weighted field") &&
            line.face === face,
        );
        report(
          `weights: ${fontFamily} ${language} ${weight}`,
          checks &&
            languageBold &&
            arranged &&
            fonts.some((font) => font.endsWith(`+${face}`)),
          JSON.stringify({ face, fonts, checks, languageBold, arranged }),
        );
      }
    }
  }

  const decoded = `${output}/arabic.ttf`;
  await writeFile(
    decoded,
    brotliDecompressSync(await readFile(`${directory}/packs/arabic.font.br`)),
  );
  const outlines = {};
  for (const [weight, expected] of [
    ["regular", 400],
    ["extra-light", 400],
    ["light", 400],
    ["semibold", 600],
    ["bold", 700],
    ["black", 700],
  ]) {
    const sample = resume("ar-SA", { settings: { nameWeight: weight } });
    Object.assign(sample, {
      name: "ا",
      sections: [],
      summary: undefined,
      contacts: [],
    });
    const file = `${output}/arabic-${weight}.pdf`;
    await writeFile(file, (await render(sample)).bytes);
    const { outline, ink, reference } = extract(decoded, "--weight-ink", file);
    outlines[weight] = JSON.stringify(outline);
    report(
      `weights: Arabic ${weight} uses ${expected} outline`,
      ink.every(
        (size, index) => Math.abs(size - reference[expected][index]) < 0.002,
      ),
      JSON.stringify({ ink, expected: reference[expected] }),
    );
  }
  report(
    "weights: Arabic fallback contours match Regular and Semibold is distinct",
    outlines["extra-light"] === outlines.regular &&
      outlines.light === outlines.regular &&
      outlines.semibold !== outlines.regular &&
      outlines.semibold !== outlines.bold &&
      outlines.black === outlines.bold,
  );
  for (const [weight, latin, cjk, arabic] of [
    ["extra-light", "ExtraLight", 200, 400],
    ["light", "Light", 300, 400],
    ["semibold", "SemiBold", 600, 600],
  ]) {
    const text = "Atlas 日本 حَقّ";
    const mixed = resume("en-US", {
      settings: { nameWeight: weight, sectionWeight: weight },
    });
    const field = { text, style: "secondary", weight };
    Object.assign(mixed, {
      name: text,
      form: "jp",
      contacts: [],
      summary: { ...mixed.summary, heading: text },
      sections: [
        {
          heading: text,
          entries: [
            {
              rows: [
                {
                  type: "inline",
                  alignment: "start",
                  start: { separator: "space", fields: [field] },
                },
              ],
            },
          ],
        },
      ],
    });
    const file = `${output}/mixed-${weight}.pdf`;
    await writeFile(file, (await render(mixed)).bytes);
    const { fonts, pages } = extract(file);
    report(
      `weights: mixed name, headings and field at ${weight}`,
      [`Inter-${latin}`, `Noto-jp-${cjk}`, `Noto-arabic-${arabic}`].every(
        (face) => fonts.some((font) => font.endsWith(`+${face}`)),
      ) &&
        ["Atlas", "日本", "ح"].every((snippet) =>
          pages.join("").includes(snippet),
        ),
      JSON.stringify({ fonts, pages }),
    );
  }
}

try {
  const parts = {
    contents,
    boundaries,
    layouts,
    entryRows,
    entryLinks,
    linkGaps,
    contactColors,
    fieldColors,
    fieldWeights,
    oversized,
    numericFooters,
    pagination,
  };
  for (const [name, run] of Object.entries(parts))
    if (part === "all" || part === name) await run();
} finally {
  await writeFile(
    `${output}/results.json`,
    JSON.stringify(
      { engine, browser: browser.version(), results, failures },
      null,
      2,
    ) + "\n",
  );
  await browser.close();
  server.close();
}
console.log(`${failures.length} failures. Results: ${output}`);
if (failures.length) process.exitCode = 1;

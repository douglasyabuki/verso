# Browser compiler maintenance and historical proof

The active application uses workspace schema 2 and template
`yabuki-reference@2.0.0`. Earlier schema/template descriptions and dated results
below are historical observations, not current acceptance claims. The
[architecture reference](architecture.md#readiness-and-output) describes active
output and preview ownership; see [development setup](../development/setup.md)
for editor prerequisites and [testing](../development/testing.md) for application checks.

## Independent compiler proof

The independent demonstration server can be started separately from the editor:

```sh
npm ci
npm run compiler:prepare
npm run compiler:proof
```

Open <http://127.0.0.1:3199>. Python 3.10+ with lzma support prepares assets using its standard
library. The browser runtime uses no compilation server, Docker, package proxy,
or third-party font/package requests. The local Node process only serves files.

The reference comparison requires private inputs that are not distributed with
this repository. A fresh checkout can prepare the compiler assets and run the
editor with fictional content, but cannot reproduce that comparison alone.

## Multiscript release gate

Run the desktop Chromium renderer checks and the guest and account journeys,
including private version capture, shared PDF bytes across renderer changes,
and the Han pack memory scenarios. See the [current capture gate](#version-capture-gate).
The guest-only handoff passed on 2026-12-03. The subsequent integration
results include reviewed and automatic publication, both since retired.
The Verso DVI exporter writes the PDFs. The shipped reader remains PDF.js 5.5.207
with the hash-pinned worker patch. Mobile emulation checks the responsive editor,
preview controls, and download. Native mobile selection and clipboard behavior
remain unverified and have no physical-device release gate.

### Selected renderer

HarfBuzz shapes typed text in a worker. Pinned pdfTeX places empty measured boxes,
and a JavaScript exporter writes the PDF from its DVI output.

- **Input.** Fields are literal text with structured bold, italics, and links.
  Latin text uses bold and bold-italic faces. Arabic and CJK use upright bold
  (700) for either mark alone and upright heavy (900) for the two together. Direction
  (UAX #9), line breaks (UAX #14, Unicode 17), and faces are resolved across the
  whole field, so a style span never hides a break. An unlabeled URL may also wrap
  after `/ @ . ? & = _ -`, at the delimiter's UTF-16 end even after supplementary
  characters. Only escaped-by-construction
  box references reach TeX. Destinations never reach TeX.
- **Placement.** Each unbreakable atom is one `\hbox` with shaped width, ink height,
  and ink depth, carrying its identity in a `\special`. TeX loads empty metric files
  and no text fonts. TeX--XeT groups order mixed runs. Right-to-left pages are laid
  out on a mirrored axis and mirrored back on export. The exporter rejects any
  character TeX sets itself.
- **Export.** Each painted cluster becomes one CID glyph keyed by outline, advance,
  and source string, so equal glyphs keep distinct sources.

The time-boxed spike started at the XeTeX XDV boundary and passed the text gates,
but peaked at 550–791 MiB, over the 384 MiB cap. XeTeX's Unicode tables alone held
304 MiB. Shaping no longer depends on the TeX engine, so layout moved to pdfTeX
(e-TeX) in DVI mode from the same pinned archive, with a 34 MiB heap.

### Shipped reader

At the time of the reader comparison, published `pdfjs-dist` builds lacked two text-content changes from
[mozilla/pdf.js `4dfe24f`](https://github.com/mozilla/pdf.js/commit/4dfe24fc43232a9b808d301f60764688c5631eeb)
(6.5.438 was then the latest release, and `4dfe24f` reports 7.0.0). The application ships
`pdfjs-dist` 5.5.207 with a patched worker instead:

- `tools/compiler-proof/pdfjs-worker.patch.json` holds five exact replacements: the
  anchored nonspacing-mark test (`/^(?:(\s+)|(\p{Mn}+)|(\p{Cf}+))$/u`), and glyph-aware
  `bidi()` (an optional end for `findUnequal`, glyph arrays in `bidi`, whole-glyph
  reordering when a glyph's characters share one level, and per-glyph normalization
  in `runBidiTransform`).
- The input is `node_modules/pdfjs-dist/build/pdf.worker.mjs`, SHA-256
  `682770dbc7ac4d94017b79628aa8c231934415f80a76ed99be09ed743912a0ab`, from the
  lockfile's integrity-checked tarball. The output is SHA-256
  `c8cae90d4f48f5b307fb11148cf54bb0886ee079991fb740b8883559f8fe43d8`. Each
  replacement must match exactly once.
- `prepare.py` writes the patched worker to `public/compiler/pdf.worker.mjs`, which
  the viewer, comparison, and page inspection already load. `pdfjs-worker.mjs`
  builds the same bytes for the proof runners. The main-thread `pdf.mjs` and
  `pdf_viewer.mjs` are unchanged 5.5.207.

A `pdfjs-dist` upgrade replaces the patch with a release that contains the changes;
rerun every check below against that exact build.

### Text encoding

These rules target the shipped reader. Rerun the adjacency matrix, the nine
fixtures, and the repertoire when the reader or exporter changes.

- Right-to-left clusters are emitted in logical order. MuPDF accepts logical or
  visual order but reverses the characters inside a multi-character cluster in
  visual order.
- An Arabic letter and its marks are one code. The shipped reader gives only a
  mark-only string zero width and keeps a code whose characters share one bidi level
  in order, so a partial selection never separates a letter from its marks. A
  lam-alef ligature divides its width between its two letters, which keeps partial
  selection inside it.
- A word-final letter carries its separator as one trailing space. An Arabic-Indic
  digit resolves one level above that space, so a number's final digit still
  carries enough spaces to stay below PDF.js's right-to-left threshold. Extracted
  Arabic numbers therefore end with a run of spaces.
- Arabic-Indic numbers are one painted code plus a 1 pt carrier for the leading
  digits, so selection inside a number is proportional. Carriers keep a 0.02 pt
  speck because PDFium discards blank codes.
- One-letter codes use a text matrix stretched by 1.51 and outlines divided by 1.51.
  PDF.js otherwise leaves one-letter spans unscaled and drags miss them.
- A direction mark inside an empty `/ActualText` span corrects MuPDF's inferred
  direction before neutrals.
- Each Latin or Cyrillic word starts a new text span.
- Text is written in logical order at its painted position, including Latin that
  touches a right-to-left run. Where no separator is wanted, or the previous code
  already carries it, the run holding the reader's latest text item is written with
  its font size multiplied by a power of two (up to 2^16) and scaled back with `Tz`
  and the text matrix, so PDF.js reads the jump as tracking rather than a space.
  Paint, advances, and text-layer geometry are unchanged.
- A separator carried by a word's final Latin code before a forward jump also takes
  the painted gap as advance, so PDF.js does not squeeze `API: ` into `API:`.
- Icons are outlines without text.

### Candidates

All candidates ran the same nine fixtures. `multiscript/fixture-gate.mjs` copies the whole page,
drags a word, a partial line, and a cross-line range with real mouse input at positions
taken from a colored twin, and compares NFC text.

| Candidate                               | Arabic | Shared glyphs | Cyrillic stress | CJK                                                                     |
| --------------------------------------- | ------ | ------------- | --------------- | ----------------------------------------------------------------------- |
| SwiftLaTeX XeTeX 0.999992               | Failed | Failed        | Passed          | zh-Hant, ko passed. `ー` is lost in ja. zh-Hans failed                  |
| XeLaTeX 0.999998 (TeX Live 2026)        | Failed | Failed        | Passed          | zh-Hans, zh-Hant, ko passed. `ー` maps to U+0000 in ja                  |
| LuaHBTeX 1.24.0 (Babel basic, HarfBuzz) | Failed | Failed        | Passed          | zh-Hans, zh-Hant, ko passed. ja drags failed                            |
| typst-wasm 1.0.0 (Typst 0.15.0)         | Failed | Failed        | PDF.js failed   | PDF.js failed on the Cyrillic line. zh-Hans and zh-Hant crossed margins |
| **Verso DVI exporter**                  | Passed | Passed        | Passed          | Passed                                                                  |

Candidate results are from 2026-12-01 and are historical.

### Versions

| Component          | Pin                                                                                                                                                 |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Layout             | pdfTeX 1.40.21 (SwiftLaTeX 0.3.0), LaTeX2e 2021-11-15 patch 1, L3 2022-02-24. Five array limits are patched in place                                |
| Shaping and breaks | harfbuzzjs 1.6.4 (HarfBuzz 15.0.0), bidi-js 1.1.0, Verso UAX #14 (Unicode 17.0.0 data, `renderer/linebreak.mjs`)                                    |
| Fonts              | Noto Sans Arabic 2.013 variable, Noto Sans CJK 2.004 variable (`523d033`), existing Inter, Source Sans 3, and Source Serif 4                        |
| Font tools         | fontTools 4.69.1, Brotli 1.2.1, Google Brotli 1.2.0 JavaScript decoder                                                                              |
| Readers            | Shipped: PDF.js 5.5.207 with the patched worker above. Diagnostic: PDF.js `4dfe24f` and stock 5.5.207. PyMuPDF 2.0 / MuPDF 1.28.5                   |
| Output locale data | CLDR 48 likely scripts and directions, Unicode 17 uppercase mappings (`types-and-constants/output-locales.ts`)                                      |
| Proof browsers     | Chromium 158.0.8127.18, Firefox 159.0, WebKit 27.2 (Playwright 1.65.0)                                                                              |
| Native TeX         | TeX Live 2026, tlmgr 80687: xetex 77973, luahbtex 78020, dvipdfmx 78413, babel 81049, fontspec 79934, luaotfload 74324, hyperref 80959, latex 80868 |

`renderer/assets.lock.json` holds every served asset's SHA-256. The runners and
`npm run renderer:build` refuse assets that differ from it.

The locale, casing, and line-break tables derive from these pinned inputs.
`multiscript/unicode.mjs` writes `renderer/linebreak-data.mjs` from the Unicode
17 rows (UnicodeData supplies General_Category) and the
`tests/fixtures/unicode/` conformance cases that the unit suite checks.

| Data                      | SHA-256                                                            | Source                                                                                                                              |
| ------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| CLDR 48 likely scripts    | `38345946ad457213fb39e9645ab50f36b61681bf674b2eef2979a3b58d04afc8` | [likelySubtags](https://raw.githubusercontent.com/unicode-org/cldr-json/48.0.0/cldr-json/cldr-core/supplemental/likelySubtags.json) |
| CLDR 48 script directions | `9160c07c87f58495f57076c88231f63c1c062672991822671c9e99697b5e5cda` | [scriptMetadata](https://raw.githubusercontent.com/unicode-org/cldr-json/48.0.0/cldr-json/cldr-core/scriptMetadata.json)            |
| Unicode 17 default casing | `2e1efc1dcb59c575eedf5ccae60f95229f706ee6d031835247d843c11d96470c` | [UnicodeData](https://www.unicode.org/Public/17.0.0/ucd/UnicodeData.txt)                                                            |
| Unicode 17 full casing    | `efc25faf19de21b92c1194c111c932e03d2a5eaf18194e33f1156e96de4c9588` | [SpecialCasing](https://www.unicode.org/Public/17.0.0/ucd/SpecialCasing.txt)                                                        |
| Unicode 17 line breaks    | `e6a18fa91f8f6a6f8e534b1d3f128c21ada45bfe152eb6b1bcc5e15fd8ac92e6` | [LineBreak](https://www.unicode.org/Public/17.0.0/ucd/LineBreak.txt)                                                                |
| Unicode 17 widths         | `ea7ce50f3444a050333448dffef1cadd9325af55cbb764b4a2280faf52170a33` | [EastAsianWidth](https://www.unicode.org/Public/17.0.0/ucd/EastAsianWidth.txt)                                                      |
| Unicode 17 pictographs    | `2cb2bb9455cda83e8481541ecf5b6dfda66a3bb89efa3fa7c5297eccf607b72b` | [emoji-data](https://www.unicode.org/Public/17.0.0/ucd/emoji/emoji-data.txt)                                                        |
| Unicode 17 break tests    | `e69884e0dde6a8724873f885d68c52dc14518abf9ae4ca9e2283b8773db3b752` | [LineBreakTest](https://www.unicode.org/Public/17.0.0/ucd/auxiliary/LineBreakTest.txt)                                              |

### Update locked renderer assets

For ordinary installation use [asset setup](../development/setup.md#install-and-prepare-assets).
Never change a lock to bypass a verification failure. For an intentional
renderer or bundled source change (including `lib/output/template.ts`),
prepare compiler assets and use Playwright Chromium and the Python tools
[below](#reproduce). If the prepared layout engine or packs need rebuilding,
run `node tools/compiler-proof/multiscript/packs.mjs` first. Run these steps in order.

```sh
node tools/compiler-proof/multiscript/packs.mjs lock
node tools/compiler-proof/multiscript/packs.mjs archive
npm run renderer:build
```

Review the changes and run the affected release gates. Commit
`tools/compiler-proof/renderer/assets.lock.json` together with the Git LFS
archive `tools/compiler-proof/multiscript/renderer-cache.tar.gz` and its pin
`tools/compiler-proof/multiscript/cache.lock.json`. The archive step checks
the prepared files against the new lock before writing the archive and pin.

### Reproduce

Requires `npm run compiler:prepare`, the Playwright browsers, and a Python with
`pymupdf==2.0`, `fonttools==4.69.1`, and `brotli==1.2.1`. Set `VERSO_PROOF_PYTHON` to
select it. esbuild 0.27.2 comes from the existing lockfile.

The renderer build and gate scripts live in `tools/compiler-proof/multiscript/`.
The shipped renderer sources in `tools/compiler-proof/renderer/` are hash-locked;
the SwiftLaTeX compiler, its preparation, and the PDF.js worker patch stay at the
`tools/compiler-proof/` root. [Tool conventions](../../tools/AGENTS.md) cover headers,
outputs, and the renderer lock.

```sh
node tools/compiler-proof/multiscript/readers.mjs   # diagnostic 4dfe24f build
node tools/compiler-proof/multiscript/unicode.mjs   # line-break data (Unicode upgrades only)
node tools/compiler-proof/multiscript/fixture-gate.mjs verso chromium     # or firefox, webkit
node tools/compiler-proof/multiscript/contract.mjs all chromium
node tools/compiler-proof/multiscript/contract.mjs entryRows chromium
node tools/compiler-proof/multiscript/contract.mjs entryLinks chromium
node tools/compiler-proof/multiscript/contract.mjs linkGaps chromium
node tools/compiler-proof/multiscript/contract.mjs contactColors chromium
node tools/compiler-proof/multiscript/contract.mjs fieldColors chromium
node tools/compiler-proof/multiscript/contract.mjs fieldWeights chromium
node tools/compiler-proof/multiscript/contract.mjs pagination chromium
node tools/compiler-proof/multiscript/contract.mjs contents firefox   # or webkit
node tools/compiler-proof/multiscript/repertoire.mjs
node tools/compiler-proof/multiscript/adjacency.mjs all            # shipped reader
node tools/compiler-proof/multiscript/adjacency.mjs all fixed      # or stock
node tools/compiler-proof/multiscript/app.mjs       # application output path
node tools/compiler-proof/multiscript/measure.mjs   # run with nothing else active
node tools/compiler-proof/multiscript/measure.mjs --han-only --production-url http://127.0.0.1:3100
node tools/compiler-proof/multiscript/device.mjs <adjacency> <fixtures> <contract>  # optional physical device
npm run renderer:build                              # publish to public/renderer/
```

For the native candidates, set `VERSO_PROOF_TEXLIVE` to the `bin` directory of a TeX
Live 2026 tree with the packages above. Run browser checks one at a time
because they share the clipboard.

The weight gate uses PyMuPDF and fontTools to inspect embedded Latin and CJK
faces and check Arabic
glyph outlines against the pinned variable font. New upright series shape only
atoms using those weights. Arabic ExtraLight and Light use the Regular outline,
and Arabic Semibold uses the 600 instance. The existing Arabic Black and rich
text emphasis paths keep their prior behavior.

The adjacency runner takes a fixture id or `all`, the reader (`shipped`, the default;
`stock` for unpatched 5.5.207; or `fixed` for `4dfe24f`), and optionally `subpixel`.
Drags press and release on whole device pixels at least half a pixel inside the
aimed glyph, as a mouse does; `subpixel` keeps a fractional aim, which reproduces
Chromium's floored drag start.

### Application integration

Renderer runtime `verso-dvi-proof@2` accepts ordered entry rows alongside the
classic entry shape under the existing template pin. It measures the shaped
field styles and inter-field separators, reserves both group minima and one body
em of gap, then gives surplus width to the shorter natural group first.
Minimums include the longest normally unbreakable segment and are capped by
the group's natural width. Logical start wins ties. A pair shares its first
baseline and stays together when it fits on a page. Groups stack in logical
order if their reserved widths exceed the line width or the pair exceeds the
printable page height. Oversized groups use normal word and URL breaks, with
grapheme boundaries available for emergency wrapping. The DVI exporter emits
start-group text before end-group text at each pair's actual coordinates.

The `entryRows` contract runs through the shipped renderer and PDF.js reader, with
independent PyMuPDF extraction and page rasterization. Its cases exercise
natural fit, wrapping, stacking, RTL, CJK, oversized text, and link annotations.
The `contactColors` contract renders LTR and RTL headers with Automatic and
explicit contact colors, with a plain and a WhatsApp phone, and with a wrapped
URL. Every contact and separator must share one fill, body links must keep Link
color, and the color must not move any line.
The `fieldColors` contract renders a Standard entry and a custom-row entry with
and without per-field colors. With `extract.py --glyphs`, it requires that only the
colored fields' glyphs change fill, each to its own color, including a field that
wraps in a narrow column and a subtitle over `roleclr`. Separators, neighbors,
and following lines keep their fills, every glyph keeps its position, a paired row
whose colored end field contains spaces stays paired, and lowercase hex is
rejected. Entry-row measures omit the color command: `\color` ends with
`\ignorespaces`, which would drop a measured space segment and narrow the
allocation.

The `entryLinks` contract exercises project Links blocks in Standard and custom
placements. The renderer sets small link groups at the current font size and
packs whole links up to `\linewidth` with one ordinary space. An oversized link
starts and ends its own paragraph, with word and URL breaks and emergency
grapheme breaks. The icon stays with the start of the label. Each link gets one
destination ID used by the icon and all shaped label fragments. The exporter
paints the icon in Icon color, keeps the label selectable in Link color, and
writes annotation rectangles for both. It leaves the space between links inert.
The contract checks English, Portuguese, and mixed Arabic–Latin RTL pages, using
PDF.js selection and independent PyMuPDF extraction, rasterization, and hit rectangles.
The renderer asset hash participates in browser and server fingerprints under
`yabuki-reference@2.0.0`. Existing public releases retain their stored PDF bytes.

A section's optional `linkGapPt` replaces the space in `\VersoLinkRow{<gap>}`;
an empty gap measures one space, so Auto output is unchanged. The same
`\VersoLinkSpace` decides whether the next link fits and is inserted only between
links on one line, so a wrapped line starts at the printable start edge. The
`linkGaps` contract probes 0, 0.5, 1, 1.5, and 2 pt (continuing in 0.5 pt steps
through 6 pt if 2 pt fails) with both links on one line in Inter, Source Sans 3,
and Source Serif 4 at 10 and 12 pt. Each probe requires distinct labels in shipped
PDF.js extraction and selection and in PyMuPDF, one destination per label
fragment, and an inert positive gap. Gaps of 0–1 pt fail in all six combinations:
the exporter infers a separator between different fields only beyond 0.12 em, so
readers join the labels (`WebsiteGitHub`). Changing that would alter separator
inference for every field boundary rather than only between adjacent links, so the
shared minimum (`LINK_GAP.min` in `types-and-constants/layout.ts`) is 1.5 pt, the
lowest probe that passes everywhere with all higher probes passing. Body text is
at most 12 pt, so it holds for every allowed size. The contract fails if the
measured minimum and `LINK_GAP.min` differ. It also checks 1.55, 6, and 24 pt in
all six combinations, measures each gap between hit areas, and covers Auto and
6 pt with icons on and off in Standard and custom rows, a single link, RTL, a
near-margin pair that wraps flush, and an oversized link whose fragments keep
their destination. Link settings apply to every section kind, and the renderer
formats Links blocks the same way in each; the contract adds Auto, the minimum,
and 6 pt, with icons on and off, for a titled entry with achievements (the
Experience, Education, Certifications, and Custom shape) and a compact spoken
language with an evidence note.

Sections with `keep` load the keep macros only when some section is kept, so
Automatic source is byte-identical. `\VersoKeep{<id>}{...}` sets a block once in a
`\vbox` at the text width, after the copied `\lastskip` and `\prevdepth`. A block
that fits the current page goes in as one box, so list (−51) and `\subsection`
(−300) penalties inside it cannot split it. Otherwise it is `\vsplit` to the
page top (`\splittopskip` is `\topskip`); a remainder no taller than `\vsize`
follows a forced break (skipped on an empty page, so no blank page). A taller
block restores titlesec state, writes `verso-keep-overflow:<id>` with
`\typeout`, and is set again in normal flow. `\VersoKeepSection` falls back to
its inner `\VersoKeepPart` entry blocks. `client.mjs` maps overflow ids to the
printed heading and the entry's position and label as `keepOverflow`. Kept boxes
use natural glue, while Automatic pages may shrink list glue, so a kept layout
can differ by fractions of a point even when no block moves; "fits" means fits
at natural spacing.

The `pagination` contract compares kept and Automatic renders in en-US, pt-BR,
and custom rows: no-move pages, moved entries starting at the page top with links
and bookmarks on their pages, exact fit on the bottom margin, a heading near the
bottom, an oversized entry and section (breaking as Automatic or between
entries, with the overflow report), a section that moves, and Page X of Y.

- **Build.** `npm run renderer:build` (part of `build` and `vercel-build`) runs
  `multiscript/packs.mjs publish`: it assembles the renderer assets from the prepared
  engine and packs in `.cache/compiler-proof/multiscript/`, refuses any difference
  from `renderer/assets.lock.json`, and writes them to gitignored `public/renderer/`.
  Preparing the engine needs Playwright Chromium (the format is built inside the
  engine) and the packs need fontTools and Brotli, so deployments do not prepare
  them. When the cache is incomplete, `publish` reads
  `multiscript/renderer-cache.tar.gz` from the Git LFS checkout. It checks the
  archive's size and SHA-256 against `multiscript/cache.lock.json` and checks
  that the pin matches `renderer/assets.lock.json` before unpacking the files.
  Run `git lfs pull` for a local checkout or enable Git LFS in the Vercel project's
  Git settings. See [asset maintenance](#update-locked-renderer-assets) for lock changes.
- **Worker.** `lib/career/preview.worker.ts` owns one `Renderer`
  (`renderer/client.mjs`) loaded from same-origin `/renderer/`. Every download and
  Cache Storage read is hash-checked against the served manifest. The workers and
  their engine scripts run from those verified buffers. Font packs use bounded
  Brotli decoding where supported and release temporary buffers after loading.
  When switching jobs would accumulate a fourth CJK pack that the current job
  does not require, the renderer recreates its workers from the verified cache.
  The preview worker resolves the
  projected resume once with `resolveResumeOutput`, returns issues with field
  targets, or computes the fingerprint from the manifest it loaded and renders with
  two layout passes when the footer shows a page total. Initialization and rendering
  time out at 120 and 30 seconds and close the renderer, so the next request starts
  fresh. The main-thread committed path uses the same renderer through
  `stores/output/renderer-compiler.ts`.
- **One resolution.** `lib/career/render-input.ts` produces the typed input
  (`types-and-constants/renderer.ts`) for readiness, draft and saved previews,
  comparison panes, saved download, and the server's version capture check. See
  [readiness and output](architecture.md#readiness-and-output).
- **Template `yabuki-reference@2.0.0`.** The renderer's template changes (upright,
  one-weight-heavier Arabic and CJK emphasis; no `-1.5ex` correction under Arabic and
  CJK section headings and `-1.1ex` for Latin; `largestsep` when a heading-subtitle
  gap is set; CJK title struts) ship as this version, with numeric page labels, the
  summary heading, per-resume Han forms, and BCP 47 tags. Workspaces and files of
  `1.0.3` are rejected without conversion.
- **Fingerprint.** SHA-256 over canonical JSON of the input without its revision,
  the template, the renderer version and core asset hashes, and the decoded font
  content hashes of the selected packs (`lib/career/output.ts`). The worker uses
  the manifest it verified and the
  server uses the lock. A mismatched fingerprint blocks a new version capture.
  Existing shares serve the original stored PDF.

`multiscript/app.mjs` exercises this path outside the UI. It builds fictional
workspaces with the application's model in en-US, pt-BR, es-ES, fr-FR, ru-RU, ar-SA,
zh-Hans-CN, zh-Hant-TW, ja-JP, ko-KR, and the private-use tag `x-team-glossary` (mixed
scripts in Arabic, Chinese, and Korean names), resolves them in Node and in the
browser, renders them with the shipped renderer, and checks that browser and server
fingerprints are equal, that the shipped PDF.js and PyMuPDF whole-page text contain
every visible string, that `/Lang` is the stored tag, that hidden unsupported text
does not block output, and that visible unsupported text and a missing summary
heading block it with the right field target.

### Integration verification

The December 4 integration results below are historical, including tests of
legacy publishing. That integration used Chromium 158.0.8127.18 and the shipped PDF.js
worker. The final renderer checks used the integration asset lock. Evidence is
under `.cache/compiler-proof/multiscript/`.

| Renderer check                 | Result                                                                                                                                                                                                                  | Evidence                    |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| Native desktop copy            | All 47 PDFs passed. Touching and spaced controls had 52 of 52 exact selections for each direction, drag range, and pace. The reference had 36 of 36 at each range and pace.                                             | `adjacency-chromium-P3FiHS` |
| Visual and extraction fixtures | 9 of 9 passed.                                                                                                                                                                                                          | `verso-chromium-n5cVcv`     |
| Layout and extraction contract | 248 passed. Numeric labels extracted in the painted LTR order past page 30 in an RTL document. The 10,063,743-byte specimen rendered and extracted across 21 pages.                                                     | `contract-chromium-RbEw0l`  |
| Repertoire                     | Zero failures. Latin covered 543 code points in six styles. Arabic covered 62, each of the Simplified Chinese, Traditional Chinese, and Japanese faces covered 27,902, and Korean covered 39,074, each in three styles. | `repertoire-X7glMd`         |
| Application output             | All 12 PDF cases and three readiness checks passed. Browser and server fingerprints matched. PDF.js and PyMuPDF extracted the expected text, and `/Lang` preserved the stored tag. All 12 rendered pages were reviewed. | `app-chromium-gLSC9l`       |

| Application check                 | Result                                                                                                                                          |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Node                              | 213 tests across 17 files                                                                                                                       |
| Chromium components and IndexedDB | 133 tests across 16 files                                                                                                                       |
| Isolated PGlite                   | 55 tests across 8 files                                                                                                                         |
| Disposable PostgreSQL 17.4        | 23 tests across two suites, including two upload transactions waiting on a separate connection's owner lock                                     |
| Production guest Chromium         | 45 tests, including the ten requested tags, private use, and emulated mobile preview and download                                               |
| Production account Chromium       | 25 tests, including reviewed publication in all eleven tags, compiled bytes rejected with an old Save authorization, and receipt-aware deletion |

The initial Han measurement found a 368 MiB four-pack peak and a 404 MiB peak when
both Chinese variants accumulated on a reused renderer. The renderer now recycles
workers before the fourth resident CJK face accumulates across jobs and retains
the verified Cache Storage entries. Bounded Brotli decoding also reduces temporary
copies of each face.

### Integration production measurements

The production Next.js build passed all 31 checks in `measure-Ahf17H`. The
harness verified 15 served renderer assets and the patched PDF.js worker byte
for byte, measured both Han scenarios against the 384 MiB budget, reused a
verified pack offline, and retried an uncached pack after reconnecting. All memory
figures are sampled Chromium renderer private memory above idle.

| Scenario                                  | Loaded packs per job                                                     | Peak    | After each job                   | After close             |
| ----------------------------------------- | ------------------------------------------------------------------------ | ------- | -------------------------------- | ----------------------- |
| Four jobs on a reused renderer            | Arabic, Japanese, Korean, Traditional Chinese                            | 331 MiB | 296, 317, 323, 331 MiB           | 2 workers to 0, 69 MiB  |
| Six alternating jobs on a reused renderer | Arabic, Japanese, Korean, alternating Traditional and Simplified Chinese | 331 MiB | 276, 287, 289, 290, 287, 288 MiB | 2 workers to 0, 112 MiB |

The separate renderer harness passed all 66 checks in `measure-HV1eaH`, including
on-demand packs, integrity rejection, offline reuse, retry after server failure,
timeout teardown, and repeated open-and-close cycles. Warm p95 was 228–336 ms
against 5 s. Cached-cold p95 was 415–1291 ms against 20 s. The four-pack and
alternating runs peaked at 337 and 335 MiB respectively in this harness.

### Results

Release build, 2026-12-02 and 2026-12-03, on the reference machine with the shipped
reader. All renderer sources predate these runs, and `multiscript/packs.mjs lock`
reproduced `assets.lock.json` byte for byte afterwards. Evidence directories are
under the gitignored `.cache/compiler-proof/multiscript/`.

| Gate                    | Result                                                                                                                                                                                                                             | Evidence                                                               |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Touching boundaries     | Every group 52 of 52 drags exact at both paces, reference 36 of 36; whole-page text, select-all copy, and PyMuPDF matched in all 47 PDFs                                                                                           | `adjacency-chromium-KrbbYC`                                            |
| Same matrix, `4dfe24f`  | Identical totals                                                                                                                                                                                                                   | `adjacency-chromium-8iTdRU`                                            |
| Stock 5.5.207 (control) | `rtl-marks` 4 of 16, which shows the worker patch is required                                                                                                                                                                      | `adjacency-chromium-aJSSQ0`                                            |
| Fixtures                | 9 of 9 in Chromium. Also 9 of 9 in Firefox 159.0 and WebKit 27.2 (not gates)                                                                                                                                                       | `verso-chromium-0V2QP2`, `verso-firefox-jNgVRB`, `verso-webkit-AfuOhE` |
| Contract                | `contract all`: 247 checks, 0 failures: contents in 7 languages at 1, 5, and 13 entries, the mixed resume, link rejection, page boundaries, every layout control in en-US, ar-SA, and ja-JP, and a 10.1 MB, 21-page oversized file | `contract-chromium-2iTnOb`                                             |
| Repertoire              | Latin 543 code points in 6 styles, Arabic 62, zh-Hans and zh-Hant and ja 27,902 each, ko 39,074, in 3 styles: 0 failures                                                                                                           | `repertoire-9tyDGD`                                                    |
| Application output path | 12 cases (10 tags, `x-team-glossary`, a left-to-right summary in ar-SA) plus 3 readiness checks: 0 failures; browser and server fingerprints equal                                                                                 | `app-chromium-rUToOZ`                                                  |
| PDF size                | 27–77 KB; 4 MiB applies only to publication                                                                                                                                                                                        | `measure-NBBsgp`                                                       |
| Warm p95, 10 runs       | 239–373 ms (limit 5 s)                                                                                                                                                                                                             | `measure-NBBsgp`                                                       |
| Cached-cold p95, 6 runs | 715–1488 ms (limit 20 s)                                                                                                                                                                                                           | `measure-NBBsgp`                                                       |
| Transfer                | Core 5.51 MiB, Arabic 0.02 MiB, zh-Hans, zh-Hant, and ja 10.06 MiB each, ko 10.93 MiB, broadest fixture 21.01 MiB of fonts                                                                                                         | `measure-NBBsgp`                                                       |
| Peak private memory     | 196 MiB Latin, 250 Arabic, 244 Japanese, 244 Korean, 316 broadest (limit 384 MiB above idle)                                                                                                                                       | `measure-NBBsgp`                                                       |
| Teardown                | Two workers to none; six open-render-close cycles did not accumulate; Chromium kept 70–121 MiB resident after close                                                                                                                | `measure-NBBsgp`                                                       |
| Caching and offline     | On-demand packs, cached offline reuse, uncached offline report and retry, modified-pack rejection not cached, server-failure retry, timeout termination                                                                            | `measure-NBBsgp`                                                       |

The measurement run (`multiscript/measure.mjs`, 61 checks, 0 failures) ran with
nothing else active. An earlier run in the same batch (`measure-a9rayT`, also 0
failures, warm p95 173–260 ms) may have overlapped an end-to-end run and is not used.
Reference machine: Ryzen 5 5500, 15.9 GiB, Windows 11 build 26200. p95 is nearest
rank. Cached-cold is a new page and new workers with Cache Storage and the HTTP cache
filled in the same browser session. Transfer sizes are Brotli quality 11. Memory is
the sum of renderer-process private bytes sampled about every 60 ms, so shorter peaks
can be missed. The broadest fixture needs the Japanese, Korean, and Arabic packs.

The contract reads placement from the exporter and confirms side margins with
PyMuPDF. Contents, the mixed resume, and the Arabic, Japanese, and Korean fixtures
were reviewed visually in earlier runs of the same layout; layout and boundary sweeps
are checked automatically.

**Application checks** (2026-12-03, the guest-only production build, Chromium
158.0.8127.18, Playwright 1.65.0). `npm run test:e2e` builds with every account
variable empty, so it also verifies `npm run build` in the guest configuration,
including `renderer:build` publishing the 15 locked assets.

| Check                          | Result                                   |
| ------------------------------ | ---------------------------------------- |
| Guest E2E, Chromium            | 44 passed, 0 failed, 0 skipped (2.2 min) |
| Vitest unit (Node)             | 17 files, 223 tests passed               |
| Vitest browser (real Chromium) | 16 files, 133 tests passed               |
| Vitest database (PGlite)       | 8 files, 52 tests passed                 |

The guest E2E run covers, from fresh workspaces, create, write, draft preview, Save,
saved preview, and saved download in en-US, pt-BR, es-ES, fr-FR, ru-RU, ar-SA,
zh-Hans-CN, zh-Hant-TW, ja-JP, ko-KR, and `x-team-glossary`, checking the downloaded
PDF's text and `/Lang`; hidden unsupported text that never blocks; a missing heading
fixed in an unsaved draft (**Draft PDF · Unsaved**) while Save stays available; a
font-pack failure that leaves the last PDF **Out of date** with an alert, then
**Retry**; a resume whose tag implies no Han forms; one blocked comparison pane beside
a rendered one; saved-layout comparison; one-click saved downloads; and backup,
replacement undo, recovery, and guest deletion round-trips. The browser suite covers
an incompatible guest workspace: opening it writes nothing, Cancel and a stale
confirmation (another tab saved it during review) leave storage byte-identical, and a
confirmation of the current workspace replaces it with a fresh one.

**Clean build environment** (2026-12-03). A copy of the release tree without
`node_modules`, `.cache`, `public/compiler`, `public/renderer`, or `.next`, with every
account variable empty:

1. `npm ci`, then `npm run build`: stops at `renderer:build`, because the prepared
   renderer cache is a prerequisite. The error names the missing files and both ways
   to supply them.
2. `node tools/compiler-proof/multiscript/packs.mjs` (after step 1 prepared the
   compiler assets; Playwright Chromium and the proof Python with fontTools and
   Brotli; it downloads only hash-locked sources),
   then `npm run build`: passes. `assets.lock.json` is unchanged and `public/renderer/`
   is byte-identical to the release tree.
3. `next start`: all 14 renderer assets and the manifest are served and match the
   lock, `manifest.json` is served with `max-age=0` so it revalidates, the patched
   PDF.js worker is served, and `/app` responds.

Current deployments restore the prepared cache from the Git LFS archive during
`npm run build`. See [deployment setup](../development/deployment.md).

### Desktop Chromium integration follow-up

The offline picker bundles the 766 tags in CLDR 48.0.0 `availableLocales.full`.
English names come from `Intl.DisplayNames`, with the exact tag as the fallback.
Nine featured spellings supplement the CLDR tags. The keyboard journey checks the
featured order, name and tag search, `de-CH`, custom private-use and grandfathered
tags, case-insensitive duplicates, reactivation, Save, reload, and Cancel.
[CLDR 48.0.0 locale list](https://raw.githubusercontent.com/unicode-org/cldr-json/48.0.0/cldr-json/cldr-core/availableLocales.json)
and [bundled license](../../types-and-constants/cldr-content-locales.LICENSE).

The alternate build uses the same application, compiler core, and non-Arabic font
packs as the baseline. The Arabic pack comes from
`NotoSansArabic/unhinted/slim-variable-ttf/NotoSansArabic[wght].ttf` in the
respective release archives. The pack pipeline uses fontTools 4.69.1 and Brotli
1.2.1 at quality 11. Each build serves its own manifest and compiles with the
matching renderer lock. The test checks the bytes served by both builds against
those manifests, including the decoded fonts. [Noto Sans Arabic releases](https://github.com/notofonts/arabic/releases).

The 2.013 pack is 19,568 bytes compressed and 34,980 bytes decoded. The 2.012
pack is 19,565 bytes compressed and 35,144 bytes decoded.

| SHA-256         | Baseline 2.013                                                     | Alternate 2.012                                                    |
| --------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| Upstream ZIP    | `1301aceaea84c501cf2e6dcfb3182e2328c8eae5725817fcb239672bda7154f1` | `65bceb5106ca17e8e0b4660bacec4d362afd56e0251e71fedf83f76dfe9f4abe` |
| Variable TTF    | `3fae4d7239d1faa55b234bda8091019a5251ff79df40d5e29367d84bed2a8138` | `5cd16acbf8ac54bba94c19a396df3342d04b22ad2c91a27e2cababa74333112e` |
| Compressed pack | `5bab25cedbd39cb01f6ef66387926db408f1b93e24bf2ccd9ffbdc2232175bdf` | `e545f61864279948db223ba111b5de4dd517ed10c2529f1c9aa616c233e03c6c` |
| Decoded pack    | `780daeb10ef05d1756eef32fab535f48edcbdb2b8000635aaeef4e8f460b898f` | `dee8c6ec78654cd05ca29486e34bb4c7631e9cc7b0b40d8ad3f0adf8ac0ccd31` |

#### Historical publication checks

On 2026-12-05, the two production builds shared one isolated account database.
Both downloads carried artifact revision 1 and the same logical text, profile
title, and layout settings. Opening and refreshing the alternate preview kept
the baseline latest bytes and release count of one. **Name & color** changed
only the internal resume name. The revision 2 Save receipt authorized the new
font fingerprint, and the automatic upload reused the revision 1 artifact.
Latest served the exact captured upload bytes and the count increased to two.
Replaying the same multipart upload returned the same release ID and count.
The original pinned URL continued to serve the baseline PDF.

| Revision 1 output  | Baseline 2.013                                                     | Alternate 2.012                                                    |
| ------------------ | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| PDF SHA-256        | `45a5dc3697054d01e9ce4743780b36a7c25d1ed31069d0c014bb7182fdf6d6c4` | `e65ad3b34808911656acfb62a2a2ad882e0c4361e58e364e18893def8f7a9459` |
| Fingerprint digest | `0f148cfa059ac279ad41c214e93d3f566ad4ddebbc070b4f3783525ee2a47c83` | `cf6156851e4896718bb1afa039550a8caa0117d850cefccb700a99b4df656aa3` |

The schema-2 oversized fixture reuses the proof's 20,900 Han characters from
U+4E00 in nine blocks, once in plain text and once with emphasis. It starts with
the entire appendix hidden. A Save in **Content & order** includes the configured
section. The production worker's 25,572-byte compact PDF grows to 10,060,048
bytes across 18 pages, the fixed page count for this schema-2 layout. The PDF.js
inspector checks every page and the full character sequence for both styles.
The earlier renderer-only specimen uses a different layout and still renders
21 pages. The automatic and reviewed UI uploads both reached the authenticated
release route and returned `413 payload_too_large`. Each attempt showed the
4 MiB limit, kept the release count at one, and left the latest URL serving the
exact compact PDF. If the UI rejected an upload before sending it, the test
checked the route directly with the oversized download and release metadata.

The alternate build serves the 2.012 pack committed in `tests/fixtures/renderer/`,
so the test needs neither Python nor the upstream download. It rejects a fixture
whose compressed or decoded bytes differ from the hashes above. To regenerate the
fixture, set `VERSO_PROOF_PYTHON` to a Python environment with `fonttools==4.69.1`
and `brotli==1.2.1` and run
`node tools/compiler-proof/multiscript/packs.mjs arabic-2.012`.

The legacy release cutover retired automatic and reviewed publication, so the
account publication spec that produced the observations above no longer exists;
they remain historical evidence only.

#### Version capture gate

`npm run test:e2e:renderer` is the version-capture renderer gate
(`tests/e2e/accounts/renderer-gate.spec.ts`, tag `@renderer-gate`). Its Playwright
configuration starts the account database and baseline build, then
`tools/compiler-proof/multiscript/alternate-app.mjs` builds a second production
server whose lock differs only in the committed Arabic 2.012 pack. The test checks
that both origins serve exactly their locked assets, then:

- captures and shares an `ar-SA` version on the baseline build;
- shows the alternate build rejecting that capture request with 409 while the
  baseline accepts it, so the server fingerprint check binds a capture to its
  renderer;
- serves the shared version from the alternate origin with its original bytes;
- captures a new version on the alternate build with the alternate fingerprint,
  different PDF bytes, and the same page text and sizes.

On 2026-12-21 it passed (one test, 9 s; 2.6 minutes with both builds). Run the
guest check from the repository root:

```sh
npm run test:e2e -- tests/e2e/guest/content-languages.spec.ts
```

The shared Han specimen can also be checked outside the application with
`node tools/compiler-proof/multiscript/contract.mjs oversized chromium`.

The final test runs on 2026-12-05 completed with zero failures or skips.

| Check                                     | Files | Passed |
| ----------------------------------------- | ----: | -----: |
| `npm run test:e2e`                        |     9 |     46 |
| `npm run test:e2e:accounts`               |     6 |     27 |
| `npm run test:browser`                    |    16 |    133 |
| `npm run test:db`                         |     8 |     55 |
| Focused language and rendering unit tests |     5 |     82 |

```sh
npm run test:unit -- tests/unit/career/language-tags.unit.test.ts tests/unit/career/links-and-languages.unit.test.ts tests/unit/output/localization.unit.test.ts tests/unit/output/readiness.unit.test.ts tests/unit/output/rendering.unit.test.ts
```

The Chromium journeys include the seeded-session workflows and the production
PDF worker. Live hosted OAuth and the hosted rollout remain unverified.

### Touching direction boundaries

`multiscript/adjacency.mjs` renders each case three ways: touching, a control with
spaces at the same boundaries, and an all-Latin reference with the same layout. The
cases are Latin before, after, and on both sides of Arabic, with a colon,
parentheses, an Arabic comma, marks (`مُدَرِّسٌ`), a hyphenated word, and a sentence.
Each case is set in a left-to-right and a right-to-left paragraph, alone and stacked
on one page. `multiscript/adjacency.py` finds each painted glyph in the PDF,
including outlines, and checks it against a raster. Real mouse drags aim at those
positions at two paces: the regression suite's 12 steps, and 40 steps with 150 ms
pauses. One drag selects the Latin fragment alone. The other starts inside one run
and ends inside the other. Both go in both directions and are copied with native
Ctrl+C. Copied text must equal the source range after NFC, with whitespace collapsed
and a separator beside the range allowed. Whole-page PDF.js text, select-all copy,
and PyMuPDF extraction are separate assertions.

**Arabic partial selection, including vowel marks and adjacent Latin, passes with the
shipped reader and exporter.** The earlier open cases were a drag ending at the end of
a marked base letter (`APIمُدَرِّسٌWeb` copied `PIمُد` instead of `PIمُدَ`) and Latin
touching an Arabic word that ends in a mark (`Web` copied nothing). Both are fixed:
the patched worker keeps a letter and its marks in one code, and the exporter writes
them so. Without the patch, stock 5.5.207 reverses the code:

| PDF                                   | Reader        | Drag        | Expected | Copied |
| ------------------------------------- | ------------- | ----------- | -------- | ------ |
| `rtl-marks.pdf` (`adjacency-…aJSSQ0`) | stock 5.5.207 | across, fwd | `PIمُدَ`   | `رَدُم`  |
| `rtl-marks.pdf`                       | stock 5.5.207 | fragment    | `API`    | `ٌسِّرَ`   |
| `rtl-marks.pdf` (`adjacency-…KrbbYC`) | shipped       | every drag  | exact    | exact  |

**Right-to-left drags and sub-pixel input.** Chromium hit-tests the start of a drag
selection at the press point floored to a whole device pixel. When that point lands
in an abutting span that comes later in the DOM, the selection never anchors and
follows the pointer as a caret. In a PDF.js text layer that is the left edge of every
Arabic letter and of a span such as `API` followed by `(`. A mouse reports whole
device pixels, so the runner presses on whole pixels; `subpixel` keeps a fractional
aim and reproduces the effect. Pen or other sub-pixel input can still meet it; that is
outside the release gates.

**Other fixes kept by the encoding.** In `API: واجهة`, a drag over `API` used to copy
`API:`, because the colon's code also carried the separator. Latin that touches a
right-to-left run used to be outlined beside the run with no text span.

### Supported text

Supported text is Latin and Cyrillic with tested accents and stress, modern Arabic
letters with vowels and shadda, Arabic-Indic digits, regional Han in Unified
Ideographs and Extension A, kana, Hangul, and tested punctuation. The manifest
(`renderer/repertoire.json`) lists every code point. The Noto sources lack
U+4DB6–4DBF and U+9FF0–9FFF. Korean wraps between syllables as UAX #14 allows, and
there is no dictionary hyphenation.

Readiness rejects vertical forms, emoji, supplementary and compatibility Han,
variation selectors, direction and joiner controls, presentation forms, Arabic
extensions, halfwidth forms and fillers, the micro sign (PDF.js reports Greek mu), and
mark sequences beyond two marks, or one on kana.

### Renderer contract

- `renderer/client.mjs` exposes `new Renderer(base)`, `initialize()`,
  `render({ resume, passes }, { packs, timeoutMs })`, and `close()`. One job runs at
  a time. Use two passes for `page-x-of-y` and one otherwise.
- Serve assets from this origin. `manifest.json` must revalidate and everything else
  can be immutable. Every download and Cache Storage read is hash-checked. CSP needs
  `'wasm-unsafe-eval'`. Error codes `offline`, `integrity`, and `timeout` are stable.
  The first two keep the renderer usable and any other failure closes it.
- A reader upgrade needs the adjacency matrix, the nine fixtures, and the repertoire
  rerun against the exact build that ships.
- HarfBuzz and harfbuzzjs, bidi-js, and Brotli are MIT. pdfTeX is GPL, and its
  SwiftLaTeX build keeps the AGPL obligations described below. Noto is OFL 1.1.
  The line-break data derives from the Unicode Character Database under the
  Unicode License v3 (`licenses/Unicode-LICENSE.txt`).

### Android device proof

Deferred from this release. `multiscript/device.mjs` serves the specimens to Chrome
on a physical Android phone with the shipped reader (5.5.207 `pdf.mjs` and
`pdf_viewer.mjs`, the patched worker). It needs `VERSO_PROOF_PYTHON` with PyMuPDF:

```sh
node tools/compiler-proof/multiscript/device.mjs \
  .cache/compiler-proof/multiscript/<adjacency run> \
  .cache/compiler-proof/multiscript/<verso-chromium run> \
  .cache/compiler-proof/multiscript/<contract run>
```

It binds loopback only. With `adb` on PATH and one authorized device it runs
`adb reverse tcp:3207 tcp:3207` and records the model, Android release, and Chrome
version; otherwise it prints those steps. Open `http://127.0.0.1:3207/` in Chrome on
the phone. The specimens are `ltr-before`, `ltr-after`, `ltr-sentence`, `ltr-marks`,
`rtl-parentheses`, `rtl-sentence`, `rtl-marks`, `ar-wrap`, and the broadest mixed
resume; each PDF is checked against the hash its run recorded. For each specimen the
page renders every page with a text layer, checks the device's PDF.js page text
against the source automatically, and asks the tester to record:

- rendering (every glyph drawn, nothing clipped or overlapping, Arabic joined);
- a long-press on a word that touches the other script, then Copy;
- dragging the end handle forward across a script boundary, then Copy;
- dragging the start handle backward across a script boundary, then Copy.

Pasted text must be one exact, contiguous range of the source after NFC and
whitespace normalization, a handle drag must include letters from both scripts, and
the tester confirms the highlight covered exactly the pasted text. Results, the user
agent, and the device details go to
`.cache/compiler-proof/multiscript/evidence/device/<time>.json`. On 2026-12-03 the
harness started, served all nine specimens, and printed the `adb` steps; no device
was connected, so no device result exists.

### Deferred work

- **Native mobile PDF selection and copy.** The device proof above can record
  additional evidence independently of the release gate.
- **Desktop Safari, Firefox, and WebKit application flows.** Renderer fixtures and
  contract contents passed in Firefox 159.0 and WebKit 27.2; the application's
  end-to-end flows were not run there for this release.
- **Hosted accounts and live OAuth.** Local account E2E seeds authenticated
  sessions. Isolated PostgreSQL checks exercise transaction and row lock behavior.

Two observations outside the required readers: PDFium 5.15.2 (pypdfium2) and pdfminer
20260107 matched the Cyrillic, zh-Hans, ja, and ko fixtures but not Arabic. PDFium
reorders Arabic marks, so copying Arabic from Chrome's built-in viewer is not covered.
pypdf 7.2.0 matched those and the three Arabic fixtures, but not `shared-glyphs`.
Acrobat and Apple Preview were not tested.

## Inputs and template adaptation

The following sections document the independent XeTeX proof and earlier
template revisions. Their measurements, source limits, and compatibility
observations apply to those builds. For the editor use the
[multiscript release gate](#multiscript-release-gate) and the current
[renderer contract](#renderer-contract). The preparation and redistribution
requirements still apply.

Private English and Portuguese LaTeX projects and their PDFs were used as source
and visual references during local development. Their content is not committed
or embedded as starter data. Both references have three
A4 pages. The supported design keeps Inter Regular/Bold/Black, Font Awesome 5,
sepia uppercase headings with rules, the centered contact header, and original
margins and section hierarchy.

`adaptReferenceSource` only guards the pdfTeX-specific `pdfgentounicode`
primitive, chooses the XeTeX color driver, maps the Type 1 weight aliases to
explicit Inter weights, and adds author/language metadata. It does not replace
the design. XeTeX and pdfTeX do not produce pixel-identical line wrapping.

## Pinned self-hosted bundle

`tools/compiler-proof/resources.lock.json` records every archive URL, archive
SHA-256, selected member, and member SHA-256. Preparation fails on changed bytes.
The Inter mirror URL is mutable: a changed mirror archive will be rejected;
retain the verified `.cache/compiler-proof/downloads` cache for reproducibility.

The engine is SwiftLaTeX release `v20022022`, XeTeX WebAssembly 0.3.0, followed
by its XDV-to-PDF worker. The upstream prebuilt 2020 format is incompatible with
the package snapshot. `format.fmt.gz` contains the browser-rebuilt format using
LaTeX2e 2021-11-15 patch 1 and L3 2022-02-24. It has English and Portuguese
hyphenation patterns; the build transcript and format digest are included.

The resource set has 108 files totaling 31,836,898 bytes before encoding. The
compressed bundle is 11,325,183 bytes; engine JS/WASM adds 3,940,776 bytes. The
generated manifest records exact sizes and hashes. PDF.js assets are additional
and come from the pinned npm dependency.

Preparation replaces the workers' package resolver with a lookup into preloaded
MEMFS. Missing resources return “not found”; there is no network fallback.
Both workers receive the same local resources. The demonstration also sends a
Content Security Policy limiting script, worker, and connection origins to self.
Preparation removes unconditional BibTeX execution because resumes have no
bibliography. Logs retain the remaining upstream warnings.

Keep the template identities in `lib/career/model.ts`, `lib/output/template.ts`,
and `tools/compiler-proof/prepare.py` aligned; preparation writes the identity to
the generated manifest. Retained schema-1 code also declares an identity in
`lib/resume/model.ts`.
Page-boundary review added
the pinned `needspace` package to keep section/entry headings with their details.
Both reference outputs were rechecked in all three available browsers afterward.

## Template color settings

The structured renderer supports heading and body color presets using the already
bundled `xcolor` and `hyperref` packages. The initial document format used
`yabuki-reference@1.0.0` with template-default colors and scoped layout overrides.

Template identity is stored in `manifest.json`, outside `resources.bundle`.
When only that identity changes, refresh metadata without rebuilding payloads:

```sh
npm run compiler:prepare -- --manifest-only
```

This path verifies asset sizes/hashes, compressed bundle integrity, resource
metadata, and the current compiler source in both prepared and public locations
before writing either manifest. It requires the current template identity. Missing or invalid assets require full preparation. Worker,
font, package, and bundle bytes remain unchanged by a manifest-only refresh.

For the color-settings implementation, manifest-only preparation completed with
bundle SHA-256 `ff88716cbb2b4bf2ed2b33d6a92fa326492599183cec7af810aa877733193c6a`
unchanged. Browser and bilingual PDF review were left to the owner at their
request; historical observations do not establish acceptance of the current renderer.

## Layout and fonts

A later time-bounded continuation fixed Hollow circle markers requesting
unbundled math fonts. They now use the existing regular Font Awesome circle
for both the label and its measured width. Twelve A4 manual specimens compiled
across all three fonts, both languages and default/explicit list spacing, with
correct totals and no off-page text spans. Four complete three-page contact
sheets were visually reviewed. Full manual acceptance remains incomplete.
No automated tests were run.

The scoped inspector and renderer support pinned static Source
Sans 3 and Source Serif 4 faces. Both fonts include regular, bold, black and
matching italics with OFL notices. The rebuilt bundle contains 120 resources,
34,831,218 uncompressed bytes and 13,422,161 compressed bytes, SHA-256
`3c210a9f96146a123f48e0839e62cf6b2db19bc5f0bd905296938b466748e40e`.
The engine and format are unchanged. Manifest-only refresh now also compares the
prepared resource lock with the repository lock; resource changes require full
preparation.

Default structured output was pixel-identical to the captured baseline in both languages.
Twelve extreme font/paper/language combinations compiled in Chrome, plus two
oversized-heading cases. These observations do not establish complete acceptance.
A further continuation corrected first-list heading reservations, first-detail
link spacing, and a long Portuguese Letter heading overflow. Default bilingual
PDFs remained pixel-identical to the captured baseline outputs. Twelve additional
oversized font/paper/language cases compiled with all six real faces for each
family embedded, including regular, bold and black italics.
The historical browser matrix below does not verify subsequent renderer changes.

Final continuation checks: `npm run format:check`, `npm run lint`,
`npm run typecheck` and `npm run build` all passed after the renderer and
autosave corrections. No automated tests were added or run. The final manual compiler pass
completed all 35 prepared cases, including both full private references;
compatibility defaults again matched all six captured baseline pages exactly.

## Observed browser results — October 19, 2026

These are historical local observations, not production performance guarantees
or verification performed by checking out this repository. The private inputs,
generated PDFs, and browser inspection evidence are not included. Each run
started fresh workers and an uncached bundle response, compiled English, then
Portuguese, then English again. Compilation includes two TeX passes and PDF
conversion. Initialization includes bundle loading, decompression, verification,
and worker population.

| Browser on Windows   | Initialization | First English | Portuguese | Repeated English | Result                                       |
| -------------------- | -------------: | ------------: | ---------: | ---------------: | -------------------------------------------- |
| Chrome 155.0.8059.82 |         2.43 s |        3.06 s |     2.62 s |           2.77 s | Both PDFs and extraction work                |
| Edge 155.0.4283.62   |         2.37 s |        2.78 s |     2.54 s |           2.52 s | Both PDFs and extraction work                |
| Firefox 158.0        |         1.65 s |        2.50 s |     2.39 s |           2.51 s | Both PDFs and extraction work                |
| Safari               |            n/a |           n/a |        n/a |              n/a | Unverified; unavailable on this Windows host |

Chrome/Edge inspections blocked nonlocal requests. A Chrome built-in PDF-viewer
extension stylesheet was blocked; no remote TeX/font resource was requested.
Firefox ran under the same self-only CSP and network-free package resolver.
The WebAssembly proof passed in these installed browsers; mobile browsers and
assistive technologies have not been evaluated.

The editor at the time used 120 seconds for initialization and 30 seconds for compilation.
These deliberately exceed the measured local maxima to allow
slower hardware and first downloads. They are not validated universal limits.
Timeout terminates both workers; retry creates fresh instances. At most one job
runs per compiler instance, and source input is limited to 1 MB. WebAssembly
memory remains bounded by the upstream engine's compiled limits; no portable
browser-level memory quota is claimed.

## PDF inspection and limits

Generated PDFs from the local review are ignored and are not included in the
repository. The following findings describe that review. Both generated
documents have three A4 pages, embedded Inter Regular/Bold/Black and Font Awesome
fonts, the correct document language and author, and all 21 reference link
targets unchanged. Portuguese headings, accents, and technology names survive
extraction without replacement characters. All six pages were rendered and
visually compared with the references; the design is preserved, with some
different line breaks from the XeTeX/OpenType path.

Font Awesome's decorative glyphs produce imperfect extracted characters because
the upstream converter lacks their ToUnicode mappings. The adjacent contact
text/URLs remain readable. The diagnostics expose this rather than hiding it.
The upstream converter also reports absent default font maps and unsupported
configuration/version specials; these did not prevent the embedded-font PDFs
from rendering or preserve fewer links. No PDF/UA, screen-reader, or universal
ATS conformance is claimed. Safari and assistive-technology review remain open.

No automated test suite was added or executed. Browser inspections used the
demonstration interactively through browser control/console APIs; PDF inspection
used PDF.js and local PyMuPDF/pypdf tooling.

## Licenses and maintenance

Third-party notices are in `tools/compiler-proof/licenses/`. SwiftLaTeX's
repository is AGPL-3.0; the worker modifications are in the preparation script.
Inter and Font Awesome Free fonts use SIL OFL 1.1. Their TeX support and the
selected LaTeX packages retain their individual headers/licenses, commonly LPPL.
PDF.js uses Apache-2.0. Exact original archives remain in the download cache.
The supplied template readme credits Rover Resume by Subidit; its Overleaf page
identifies CC BY 4.0. The source readme, attribution, and changes are retained
with source exports.
For deployment, preserve the generated `/compiler/SOURCE.txt` and license notices;
see [deployment setup](../development/deployment.md). Historical local observations below
do not establish hosted acceptance.

After changing fonts, packages, worker patches, or the template, regenerate the
bundle and repeat both language compilations with external fetching disabled.
Review every page, fonts, links, extracted text, initialization/compile timings,
and the browser matrix before claiming compatibility with the changed bundle.

## Structured links and profile order

The structured renderer resolves shared link labels and explicit or automatic icon types
through the same pure domain helpers as the editor. Existing
Font Awesome commands, fonts, spacing and layout remain in use. Profile icons
respect contactIcons; entry links retain icons. No resources were added.

Manifest-only preparation detected stale compiler source in the local prepared
assets. Full `npm run compiler:prepare` succeeded using locked resources; bundle
SHA-256 remained `3c210a9f96146a123f48e0839e62cf6b2db19bc5f0bd905296938b466748e40e`.
The supplied reference header and Showcase pages were rendered with PDF.js and
visually inspected. Browser compilation and generated bilingual PDF acceptance
are delegated to the owner; historical checks above do not verify the current renderer.

That document format was schema 1 with template `yabuki-reference@1.0.2`.
Profile output follows each resume's ordered contact references. Adjacent emitted
city and country fields share a location item in their chosen order. Internal
organizational names never appear in generated resume content. Browser compilation
and generated-PDF validation of these behaviors belong to the owner.

## Explicit social link types

Template `yabuki-reference@1.0.1` added Instagram rendering via the existing
Font Awesome 5 brand font. Website / other is the default; GitHub, LinkedIn and
Instagram are explicit choices. Dedicated profile email and phone rendering
retains its envelope and mobile icons without creating social links.

The template version is mirrored in the prepared manifest. The compiler resource
bundle is unchanged: SHA-256
`3c210a9f96146a123f48e0839e62cf6b2db19bc5f0bd905296938b466748e40e`.
The locked Font Awesome mapping contains `\faInstagram` and its brands glyph.
Full compiler preparation succeeded. Browser/PDF visual review was unavailable
because browser access was disconnected; font availability does not establish
rendered-PDF acceptance. No automated tests were added or run.

Only the current template version and current link enum are accepted on
import/load. Older template versions and removed link types are rejected,
following the application's single-version policy; no migration is provided.

Template `yabuki-reference@1.0.2` expands the explicit link types to Behance,
Dribbble, GitHub, GitLab, Google Scholar, Instagram, LinkedIn, Medium, TikTok,
Website / other, X (Twitter), and YouTube. Website / other is pinned first in the
editor, followed by the platforms in alphabetical order.
Brand SVGs and the additional brands font come from Font Awesome Free 6.7.2,
pinned by archive and font SHA-256 in `resources.lock.json`. This includes the
Google Scholar, TikTok, and current X logos. The existing Font Awesome 5 fonts
continue to provide generic link, email, phone, and other template icons.
Both licenses are included in the prepared assets and LaTeX source exports.

Full compiler preparation succeeded with 121 resources, 35,394,414 uncompressed
bytes, and a 13,764,920-byte compressed bundle, SHA-256
`bb17934203d93c9cbedbed5ad34022f65c7f42487b8e17abd84d211a44ab2f3e`.
Browser access was unavailable for this change, so rendered-PDF and editor visual
acceptance remain unverified. No automated tests were added or run.

## Historical career appearance template

The earlier career renderer used `yabuki-reference@1.0.3`, including complete
appearance settings, contact rows/separators/icons, subtitle roles, section
casing, and committed spacing. Earlier development template/layout data is
unsupported without conversion. Appearance validation lives independently of the
retired editor model. The single-column design, safe text encoding, verified
language capability gating, and bundled fonts/packages remain.

Compiler preparation regenerated current metadata and verified the existing
121-resource bundle, SHA-256
`bb17934203d93c9cbedbed5ad34022f65c7f42487b8e17abd84d211a44ab2f3e`.
A manifest-only refresh rejected the older identity; full preparation passed.
This is asset verification, not compilation or rendered-PDF evidence. Browser
initialization/compilation and visual/text/font/link/metadata acceptance of the
current output require separate owner verification: compile both languages in the
target browsers, render every page, and inspect extracted text, fonts, links,
metadata, clipping, overlaps, and pagination. Historical observations above do not
establish those checks for the current renderer.

### Location icon command

The pinned Font Awesome 5 XeTeX helper exposes alternate icons through starred
commands. City/country contacts use `\faMapMarker*`; `\faMapMarkerAlt` is not
defined by that package. No font/package changes are needed for this correction.
The correction kept `yabuki-reference@1.0.3` and repaired the location icon
without changing that workspace format.

The English sample's reported status-1 failure was reproduced in the bundled
XeTeX WASM engine outside a browser, with an undefined-control-sequence error at
the location icon. The Portuguese sample reproduced the same failure. After the
correction, both samples completed both XeTeX passes with status 0. This verifies
the TeX-to-XDV stage only, not XDV-to-PDF conversion, browser integration, or
rendered layout. Those acceptance checks remain with the owner.

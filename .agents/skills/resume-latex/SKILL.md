---
name: resume-latex
description: Maintain Verso's resume-to-PDF renderer, LaTeX template assembly, typography, font packs, browser compiler, and PDF output. Use for rendering regressions and compatibility checks. Resume writing and UI-only edits are outside its scope.
---

# Verso resume PDF maintenance

## Trace the active renderer

- Start at [`resolveResumeOutput`](../../../lib/career/render-input.ts). It resolves
  visible content and appearance into typed input shared by readiness, saved and
  draft previews, PDF comparison, download, and version capture. The resume uses
  its exact language tag for wording. Keep readiness tied to effective visible
  text and links, with issue targets intact. Hidden content never blocks output,
  and valid incomplete work can still be saved.
- [`renderer/resume.mjs`](../../../tools/compiler-proof/renderer/resume.mjs)
  adapts [`renderTemplate`](../../../lib/output/template.ts) for the active
  pipeline. HarfBuzz shapes the text, pinned pdfTeX places measured boxes in DVI
  mode, and the [Verso exporter](../../../tools/compiler-proof/renderer/export.mjs)
  writes the PDF. Keep user text in structured runs and link destinations out of
  TeX. Preserve validated links, trusted box references, and the rejection of
  characters typeset directly by TeX. See the [selected renderer and reader](../../../docs/reference/compilation-proof.md#selected-renderer).
- The [independent XeTeX proof](../../../docs/reference/compilation-proof.md#independent-compiler-proof)
  is a separate maintenance path. Its private Overleaf ZIP/PDF pairs under
  `temp/` are optional inputs for reference comparison. Ordinary asset
  preparation works without them. Use fictional fixtures for automated checks.

## Preserve rendering contracts

- A BCP 47 tag selects wording and informs direction and Han forms. Check
  characters and mark sequences against the [pinned repertoire](../../../tools/compiler-proof/renderer/repertoire.json).
  The tested coverage includes Latin and Cyrillic, modern Arabic with vowel
  marks, regional Han, kana, and Hangul. Inter, Source Sans 3, and Source Serif 4
  are the selectable families, with pinned Noto faces for Arabic and CJK. Use
  [supported text](../../../docs/reference/compilation-proof.md#supported-text)
  and [output resolution](../../../docs/reference/architecture.md#readiness-and-output)
  for coverage limits, mixed direction, Han selection, casing, and line breaks.
  Preserve script-specific weight and emphasis behavior. Dictionary hyphenation
  is unavailable.
- Check [Layout and PDFs](../../../docs/guides/layout-and-pdfs.md) for typography,
  entry and link arrangements, contact rows, and page breaks. Verify effective
  field styles and overrides in Standard and custom rows, including per-entry
  arrangements. Measure mixed-direction rows and long contacts or links in the
  actual PDF. Check the fallback from an oversized kept section to kept entries
  and from an oversized kept entry to a split entry, with the overflow warning.
  Page-count warnings never crop or shrink output.
- Preserve automatic values and frozen reset baselines. Presets copy appearance
  and matched section rules into a draft and retain individual entry overrides.
  Resume defaults apply to future blank resumes. Verify wrapping and pagination
  with the actual PDF because style samples never compile.
  See [layout and library interactions](../../../docs/reference/architecture.md#layout-and-library-interactions)
  and the [layout resolver](../../../lib/career/layout.ts).
- Follow the [preview contract](../../../docs/reference/architecture.md#readiness-and-output)
  and [capture contract](../../../docs/reference/architecture.md#private-resume-capture).
  Reject stale worker results and keep the last readable PDF labeled **Out of
  date** after a failed refresh. Saved downloads, PDF comparisons, and version
  capture use committed input, with on-demand rendering in Manual mode. Only
  **Download draft PDF** exports the verified displayed artifact as
  `verso-unsaved-draft.pdf`. An equivalent draft can reuse saved bytes and their
  metadata. Preserve capture checks that bind the reviewed input to the renderer
  and selected fonts. Shares keep serving the stored version bytes.

## Maintain assets and compatibility

- Follow [asset setup](../../../docs/development/setup.md#install-and-prepare-assets)
  and [tool conventions](../../../tools/AGENTS.md). `npm run compiler:prepare`
  verifies locked compiler resources and prepares the patched PDF.js worker.
  Production builds use `npm run compiler:build` for assets only and
  `npm run renderer:build` to verify and publish the active engine and packs.
  An incomplete prepared cache uses the pinned Git LFS archive. Keep runtime
  assets same-origin and hash-verified, with a revalidating manifest. Package
  and font downloads belong in preparation and build steps.
- For intentional changes to the renderer or its bundled sources, including
  `lib/output/template.ts`, follow the [asset update sequence](../../../docs/reference/compilation-proof.md#update-locked-renderer-assets).
  Keep the renderer lock, LFS archive, and archive pin together. Use their
  generators and preserve the pinned format, notices, and source availability.
  Treat template versioning and backup compatibility as explicit decisions.
  The supported contract is workspace schema 2 with `yabuki-reference@2.0.0`
  and the complete current layout. Preserve [rejection of unsupported formats](../../../docs/reference/recovery-files.md#unsupported-formats)
  without conversion, reset, or writes.

## Verify actual output

- Select focused unit and browser checks from the [test map](../../../tests/AGENTS.md#choosing-tests).
  Use the affected production journeys and [renderer gates](../../../docs/development/testing.md#full-suites-and-separate-acceptance)
  for changes at those boundaries. Use the [compiler harnesses](../../../docs/reference/compilation-proof.md#reproduce)
  for layout, repertoire, and extraction. Exporter or reader changes require
  rerunning the adjacency matrix, nine fixtures, and repertoire against the
  shipping reader build. Check initialization, warm reuse, timeout/retry, stale
  results, and network requests when changing the worker or asset path.
- Render fictional specimens for the affected scripts and layouts in desktop
  Chromium. Inspect every page for missing glyphs, clipping, overlap, detached
  headings, blank pages, and incorrect numbering. Include near-boundary and
  oversized content, empty optional blocks, mixed-direction text, long links,
  emphasis, and literal TeX special characters as relevant. Check embedded fonts,
  bookmarks, link targets and hit areas, title and author, document language, and
  the saved revision or unsaved Subject. Inspect extracted and copied text,
  including partial selection across script and style boundaries. Icons are
  decorative outlines without extracted text in the active exporter.
- Record the build, browser, reader, and fixtures. Report automated results
  separately from manual visual acceptance and any optional private reference
  comparison. Dated proof results apply to their recorded builds. Firefox and
  WebKit renderer fixtures do not establish full browser or Safari workflows,
  and mobile emulation cannot verify physical selection and copy. Arabic mark
  ordering can differ in Chrome's built-in PDF viewer. Avoid claims of PDF/UA,
  screen-reader, or universal ATS compatibility. See [verification limits](../../../docs/reference/compilation-proof.md#deferred-work).

---
name: resume-latex
description: Adapt or maintain Verso's supported LaTeX resume template, pinned browser compiler, fonts, or package bundle. Use for resume rendering and PDF output changes, not ordinary UI-only edits.
---

# Verso LaTeX maintenance

Paths below are relative to the repository root. Read
[compiler maintenance](../../../docs/reference/compilation-proof.md) before changing the compiler or bundle and
`lib/career/output.ts` before changing active generated source, plus
`lib/output/template.ts` and `lib/output/encoding.ts` for template assembly and
escaping. The reference is the
owner's optional private Overleaf ZIP/PDF pairs, supplied under `temp/` for the
independent proof. These files are not distributed with a checkout; their absence
does not block ordinary compiler asset preparation. Use fictional fixtures for
automated checks and report private-reference visual comparison as unavailable
when the owner has not supplied those inputs.

- The active application uses workspace schema 2, one language per resume, and
  extensible content languages. Schema-1 modules are unmounted reference assets;
  no schema-1 conversion or legacy regression coverage is required. Preserve
  content/IDs and safe encoding; never make raw LaTeX an editable field.
- Verify English/Portuguese PDFs through the same capability mechanism as future
  languages. Editable content does not imply verified PDF output; disable unsupported
  output rather than silently substituting labels, glyphs, or hyphenation.
- Follow the [preview contract](../../../docs/reference/architecture.md#readiness-and-output).
  Saved downloads, version capture, and AI review use committed content. Only
  Download draft PDF exports a verified displayed draft. Live preview defaults
  on for eligible drafts and refreshes saved output after Save. Manual preview
  waits for Update preview, while saved actions can prepare PDFs on demand.
  Public PDF shares serve stored version bytes. Legacy publication is frozen.
- Keep the template identity in the model and generated compiler manifest in
  sync. Changing supported template behavior or resources requires an explicit
  template version and backup compatibility decision; do not substitute unknown
  versions on import.
- `npm run compiler:prepare` verifies archives/resources in
  `tools/compiler-proof/resources.lock.json`, builds local assets, and extracts
  private reference inputs only when supplied. `npm run compiler:proof` serves the independent demonstration
  on localhost:3199. Workers must never fall back to remote package/font fetching.
- Follow [tool conventions](../../../tools/AGENTS.md) for tool layout and conventions. The shipped renderer
  sources in `tools/compiler-proof/renderer/` are hash-locked by
  `renderer/assets.lock.json`; `npm run renderer:build` runs
  `tools/compiler-proof/multiscript/packs.mjs publish` and rejects any difference.
  When the prepared cache is incomplete, it verifies and unpacks the Git LFS
  archive from the checkout. Follow the [asset update sequence](../../../docs/reference/compilation-proof.md#update-locked-renderer-assets)
  for intentional changes and commit the lock, archive, and pin together.
  The renderer build and release-gate harnesses live in
  `tools/compiler-proof/multiscript/`.
- `npm run build` runs `compiler:build` (`prepare.mjs --assets-only --if-needed`),
  which regenerates the gitignored `public/compiler/` for Vercel and local builds.
  Keep it deterministic, integrity-checked, and all-or-nothing.
- The pinned format is rebuilt for LaTeX2e 2021-11-15 / L3 2022-02-24; the upstream
  2020 format is incompatible. Preserve the format hash and build transcript.
  Distinguish the independent XeTeX proof from the active HarfBuzz/pdfTeX renderer.
- After template/font/package/worker changes, compile both full reference
  languages and representative structured drafts. Render and visually inspect
  every page for clipping, overlaps, unwanted blank pages, and detached headings.
  Inspect extracted text, Portuguese accents, embedded fonts, all hyperlinks,
  title/author/language metadata, and page count. Check near-boundary content,
  long titles/URLs, empty optional sections, emphasis, and LaTeX special characters.
- Repeat browser initialization, first/warm compilation, timeout/retry, and
  external-request inspection. Record observations rather than assuming browser
  compatibility. Safari is currently unverified; historical XeTeX icons have documented extraction
  limitations. Do not claim PDF/UA or universal ATS compatibility.
- Keep fonts/packages' redistribution notices with source exports. Generated
  PDFs and `.tex` files never mark the workspace as JSON-backed-up.
- Automated behavior/regression tests are authorized. Read vitest-testing and test
  deterministic rendering, selected-output validation, and stale compiler behavior.
  Retain static checks and manual browser/PDF review. Use the configured Node,
  Chromium component, and [production E2E and renderer checks](../../../docs/development/testing.md#full-suites-and-separate-acceptance) for affected behavior; report
  automated evidence separately from owner visual/PDF acceptance.

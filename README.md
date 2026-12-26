# Verso

Verso is a career-information and resume editor for people maintaining tailored
resumes from one shared career record. Reuse facts and wording across independent
resumes, customize each resume, and generate PDFs in the browser.

## Features

- Career profile, summaries, built-in and custom sections, entries, achievements,
  and links, with archive/restore for shared content. Each section names its own
  actions (**Add role**, **Add project**, **Add project detail**, **Add
  verification link**, …). Groups a section rarely needs sit behind **Add more**
  until they have content.
- **Career details** keeps archived sections in their saved position with an
  **Archived** badge, shown as an icon in the sidebar. **Include archived
  entries** filters the open section. Restore an archived section or entry
  before editing it. Existing resumes can still use archived content and
  customize it in their own tabs.
- **Delete section** and **Delete entry** review affected resumes,
  saved settings, and Language attachments before removing shared content. Undo
  restores the deleted records and their settings when the review offers Undo.
  Published PDFs and public links stay available. To replace a deleted built-in
  section, use **Career details → Add section**.
- Career dates use a typed **Year** and an optional **Month**. Choose **Add day**
  for an exact date, **Remove day** to keep the month and year, or **Clear date**
  to empty the date. Dates are independently optional, including the dates when
  you create a certification from Languages. Draft recovery keeps month and day
  values that still need a year or month before Save.
- In **Career details → Experience**, check **Currently working here** to hide
  **End date**. Uncheck it to edit the retained date. A blank end date is valid
  for a role whose end date is unknown or omitted. In each resume, choose
  **Current role label** in **Content & order → Experience → Fields**, then enter
  the wording in **Wording → Experience dates**, such as `Present` or `Atual`.
  Leave the wording blank to show only the selected start date, when available.
- Summaries, achievements, and detail prose support bold, italics, and inline
  links in career wording and resume overrides. **Clear formatting** removes
  bold and italics from selected text and keeps its links.
- Optional **Internal name** for achievements, details, and links, shown only in
  the editor. PDFs print the wording or display label. Profile links appear with
  the contact details in the PDF header and can show a platform icon. The icon is
  detected automatically for Behance, Dribbble, GitHub, GitLab, Google Scholar,
  Instagram, LinkedIn, Medium, TikTok, X (Twitter), and YouTube, or you can choose
  one. Entry links print as clickable labels beneath their entry. When an entry's
  saved **Website** and a selected entry link lead to the same address, the
  labeled link prints once. In a resume's **Layout → Header & contacts**, enable
  **Link phone to WhatsApp** to make the displayed phone number and its WhatsApp
  icon open a chat. Include the country code in the Profile phone number.
  Turning off **Contact icons** keeps the number clickable. All contacts print in
  one **Contact color**, clickable or not; **Automatic** matches the body text.
  Set **Name alignment** to Left, Center, or Right. **Contact alignment** can
  follow the name, align independently, or use **Space between** to spread a row
  across the printable width. **Between contact items** sets the horizontal gap
  in points. It sets the minimum when a row uses **Space between**.
- An optional **Languages** section (Career details › Add section) for spoken
  languages with optional proficiency. **Add test or certificate** attaches a
  certification or creates one, such as a TOEFL result. Certifications have an
  optional **Score or result**. Each resume chooses separately whether to show a
  result beneath its language, under Certifications, or both. Settings › Content
  languages remains the separate list of languages you write resumes in.
- Independent resumes with their own content selection, order, wording overrides,
  and layout. Selecting an entry includes its fields and its non-archived
  achievements and links. Each one can then be
  excluded, and re-selecting an entry keeps those choices. In **Languages**,
  choose details and links explicitly. Attached test and certificate selections
  are independent.
- **Layout** groups settings by the part of the resume they change: **Page &
  margins**, **Text**, **Header & contacts**, **Section headings**, **Entries**,
  **Bullet lists**, and **Arrangement & page breaks**. Each group shows how many
  settings differ from the layout defaults, and each changed setting has its
  own reset. Sizes and spacings show their unit, step with − and +, and use
  **Auto** for the template's automatic value; an Auto field shows the value it
  currently produces, including sizes that follow the body text size, or
  "Varies" for content-dependent spacing. Settings that depend on another,
  such as divider thickness and color, appear under it while it is on.
  Name, section headings (including Summary), and entry titles and subtitles
  offer ExtraLight, Light, Regular, Semibold, Bold, and Black. In PDFs, Arabic
  text uses Regular for ExtraLight and Light. Other scripts in the same field
  use the selected weight.
- Color settings sit with the text they color (body, secondary, and link color
  in **Text**; contact and icon color in **Header & contacts**; section and divider color in
  **Section headings**). Each offers print-friendly swatches and **Custom
  color**. Open the **Custom color** submenu to enter a six-digit hex color or use the
  native picker. Choose **Apply color** or press Enter in the hex field to
  update the draft PDF. **Save** commits the layout. **Automatic** links follow
  the section color; header contacts use **Contact color** instead. With black body text, the editor recommends **Link blue**
  for color-only inline links. Text colors below 4.5:1 against the white PDF
  page show an advisory and can still be saved. Resume defaults and presets
  offer the same controls.
- In **Layout › Entries**, **Date format** sets how each resume prints shared
  dates, including the issue date beneath Languages. Choose Year first
  (`2024-04-09`), Day first (`09/04/2024`), or Month first (`04/09/2024`).
  Turn off **Show day when available** to print only the month and year of a
  full date while keeping the saved day. Year-only dates print as years in
  every format. Presets and Resume defaults carry both settings.
- In a resume's **Layout › Arrangement & page breaks**, choose how each
  section's entries print:
  **Standard**, a suggested arrangement such as **Company first**, or your own,
  shown as **Custom** once you change a preset. Choosing a preset replaces a
  custom arrangement; until you leave the page, **Custom** brings it back.
  Suggested arrangements give the field that leads the entry the Title style
  and the next one Subtitle (Company first emphasizes the company); you can
  restyle either. Each entry appears as lines with a left and a right side. Drag field chips
  between lines and sides, or open a chip to change its style (Title, Subtitle,
  or Plain) and move it with buttons. Reorder lines and the details and links
  blocks with their handles or Move up and Move down. Fields that are not on a
  line print on their own lines after yours. **Preview with** chooses the entry
  shown, and **Arrange this entry separately** gives that entry its own lines.
  A chip's **Color** and **Weight** apply to every entry in the section or only
  to the previewed entry, in Standard or any arrangement. They stay with the
  field when you move or restyle it. A field's **Inherit** weight follows the
  section override when one exists, then the field’s style. Standard language
  names use Bold unless you set a field weight. Links keep Link color.
  **Reset group** restores each section's arrangement, page breaks, field
  colors, weights, and link settings from creation or the last applied preset
  and clears individual entry arrangements, colors, and weights.
  **Entries › Reset group** restores the date settings separately.
  Presets and blank-resume defaults carry section arrangements,
  field colors, and field weights. Applying binds each one to the section with the same name, or to
  the only section of its kind, and names any that no section receives.
- For any section whose entries have links, set **Link icons** and **Link
  arrangement** in **Layout › Arrangement & page breaks**; the controls appear
  once a selected section has an entry with links (or, while it is empty, when
  its sample shows one). Icons are off and links are stacked by default. Turn icons on for the saved
  brand choice, a detected platform icon, or the generic chain. **Side by side**
  fits links on each line in saved order. **Between links (pt)**, beside Link
  arrangement, sets the gap: **Auto** uses one space at the body text size, and
  the steppers or arrow keys start custom spacing at 6 pt, moving in 0.5 pt
  steps from 1.5 to 24 pt (typed decimals are kept). The gap appears only between links on the same line; a
  wrapped line starts at the margin. A long link starts on its own line and
  wraps when necessary. The icon and the full label open the same destination.
  **Stacked** disables the gap field but keeps its value through Save and
  reload, so switching back restores it. While Stacked, the field's reset stays
  available, also for an invalid value that would block Save; it restores the
  frozen gap and leaves Stacked selected. These settings apply to the selected
  section's Links blocks in Standard and separately arranged entries.
  **Entries › Spacing** applies across the resume. The standalone **Website**
  field keeps its usual placement. Presets and blank-resume defaults
  carry all three settings, including a gap kept while Stacked.
- **Page breaks** in a resume's **Layout › Arrangement & page breaks** sets how
  each section may
  split across PDF pages. **Automatic** (the default) breaks wherever the text
  reaches the bottom margin. **Keep each entry together** moves an entry that
  would be split to the next page, and the first entry takes the section heading
  with it. **Keep section together** moves the whole section to the next page
  when it would be split. Moved content leaves space at the bottom of the
  previous page and can add pages. Anything taller than one page still breaks
  (a too-tall section breaks only between entries), and the PDF preview, saved
  PDF, and PDF comparison name it above the pages; the warning does not block
  Save, download, or sharing. The setting applies to the whole section, also
  while an entry is arranged separately. **Reset group**, presets, and
  blank-resume defaults carry it like section arrangements; a section a
  applied preset does not cover returns to Automatic.
- Career details supports optional localized **Field of study** (Education) and
  **Technologies** (Projects). Choose the fields to print in **Content & order**
  and customize their text in **Wording**. **Layout › Entries › Label credential
  dates** prints “Issued” and “Expires” before certification dates. Customize
  the captions in Wording, including for languages without a built-in caption.
- In **Content & order › Languages**, open **Details to show** on an included
  test or certificate to choose its issuer, score or result, issue date, and
  verification links (including Website). The name always prints with the
  attachment. Each resume starts with all four details included. Use **Save**
  to commit your choices. Hiding the attachment or language keeps the choices
  for when you include it again. Standalone Certifications has its own choices.
  Compare resumes shows attachment details under their language. If you recover
  an unsaved edit, **Show changes** names the language, attachment, and detail.
  **Continue editing** restores the draft for review and Save.
- Compare saved resumes
  from the Resumes collection or any resume's
  action menu. Compare highlights wording, inclusion, and order differences,
  grouped by career section with section and change-type filters and an All rows
  view. The **PDFs** tab lets you scroll and jump to pages independently at a
  shared zoom. View the pair side by side on wide screens or switch between
  resumes on narrow screens. Each PDF keeps its reading position while you check
  **Content**. Appearance presets, duplication, and a fictional sample
  workspace help reuse existing setups.
- **AI** › **Review with your AI** in the left rail (at the bottom of the sidebar
  on phones), or in a resume's actions, walks through getting suggestions from an
  AI you already use. Choose what to share, hand it over with the copied prompt
  and an optional target role or job posting, add the JSON proposal your AI
  returns, and choose which suggestions to stage. Suggestions are grouped in tabs
  by editor, each with its own **Select all**. Nothing changes until you **Save**
  in each editor.
  - **Sharing:** Verso prepares a PDF and a matching JSON file from saved content.
    JSON includes profile and contact information unless you clear that option,
    and you choose any unused Career details to add. If the PDF cannot be
    prepared, share the JSON only. **Refresh** adopts a newer Save. Permanent deletion of an included
    record ends the open review once this device observes it.
  - **Files or link:** anyone can download the files and copy the instructions.
    Signed-in users can instead confirm a review link and copy one prompt with its
    addresses. Anyone with the link can open those exact files for 24 hours or
    until you revoke it, here or in Settings › Public PDFs. Later Saves never
    change them. A link ends early when a Career record it contains or its resume
    is deleted, or when the workspace is replaced or deleted, and Undo does not
    bring it back. An account can have 10 active links.
    [Review links](docs/resume-review.md#use-a-review-link)
  - **Proposal:** paste the JSON or choose the file (**Import review proposals** in
    a resume's actions goes straight there). Verso remembers the reviews shared
    from the current tab. After a reload, choose the original review JSON to stage
    suggestions outside Wording.
  - **Staging:** compare each suggestion and stage it in Wording, Content & order,
    Layout, or Career details beside unrelated edits in the draft. Each inclusion
    lists what it will add, and shared edits show every affected resume and need
    your confirmation. **Return to AI review** reopens the remaining suggestions,
    and closing asks before discarding them.
    [Resume review](docs/resume-review.md#review-and-stage)
- A resume's **Layout** opens on its settings, starting with **Page & margins**;
  the PDF preview (the **PDF preview** tab on phones) shows the result.
  **Layout presets** in the Layout header opens a dialog: choose a preset to
  see its style sample and which sections receive its arrangements, then
  **Apply to draft**. Applying changes only the unsaved Layout draft and keeps
  per-entry arrangements, colors, and weights; fix invalid values first. **Save** keeps
  it and **Cancel** discards it. **Save layout as preset** captures the saved
  layout, and **Manage presets** opens Library › Layout presets; both first ask
  about unsaved edits.
- **Create resume** starts a blank resume that uses Settings › Resume defaults;
  use **Duplicate** to copy a resume's content, wording, and layout. In a
  resume’s **…** menu (page header, sidebar, or Resumes collection), **Use saved
  layout for new blank resumes** asks about unsaved edits, then opens Settings ›
  Resume defaults with that resume's saved layout for review and Save. Existing
  resumes keep their layouts. New Library presets created from scratch use the
  built-in appearance.
- In Settings › **Content languages**, search the offline catalog by English
  language name or exact tag, select an option, then choose **Add language**.
  The catalog bundles all 766 CLDR 48.0.0 locales and nine additional regional
  or script tags. **Custom language tag** accepts
  any well-formed BCP 47 tag up to 100 characters, including private-use and
  grandfathered tags, and keeps its spelling. Inactive languages can be
  reactivated from the list. **Save** commits additions and activation changes.
  Each resume uses one stored tag.
  PDFs work in any tag once each visible
  section, and the summary when it shows, has a heading in that language
  (Wording › **Required headings**) and the text uses supported characters: Latin,
  Cyrillic, Arabic with vowel marks, Chinese, Japanese, and Korean. Arabic pages are
  right to left. Han text follows nearby kana or Hangul, then **Han forms**, the
  tag's regional form, or Simplified Chinese. A resume's **Edit properties** shows
  Han forms only when they can apply to it. Activate a language before creating
  resumes in it. Existing resumes stay editable after deactivation. The interface
  is English. [CLDR 48.0.0 locale list](https://raw.githubusercontent.com/unicode-org/cldr-json/48.0.0/cldr-json/cldr-core/availableLocales.json).
- Explicit Save/Cancel, workspace Undo/Redo, separate unsaved-draft recovery,
  and JSON backups. Reopening an editor with stored edits offers **Show changes**,
  **Continue editing**, **Discard changes**, and **Decide later**. Draft files and
  the list of stored edits are under Settings › Data › **Draft recovery**.
  **Import unsaved drafts** shows the filename in the result and puts the drafts
  in recovery. In Settings › Data › Workspace › **Backups**, **Download backup**
  offers **Workspace only** (saved career details, resumes, and workspace
  settings) and **Workspace + private versions**, which also contains private
  versions and their PDFs. The second option is unavailable while Saves stay in
  the tab, and the reason is shown below the buttons. **Import backup…** accepts
  either file and shows its filename and how many private versions will be
  imported (including none), kept with the previous copy, or removed with an
  older copy before you confirm replacement. Every version in the file is imported.
  Replacing closes Settings and shows a **Workspace replaced** notification whose
  **Undo** restores the previous saved workspace immediately. **Undo replacement**
  in Settings › Data › Workspace opens a review of that copy and stays available
  after a reload while Verso has it. Verso keeps only one previous workspace, so
  a second replacement discards the copy kept by the first. **Delete workspace data**
  starts fresh after you press and hold the confirmation button for two seconds.
  It removes unsaved drafts, recovery, history, and the previous workspace.
  Use **Import backup…** to recover saved content from a file
  after deletion. Guests clear only the workspace in this browser. Signed-in users
  stay signed in, and their version share links and legacy public PDF links,
  including pinned versions, stop working.
- Browser-based PDF rendering and live PDF preview. In Layout, Wording, and
  Content & order, finish an interaction or leave the text fields to preview the
  open draft; other views refresh the saved PDF after each Save. Use **Update
  preview** to refresh immediately; it reads **Updating…** while the PDF is
  generated. On mobile, select **PDF preview** to see the draft. The preview title
  is labelled **Live** or **Manual**; turn **Live preview** off in the preview's
  **PDF preview options** (…) menu to update only with **Update preview**. The
  choice applies to this browser. **Download draft PDF** in the same menu saves the
  displayed draft as `verso-unsaved-draft.pdf`, for example to
  [check its layout with your AI](docs/resume-review.md#check-the-draft-pdf-with-your-ai).
- Each resume has a **PDF filename** in **Edit properties**. **Automatic** joins the
  saved full name in the resume's language and the resume name, such as
  `Douglas-Yabuki-Resume.pdf`. **Custom** keeps the name you enter; `.pdf` is added
  for you. The Overview shows the saved filename, which every saved download
  of the current resume uses. Copies of a resume keep its filename settings. In Manual
  preview, saving only a new filename briefly disables **Download saved PDF
  directly** while Verso checks whether the PDF can be reused.
- A product presentation at `/` with Sign in, Sign up, Continue as guest, and
  a navbar Appearance control.
  An interactive fictional example shows which parts of one career record two
  independently tailored resumes use. Static fictional examples illustrate the
  workflow, including private versions and Compare, and two entry arrangements.
  The content languages section shows images of six real example PDFs (English,
  Arabic, Japanese, Traditional Chinese, Korean, and Russian) in an interactive
  folder, which is hidden without JavaScript. The welcome page respects reduced-motion preferences. The workspace lives at
  `/app` for guests and account owners.
  Deep links such as `/app/settings/account` survive reload and sign-in.
- **Create version** in a resume’s **Versions** view stores its saved
  content, layout, wording and exact PDF privately in this browser for guests or
  in the signed-in account. Resolve open drafts first. It stays unavailable, with
  the reason shown, until the saved resume prints a summary or a section with
  entries and its PDF has no blocking issues. Manual preview can generate the saved PDF
  on demand. Capture does not publish or change the editable resume. The dialog
  suggests a **Version title** from the resume name and today's date; keep it or
  enter another. A failed attempt keeps the entered title; success closes
  the dialog and shows a toast. **Versions**
  lists them newest first, and the resume’s Overview shows how many there are and
  when the latest was created. Each row can open **Compare**, **Compare
  with current saved resume**, **Preview PDF**, **Download PDF**, **Rename** or
  **Delete version**. Preview PDF opens the exact stored PDF in a dialog for both guests
  and signed-in users, even while the current resume has no ready PDF. Compare
  shows the content and the stored PDFs of any two versions of the resume, or of a
  version and the resume as it is saved now, whose PDF is prepared and checked
  like any saved PDF. Deleting a version is permanent, deletes its notes and stops
  its public link.
- Version titles and notes are private. **Add note** on a version row opens a
  form for its first note. After that, the row shows the note count, which opens its
  notes, newest first, where you can add, edit and delete them. A note
  can hold text and, under **Application details**, an organization, a role and the
  date the resume was used. Titles and notes never change the captured content, the
  PDF, its file name or a public link, and are not part of workspace Undo. Versions
  created before titles existed show their capture date until renamed.
- A version keeps the PDF filename its resume had at capture; later renames never
  change it. **Add capture date to version downloads** in the resume's **Edit
  properties** adds the capture's UTC date, such as
  `Douglas-Yabuki-Resume-2026-12-24.pdf`, to all of its private version downloads.
  Public links always serve `resume.pdf`.
- Signed-in users can **Share PDF** from a version row. The review opens the exact
  stored PDF; confirming creates one public link at `/pdf/v/…` that serves those
  bytes as `resume.pdf`. Dates and history stay private. Each version has
  at most one link, and an account has at most 10 shared versions across the
  current and previous workspace. **Copy link** on a shared version's row copies
  its URL. The row shows how many requests served that link's PDF, including
  repeat visits. The count refreshes when you open Versions or return to the
  editor tab. **Stop sharing** on the row or in Settings › Public PDFs ends
  the link. Sharing again creates a new URL with zero views.
- **Delete resume** shows how many private versions, version share URLs and
  legacy public PDF URLs it removes before you confirm. Undo restores the resume
  and its private versions unshared; revoked URLs stay revoked. Undoing or redoing
  a step that would delete a resume asks for the same review when versions or
  public URLs are affected. Legacy links that are not verified to serve only this
  resume's PDFs stay live and can be revoked in Settings › Public PDFs.
- Guest workspaces stored in this browser. Optional GitHub/Google sign-in adds
  account storage and cross-device freshness checks. Sign-up is explicit; Settings ›
  Account shows which providers are connected, connects or disconnects them (keeping
  at least one), and permanently deletes the account. Settings › Public PDFs lists
  shared versions, active review links and legacy public links. Legacy links keep serving their current
  PDFs, but publishing to them and automatic publishing have ended; each shows
  whether its PDFs belong to the current workspace, the previous one, a mix, or
  cannot be verified, and can be revoked or deleted. Shares from the current
  workspace stay live while a replacement keeps it as the previous workspace and
  stop when that copy is discarded; the replacement review lists both counts.

Saving, draft recovery, PDF generation, backups, and publication are separate
operations. The preview labels unsaved PDFs **Draft PDF · Unsaved** and keeps the
last readable version visible while updating; if an update fails, that version is
marked **Out of date** with the error and a **Retry** button. **Download saved PDF**
in the preview's **PDF preview options** (…) menu prepares the committed PDF on
demand. **Download draft PDF** is available while the status reads **Draft PDF ·
Unsaved** or **Draft matches saved PDF**. Otherwise the menu says what to do
first, such as **Update preview** or **Retry**. Drafts in Career details have no
draft PDF. Incomplete content can be saved. The preview’s
**Issues** list links to fields that need attention for Save or PDF generation.

## Technology

Next.js 16.4.6, React 19.3, TypeScript, Tailwind CSS 4, and shadcn/Base UI form the
application. Guests use transactional IndexedDB; configured accounts use Better
Auth and Prisma 7 with PostgreSQL. A pinned, self-hosted renderer (HarfBuzz text
shaping and a pdfTeX WebAssembly layout engine, with a JavaScript PDF exporter)
generates PDFs locally, and PDF.js 5.5.207 with a hash-pinned text-content patch
displays them.

## Getting started

Prerequisites:

- Node **24.22.1**, as pinned in [.nvmrc](.nvmrc), and npm (the manifest selects
  **11.3.0**). Use the existing `package-lock.json`.
- Python **3.10+** with `lzma` support, available as `python3`, `python`, or `py -3`,
  for compiler asset preparation.
- Git LFS for the prepared renderer archive.
- Docker with Compose v2 running for the default local database workflow.
- Network access for npm installation, locked compiler downloads, and build-time
  Google fonts.

```sh
git lfs pull
npm ci
npm run compiler:prepare
npm run renderer:build
npm run dev
```

Open <http://localhost:3000>. `dev` aliases `dev:local`: it starts PostgreSQL 17
on `127.0.0.1:5433`, waits for readiness, generates Prisma Client, applies local
migrations, and starts Next.js. The runner overrides `DATABASE_URL` before loading
environment files, so it cannot accidentally select a hosted database. The app
remains guest-only until account settings are complete, even though this default
development command starts PostgreSQL.

The Compose database has its own persistent volume. Port 5433 must be available.
`npm run db:local:down` stops it while retaining data. Both development commands
accept Next.js flags, for example `npm run dev -- --port 3001`.

Compiler assets are generated into gitignored `public/compiler/`. Private reference
ZIP/PDF inputs are optional and not distributed; a fresh checkout can prepare the
editor assets without them. See [compiler maintenance](docs/compilation-proof.md).

`npm run renderer:build` copies the hash-locked renderer assets
(`tools/compiler-proof/renderer/assets.lock.json`) into gitignored
`public/renderer/`. It restores missing engine and font packs from the Git LFS
archive into `.cache/compiler-proof/multiscript/` and fails if any asset differs
from the lock. If the checkout contains an LFS pointer, run `git lfs pull`.

The [multiscript release gates](docs/compilation-proof.md#multiscript-release-gate)
cover desktop Chromium 158.0.8127.18 with `pdfjs-dist` 5.5.207 and its hash-pinned
worker patch. The integration checks cover guest and account workspaces and
shared version PDFs. Mobile emulation covers layout, preview
controls, and saved downloads. Native mobile selection and clipboard behavior
remain unverified.

## Configuration

Accounts are optional. Guest-only deployments require no environment variables.
To configure development accounts, copy [.env.example](.env.example) to
`.env.development.local` and supply:

| Variable                                   | Purpose                                                                                |
| ------------------------------------------ | -------------------------------------------------------------------------------------- |
| `DATABASE_URL`                             | PostgreSQL connection for hosted development and deployment; overridden by `dev:local` |
| `BETTER_AUTH_SECRET`                       | Random secret of at least 32 characters                                                |
| `BETTER_AUTH_URL`                          | Application origin, normally `http://localhost:3000` locally                           |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | GitHub OAuth application credentials                                                   |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google OAuth application credentials                                                   |

Accounts activate only when the database, secret, origin, and at least one
provider's complete credential pair are present. Register each callback as
`<BETTER_AUTH_URL>/api/auth/callback/github` or
`<BETTER_AUTH_URL>/api/auth/callback/google`. Update origins/callbacks if changing
ports. Keep secrets server-side, outside source control and `NEXT_PUBLIC_*` variables.

The default Docker runner supplies its development database connection. To use
hosted Prisma Postgres instead, set `DATABASE_URL`, explicitly apply migrations
with `npm run db:prisma:migrate`, and start `npm run dev:prisma`. Hosted startup
generates the client but does not migrate. Local and hosted databases are separate;
switching does not transfer accounts or workspaces. `db:local:migrate` explicitly
selects Docker; `db:migrate:deploy` uses the configured database.

### Deployment

For guest-only Vercel deployments, select **`npm run build`**. For account deployments,
configure the variables above for the exact deployment origin and select
**`npm run vercel-build`**: it prepares compiler assets, publishes the locked
renderer assets, generates Prisma Client,
applies checked-in migrations, and builds Next.js. Ordinary `build` never migrates.
Public PDFs and review links use the same account database and need no additional
credentials or scheduled jobs.

The build image needs Node 24.x within the manifest's range, Python 3.10+ with
`lzma`, and outbound HTTPS. Enable Git LFS in the Vercel project's **Settings → Git**
before deploying. Vercel fetches `tools/compiler-proof/multiscript/renderer-cache.tar.gz`
with the checkout. When the prepared cache is incomplete, `renderer:build` uses
`tools/compiler-proof/multiscript/cache.lock.json` to verify the archive and its
renderer lock before unpacking it.

After changing renderer sources, regenerate the asset lock with
`node tools/compiler-proof/multiscript/packs.mjs lock`, then run
`node tools/compiler-proof/multiscript/packs.mjs archive` to regenerate the cache
archive and its pin. If the prepared layout engine or font packs need to be
rebuilt, run `node tools/compiler-proof/multiscript/packs.mjs` first with
Playwright Chromium and `VERSO_PROOF_PYTHON` with fontTools and Brotli. Commit
the renderer lock, `renderer-cache.tar.gz`, and `cache.lock.json` together.
Builds verify locked compiler downloads and renderer assets and reuse valid
assets/cache; a failed preparation stops the build. SwiftLaTeX's AGPL source and
third-party notices must remain available with the served compiler assets; see
[licenses and maintenance](docs/compilation-proof.md#licenses-and-maintenance).

## Development commands

| Command                           | Purpose                                                  |
| --------------------------------- | -------------------------------------------------------- |
| `npm run format:check`            | Check formatting                                         |
| `npm run lint`                    | ESLint and import ordering                               |
| `npm run typecheck`               | Generate Prisma/Next route types and check TypeScript    |
| `npm run build` / `npm start`     | Build and serve production output                        |
| `npm run test:unit`               | Vitest Node domain and validation tests                  |
| `npm run test:db`                 | Account/API tests against isolated PGlite                |
| `npm run test:browser`            | Real Chromium component and IndexedDB tests              |
| `npm run test:vitest`             | Unit, database, and browser tests in one run             |
| `npm run test:related -- <files>` | Vitest tests whose imports reach the given source files  |
| `npm run test:changed`            | Vitest tests affected by uncommitted changes             |
| `npm run test:e2e`                | Core production guest flows in Chromium                  |
| `npm run test:e2e:accounts`       | Core isolated account flows in Chromium                  |
| `npm run test:e2e:all`            | Guest flows in Chromium, Firefox, and WebKit             |
| `npm run test:e2e:accounts:all`   | Account flows in Chromium, Firefox, and WebKit           |
| `npm run test:e2e:renderer`       | Version capture across a renderer update (two builds)    |
| `npm test`                        | Run unit, database, browser, guest E2E, then account E2E |
| `npm run test:measure`            | Separate production performance measurements             |

Before browser tests, install the pinned engines into the shared test-browser path:

```sh
# POSIX shell
PLAYWRIGHT_BROWSERS_PATH=.cache/ms-playwright npx playwright install chromium firefox webkit
```

```powershell
# PowerShell
$env:PLAYWRIGHT_BROWSERS_PATH = ".cache/ms-playwright"
npx playwright install chromium firefox webkit
```

E2E commands build fresh production servers on `127.0.0.1` ports 3100 (guest) and 3101
(accounts). The isolated account test database uses an OS-assigned loopback
port. Tests use isolated origins and a seeded session without real OAuth credentials.
No single E2E test may run longer than 5 minutes: a test that needs more is treated
as a defect, not given a longer timeout. Run focused checks for the behavior being changed; documentation
changes generally need only formatting and link/configuration validation.

Tests are grouped by runner, then feature under `tests/unit/`, `tests/db/`,
`tests/browser/`, and `tests/e2e/{guest,accounts}/`. Shared harnesses live in
`tests/support/`; static fixtures live in `tests/fixtures/`. Maintenance scripts live
in `tools/` by domain: `database/`, `recovery/`, `brand/`, and `compiler-proof/`, whose
`multiscript/` folder holds the renderer build and release gates (see
[tool conventions](tools/AGENTS.md)). The core suite protects
data integrity, security, resume output, and essential user journeys, with each
rule primarily tested at its owning layer. Production performance scenarios live
in `tests/measurements/` and run only through `test:measure`. `npm test` uses Chromium
for E2E; the `:all` commands opt into the three-engine matrix. Real OAuth and
concurrent PostgreSQL row locking remain separate acceptance checks.

## Limitations and data safety

- Browser clearing or eviction can remove guest content and local recovery,
  including unsent account edits. Download backups; recovery exports preserve
  unsaved drafts separately. Workspace replacement retains **one previous workspace**
  with its private versions. Replacing again discards the superseded collection.
  Only a **Workspace + private versions** backup carries private versions;
  importing a **Workspace only** backup starts with none. Importing a guest
  workspace into an account copies its private versions. Undo is bounded.
- Private versions are limited to 20 per resume and 100 per workspace collection.
  A collection can hold 50 MiB of snapshots and PDFs combined, with a 4 MiB cap
  on each snapshot and each PDF. A version can have 50 notes of up to 4,000
  characters, and a collection's titles and notes share 512 KiB. Deleting a resume removes its private versions.
  They can be restored only while the deletion is in the Undo history of the tab
  that made it. A resume whose versions exceed the 32 MiB history limit cannot be
  restored; the confirmation says so. Deleting workspace data permanently clears
  both collections.
- Accounts use periodic/event-driven freshness checks rather than live coauthoring.
  Offline or uncertain Saves retain recoverable work; they are not confirmed server Saves.
  Guest content is imported into an account only through explicit reviewed replacement.
- Workspace schema 2 and recovery format 1 require `yabuki-reference@2.0.0` on
  the documents and portable envelopes, including empty workspaces. Earlier data,
  including `yabuki-reference@1.0.3` workspaces and
  backups, incomplete layout models, and old template identities are rejected without
  conversion, silent resets, or reseeding. A stored workspace in an older format opens
  a blocked screen that offers its stored data as JSON and **Delete workspace data**.
  Backups that use internal names, link icon choices, Languages, test results,
  entry arrangements, link settings, version titles or notes, or newer header and date
  layout options require builds that support those features. Workspace backups are capped at 4 MiB and backups
  with versions at 72 MiB.
  Recovery files are capped at 32 MiB, with an 8-MiB draft limit and separate
  raw-salvage export for oversized drafts.
- Resume starters have been retired. Backups whose `starters` list is empty
  import normally, and new backups omit the list. A backup or stored workspace
  that still contains saved starters, or resumes with starter settings (copied
  field defaults or created-section records), is rejected with an explanation
  and nothing is written; a stored one opens the blocked screen. Recovery files
  with unsaved starter drafts are rejected the same way.
- Layout uses the supported single-column template and bundled fonts. A fictional
  style sample in presets and Resume defaults approximates
  appearance; the PDF preview shows a resume's own wrapping and pagination. Characters
  outside the verified repertoire (emoji, vertical forms, rare Han extensions, and
  others listed in the compiler reference) block PDF generation until they are
  replaced; hidden content never blocks it. No PDF/UA or universal ATS compatibility
  is claimed. PDF output and text selection are verified in desktop Chromium only;
  native mobile selection and clipboard and full Safari, Firefox, and WebKit
  application flows remain unverified. Copying Arabic
  from a downloaded PDF in Chrome's built-in viewer (PDFium) can reorder vowel marks;
  Verso's own preview copies it correctly.
- Deleting workspace data is permanent and is not undone by Undo or the previous
  workspace. Backups and PDFs already downloaded remain with whoever has them.
  Another signed-in device stops saving to the deleted workspace and clears its
  local recovery for it when it next reconnects. Offline devices keep it until then.
- Deleting an account is permanent: its workspace, previous workspace, connected
  sign-in methods, sessions, version shares, review links and public PDF links are
  removed.
  Download a backup first. In Settings › Account, press and hold the deletion
  confirmation button for two seconds.
- Public PDF links allow anyone holding the URL to download the shared PDF.
  Stopping a share or revoking a legacy link cannot retrieve copies already
  downloaded. Legacy links cannot receive new PDFs; share a version instead.
- Review links are for agents that can fetch web addresses. Some hosted agents
  cannot, and fetching by hosted agents has not been verified; attach the files
  instead. Links cannot carry a PDF and JSON larger than 4 MiB together. Copies an
  agent already fetched cannot be recalled. Expired files stop being available
  immediately and are deleted from storage during later account activity.
- Automated checks and historical compiler observations do not establish hosted
  OAuth/deployment acceptance, current visual/PDF acceptance, or physical-device behavior.

## Architecture and documentation

The root route is the static product presentation; `/app` mounts an account-aware
shell around the career workspace, and `proxy.ts` sends signed-in visitors there.
`lib/career/` owns the canonical model and pure rules; `stores/career/` owns committed
state, drafts, history, and storage backends. Components and hooks provide the UI,
while `lib/account/` owns server-side account and release access. Retained schema-1
modules are unmounted reference code.

- [Architecture and behavior contracts](docs/architecture.md)
- [Save, recovery, and portable data](docs/recovery-files.md)
- [Accounts and public PDFs](docs/accounts-and-public-pdfs.md)
- [Compiler maintenance and historical proof](docs/compilation-proof.md)
- [Brand identity](docs/brand-identity.md)
- [Coding agent instructions](AGENTS.md)

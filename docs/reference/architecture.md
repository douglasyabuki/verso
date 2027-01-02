# Architecture and behavior contracts

This reference describes the active application and the constraints changes must
preserve. Code paths in backticks are relative to the repository root. See [setup](../development/setup.md) and [testing](../development/testing.md)
for commands, [Save and recovery](recovery-files.md) for transactions and
portable data, and [Accounts and public PDFs](accounts-and-public-pdfs.md)
for security and sharing.

## Ownership and composition

`app/page.tsx` renders the static product presentation (`components/welcome/`);
`/sign-in` and `/sign-up` render `components/account/auth-screen.tsx`. The
workspace lives at `/app` and `/app/*`: `app/app/[[...scope]]/page.tsx` mounts
`components/account/account-root.tsx`, which resolves the session and mounts
`CareerWorkspace` for the guest or account owner. The page never reads `params`,
so every workspace path shares one static shell. `proxy.ts` routes only `/`,
`/sign-in`, and `/sign-up` (see
[entry routing](accounts-and-public-pdfs.md#entry-routing-and-sign-in)). The canonical
workspace model and scope rules live in `lib/career/`; shared derived contracts
live in `types-and-constants/career.ts`. The career controller owns committed
content, one form draft, an independent section entry-order draft, recovery
scheduling, and bounded history. Guest persistence uses IndexedDB transactions;
the account backend uses server-authoritative PostgreSQL.

The career shell reuses the utility rail, sidebar collections, toolbar, layout
preferences, and responsive primitives without mounting schema-1 providers.
`lib/resume/`, `stores/workspace/`, and old workflow contexts remain unmounted
reference modules. Their former autosave, locale-pair, and review assumptions do
not define active behavior. Do not add retired features merely for parity.

## Career content and independent resumes

New workspaces contain empty Experience, Projects, Education, Skills, and
Certifications sections. Never reseed existing content. Career details owns shared
facts and reusable wording; resumes independently select/order content and override
display wording. Selecting an entry that is not yet in a resume's `entryIds` adds
its fields and non-archived achievements and links after existing choices in
career order. For Languages, select details and links explicitly as described
under [readiness and output](#readiness-and-output). Reselecting an excluded
entry keeps its earlier detail choices. Shared edits do not overwrite overrides; Use career wording
removes an override. Summaries and achievements/details use rich prose; headings,
names, facts, short values, and link labels use plain controls.

Each resume has one content-language tag. Tags are BCP 47, parsed by
`lib/career/language-tag.ts` in Settings, validation, and output alike: private-use
(`x-…`) and grandfathered tags are accepted up to 100 characters, duplicates that
differ only in letter case are rejected, and the stored spelling is kept exactly for
wording lookup and the PDF's `/Lang`. The UI is English. Every tag has the same
activation controls; deactivation hides creation choices while preserving wording
and existing resumes. Copying into another language uses destination career wording
and copied selection, order, and compatible appearance; it does not silently fall
back to another language or promise identical pagination.

The Career details sidebar and overview show every section in saved order, with an
Archived badge on archived ones. Each section filters its archived entries. Direct
links and history navigation can open archived records. Restore an archived
section before editing its properties or entries. An individually archived
entry still requires its own Restore after the section is restored. Existing
resume selections remain usable, including resume-specific wording, layout,
and visibility. Removing an existing selection is allowed.

Confirmed career record deletion uses the schema-2 cascade in
`lib/career/record-deletion.ts`. It removes references in resume selections,
visibility choices, wording overrides, and bound layouts including their frozen resets.
Entry deletion preserves the relative order of surviving entries. Deleting a certification removes
all Language attachments to it, including detached ones. Deleting a language
removes only its own attachments and keeps the shared certifications. A review
compares the resolved content from `lib/career/render-input.ts` before readiness
can block renderer input, and reports output, readiness, and removed settings.
Private versions and shared PDFs remain available. Deletion ends
[review links](accounts-and-public-pdfs.md#review-links) and
[sent reviews](accounts-and-public-pdfs.md#connected-ai-apps) containing the record.
A deleted built-in can be re-added with a fresh identity. Ordinary Saves cannot remove or retype shared identities.

Custom section icons are validated shared metadata from
`types-and-constants/section-icons.ts`; new custom sections use `file-text`, while
built-in icons are fixed. Section properties edits the icon in its existing draft.
Every section representation uses the saved icon. Icons participate in baselines,
history, recovery, backups, and rollback, but not PDF graphics or readiness.

### Section vocabulary, internal names, and links

`lib/career/terminology.ts` owns per-kind interface terms (entry creation,
detail and link actions, group headings, and which groups are primary). Entry
lists, quick actions, the entry form, Content & order, and Wording use them;
**Add section** stays generic, and Duplicate, Archive, Restore, and Delete say
"entry" in every section. Empty secondary groups sit behind **Add more**;
populated groups always render.

Achievements/details and links accept an optional `name` (internal name). It is
shared across resumes and languages, appears only in editors, and never reaches
TeX. Row labels come from `detailRowLabel`/`linkRowLabel`: the internal name, then
the applicable wording excerpt or display label and URL, else a numbered,
kind-specific fallback ("Skill detail 2", "Link 3"). Renaming and reordering keep
identities and resume selections.

Links accept an optional `icon` override from `types-and-constants/link-icons.ts`;
absence means Automatic. `lib/career/link-icons.ts` matches exact registrable
domains and their subdomains (plus `scholar.google.<tld>`), otherwise the generic
chain icon. The editor and the PDF header share one glyph/codepoint table. Profile
links render with the contact details (icons follow **Contact icons** and the icon
color). Entry links render beneath their entry as clickable labels.
Icons are optional and off by default.
A blank label prints the URL. Entry URLs are added through the link list. A saved
`url` (Website) field stays editable and selectable. When a selected Website and a
selected entry link share a destination (`sameDestination`: only scheme/host case,
default port, and an empty root path are ignored), the labeled link prints once.

### Spoken languages and attached evidence

The `languages` section kind (not seeded; offered by Add section) has `title`
(language name) and `level` (optional proficiency) wording, independent of
Settings › Content languages. Certifications gained an optional verbatim `score`
fact. It is listed in `LATER_FIELDS`, so older entries without it stay valid, and
editors append it when the user first enters a value.

A language entry's optional `evidence` array holds attachment records
(`{id, entryId, archived}`) that point to certification entries. The certification
stays the one shared record, so edits reach every resume after Save. Detach and
Reattach archive and restore the attachment. Removal and changing its target are
rejected like other shared identities. A resume's section selection carries
optional `evidenceIds`, independent of any Certifications selection, so a result
can render under Languages, Certifications, or both. Newly selecting a language
includes its active attachments. Newly selecting a detached attachment, or one
whose certification is archived, is rejected. Existing selections keep rendering.

The same Languages selection stores `hiddenEvidenceDetails` by attachment ID
for issuer, score or result, issue date, and verification links (including
Website). Only omitted details are stored. Including all four removes the
attachment's customization and removes the map when it is empty. An absent map
means all details are included. Hiding the attachment, language, or section
preserves omissions. Removing the language from the configuration clears its
attachment IDs and omissions together. References must belong to configured
language entries. **Show changes** lists each changed detail as language ·
attachment · field with its before and after inclusion. **Continue editing**
restores the same unsaved Content & order draft.

Creating a test from a language form first resolves that draft. A language that
was never saved stops the flow. The flow then opens the composite
`language-evidence/<certificationId>` scope, whose Save creates the
certification and appends the attachment in one transaction and returns to the
language. Undo archives both; Redo restores both. Attach existing stays a
separate draft edit.

### Career dates

Experience, Education, Projects, and Custom entries have independently optional
start and end dates. Certifications have independently optional issue and
expiration dates. The Languages create-and-attach flow edits those same fields
on the new shared certification. The date editor writes one fact per existing
field ID. Committed dates are blank or Gregorian `YYYY`, `YYYY-MM`, or
`YYYY-MM-DD` and use calendar validation. Missing or incomplete prerequisites
stay in the draft with their month and day so the user can complete them after
recovery. The editor checks Year, then Month, then Day.

## Editing, history, and navigation

Forms, selection, and ordering use explicit Cancel / Save. Incomplete valid values
can be saved; malformed values retain the failed draft. Typing and recovery never
mutate committed content, saved PDF inputs, or workspace history. A successful Save
creates one atomic history step; Cancel/Discard creates none. Creation history
archives/restores shared identities; resume creation/deletion history preserves
resume identities without changing shared content.

Entry and section entry-order drafts are independent. Sorting preserves entry
editing, selection, filters, scroll, and hidden-ID slots; each Save/Cancel resolves
only its own scope. Leaving a section resolves applicable drafts separately, and
canceling later navigation does not undo an earlier explicit resolution. Dirty-form
keyboard undo/redo stays in the draft. Workspace Undo/Redo requires resolving an
edited draft, then a separate history invocation; Undo after Save undoes that Save.
An untouched form stays open through Undo/Redo and shows the resulting saved values.

Save and Cancel in Profile, Summary, section properties, and resume properties keep
that form open with the saved values, the scroll position, and focus on the form
title. The controller replaces the resolved draft in the same update, so no other
view appears in between. Entry forms return to their list.

Save and Cancel stay at the bottom of the editor while an editing form scrolls,
including Resume defaults and Content languages in Settings, and rest at the end
of the form. They never cover the card header. Entry-order actions stay on screen
only while the order has unsaved changes; archived read-only records and windows
shorter than 480px keep them in place. A failed Save or Cancel explains itself
beside its own actions; workspace errors without a visible form appear at the top
of the page. Focused fields, the text caret, and toasts stay clear of the actions.

Entering a scope with stored edits opens a recovery dialog before its editor
accepts changes. Dismissing the review retains the stored draft and returns to
the parent view. See [Save and recovery](recovery-files.md#save-and-recovery-protocol)
for comparison and discard behavior.

Durable scope URLs support reload and Back/Forward. The destination is the path
after `/app/` (`/app/resumes`, `/app/settings/account`; `/app` is Overview), read
and written by `destinationFromUrl` and `destinationUrl` in `lib/career/navigation.ts`.
Navigation stays client-side (`history.pushState`) and makes no server request.
Legacy `?scope=` values are still read and rewritten to the path form; `/?scope=`
links redirect permanently to `/app/<destination>`. Validate destinations and
resource identities before opening them; missing records never create content.
Dirty departures offer Cancel / Discard / Save, with the primary action rightmost.
Cancel and failed Save retain the draft. Disable form actions while unchanged or
saving. Preserve narrow-screen Editor/PDF switching without closing drafts.

Scrolls the app starts within the current view are smooth, and instant under
reduced motion; use the helpers in `lib/scroll.ts`. Opening a career entry, from
the app or directly by URL, scrolls to its form and focuses the form title. Opening a different page, restoring a
Back/Forward or PDF reading position, and keeping the text caret or a PDF search
match in view stay instant.

Settings is a durable dialog over the mounted workspace, defaulting to Account,
with Appearance, Data, Resume defaults, Content languages, AI, and Public PDFs panels
at `settings/<panel>`. Old `languages`/`backups`/`settings/editing-preview` links
remain usable; the retired preview panel opens Account. Preserve the underlying
destination, history metadata, focus/scroll, and drafts. The account menu (Account),
AI menu, and Appearance shortcut live in the utility rail, or in the sidebar footer
on phones; the footer's Settings entry opens Data. Settings opens the sign-in and sign-up pages with a validated return path.
Reauthentication after expiry stays in Account. Preserve guarded sign-out.

Device/data panels preserve career drafts. Resolve occupied drafts before language
or workspace-default forms; guard dirty Settings-form departure, closure, and
Back/Forward. Data viewing/export remains accessible without resolution, including
detours from a dirty Settings form. These workspace forms use controller-owned
Save/recovery/history; `defaults` affects future blank resumes only. **Delete
workspace data** sits last in Settings › Data and needs no draft resolution
first: it deletes open drafts with the workspace. On success every tab of the
owner opens the fresh Overview with no resume selected (see
[workspace data deletion](recovery-files.md#workspace-data-deletion)).

Device theme and the Live preview preference apply immediately outside workspace
history and portable exports. Live preview (on by default) is a checkbox in the PDF
preview's **PDF preview options** (…) menu, and a **Live**/**Manual** badge beside
the preview title reports the current view. On, Layout, Wording, and Content &
order render drafts as they change and every view renders saved output after each
Save. Off, drafts and saved output wait for **Update preview**. The preference uses
a versioned IndexedDB record separate from cleanup intents, stored under the
version-1 `automaticRefresh` key that older builds read. Writes are serialized;
load failures and tab-only failures are shown in the preview header with a retry.
On load, legacy records preserve the stored choice.
The editor uses a 120-second compiler initialization timeout and a 30-second
compilation timeout. Receipt maintenance uses fixed defaults and skips pruning
after a preference read fails until a preference write succeeds.

## Layout and library interactions

The supported single-column template is `yabuki-reference@2.0.0`
(`CAREER_TEMPLATE`) with the complete current layout model. Workspaces, previous
workspaces, cached account heads, and portable workspace and recovery files must
name it; anything else is rejected without writes (see
[unsupported formats](recovery-files.md#unsupported-formats)). No older layout/template conversion, automatic reset, or
storage clearing is supported. Appearance is independent of retired editor state.
The [portable-data reference](recovery-files.md#layout-presets-and-retired-starters)
owns frozen defaults, exact layout/library scopes, and the retired Resume starter
import rules.

Resume resets use frozen layout defaults; preset resets use app defaults.
Keep automatic/relative dimensions as sentinels until explicitly edited. Hidden
dependent values remain stored and invalid values remain actionable. Resets and
color picks stay drafts. The fictional style sample (presets dialog, Library
editors, Resume defaults) does not compile or predict pagination;
a resume's Layout relies on the draft PDF preview instead. Page warnings describe the PDF being viewed, including retained PDFs.

The Layout **Arrangement & page breaks** group owns the position and style of selected entry
content. **Standard** uses the existing title, subtitle, details, and language
evidence treatments. Suggested arrangements style by position: the field that
leads the entry is Title and the next one is Subtitle, so **Company first**
prints the company with title emphasis. Each placement then keeps its own
style; moves never restyle a field, and only its Style control changes it.
A custom arrangement is a list of lines and full-width
blocks; each line has a start and an end side, one separator, and optional
centering while its end side is empty. Alignment follows which sides hold
values after deselection, so a line never stores an alignment that its content
contradicts. The canvas labels sides by physical page edge for the resume's
direction. Drag and the chip and line buttons share one pure move operation, and
a line emptied by a move is removed. An edit that reproduces Standard's lines
stores `standard`. Placements stay dormant when their fields are deselected.
Selected scalars that are not on a line follow the explicit lines in Content &
order order, followed by unplaced details, evidence, and links.

A field weight uses the same semantic key as a field color. An entry override
takes precedence over its section override, then the printed Title, Subtitle,
or Plain style supplies the weight. Standard language names use Bold unless
overridden. Only section weights travel through presets and Resume
defaults. Applying a preset freezes the bound section weights for Reset group
and keeps the resume's individual weights. Reset group restores those section
defaults and clears the individual weights. The optional weight maps use the
existing workspace and template versions.

A field can carry its own color, keyed by its semantic field key (dates are one
`dateRange` key), so it follows moves, style changes, and switches between
Standard and custom arrangements without converting the section. A field prints
with the previewed entry's own color, else its section's color, else its style
color: Subtitle uses Secondary text color and Title and Plain use Body text
color. Links stay under Link color and cannot be colored per field. Entry colors
are independent of **Arrange this entry separately**. Colors of deselected
fields stay dormant, and a colored field that is off every line keeps a chip in
the tray so its color can be cleared. The renderer closes each color group
around the field's own text, so separators and neighbors keep their colors and
line breaks do not change. **Arrangement & page breaks › Reset group** restores
each section's frozen arrangement, field colors, page breaks, and link
settings from creation or the most recent preset load. It clears separately
arranged entries and all entry colors. The **Entries** reset restores **Label
credential dates**, **Date format**, and **Show day when available**. **Arrange this entry
separately** copies the section arrangement for the previewed entry; clearing it
returns the entry to the section. It sits directly above Arrangement, after the
section-wide settings. **Preview with** changes only the illustration.
The draft PDF uses all included entries. The mobile preview switch preserves
editor state.

**Page breaks** is section-scoped and sits above Arrangement, outside what
**Arrange this entry separately** retargets. Automatic is stored as absence and
omits `keep` from the renderer input, so Automatic input, TeX source, and
fingerprints are unchanged. **Keep each entry together** protects the heading
with the first entry, then each later entry; **Keep section together** protects
the heading with every visible entry. The renderer measures each protected block
at the text width, places it whole where it fits or at the top of the next page,
and sets a block taller than one page in normal flow (a section falls back to
per-entry protection). It reports those blocks with the PDF bytes as
`keepOverflow`, carried with retained saved and draft outputs like
`targetPages`. Each PDF view (draft, saved, and both comparison panes) shows them
in a status strip separate from the page-count warning; they are not readiness
issues. **Reset group** restores `keep` from the frozen `defaultKeep`.

In every section kind, **Link icons** and **Link arrangement** control the
section's Links blocks, including those in separately arranged entries. The
editor shows them while some entry in the section has links, while an empty
section's sample shows a link, or while current or frozen values are stored, so
they can still be reset. Section names do not affect availability. Content & order
and Wording still determine which links print, their order, and their labels.
Rendering deduplicates destinations before adding any icon, with selected Links
items taking precedence over an equivalent scalar Website. An independently
selected Website remains in its field's position. The resolver adds bundled glyphs
after wording resolution and sends Side by side only for sections with visible
Links-block content. **Between links (pt)** stores an optional section `gapPt`
beside the arrangement; absence is Auto (one space). The resolver sends it as
`linkGapPt` only when Side by side applies and some resolved Links block, after
selection and destination deduplication, has two or more links, so Auto, Stacked,
single links, and frozen-only changes leave the renderer input and fingerprint
unchanged. Stacked keeps the gap without using it. The editor parses the
extension with the draft schema, which accepts unfinished current gap text, so
the group count, the field reset, and **Reset group** keep working while the
other arrangements stay editable; Save, preview, and import require a number from
the shared `LINK_GAP` bounds. Draft previews project the unsaved Layout values.
Saved downloads, PDF comparison, and version capture resolve committed
values. The [draft download](#readiness-and-output) reuses the verified preview.

Content & order owns profile inclusion and sequence. Layout owns positional contact
row sizes, name and contact alignment, icons, separators, spacing, and optional
`contactLocation`. Left and right alignment refer to the physical page edges.
`Space between` distributes each multi-item line between the margins with at
least the chosen item gap. A line with one item follows the name alignment.
With custom spacing or independent alignment, contacts wrap at item boundaries.
An item wider than the printable area uses the usual text and URL line breaks.
Only the configured row breaks add the extra **Between contact rows** space.
Omitted location grouping means separate items without load-time writes. Combined
city/country uses their selected sequence and sits at the first selected location
position. Empty values produce no empty rows. **Link phone to WhatsApp** uses
the selected Profile number as both visible text and the source for a digits-only
chat URL. The renderer adds an annotation for the WhatsApp glyph when contact
icons are enabled and for the number whenever the chat URL is available.
Optional `contactColor` colors every contact and separator, linked or not. The
resolver sends it as uppercase hex only when it is explicit and contacts print;
otherwise contacts take the body color. Contacts never use Link color, and icons
keep Icon color.

Library is a permanent sidebar group between Career details and Resumes. Its
`/app/library` overview and collections have guarded parent links. Views use full
editor width without unrelated PDF or career-language controls. Keep resume rows
mounted through library navigation so expansion, scroll, and entrance state are
preserved; visiting Library must not expand or select a resume. Keep Library
accessible beside independently scrolling collections. Collection creation aligns
with the title-row end; omit preset search in collections and pickers.
New presets created from scratch use the built-in appearance.
Saved Library cards show Apply preset beside a quick-actions
menu for Edit, Duplicate, and Delete. Delete appears last after a divider.

Sidebar rows with actions (Profile, Summary, sections, Layout presets, and
resumes) open the same quick-action list from their "…" button and on
right-click. Both section menus can open a new entry draft. Collection headings
and resume sub-pages offer right-click actions only. Create resume and Compare
resumes appear beside the Resumes title and in the sidebar heading's context
menu. Comparison opens the committed-content view once two resumes
exist. Compare in a resume's menu opens `/app/resume-compare/<id>` with that
resume on the left and the first other saved resume on the right. The collection
action opens `/app/resume-compare` with the default pair. The view starts with
saved wording, inclusion, and order differences grouped by Career details
section and entry. All rows includes unchanged and excluded values and
wording-source-only differences. Section and change-type filters work together.
Opening a group uses the shared list entrance. Order differences compare the
relative sequence of shared IDs. Choosing the opposite resume swaps the pair.
The **PDFs** tab keeps the same pair with continuous, independent scrolling and
page navigation. Wide layouts show both viewers at a common scale. Narrow layouts
show one selected viewer. Fit width uses the visible PDFs' first-page widths.
Each reading position follows its resume through swaps, resizing, and visits to
Content. The shared zoom, mobile selection, filters, and disclosures stay local
to the visit.
Navigation actions use
guarded navigation. Commands such as Archive section resolve open drafts first
and commit through the controller. Negative actions sit last, after a divider.

Resume Layout is directly editable and starts with its settings. **Layout
presets** in the form header opens a modal dialog (empty state, or a preset
picker with the selected preset's style sample and applicability notes). The
trigger and its actions are disabled while a Save or recovery review runs, like
the form's fieldset. Selection alone does not apply; **Apply to draft** changes
only the open Layout draft through `layoutFromPreset`, keeping per-entry
arrangements and colors, and is disabled while the draft is invalid or already
matches. Focus returns to the trigger, and a status region outside the dialog
announces the applied preset. The announcement is bound to that draft's
identity: a successful Save, Cancel, or Discard clears it, a failed Save keeps
it, and later edits never revive it. Applying from Library requires an explicit
target, dirty-draft resolution, and identity rechecks, and shares the
announcement. **Save layout as preset** and **Manage presets** close the dialog
before resolving pending edits; capture reads the committed layout. Missing
targets/configurations must not silently create a blank resume.

**Use saved layout for new blank resumes** is a resume quick action, so every
resume **…** menu (page header, sidebar row and context menu, Resumes cards)
offers it. It resolves pending edits, then opens Settings › Resume defaults with
the source resume’s saved appearance for review and Save; an applied but unsaved
preset is a pending edit like any other. When the saved appearance already
matches the defaults, Settings opens without a draft and a toast says so. The
`defaults` scope never changes existing resumes.

The Create resume dialog creates a blank resume from workspace Resume defaults;
Duplicate copies an existing resume. Resume starters are retired: Library,
the sidebar, resume menus, and Create resume offer no starter actions, and the
`starter/<id>` and `starter-create/<id>` scopes are unsupported.

## Private resume capture

**Create version** is the header action of the Versions card on the resume's
Versions view, `resume-versions/<resume>` (`createVersionAction`). `versionBlocker` disables it for the committed head, with
the reason in the card description, when the resume prints neither a summary nor a
section with entries, or when saved output has blocking issues; `freezeResume`
enforces the same rules at capture. The button uses the workspace form and order guard before
calling `CareerController.createVersion`. A discarded draft contributes nothing to
the capture. Stored recovery stays separate. The controller requires durable
storage and uses the acknowledged head, with no change to Save history.
`LivePreview.requestCapture` binds a saved action to the controller, workspace,
collection, generation, resume and frozen content. It can reuse a matching saved
PDF or run the worker in Manual mode. Readiness failures use the preview Issues
footer. A changed review requires a new capture.

`LivePreview.requestTrial` renders a changed copy of a saved resume for the
layout tests of an AI review and for **Check page count**. Trials use the same
worker one at a time, only when no download, capture, review PDF, comparison, or
pane update is waiting. They return bytes to the caller and never reach the pane,
the saved PDF, retained outputs, or a draft. A replaced workspace or an aborted
signal ends them. `lib/career/layout-tests.ts` chooses the changes by category and
interleaves the categories, so a slow device still covers each.
`stores/output/layout-trials.ts` runs them within `LAYOUT_TEST_LIMITS` and renders the
few tested layouts a connected app also sees as images.
`lib/output/page-map.ts` measures the finished PDF from its bookmarks and text
positions. It relies on the renderer writing one bookmark per printed heading,
in order, at a fixed distance above the heading's baseline. Check it when the
renderer's bookmarks or page number position change.

`lib/career/versions.ts` uses the resolved renderer input and the included side
of the resume comparison rows. Canonical snapshot JSON records the template,
layout, visible text, field provenance, labels, stable IDs, order and wording
sources. A change from shared to custom wording can change the snapshot even
when the PDF fingerprint stays the same. The reviewed revision is metadata.
A newer head is eligible only if both identities match and the resume has
existed continuously since review. A generation-local start revision for each
active resume fences deletion followed by recreation or Undo.

`CareerController.loadVersions` publishes the active collection's metadata.
**Preview PDF** reads the selected version's stored PDF through
`CareerController.versionPart` and opens it in the single-document viewer. The
Versions view releases the viewer and its object URL on close or workspace
change and ignores reads that finish after their preview has closed.

### Version titles and notes

A version's private title and notes are records beside the capture, never part of
its snapshot, fingerprint, renderer input, PDF, file name or share. They stay out of
Save history, drafts and preview state. `lib/career/version-details.ts` owns the
limits and `applyVersionDetailChange`, which both backends run inside their own
transaction. The title and each note have a revision, so only edits to the same
record conflict. The version's overall `revision` counts every change.

- The version list carries the title and note count. `CareerController.versionDetails`
  reads the notes when the notes dialog opens.
- `CareerController.changeVersionDetails` keeps an unanswered request in this tab.
  Saving the same change resends it. Saving a different change to the same title or
  note first settles the earlier request, then applies on top of its result.
- A rejected change reloads the list. After a conflict, the dialog shows the newer saved value
  beside the open draft, and the next Save replaces it knowingly.
- Create version stores the title in the capture transaction. The title is part of the
  capture request, so an unanswered capture that is later confirmed keeps the title of
  that attempt.
- `versionTitle` names an untitled version by its capture date. `versionLabel` pairs
  the title with the capture time in comparison selectors.

The Versions view lists one resume's versions, Overview shows their count and
latest capture date, and `version-compare/<resume>/<version>` compares two of
them; its breadcrumb and unavailable state lead back to Versions. The route needs a saved resume; a version that is missing or
belongs to another resume shows an unavailable state. A comparison opens with the
selected version on the right and its nearest older version on the left. For the
oldest version, it opens with that version on the left and the newest one on the
right. `buildVersionComparison` matches the frozen rows by ID. A row stored on one
side only is an inclusion change.

`version-compare/<resume>/<version>/current`, from **Compare with current saved
resume**, pairs the version with a side labeled **Current saved resume**. A resume
with a single version opens the same way. Either selector can pick the current
side. Its content is `frozenGroups` of the committed head, the grouping a capture
stores, so unused Career details stay out and a resume that is not ready can still
be compared. Its PDF is the committed resume prepared by the preview coordinator,
with the same readiness issues, retry and previous-PDF status as resume
comparison. It is prepared only while the PDFs tab is open. Drafts never appear on
either side.

Resume and version comparison share `ComparisonView` and `PdfComparison`, which own
the selectors, filters, zoom, pane toggle and reading positions. Version PDFs come
from stored bytes. Their object URLs and viewers are released when a version leaves
the pair or the PDFs tab closes.

### PDF filenames

`lib/career/pdf-filename.ts` is the only place that builds or validates filenames.
A resume's optional `pdfFilename` is `{ mode: "automatic" }` or
`{ mode: "custom", base }`; a missing value means Automatic, and a missing
`appendVersionCaptureDate` means no date. Both belong to the `resume-details` scope,
so they use its Save, conflict, recovery, and Undo rules, and Undo restores their
absence. Drafts may hold an invalid custom name; Save normalizes it to NFC, removes
one trailing `.pdf`, and rejects names that are unsafe on common file systems.

Automatic joins the saved profile name in the resume's language and the resume name
with hyphens, keeping case and Unicode letters, marks, and numbers. It is shortened
between characters and falls back to `Resume`. Bases are limited to 180 UTF-8 bytes,
which leaves room for the date and extension.

Filename settings are outside renderer input and the output fingerprint. Every
saved download of the current resume uses the saved lane, even while a draft is
visible, and takes its name from the committed head that satisfied it. That head can be newer than the
revision the reused bytes were rendered at. When a Save leaves the fingerprint
unchanged, the preview keeps the same bytes and blob URL under the new name. In
Manual mode a Save starts a check that can only reuse the retained PDF, never
compile. The direct link has no `href` until the check ends, and after a mismatch
until **Update preview** or a download prepares the PDF. The viewer keeps the
previous PDF meanwhile.

A capture pins `pdfBaseFilename` with the reviewed content, and the authoritative
transaction recomputes it from the committed head; a difference requires a fresh
review. Requests without it take the committed base. Versions stored without it
resolve it from the profile and resume names in their snapshot. Menu and preview
downloads both use `versionPdfFilename`, which appends the capture's UTC date when
the resume's current saved setting asks for it.

### Sharing versions

Public sharing starts from a stored account version, never from the editor or the
committed preview. The version row's **Share PDF** opens a review of the stored
bytes, and the server serves exactly those bytes at `/pdf/v/<token>`. The release
store owns the share list and per-version operation IDs; rows read it through
`useReleases`. **Download saved PDF** stays in the preview options menu. Legacy
latest links are frozen and managed only in Settings › Public PDFs. The review
dialog's optional link shares its pinned saved PDF and JSON, never a draft. See
[version shares](accounts-and-public-pdfs.md#version-shares) and
[review links](accounts-and-public-pdfs.md#review-links).

### Resume deletion and history

Every command that removes a resume goes through `lib/career/resume-deletion.ts`:
Delete resume, Undo of a creation, and Redo of a deletion. The controller reads the
affected versions and public URLs, then commits against that exact review.

- Delete resume always shows the review. Undo and Redo show it only when there are
  versions or URLs that the history entry does not already cover. Otherwise they
  commit after the same authoritative recheck.
- A changed set of versions or URLs needs a new confirmation, even when the counts
  match. Unrelated Saves do not.
- The opposite history step restores the resume with its private versions, or leaves
  it deleted when they are no longer available. Restored versions are unshared; it
  never restores a public URL.
- The bundle counts towards the 32 MiB history budget. The review says before
  confirmation when it does not fit. Redo of such a creation restores only the
  resume.
- An unconfirmed account deletion keeps its request. **Retry deletion** sends the
  same one, and closing the review retires it.
- A tab holds the Web Lock `verso-resume-undo/<operation>` while its history can
  restore a deletion. When the entry leaves history, the tab discards the retained
  versions. A later start discards those whose lock is free. Without Web Locks, that
  start-up cleanup is skipped and storage limits apply.
- Tab-only sessions never change stored versions or public URLs.

See [storage and recovery](recovery-files.md#private-version-storage) and
[account versions](accounts-and-public-pdfs.md#private-versions).

## Readiness and output

`lib/career/render-input.ts` (`resolveResumeOutput`) resolves everything a resume
shows exactly once: visible wording (resume override first, then career wording with
the resume's exact tag, never another language or built-in text), contacts and
icons, links, dates, casing, directions, Han forms, and the field each value came
from. Readiness (`lib/career/readiness.ts`), draft and saved previews, comparison,
download, and version capture all use it. Blockers are a missing full
name, a missing heading for a visible section or for visible summary prose, selected
title/degree, selected achievement wording, the name of a selected attached test or
certificate, a visible character outside the versioned repertoire
(`tools/compiler-proof/renderer/repertoire.json`), and an invalid visible link.
Each issue names the field to fix. Hidden or excluded content never blocks output,
even when it holds unsupported characters, and archive or deactivation status alone
does not block it. Save validation is separate: Save stays available while output
is blocked.

Output text is pinned so the browser and server agree:
`types-and-constants/output-locales.ts` holds the relevant CLDR 48 likely scripts
and script directions and Unicode 17 full uppercase mappings. Page labels read
`X` or `X / Y`. Turkish, Azerbaijani, and Lithuanian casing rules apply. The page
direction follows the stored tag's explicit or likely script and falls back to
LTR. Paragraph direction uses the first strong character across style spans.
Phones, email addresses, raw URLs, and dates are isolated LTR runs. Physical
margins and explicit alignment are preserved on right-to-left pages. The nearest
kana or Hangul supplies each Han run's form, with preceding script preferred on
a tie. Without a neighbor, the form follows the resume's **Han forms** preference,
the tag's regional form, or Simplified Chinese, in that order. Resume properties
show that preference only when it is set, the tag implies a form, or the resume's
visible text contains Han characters (`resumeUsesHanForms`).

Content & order owns language-detail and entry-link inclusion, including the
section-wide explicit-selection marker. Dormant legacy IDs do not enter readiness
or PDF output. The first explicit inclusion replaces both lists in the same
draft. Standard prints explicitly selected language details and links below
evidence. Custom arrangements use the same resolved blocks. The viewing resume's
**Date format** and **Show day when available** apply to selected career dates
and issue dates beneath Languages. Omitted settings use year-first order and
show the day at full precision. Day-first and month-first formats use slashes,
with `MM/YYYY` at month precision or when the day is hidden. All formats print
`YYYY` at year precision. Formatting changes the output and arrangement samples
while preserving shared date facts. A custom date range joins the formatted
endpoints, omitting blanks and printing a lone endpoint on its own. The range
prints as one LTR run in start-to-end order.

An Experience entry can carry the explicit `ongoing` fact. Its existing End
date selection becomes **Current role label** in Content & order. Wording's
**Experience dates** card saves plain text for that resume under
`@current-role-label`. An empty override leaves the label out. Standard prints a
current role's range as one detail at the first visible date position. Custom
arrangements use their existing **Date range** slot and color. The resolver
checks and prints only visible endpoints and directs any unsupported label text
to Wording. Arrangement samples and comparison use the same wording and the
entry's saved end date stays out of resume output while it is current.

The attachment name always comes from the shared certification. The shared
output resolver applies detail choices before collecting text and links for
readiness, then applies the same order, date formatting, and destination
deduplication in draft preview, saved PDFs, PDF comparison, and version capture.
Standalone Certifications uses its own field and link selections. Wording
keeps the shared override and link-label IDs and marks a row included when a
visible occurrence uses it. The Compare resumes content view shows detail
inclusion under the owning language independently of standalone inclusion.

Layout's **Label credential dates** prints captions from the bundled catalog
and optional plain-text Wording overrides before each shown standalone
certification date. An unavailable or blank label leaves its date printable.
The renderer shapes the caption in its natural direction and the numeric value
in a separate LTR run. Both use the field's style and color. Custom rows measure
both runs and the space between them when allocating width.

Wording lists **Required headings** first: the heading of every visible section and,
when the summary prose shows, the summary heading (Career details › Summary has an
optional plain heading per language). The rows show their wording source. Typing
creates a resume override, and **Use career wording** removes it. The summary
heading reserves `@summary-heading`, and section headings use their existing
section IDs. Blank required headings block that PDF version and leave Save available.

Issues appear only in the PDF preview footer, initially collapsed with a persistent
count/status row, and an independently scrolling body capped at 40dvh. Preserve its
toggle while mounted. Issue actions reveal Editor on mobile, expand the relevant
group, and focus the input, selection control, or Customize button. Cross-editor
issue navigation offers Save and go or Keep editing while the current form is
dirty. Targets are transient. Durable URLs contain no private wording.
Wording groups rows by Career details owner, initially lists included content, and
omits shared facts. Keep shared checkbox and URL-validation helpers independent of
retired review/state modules.

`lib/career/output.ts` derives the revision-independent output fingerprint:
SHA-256 of canonical JSON describing the resolved input (without its revision), the
template, the renderer's version and core asset hashes, and the selected font
packs' hashes. The browser worker computes it from the assets it actually loaded;
the server computes it from `tools/compiler-proof/renderer/assets.lock.json`. Equal
fingerprints mean equal output. It keys preview reuse and verifies version captures and current-revision
review uploads. The PDF bytes have their own hash. Sharing a stored version
serves those bytes without recompiling. Selected archived content remains rendered.

The workspace preview coordinator tracks committed and draft versions synchronously
and exposes PDF status to the pane separately from the editor. Layout, Wording, and
Content & order coalesce completed interactions for 300 ms. Text fields, rich-text
formatting controls, and their popovers share an editing session. Composition
finishes before a request captures the accepted text. **Update preview** and mobile
PDF pane entry request the eligible version immediately. Hidden panes and background
tabs defer automatic draft work. Other destinations can opt into refresh after Save.

A dedicated worker receives the active resume’s projected shared records in
acknowledged batches. Wording and layout updates send changed scope keys, including
deletions. The projection includes language-specific wording, selected records
(including certifications attached to selected languages), an identity and formatting index for override validation, and the committed byte
allowance. Preview applies the Save scope rules and the shared renderer. Save still
validates and commits the complete workspace at its authoritative storage boundary.

One worker owns the warm renderer (`tools/compiler-proof/renderer/client.mjs`: a
HarfBuzz text worker and a pdfTeX layout worker, assets hash-checked from
same-origin `/renderer/`) and runs one job at a time.
Saved actions take priority after the active job reaches a safe boundary. Resume,
workspace generation, committed head, and exact draft version guard preparation,
compilation, and viewer handoff. Rendered fingerprints allow equivalent PDFs to be
reused, including layout changes that only affect the page warning. Draft PDF
metadata says unsaved and the pane labels it Draft PDF · Unsaved. Saved output
retains its actual compiled revision. When a refresh fails or is blocked, the pane
keeps the last readable PDF labeled Out of date with its version, shows the failure,
and offers Retry.

**Download draft PDF** reuses the artifact on screen and never compiles. The
coordinator publishes it as `verifiedDraft`, the only gate for both the menu item and
its click. It is set when a draft job's output becomes the displayed PDF, and it is
either that same object or null. Verification is lost with an edit, a new head, a save
conflict, a new draft job, a blocked or failed refresh, a viewer failure during
staging, or a saved PDF replacing the displayed one. A failed saved download does not
affect it. There are two ready states. **Draft PDF · Unsaved** has draft bytes whose
Subject says unsaved. **Draft matches saved PDF** reuses the saved bytes, so their
Subject names the saved revision and only the filename, `verso-unsaved-draft.pdf`,
marks the download as a draft. PDF.js errors reach the coordinator only while a PDF is
staged; if an accepted PDF cannot be shown when the pane reopens, the viewer reports
it and the verified bytes stay downloadable.

PDF comparison requests committed artifacts from that same worker. Requests are
keyed to the selected resume and the observed committed head. Each side can
render, report readiness issues, or retry independently. The coordinator retains
one saved result for each selected resume during the visit and releases unused
URLs after viewers detach. Each pane keeps its previous readable PDF while the
replacement renders at its latest reading position. A removed page lands at the
top of the new last page. Hiding a pane releases its PDF.js viewer. Leaving the
PDFs tab withdraws its requests and releases the remaining viewers. Returning
rechecks the retained saved artifacts.

The pane keeps the last readable document while an inert PDF.js candidate renders
the intended page. Promotion preserves page, zoom or fit mode, and relative
vertical scroll. A removed page lands at the top of the new last page. Closing
the pane releases PDF.js resources and keeps reading position for reopening on
the same resume. A resume, owner, or workspace generation change clears that
position and retained output. Renderer defaults are 120 seconds for initialization
and 30 seconds for rendering.

## Resume review exports

An open [resume review](../guides/resume-review.md) holds one immutable committed head in
the browser. The optional picker and the JSON use an allowlisted projection of
that head. The saved preview coordinator schedules a pinned PDF job on the same
worker and can reuse saved bytes with a matching rendering fingerprint. Pinned
results never become the editor preview. A newer Save changes the freshness
notice while **Refresh** adopts the new head.

`exportResumeReview` takes the review areas and includes only what they need,
recording them in `review.areas`. `useResumeReview` derives the effective areas by
dropping Layout while the PDF is blocked or failed, and issues a new
`selectionContextId` whenever the effective areas, shared records, or profile
choice change. Every handoff rechecks the choices, because step navigation can
bypass **Continue**. The page goal and page count appear only in the prompt, so
changing the goal keeps the same files and link. An unreadable page count does not
stop the review.

Areas, goal, and sharing choices belong to the workspace's flow ID and workspace
generation. They survive `close()` while the dialog is set aside for staging, and
a new flow starts from the defaults. They are never persisted.

The review observes committed changes synchronously and tracks the Career
details section and entry IDs it shares, including certifications printed under
Languages. Observed deletion of any referenced record, removal of the reviewed
resume, or a change in workspace identity invalidates the review. Download
actions check the latest observed head again. Closing, refreshing, invalidation,
and owner changes release pinned resources. Review files are independent of
private versions and backup freshness.

`components/career/ai-review-dialog.tsx` presents the review from sharing to
staging. The workspace owns its flow: the resume, step, and whether the dialog is
open or set aside for an editor. Files are prepared only while a sharing step is
shown, so importing starts no PDF job. `useResumeReview` keeps the parsed JSON of
up to 20 downloaded, linked, or sent reviews in memory after the dialog closes. A proposal
uses one only when its workspace generation and every review ID match, and an owner
change clears them. `hooks/review/use-proposal-import.ts` owns the imported
proposal and its selections until the review is closed or replaced. Leaving asks
for confirmation while suggestions can still be staged or pasted text is unread,
and the workspace's `beforeunload` guard follows the same rule.

Suggestions from a [connected AI app](accounts-and-public-pdfs.md#connected-ai-apps)
enter the same flow. `CareerWorkspace` loads the stored proposal with its original
review, checks the workspace identity and resume, and passes both to
`useProposalImport`, so they need neither memory nor a file. Loading never replaces
an open proposal without the leave confirmation. A newer set is only offered.

New reviews use IDs that start with `v2-` and ask for proposal version 2.
`isFocusedProposal` treats either sign as focused, because an agent can write
version 1 out of habit. `reviewProposalRows` checks a focused edit's area against
the original export before any other check, and staging runs the same classifier
again. Without the original, every focused edit stays manual. Career details
edits always do. Version 1 proposals with older IDs keep their previous
behavior.

`lib/career/content-selection.ts` owns the include, exclude, and reorder rules
shared by the Content & order editor and imported proposals. Exported selection
states and orders pass through the same sharing choices as the content.
`lib/career/content-review.ts` checks a proposal against its original export, and
`lib/career/content-proposal.ts` compares verified edits with the saved resume,
describes what each inclusion adds, and resolves an approved batch without
depending on row order. Staging rechecks the batch and applies it as one change
to the existing draft. Only an explicit Save commits it.

A Layout export carries two descriptions beside its values. Both must match what the
renderer does:

- `lib/career/review-template.ts` describes the resume's template: its controls with
  their scopes, inheritance, and restrictions, and what it cannot adjust. The control
  catalog is typed over the layout schema, so a new setting fails the type check until
  it is listed or excluded. The editor reads the same labels and choices from
  `types-and-constants/layout.ts`.
- `lib/career/review-styles.ts` resolves the printed size, weight, and color of each
  part, with the setting and scope each value comes from. Change it together with the
  renderer. `tests/e2e/guest/pdf.spec.ts` compares it with a compiled PDF.

`lib/career/layout-proposal.ts` compares settings through the export's value
projection and patches only the selected property at its scope. `setLayout` sets a
value. `addOverride`, `changeOverride`, and `removeOverride` act on a field's color or
weight in a section or entry, and are refused when the override's presence does not
match. Page breaks go through the same setter as the editor, which keeps a section's
local arrangement. Arrangements offer only the presets of `entryArrangements(kind)`,
which place every built-in field. `setSectionArrangement` changes one section's rule
and keeps its page breaks, field appearance, and separately arranged entries. Only
`replaceArrangement` replaces a `custom` arrangement with a preset.

Verso computes each suggestion's scope and effects by comparing the resolved styles
before and after the patch. What the AI says about them is shown as its claim and is
never trusted. Operations that change or remove a custom style need a confirmation per
row, which lapses when the displayed values change. A row counts as tested only when
its exact change is in the export's `layoutTests`.
`lib/career/career-proposal.ts` maps a shared record to its existing Save scope.
`lib/career/career-impact.ts` resolves every resume in three in-memory states,
the saved workspace, the current draft, and the draft merged with the selected
edits, using the output resolver and scope validation that Save uses. The
confirmation holds the displayed impact, and staging computes it again after
navigation and recovery guards. A different result needs a new confirmation.

### Career details proposals

**Manage Career details with your AI** works on shared records only and never on a
resume. Files, paste, and connected apps use one contract and one review.

- **Contract:** `lib/career/career-update-proposal.ts` defines
  `verso.career-proposal` version 1 in zod. The schema given to AI apps is generated
  from it. There is no operation for deleting, archiving, reordering, or merging, and
  none for resumes. `lib/career/career-guide.ts` builds the instructions from the
  model's field lists and `CAREER_LIMITS`, so a new field or section kind reaches the
  AI without a second list.
- **Export:** `exportCareerDetails` (`lib/career/career-share.ts`) copies named
  properties only. Withheld contact fields are marked as filled in, without a value.
- **Identity:** IDs of new records derive from the workspace ID, `handoffId`, and the
  proposal's own key. Importing twice therefore finds the first record instead of
  creating another.
- **Row status:** `careerProposalRows` compares each change with the committed
  document, open drafts, and possible duplicates. It never writes. Accepting an
  outdated value pins the exact value shown, and a later change makes the row outdated
  again.
- **Progress:** `stores/career/proposal-progress.ts` keeps proposal text, choices, and
  outcomes in the IndexedDB store `careerProposals`, bound to workspace ID and
  generation. It is not committed content, a draft, or recovery, and is not exported.
  Rows are also checked against committed content on load, so a lost Save
  acknowledgment cannot offer the same addition again.
- **Staging:** `planCareerUpdate` turns selected rows into one
  [composite Save](recovery-files.md#career-updates). `reviewUpdateImpact` in
  `lib/career/career-impact.ts` resolves every resume before and after it. A new
  profile link can reach resumes without a saved `profileSelection`, so impact must
  keep reporting it.

See [connected Career details](accounts-and-public-pdfs.md#career-details-shares) for
the server side.

## Capacity and measurement

Canonical model limits include 120 resumes, 100 sections, 2,000 total entries,
300 entries per section, 100 achievements, 30 links, and 30 attached tests or
certificates per entry, 30 profile links,
and 100 presets. Languages are byte-bounded rather than count-bounded.
Preserve field/rich-text validation. Byte limits and export rules are owned by the
[recovery reference](recovery-files.md). History retains at most 100 steps or 32 MiB
of serialized patches; disclose dropped history or unavailable oversized-save Undo.
Replacement starts a new history generation; Undo is not a backup.

Performance targets are engineering budgets, not claims that every environment has
passed. Use `npm run test:measure` separately from routine tests. Record hardware,
OS/browser/build, fixture identities, counts, failures, p50/p95/max, and normal versus
4x CPU results. Compare the same build/fixtures; disclose historical/mixed-build limits.

Use small (20 entries/3 resumes), representative (300/30), independently customized
multi-resume (60 resumes), and near-capacity (120 resumes) fixtures with English/
Portuguese content. Normal-speed p95 budgets are 100 ms for input/selection/reorder,
500 ms representative / 2 seconds capacity for Save acknowledgment, and 2 seconds
representative / 5 seconds capacity for opening, excluding compiler initialization.
Collect at least 100 interactions and 30 Saves/opens per data fixture. Typing must
not scan the whole workspace.

Recovery acknowledgment targets 3 seconds during continuous input; storage failures
should surface within 1 second of detection. Capacity import preview targets
5 seconds with progress after 500 ms and no recurring parsing/transfer tasks above
50 ms on the main thread. Worker use alone does not establish those results.
Renderer targets are 5 seconds warm (10 runs) and 20 seconds cached-cold
initialization plus rendering (5 runs) for representative 1–3-page resumes, and
384 MiB of renderer and worker private memory above idle; measure proven uncached
downloads separately. Verify deterministic settled resource bounds rather
than claiming sustained heap-growth or soak acceptance without evidence.

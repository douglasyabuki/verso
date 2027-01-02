# Save, recovery, and portable data

This reference owns transaction, recovery, replacement, and portable-file
contracts. Code paths in backticks are relative to the repository root. See
[architecture](architecture.md) for editing/output ownership and
[account storage](accounts-and-public-pdfs.md) for server-specific safeguards.

## Save and recovery protocol

Guest explicit Saves use IndexedDB transactions across affected `verso-local`
stores. Atomically recheck generation/revision and scope baseline, apply a
validated patch, and write the head and receipt. Cross-tab notifications are hints;
transaction checks are authoritative. Account Saves share the domain decision on
the server, with separate local recovery and acknowledgment rather than a
cross-database transaction.

Prepare immutable requests before dispatch. Keep operation IDs, identities,
payloads, and fingerprints stable through interrupted-response checks and retries.
A matching receipt proves the original outcome; missing operation history means
unknown, requiring comparison/reconciliation before retry, never blind replay.
Imported receipts do not prove local commits. Unrelated scope edits alone do not
cause conflicts. Retain the committed version and draft until resolution succeeds.

Recovery records scope identities, baseline values, starting revision/generation,
draft version/values, prepared request context, and the time each version was
written (`updatedAt`). It schedules after 500 ms of inactivity with a 2-second
maximum wait. Close-time flushing is best effort. Leaving a dirty form offers
Cancel / Discard / Save; recovery exists for reloads, crashes, and closed tabs.
Opening an editor with stored edits brings up a recovery dialog before editing.
**Continue editing** restores the reviewed version as unsaved work. **Decide
later**, Escape, and close return to the parent view and leave recovery available
on the next visit. **Discard changes** returns to the saved editor after
confirmation, or to the relevant list when the item was never saved. Section
entry order has its own recovery step when entering order editing or trying to
move an entry. An entry form and entry order may each have pending edits.

**Show changes** in the dialog and **Preview** in Settings compare the stored
values with the draft's recorded starting values. They omit unchanged fields,
edits reverted to their starting values, and newer saved changes from elsewhere.
Lists match items by identity and summarize meaningful moves. An empty comparison
shows **No changes to restore**.

A draft without changes is not stored. When edits return to their starting
values, the next recovery write removes that draft's stored version, and older
versions of it, in one transaction; a newer stored version stays. Color letter
case, resolved layout defaults, and blank wording do not count as changes.
Unchanged drafts stored by earlier releases are removed when recovery is read,
and recovery imports skip them. Drafts carrying a prepared Save are always kept
until its outcome is resolved.

Open **Draft recovery** in Settings › Data to manage stored drafts and import or
export draft files. Export is also available from an editor when Verso could
not store its edits. An unknown Save outcome still uses the existing **Update to
current** or conflict reconciliation flow. Missing source records require an
explicit restore-as-new with valid references, reconciliation, or export.
Original recovery remains available until resolution.

Unresolved drafts never expire automatically. Export keeps recovery available.
When recovery storage is involved, Cancel confirms once IndexedDB records an
intent for the exact draft ID and version. A discard from the recovery dialog
checks the reviewed version in the same transaction as that intent. A newer
stored version goes back to review. If storage fails to confirm, the dialog stays
open and offers retry. Confirmed intents exclude resolved versions from
discovery while physical removal is pending. **Recovery cleanup pending** offers a retry,
and the next load also attempts cleanup. Removal after confirmed Save or Discard
is limited to the resolved version and older versions of the same draft ID.
Edits made during a durable Save remain recoverable against the acknowledged
Save, including when their recovery was written before the acknowledgment.
Protect pending, uncertain,
unacknowledged, and recovery-referenced receipts regardless of retention limits.
Eligible completed receipts are kept for up to 30 days or 1,000 per workspace,
whichever limit is reached first. If the device preference read fails, skip
pruning until preferences can be saved. Never delete protected recovery to
satisfy a limit.

Save, recovery, preview, backup, and release status are independent. The controller
publishes typed `saveStatus`, `storageMode`, and `sessionCommits` from
`types-and-constants/career-status.ts`. Toolbar text derives from Save status.
`CareerStorageError` distinguishes `archived` from scope conflicts, replacements,
uncertain outcomes, storage errors, and invalid values. DOM/IndexedDB exceptions classify as `storage`. Use typed state rather
than message matching for close warnings/session-only choices. A confirmed commit
with failed receipt acknowledgment reports `cleanup-retry`, not failed Save.
Other-tab notifications during a local Save are applied after it settles.

### Career updates

`career-update/<id>` saves several shared records at once. Its values are an ordered
list of `{scope, values}` parts, and its baseline is the matching list. Parts can use
only the languages, profile, Summary, section, and entry scopes, including
new sections and entries. Repeated or nested scopes are rejected.

- Commit checks the workspace, generation, archive barriers, and every part's baseline,
  then applies all parts or none. `applyScope` validates the whole document once, after
  the last part. Never expose or store an intermediate document.
- It uses one revision, one operation ID, and one receipt, on the same guest and account
  paths as other Saves. There is no separate account endpoint.
- `historyStep` in `lib/career/career-update.ts` builds the inverse of each part. One
  Undo archives additions, deactivates added languages, and restores edited values.
- A conflict names the changed parts. `rebaseCareerUpdate` keeps the draft and adopts new
  baselines only after the user compares them.
- `fitsOneSave` measures the full request, whose fingerprint repeats its content, before
  a draft is created. An update that is too large is refused, never split or truncated.

### Career record archive and deletion

The Save decision checks the current record and owning section under the
authoritative transaction. Form Saves, new and duplicated entries, ordering,
and certification attachment operations reject writes through an archived
owner. Restore uses a dedicated archive-flag scope and retains the draft for
Save or the existing conflict review.

Delete resolves open drafts before reviewing committed data. Its immutable
request binds the target, workspace identity and generation, first-dispatch
revision, reviewed impact, and Undo choice. Unrelated Saves can coexist with the
first dispatch. Explicit retries without a matching marker require the original
head. Retiring an unconfirmed attempt writes a cancellation marker before a new
review can dispatch. Guest IndexedDB commits the head and compact receipt in one
transaction and rechecks the decision's head after any out-of-transaction digest
work. Compact receipts and cancellation markers survive ordinary Save pruning.

Delete attempts and eligible inverses are stored separately from portable form
and order recovery. Undo eligibility uses the actual strict history request
schema, serialized UTF-8 request limit, and history byte budget. On acknowledgment
or reload, the receipt confirms the outcome and Verso validates the retained
inverse against the latest authoritative head. An IndexedDB lease with
token-checked finalization lets one tab hand the inverse to history and lets
another recover an abandoned claim. Undo restores the original identities,
archive flags, order, attachments, and saved resume settings. Redo reapplies the
cascade. Both validate applicability before committing.

Order scopes contain IDs only; independent wording edits do not change their
baselines. Ordinary Saves cannot remove or retype shared identities. Creation uses
dedicated scopes; whole-document replacement never uses an editing scope.

### Storage failures and tab-only Saves

If IndexedDB fails, retain drafts, promptly report recovery failure, and offer
export. Session-only commits require explicit choice and leave durable bytes
unchanged. Disclose tab-only Saves even if storage never opened
(`storageMode: unavailable`), and warn on close. Never silently fall back to
localStorage or promise recovery after browser clearing/eviction.

Returning to durable saving requires resolved drafts and review of the durable
head. Explicitly reload durable content or adopt this tab's workspace through the
replacement protocol. Reject adoption if the durable revision changed since review.
Identify the previous snapshot being replaced; require its export or explicit
continuation without export. Failed export retains the review and blocks adoption
until retry or that explicit choice. Discarding tab-only Saves leaves the previous
snapshot unchanged and needs no export decision.

### Replacement and rollback

Validate incoming data before writes, then atomically recheck the reviewed revision,
adopt incoming content, and preserve outgoing committed content as one previous
workspace. Each workspace moves with its private version collection. Failure
changes neither the active workspace nor the snapshot, nor either collection.
Rollback uses the same checks and swaps the active and retained workspaces. The
shared review shows resume names and counts for both workspaces, the private
versions that are incoming, outgoing and, when an older copy exists, removed with
it. It requires one explicit confirmation. The commit also rechecks the version
IDs the review counted in the active and previous collections; any change
rejects it as `conflict`. For accounts the review also counts the version shares
of each slot: shares of the current workspace stay live while it is kept as the
previous workspace, and shares of a discarded older copy stop working. It points
to Settings › Public PDFs, and the commit rechecks the share IDs as well.
Rollback swaps the slots, so sharing status follows the collections; an imported
copy never carries shares. Every replacement and rollback revokes all of the
account's [review links](accounts-and-public-pdfs.md#review-links). Selecting the file already expresses the intent, so a
replacement that discards an older retained workspace asks for no export
decision; the review is the same as for a first replacement.

Confirmed replacement or rollback closes Settings onto Overview, because the
outgoing workspace's resumes and records may not exist in the adopted one, and
announces the outcome in a notification. **Workspace replaced** offers **Undo**
for the generation just created: it restores immediately, without another review,
after the same draft resolution, workspace identity, generation, retained-copy,
and revision checks. The notification closes when the generation changes, so a
stale Undo never runs. A failed Undo writes nothing, explains why, and points to
Settings; unknown outcomes are not replayed. Settings › Data › Workspace offers
**Undo replacement**, which opens the restore review, while a retained copy
exists, including after a reload. If the reviewed copy disappears or is
superseded, Verso explains that it is unavailable and checks which actions are
now available. Successful rollback shows **Previous workspace restored** and
retains the workspace you just left as the new previous copy.

This is **one previous workspace**, not version history. It does not expire
automatically but remains subject to browser clearing/eviction. Recovery is separate
and survives replacement. Successful replacement/rollback increments generation,
invalidates pending Saves/stale previews, and begins a new history generation.
Device preferences survive. Recovery with missing source identities requires
explicit restore-as-new/reconciliation rather than silent dropping.

### Workspace data deletion

Settings › Data › **Delete workspace data** is a dedicated operation, never a
replacement: it keeps no previous workspace. After you press and hold the
confirmation button for two seconds, it permanently removes the active workspace's
committed content, archived records, workspace settings, the one previous
workspace, Undo/Redo history, open and stored drafts, recovery, prepared requests,
receipts, and cleanup intents, and adopts a
fresh `createCareerDocument()` workspace. Open drafts need no separate Save or
Discard. Deleting unsaved work this way is the only exception to the
unresolved-draft and protected-receipt retention rules. Device preferences, other
owners' data, and files already downloaded remain. Use **Import backup**
in Settings › Data › Workspace › Backups to recover saved content from a file. Unsaved
draft files can still be imported through **Draft recovery**.

The fresh workspace gets a **new workspace ID** with revision and generation one
higher than the deleted head. Only deletion changes a workspace ID: replacement and
rollback keep it. A changed ID therefore proves the reviewed workspace is gone, and
generation-ordered readers adopt the fresh head. The transaction rechecks the
reviewed ID, revision, and generation; any change rejects it as `conflict` without
writes. The dialog then shows the updated workspace and requires a fresh hold.

Guests delete in one IndexedDB transaction over every `verso-local` store. It
clears `previous`, `drafts`, `operations`, and `resolved-draft/*` keys, keeps
`device-settings-v1`, and installs the fresh head. Accounts follow the
[account workspace deletion contract](accounts-and-public-pdfs.md#workspace-data-deletion).

Stale work is fenced in four ways:

- Recovery writes and prepared requests carry the workspace the writer observed.
  Storage rejects them as `replaced` when the stored head names another workspace.
- Queued writes from before a reset are dropped.
- Saves, shares, and repeated deletions against the old ID fail their identity
  checks.
- Tabs learn of the reset from a `reset` notice, a rejected write, or a refresh.
  They then drop their open drafts and history and open the fresh Overview.

Deletion discards nothing before storage confirms it. Before sending, the
controller stores the latest typing. If the deletion fails, conflicts, or stays
unresolved, open drafts remain and recovery resumes.

### Unsupported formats

The one supported content format is workspace schema 2 with template
`yabuki-reference@2.0.0` (summary headings, per-resume Han forms, BCP 47 tags).
Portable workspace files (`verso.workspace`, schemaVersion 2), backups with
versions (`verso.backup`, schemaVersion 1) and recovery files
(`verso.recovery`, `.raw`, and `.manifest`, schemaVersion 1) carry
`"template": "yabuki-reference@2.0.0"`; a file without it, or with another value, is
rejected before parsing its contents and nothing is imported. A stored guest
workspace, account workspace, cached account head, or previous workspace must
carry the same template identity on the workspace document itself, even when it
contains no resumes. An absent or incompatible identity raises
`UnsupportedWorkspaceError`. Its stored data is retained for review and deletion.

Summary heading edits use the Summary scope and reserve `@summary-heading` in
the Wording scope. Wording drafts record the original resume language. When a
recovered Wording draft targets a different language, review and reconciliation
are required before Save. A review to restore it as a new resume keeps the original
recovery separately.

Instead of the workspace, guest and account owners then see **This workspace can't
be opened** (`components/career/blocked-workspace.tsx`). It offers the stored data
as a JSON download and **Delete workspace data** with the same hold confirmation
and, for accounts, the disclosure that version shares, review links and latest and
pinned public links stop working. The confirmation names the stored workspace ID, revision, and
generation; `controller.deleteBlockedWorkspace` passes them to the same authoritative
reset as Settings › Data (the guest IndexedDB transaction or the account
`POST /api/account/workspace/reset` under the owner lock), which rechecks them before
deleting and creating a fresh workspace. Cancel, a changed workspace, or a cancelled
account attempt deletes nothing. After success the fresh workspace opens normally.

### Validation boundaries

Workspace imports reject unknown versions, malformed committed values, invalid
references, and unsupported template identities without writes. Recovery structure
is validated while malformed field values remain available for correction. Parsing
and validation use a disposable worker, with progress after 500 ms. Enforce UTF-8
byte limits rather than character counts; never truncate protected recovery.

Verify real-browser abort/quota behavior, interrupted acknowledgments, exact cleanup
races, two-tab scope conflicts, generation rejection, repeated rollback, protected
cleanup, and restart/import recovery on isolated origins. Mocked exceptions alone
do not prove transactional safety. No new verification is implied by this reference.

## Private version storage

IndexedDB version 2 assigns distinct collection IDs to existing active and
previous guest heads during upgrade. Keys in `versions`, `versionSnapshots`
and `versionPdfs` are collection ID and version ID. The metadata includes
the immutable request hash and doubles as the receipt. The version ID is the
operation ID. Prepare hashes outside the write transaction, then check the
receipt, authoritative head, resume lifetime, canonical content and usage in
one transaction before adding metadata, text and a PDF Blob. Listing metadata
does not read the payload stores. The transaction also recomputes the version's
[`pdfBaseFilename`](architecture.md#pdf-filenames) and rejects a request that pinned
another one. Metadata stored without it stays as it is.

IndexedDB version 3 adds `versionDetails`, with the same keys, for each version's
[private title and notes](architecture.md#version-titles-and-notes). A version
without them has no record. A change checks the active collection, the resume
lifetime and the record's revision in one transaction that opens no payload store.
Its outcome is always known to the tab, so guests keep no receipt for it.

Both backends allow 20 versions per resume, 100 per collection and 50 MiB of
combined original PDF and UTF-8 canonical snapshot bytes per collection. Each
artifact has an independent 4 MiB cap. A failed write never evicts versions.
A version allows 50 notes, and the serialized titles and notes of a collection
512 KiB in addition to the 50 MiB. Capture, import, Undo and detail changes check
that budget; a change that reduces it is always accepted.

Titles and notes follow their version through every operation below. Deleting the
version deletes them.

| Operation                              | Active after success                                    | Previous after success                             |
| -------------------------------------- | ------------------------------------------------------- | -------------------------------------------------- |
| Import Backup with versions            | Imported workspace and exactly its packaged versions    | Outgoing workspace and its version history         |
| Import workspace-only backup           | Imported workspace with an empty version history        | Outgoing workspace and its version history         |
| Import guest workspace into an account | Private copy of the guest workspace and active versions | Outgoing account workspace and its version history |
| Undo replacement                       | Previous workspace and its version history              | Workspace and version history just left            |

Every import adopts a fresh collection ID and removes the superseded previous
collection. Rollback swaps the slots and keeps each collection's ID. Guest
replacement writes the incoming rows, snapshots and PDF Blobs in the same
IndexedDB transaction that swaps the heads; imported rows carry no capture
receipt. Accounts stage first, as described in
[account storage](accounts-and-public-pdfs.md#moving-versions-with-a-workspace).
The guest source of a guest import stays unchanged. Workspace deletion clears
both collections. Schema-2 workspace backups and recovery files contain no
private artifacts.

An ordinary Save cannot remove a resume that has versions. Deleting one commits the
document, its receipt and the version change in one transaction, after rechecking the
reviewed resume lifetime and version IDs. Deleted guest rows stay in their stores,
marked with the deletion, and no list or read returns them. The record
`resume-deletion/<operation>` in `preferences` holds the removed resume. Undo checks
the limits again and restores both together. Discarding the record removes the hidden
rows and their payloads. Retained deletions are trimmed to 32 MiB, oldest first.
That figure counts snapshots and PDFs, not titles and notes.
Replacement and workspace deletion discard them all.

Deleting one version is permanent and leaves a small tombstone, so a delayed capture
with the same operation ID cannot recreate it. Accounts keep only the deletion request
in this browser, written before it is sent.

## Recovery exports

**Download backup** › **Workspace only** contains saved content only;
**Workspace + private versions** adds the active private versions. It is
unavailable while Saves stay in the tab, because that head was never committed
to durable storage; the controller refuses it too. **Export unsaved
drafts** appears when there are stored drafts or active unsaved form or entry-order
edits and preserves their latest versions with baseline context. Export never
discards a draft. Keep the downloaded files until restoration and an explicit
Save have succeeded.

Normal `verso.recovery` format-1 files are independently importable through
Settings › Data › **Draft recovery**. Files are limited to 32 MiB, with each draft limited to 8 MiB
including its baseline and metadata. Larger collections are split into normal
files. Versioned manifest pages list filenames and draft IDs/versions; a filename
can appear on multiple manifest pages with disjoint draft lists. Manifests are
inventories, not importable recovery files. **Import unsaved drafts** takes several
files and imports them in order, skipping manifests and rejecting raw chunks by the
leading `format` property. Every import assigns new draft IDs, so a file is offered
for retry only when none of its drafts were written.

An oversized draft remains in memory and requires an explicit **Export raw
recovery chunks** choice. These `verso.recovery.raw` files preserve JSON-text
fragments; they are not normal imports or a claim of durable browser recovery.
Keep every chunk for that draft version. Reassemble a single matching version:

```sh
node tools/recovery/reassemble.mjs recovered-draft.json chunk-1.json chunk-2.json
```

Pass all chunk paths, in any order. The tool rejects missing, duplicate, mixed,
or unsupported chunks and refuses to overwrite an existing destination. It joins
fragments before UTF-8 encoding so Unicode characters split at a chunk edge
survive. The result is a raw draft for manual salvage/reconciliation, not an
importable file. Retain the originals; oversized or malformed values still need
resolution within normal recovery limits.

### Backup with versions

**Workspace + private versions** writes `verso.backup`, schemaVersion 1, with
`template`, `exportedAt`, `workspaceId`, `document` and `versions`. It is read
from one consistent state: a single IndexedDB transaction for guests, and for
accounts a manifest checked again after the payloads are fetched. Each version
keeps its version ID, resume ID, capture date, capture identity, renderer ID,
fingerprint, digests and sizes. Its snapshot is the canonical JSON value and its
PDF the original bytes in base64. An optional `details` holds its title and notes
with their dates and revisions; a file without it imports untitled versions. An
optional `pdfBaseFilename` holds the captured filename. Import validates it and keeps
it with the original capture date, even when it differs from the resume's current
filename. Builds that predate either field reject a file that has it. Public links, receipts, drafts, staging and
deletion inverses are excluded. Export rechecks every digest.

The file is limited to 72 MiB. That covers a 4-MiB document and a full 50-MiB
collection stored entirely as PDF bytes, whose base64 needs about 66.7 MiB, plus
512 KiB of titles and notes and metadata;
`tests/unit/resumes/backup-with-versions.unit.test.ts` and
`tests/unit/resumes/version-details.unit.test.ts` round-trip collections at every
limit. **Import backup** accepts both formats. The
worker validates the envelope, the document, unique version IDs, each version's
resume, the collection limits, titles and notes, sizes, PDF markers, canonical snapshots and both
digests before the review opens. Any failure imports nothing. The review states
how many private versions will be imported, the same "none" for a workspace-only
file and an empty `versions` list, and confirming imports all of them. Changing a
provisional limit requires changing the others together so that a supported
collection still round-trips.

Workspace JSON files have their own 4-MiB ceiling including envelope metadata.
A document at its independent 4-MiB ceiling may exceed the backup-file ceiling;
export reports this explicitly instead of downloading a file the app cannot import.
No export contains device preferences, local operation ledgers, or credentials.

Workspace appearance-default drafts use the exact `defaults` scope. They retain
the complete flat appearance as baseline and editable values, without nested
resume baseline metadata. Their explicit Save participates in atomic scope checks,
receipts, recovery cleanup, and workspace Undo/Redo. Malformed recovered values stay
editable and block Save until corrected. Changing workspace defaults never modifies
existing resumes or their frozen layout defaults. Workspace schema 2 and recovery
format 1 remain unchanged. Device theme and automatic preview refresh are
excluded from both exports.

Resume drafts use `resume-details/<id>` for name/icon color and the optional
[PDF filename settings](architecture.md#pdf-filenames),
`resume-content/<id>` for visibility/order/contact/summary configuration, and
`resume-wording/<id>` for display overrides. Nullable `resume/<id>` requests
represent one creation or deletion. Earlier schema-2 `selection/<id>` drafts and
prepared requests remain valid; their payloads and retry fingerprints are never
rewritten to the newer scopes. The portable envelope versions remain unchanged.

Deleting a resume deletes its private versions, but not its career records or
unresolved recovery.
Restore as new requires an explicit active language and valid existing shared
references. It opens a fresh resume creation draft without committing it and
retains the original recovery separately. Dangling references or malformed values
require reconciliation/export rather than attaching a draft to another resume.
Imported operation IDs never prove a local commit. Locally prepared uncertain
creation/deletion requests reuse their exact operation identity and check the
receipt before attempting the mutation again.

## Section icon data

Current workspace schema-2 sections require a catalog `icon` ID. Custom sections
may use any supported ID; built-in sections require their fixed default. Earlier development files without
these fields are unsupported and are not converted or silently reseeded.

Section-properties recovery retains the icon in both baseline and draft values.
Malformed draft icon values remain recoverable for correction; workspace imports
reject invalid icons without adoption. Restore remains uncommitted, and the
properties form's Save/Cancel resolves the icon together with other properties.
Prepared requests keep their exact operation identity and fingerprint on retry.
Icons participate in section-property conflicts and history; entry-order scopes
remain IDs only. Workspace backups, the one previous workspace, and rollback
preserve committed icon choices. Recovery uses format 1 and workspace backups use
schema 2; no compatibility format or migration is added.

## Layout, presets, and retired starters

Workspace envelopes remain `verso.workspace`, schemaVersion 2, with `exportedAt`,
`workspaceId`, and `document`. Documents include full resume layout, independent
appearance presets, and workspace defaults. Every resume and preset pins
`yabuki-reference@2.0.0`. Earlier layouts/templates, including
`yabuki-reference@1.0.3`, are rejected, never converted or silently reset. The current complete layout is
required even when library collections are empty.

Resume layout additionally allows `defaults`: a complete flat appearance snapshot
with no nested `defaults` member. Blank creation copies workspace appearance into
both values and defaults; loaded presets copy their appearance into
both. Presets never contain resume baseline metadata, and capture
copies appearance only. Library edits/deletion have no live effect on resumes.
Duplicating a resume preserves an independent baseline copy.

An otherwise-supported resume without this optional member uses its saved
appearance as defaults. Opening, importing, and rendering do not rewrite it;
the next successful layout Save records its baseline. This is the only baseline
initialization allowance, not support for earlier templates, schema 1, or
incomplete appearance models. Existing immutable requests/fingerprints remain
unchanged. A request without baseline metadata preserves an existing baseline
or initializes from pre-edit committed appearance. Recovered edits must not
become their own defaults.

The exact `resume-layout/<id>` scope includes appearance and defaults together.
Save, conflicts, recovery, history, workspace backup, previous-workspace
replacement, and rollback preserve that pair. Loading an identical appearance
with different defaults is a meaningful draft change. Baseline-only metadata
does not alter generated layout commands. Fingerprints exclude revision metadata,
so a baseline-only Save does not stale otherwise unchanged output.
Malformed recovered baseline metadata remains recoverable and blocks Save until
corrected. Workspace/recovery envelope versions and template identity are unchanged.

Optional `dateFormat` accepts `year-first`, `day-first`, or `month-first`.
Optional `showDateDay` accepts `on` or `off`. Omission resolves to
`year-first` and `on`. These settings travel with appearance and frozen defaults,
including presets and workspace resume defaults. The Entries reset
uses the frozen values. Saving either setting updates the resume's appearance
scope while preserving its shared dates.

The optional `entryLayouts` extension in that scope has version 1. It stores
current and frozen section rules by career section ID and separately arranged
entries by owning section and entry ID. An arrangement is `standard` or an
ordered array of items with stable editor IDs. A `line` item holds `start` and
`end` field placements (semantic key and style), one separator, and an optional
`centered` flag that is valid only while `end` is empty; alignment is derived
from which sides hold fields. A `block` item stores one block key. Validation
checks ownership, supported keys, unique placement, and centering. Preview and
Save discard empty lines during scope normalization. Stored files with unknown
recipe versions are rejected without adoption.

Field colors share the extension's version. A section item may hold `colors`
and frozen `defaultColors`, maps from a field key to a dark preset token
(`black`, `dark-gray`, `dark-navy`, `dark-teal`, `dark-burgundy`) or six-digit
hex; an absent key inherits, so `template-default` is not stored. A section item
whose rule and defaults are both `standard` is retained while it holds current
or frozen colors, page breaks, or link settings.
Optional top-level `entryColors` stores per-entry maps by owning section and
entry ID, independently of separately arranged `entries`. A map holds at most
30 keys. Validation rejects `url` (links use Link color), keys the section kind
cannot show, malformed values, foreign owners, and a second map for one entry;
it applies to resume layouts, reusable rules, and recovery drafts
alike. Comparisons treat hex case-insensitively without rewriting draft bytes.

Field weights use the same field keys and extension version.
Section maps are `weights` and `defaultWeights`. The optional `entryWeights`
array identifies entries by section and entry ID independently of line
arrangements. See [layout inheritance and resets](architecture.md#layout-and-library-interactions).

Page breaks also share the extension's version. A section item may hold `keep`
and frozen `defaultKeep`, each `entries` or `section`; absence is Automatic, so
older files load unchanged without a write. Unknown values are rejected on
preview, Save, and import, as other entry-layout values are.

Section items of any kind can carry `linkAppearance` and frozen
`defaultLinkAppearance`. Both contain at least one setting: `icons: "on"`,
`arrangement: "side-by-side"`, or `gapPt`, a number from 1.5 to 24 points. Omitted
values mean Off, Stacked, and Auto, so files without a gap load unchanged under
the same workspace, recovery, entry recipe, and template versions. A gap-only
record keeps the gap while Stacked. Layout recovery drafts may hold unfinished
current gap text, such as `"1."`, so it can be corrected after recovery; the
baseline, frozen values, Save, preview, and workspace import require a number in
range. **Show changes** lists current and frozen gap changes. Any section kind
may own the values; files written when only Projects could own them load
unchanged. Backups and recovery round-trip
current and frozen values. Recovery checks structured values at import and checks
resume section ownership against the workspace when the draft is applied.
A Standard section keeps its frozen values even when both current choices are
cleared, so the group can restore them after Save and reload. Backups containing
opt-ins require a build that understands these values.

Version-1 reusable `entryRules` in presets and workspace defaults carry kind,
source label, rule, and optional section `colors`, `weights`, `keep`, and `linkAppearance`.
Capture includes Standard sections with any of those saved values. Loading binds each rule to the active section with the
same kind and name, or else to the only active section of its kind (custom
sections bind by name only). Rules without a unique destination are skipped and
named before loading. Loading freezes the bound rules, colors, weights, page breaks, and
link settings as `defaults`, `defaultColors`, `defaultWeights`, `defaultKeep`, and
`defaultLinkAppearance`. Uncovered sections use Automatic page breaks and Off / Stacked
links. Older rules without link settings also apply Off / Stacked. Separately
arranged entries, entry colors, and entry weights stay intact. Duplication independently copies
both bound defaults and overrides.

Layout contains paper/font identities, bounded typography/margins/spacing/colors,
numbering and its warning threshold, and contact-row configuration.

The six PDF color fields (`headingColor`, `bodyColor`, `secondaryColor`,
`linkColor`, `iconColor`, `dividerColor`) accept `template-default`, `black`,
`dark-gray`, `dark-navy`, `dark-teal`, `dark-burgundy`, or `#` followed by exactly
six hexadecimal digits in either case. Link blue is `#225EA8` and Medium gray is
`#808080`. Automatic link color follows the effective section color. Entry field
styles inherit the body or secondary text color. The contrast advisory for
section, body, secondary, and link text uses a 4.5:1 threshold against the white
PDF page and leaves Save available. [W3C contrast guidance](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html).

The picker writes uppercase hex to the draft after confirmation. Blank-resume
defaults, presets, and frozen reset values carry these color fields
through their usual copy paths. Dirty checks, reset comparisons, recovery diffs,
and scope-baseline comparisons treat hex case as equivalent, including in frozen
defaults. PDF fingerprints use uppercase hex for settings on the same renderer
build. Named tokens, stored spelling, and the exact bytes and fingerprints of
prepared Saves are preserved. Workspace import and Save reject malformed colors.
Current-format recovery retains malformed color fields for correction, and the
draft PDF preview rejects them until corrected.

Contact rows use automatic wrapping, a fixed count from one to four, or positive custom row
sizes up to 60 items/60 rows; row gaps allow 0-24 pt. Custom overflow forms another
wrapping row and unused rows are ignored. Layout never selects profile records.
Name alignment accepts `left`, `center`, and `right`. Optional
`contactAlignment` accepts those values plus `match-name` and `space-between`.
Optional `contactItemGap` accepts `template-default` or 0–24 pt. Omission keeps
the name alignment and template spacing. These values travel with appearance and
frozen defaults under the same template identity.
The optional `phoneWhatsApp` value accepts `on` or `off`. Omission means `off`,
so existing layouts load with ordinary phone output under the same template.
The option is copied with appearance defaults and presets.
The optional `contactColor` value accepts the same colors as the six fields above.
Omission means `template-default`, which follows the effective body color. It is
compared, copied, and validated like those fields.
Presets contain only ID, name, template, and layout.

Resume starters are retired. A schema-2 document may still carry an empty
`starters` array; validation accepts it and returns the document without the
member, so the next Save and later exports omit it. Before any write, workspace
imports, Backups with versions, stored and previous workspaces, and cached
account heads are rejected with `UnsupportedWorkspaceError` and an explanation
when they hold saved starters or starter-specific resume settings: a resume's
`createdSectionIds` or a selection's `fieldDefaults`. Nothing is converted or
discarded; a stored workspace opens the blocked screen. Recovery imports that
contain `starter/<id>` or `starter-create/<id>` drafts are rejected the same
way; such drafts already in local recovery remain until discarded, and their
scopes can no longer be saved.

Recovery envelopes remain `verso.recovery`, schemaVersion 1, with `exportedAt`,
`sourceWorkspaceId`, and `drafts`. Each draft's `updatedAt` is optional so files
written before it existed still import; such drafts display "time unknown". Exact editing scopes include
`resume-layout/<id>` and `preset/<id>`. Values and baselines remain
separate; malformed field values are preserved for editing. Layout/library drafts
use the existing scheduling, immutable operation IDs, resolved-version cleanup,
comparison/reconciliation, and non-expiring unresolved retention contracts.

Schema 2 also accepts these optional members, with no envelope or template
version change:

- link `name` and `icon`;
- achievement `name`;
- language-entry `evidence`;
- selection `evidenceIds` and `hiddenEvidenceDetails`;
- Languages selection `languageItemsExplicit`, saved atomically with its new
  detail and link selections on first use;
- layout `credentialDateCaptions` and the plain-text Wording override identities
  `@credential-issued` and `@credential-expires`;
- layout `dateFormat` and `showDateDay`;
- Experience entry `ongoing` and the plain-text Wording override
  `@current-role-label`;
- optional localized field identifiers for field of study and technologies;
- the `languages` section kind;
- a certification `score` field. Older certifications without it remain valid.

Opening or importing never adds them. Older builds reject files that contain them,
and no conversion is provided.

`language-evidence/<certificationId>` holds one prepared composite request: the
language entry ID, target certifications section, preallocated attachment ID, and
the new certification entry. Commit requires a saved language and an active
certifications section, then creates both records together. Retries keep the same
IDs. Undo archives the certification and its attachment. Redo restores them only
if the certification is unchanged. Recovery keeps the request uncommitted, like
other drafts.

Career entry drafts, including `language-evidence/<certificationId>`, use the
existing date field's `fact` string. Incomplete drafts retain empty or incomplete
components in their original positions, such as `-04-09`, `20-04-09`, and
`2024--09`. The editor derives errors from those values when recovery opens,
checking Year before Month and Day. Save requires a blank or valid Gregorian date
in `YYYY`, `YYYY-MM`, or `YYYY-MM-DD` form and preserves the committed date
when validation fails.

An Experience draft keeps its `ongoing` choice and the existing End date in the
same entry scope. The editor hides End date while the role is current and points
to it from the checkbox if validation needs attention. Reopening the draft or
the saved entry restores that choice. Toggling it off reveals the retained date.
The resume label is saved and recovered independently in its Wording scope.

Library and resume layout survive replacement in the previous workspace
and return on rollback. Device preferences and compiler assets stay out of
portable files. Only a [backup with versions](#backup-with-versions) includes
stored version PDFs.

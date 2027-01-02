# Accounts and public PDFs

This reference owns the account and release security, persistence, and resource
contracts. Code paths in backticks are relative to the repository root.
See the [deployment guide](../development/deployment.md#account-configuration) for setup and
[Save and recovery](recovery-files.md#save-and-recovery-protocol) for shared commit rules.

Guests and configured accounts use the same multiscript renderer for previews
and saved PDF downloads. Configured accounts can share a stored version PDF
through a public link; legacy release links keep serving but accept no new
PDFs. The isolated account suite uses seeded sessions to check version sharing,
replay, legacy links, previews, and downloads. See the separate
[version capture gate](compilation-proof.md#version-capture-gate) for renderer changes.
Live hosted OAuth and the hosted rollout remain unverified.

## Account storage and sessions

- Stack: Better Auth 1.7.x with its Prisma adapter; Prisma ORM 7.10.x using the `prisma-client` generator (gitignored output), `@prisma/adapter-pg` with `pg`, and `prisma.config.ts` loading env through `@next/env`. Preserve the installed versions; a major upgrade requires a separate compatibility review.
- Hosting: Prisma Postgres through the Vercel Marketplace. Local development defaults to Docker PostgreSQL; `dev:prisma` uses the configured hosted PostgreSQL URL. Automated database tests (`tests/db/`) and account E2E (`tools/database/accounts-e2e.mjs`) apply the checked-in migrations to isolated in-process PGlite servers; never point tests at shared or hosted data. PGlite serializes connections, so real concurrent row locking remains an owner check against an isolated Postgres database.
- `getPrisma()` and `getAuth()` are lazy, `server-only` singletons. Building without account env must succeed and keep the app guest-only. Use the [account configuration](../development/deployment.md#account-configuration) checks in `lib/account/auth.ts`.
- Sessions are database-backed with the cookie cache disabled, so expiry and revocation apply on the next request. Google/GitHub sign-ins automatically link only when resolved emails match and both incoming and existing local emails are verified. Keep trustedProviders empty and requireLocalEmailVerified enabled; preserve the existing profile and workspace. Different-email sign-ins remain separate accounts. No password auth. Display safe OAuth callback errors (`lib/account/auth-feedback.ts`) on the auth pages and in Settings › Account without exposing provider descriptions.
- Account data uses Node-runtime Route Handlers, not Server Actions, so retries and uncertainty receive explicit status codes. Each handler derives `userId` from the verified session using `request.headers`, requires a same-origin `Origin` on mutations, binds the request to the client's session ID to reject writes from a previous session, rejects unknown body fields, and responds `no-store`. With Cache Components enabled, the workspace page stays a static client shell; any server component that reads the session sits behind `<Suspense>`.
- Server storage keeps one schema-2 snapshot per account plus one previous workspace and an operation-receipt table. Saves lock the user row, return a matching receipt unchanged, reject reused IDs with different fingerprints, and apply `lib/career/commit.ts` scope checks so unrelated changes never conflict.
- Workspace transfers are bounded by the 4-MiB workspace ceiling without chunking. Request bodies above that ceiling plus 64 KiB are rejected as `payload_too_large`. A Save request containing values and baselines can exceed that request limit even for a valid workspace; reject it while retaining recovery.
- Client ownership: `components/account/account-root.tsx` resolves the session (`stores/account/session.ts`) and mounts `CareerWorkspace` keyed by `account:<userId>:<sessionId>` or `guest`, so an owner change disposes the controller, its storage, and in-flight requests. `stores/career/account-backend.ts` implements `CareerBackend`, reusing `CareerStorage` against `verso-account-<userId>` for drafts, pending requests, and cleanup intents; device preferences stay in `verso-local`. Expired sessions keep the owner mounted. Server modules live in `lib/account/`; the shared Save decision lives in `lib/career/commit.ts` for both guest and server commits.
- [Operation-count tests](../../tests/db/accounts/operation-counts.db.test.ts) include session lookup. Load takes at most four statements. An unchanged freshness check costs at most a load and neither check writes. An ordinary Save takes at most eight statements including two writes. A Save with daily cleanup takes at most thirteen. Replay performs no writes. These are regression bounds, not billing units. Justify new traffic and update the coverage.
- Sync (`stores/career/account-sync.ts`, constants `ACCOUNT_SYNC` in `types-and-constants/account.ts`) is cost-bounded remote freshness, not live collaboration. A freshness check is a conditional `GET /api/account/workspace?workspaceId=&revision=&generation=` that returns identity only when unchanged. Focus, visibility, reconnect, and input-after-idle request a check at most once per 60 s; a visible, active tab checks every 5 minutes; periodic checks stop after 15 minutes without input or while hidden, and an invalid session pauses sync until an acknowledged Save. Tabs of one owner share the last check time over BroadcastChannel and a Web Lock keeps one check in flight per browser. An acknowledged Save or check caches the head in the account database (`heads/account`); other tabs apply that cache on a `saved`/`checked` notice without a server read. Changes made on another device appear within 5 minutes while a tab is visible and active, or at the next focus/reconnect at least 60 s after the last check.
- Receipt pruning (30 days / 1,000) runs inside at most one Save transaction per account per 24 hours (`operationsPrunedAt`), never on reads. A pruned Save receipt reports `unknown` and requires comparison, never blind replay.
- Pending account Saves are resolved without resending: on open and on reconnect, each draft carrying a prepared operation ID is looked up once through `GET /api/account/workspace/operations/<id>`; a receipt whose hash matches the request fingerprint is recorded and acknowledged locally, and an unknown outcome stays pending behind an explicit **Retry save** (same operation ID). Nothing is requested when nothing is pending. If the server is unreachable at open, the last cached head opens with an "Offline · showing last synced revision" status; server scope checks remain authoritative on retry.
- Conflicts are derived (`lib/career/conflict.ts`) from the draft baseline versus the current committed scope; nothing extra is persisted, so reload recomputes them from recovery. A rejected Save (`conflict`/`replaced`) triggers one refresh so both versions are available. `components/career/conflict-panel.tsx` shows both versions with Export recovery, Keep my draft (rebase onto the saved version, then a separate Save), and Use saved version (confirmed discard, destructive action last) for form, Settings form, and entry-order lanes.

## Entry routing and sign-in

- Routes: `/` is the static product presentation; `/sign-in` and `/sign-up` are static provider screens; `/app` and `/app/*` are the workspace for guests and account owners alike. Accounts add persistence, never access restrictions.
- `proxy.ts` matches only `/`, `/sign-in`, and `/sign-up` and reads only whether a Better Auth session cookie exists (`getSessionCookie`), with no database read (`lib/account/entry-redirect.ts`). A cookie redirects `/` to `/app` and the auth pages to their validated `next`. Guest IndexedDB data never redirects. A stale cookie reaches `/app` once; the workspace session check returns no session and Better Auth clears the cookie, so the next visit to `/` shows the welcome page. Workspace pages are not matched and still make exactly one `get-session` request per load.
- Intended destinations: in-app Sign in / Sign up open `/sign-in?next=<current /app path and query>`. `safeReturnPath` (`lib/account/return-path.ts`) accepts only same-origin `/app` paths and falls back to `/app`; it applies to `next`, the OAuth `callbackURL`, and link callbacks. Provider errors return to the auth page that started the flow. Sign in again after an expired session stays in Settings › Account so the expired owner remains mounted.
- Sign-in never creates an account: both providers set `disableImplicitSignUp`, and only the sign-up page sends `requestSignUp`. A sign-in with no matching account returns `signup_disabled`, which the sign-in page explains with a link to sign up. Automatic verified-email linking (above) still applies when signing in with a second provider.
- Connected accounts (`components/account/connected-accounts.tsx`): Settings › Account lists linked providers through Better Auth `list-accounts` and connects another provider with `link-social`, returning to `/app/settings/account?connection=…` (cleared after display). Disconnecting confirms first and uses `unlink-account`, which requires a fresh Better Auth session; `allowUnlinkingAll: false` keeps the last method. Linking a provider already attached to another Verso account fails with a safe message.

## Account deletion

- `components/account/delete-account.tsx` in Settings › Account refuses deletion while account drafts or Saves are unconfirmed, offers a workspace backup, and lists what is deleted and kept. To confirm, press and hold **Hold to delete** for two seconds.
- `app/api/account/route.ts` with `lib/account/deletion.ts`, through `accountRequest` (origin, session, and session-binding checks; `no-store`). `POST {intent:"prepare"}` requires a session created within `ACCOUNT_DELETION.freshMs` (otherwise `reauthenticate`: the user signs in again, and a tab-scoped marker reopens deletion only for the same user), cancels earlier attempts, stores one intent, and returns an HMAC-signed capability bound to owner and session. `DELETE {confirmation:"DELETE"}` with the capability header locks the owner row (serializing with Saves, replacements, and releases), rechecks the session and intent, removes the owner's OAuth link states and intents, and deletes the user. Cascades remove sessions, provider links, the workspace, the previous workspace, receipts, private versions and their shares, review links, connected AI apps with their reviews and suggestions, public links, and releases. The response expires Better Auth cookies.
- Unknown outcomes are settled, never replayed: `PATCH` with the capability (no session required, same origin) reports `deleted: true` when the user is gone, or cancels the intent so a delayed request cannot delete later.
- After success the client publishes the guest owner (unmounting and closing the account workspace), deletes only `verso-account-<userId>` from IndexedDB, and loads `/`. The guest workspace and other accounts are untouched. Version shares and public PDF links stop working immediately; downloaded copies cannot be recalled.

## Career record deletion

Career record Delete uses the account operations route. `POST` dispatches the
reviewed request and `PATCH` explicitly retries the same ID and body. `DELETE`
retires an unresolved ID with that same body. Under the owner lock, a matching
receipt proves the outcome, and a cancellation marker rejects delayed dispatch.
Without a receipt, a retry requires the initial workspace identity, generation,
and revision. The first dispatch can coexist with unrelated Saves when the
reviewed cascade and Undo eligibility still match.

Each career record operation writes the head and receipt atomically. Compact
markers under `career-record/` survive full-receipt pruning and fence delayed
copies after Undo has restored the target. The original Delete marker also
authenticates the eligible inverse. Undo and Redo recheck its applicability and
update only the workspace document. These operations keep public links and
captured versions independent of the editable records, but permanently deleting a
section or entry revokes every [review link](#review-links) that contains it. Workspace and account
data deletion still remove their own receipts and public links.

## Workspace data deletion

- **Endpoint**: `app/api/account/workspace/reset/route.ts` goes through
  `accountRequest` (verified session, same origin, session binding, strict body,
  `no-store`).
- **`POST`** takes `{operationId, reviewed, confirmation:"DELETE"}` and calls
  `resetAccountWorkspace` (`lib/account/workspace-repository.ts`). Under the owner
  lock, one transaction:
  - checks the receipt: a matching `reset` replays the current head; a
    `reset-cancelled` tombstone returns `deletion_cancelled`;
  - rechecks the reviewed identity and revision (otherwise `conflict`);
  - deletes the owner's public links and releases, review links, both private version
    collections (and with them every version share), retained resume deletions, the previous workspace and every
    receipt;
  - installs a fresh document under a new workspace ID (increment both revision
    and generation by one);
  - records one `reset` receipt.

  It never touches the user, sessions, provider links, verification rows, other
  users, or the guest workspace. Every public URL under the deleted links, latest
  and pinned, returns the shared 404 on the next request. Copies already
  downloaded cannot be recalled.

- **`PATCH`** takes `{operationId, reviewed}` and cancels an unresolved attempt
  under the same lock.
  - If the attempt already committed, it reports `deleted: true` with the head.
  - Otherwise it records a `reset-cancelled` tombstone, which receipt pruning
    never removes. A delayed copy of the request then cannot delete.
- **Client** (`stores/career/account-backend.ts`): before sending, it durably
  stores a per-attempt marker `workspace-reset/<operationId>` (reviewed identity
  plus request hash) in `verso-account-<userId>`. If that write fails, nothing is
  sent. Retries reuse the same operation ID.
- **Lost response**: the client resolves it from server state, never by resending.
  - A changed workspace ID proves the reviewed workspace is gone. The receipt then
    shows whether this attempt or another request deleted it.
  - An unchanged identity stays **pending**, because the request could still
    commit. Settings › Data offers **Check status**, **Retry deletion** (same
    request), and **Keep workspace**. Keep workspace is the server cancellation,
    never a local dismissal.
  - A revision that moved on makes the attempt impossible, so its marker is
    removed.
  - Markers left behind are resolved on the next load.
- **Local cleanup** happens only in the IndexedDB transaction that installs the
  fresh cached head (`completeWorkspaceReset`, and `cacheAccountHead` when the
  cached ID changes). That makes a delayed cleanup retry remove only its own
  marker:
  - Newer drafts, a newer cached head, and other attempts' markers stay.
  - Without a cached head, only records naming the deleted ID are removed.
  - A cached head with a higher generation is never overwritten.
  - If the server deleted but local cleanup failed, Settings › Data shows
    **Retry cleanup**; the next load retries too.
- **Other devices** learn of the deletion at their next freshness check or
  rejected Save. Their stale recovery for the deleted workspace is cleared at that
  reconciliation, including recovery imported there before it. Offline devices
  clean up only when they reconnect.
- **Release store**: `ReleaseStore.reset()` forgets prepared shares and reviews and reloads
  the empty list.
- **Statement bounds**: the regression bounds in
  `tests/db/accounts/operation-counts.db.test.ts` are 11 writes and at most 16
  statements after the session lookup, with zero writes on replay.

## Private versions

`/api/account/versions` uses `accountRequest` and the verified owner for
every operation. GET lists active metadata, or returns one active artifact
selected by collection ID, version ID and part. Responses are uncached.
POST accepts strict review metadata and a PDF. Under the owner lock the server
derives the snapshot from the committed document, checks the renderer fingerprint,
PDF markers and digests, and writes `resume_version`, `version_pdf` and
`version_receipt` atomically, with the title in `version_detail`. The title is part
of the hashed request, as is the reviewed `pdfBaseFilename` when present. The server
recomputes that base from the committed document under the lock, returns
`conflict` when it differs, and stores its own value. The nullable column is empty
for older versions, whose [filename](architecture.md#pdf-filenames) the client
resolves from the snapshot. Capture never shares a version.

The account-local IndexedDB marker retains the request identity and digests.
After a lost response, PATCH checks the receipt before any retry with retained
bytes. If the bytes are gone, DELETE retires the operation under the same lock
or returns its prior commitment. This prevents delayed uploads from committing
after retirement. A new attempt requires a separate action. Workspace reset
clears the owner's private versions and receipts. Account deletion cascades
through the owner relations.

`DELETE /api/account/versions/<id>` permanently deletes one version in the reviewed
resume lifetime. Its receipt stays, so a delayed upload cannot recreate it, and
repeating the request succeeds. Its share, if any, is revoked with it, and its title
and notes are deleted.

### Titles and notes

`/api/account/versions/<id>/details` reads and changes one version's private title
and notes for the verified owner. `version_detail` holds the title, revisions and
serialized size; `version_note` holds one row per note. Both reference
`resume_version` with `ON DELETE CASCADE` and `ON UPDATE CASCADE`, so they follow
resume deletion and Undo. Older versions have no `version_detail` row until their
first change.

- `GET ?collectionId=` returns the details of a version in the active collection and
  `not_found` otherwise. The version list returns titles and note counts only.
- `POST` takes an operation ID, the reviewed lifetime and one change: rename, add,
  edit or delete. Under the owner lock it rechecks the active collection, the resume
  lifetime, the record's revision and the limits, then writes the change and a
  `version_receipt`. Edits to different records do not conflict.
- Repeating a request returns the current details without another change. These
  receipts set `expiresAt` to 30 days, and later changes prune expired ones. Capture
  and share receipts never expire.
- Statement bounds (`tests/db/accounts/operation-counts.db.test.ts`): read 7, change
  13 (4 writes), and no writes on replay.

Public PDF responses, share lists and server logs never include titles or notes.

### Moving versions with a workspace

`GET /api/account/workspace/collections` reads, under the owner lock, the
committed identity, the active collection's metadata and the previous
collection's version IDs. Replacement reviews count them, and **Download backup
with versions** uses them as its manifest: it fetches each payload, then reads
the collections again and fails if the identity, the version set or any version's
detail revision changed.

An import with versions, from a Backup with versions or the guest workspace, is
staged privately before the replacement. `POST /api/account/workspace/imports`
starts or resumes the account's one `version_import` row with a fresh collection
ID and the strict manifest, and reports the parts already stored. A new stage
removes the older one and its rows. Each `PUT
/api/account/workspace/imports/<collection>/versions/<version>?part=snapshot|pdf`
sends one raw artifact of at most 4 MiB. The server checks its size, digest, PDF
markers, canonical snapshot JSON and resume ID against the manifest. The
snapshot creates the `resume_version` row, with the title and notes from the
manifest, under the staged collection, which no reader lists; the PDF adds `version_pdf`. Repeating an upload is a no-op.
`DELETE /api/account/workspace/imports/<collection>` discards a stage when the
review closes.

`POST /api/account/workspace/replace` names the stage by collection ID and
manifest hash and carries the version IDs the review counted. Under the owner
lock it rechecks the reviewed head and both version sets, then verifies that
every manifest version is stored with matching digests, belongs to a resume of
the incoming document and fits the collection limits. One receipt then adopts
the staged collection as active, moves the outgoing pair to the previous slot,
removes the superseded previous collection and its receipts, and deletes the
stage. A workspace-only replacement adopts a fresh empty collection. Rollback
swaps the pairs with their original collection IDs. A stale review, a replaced
or incomplete stage, or a mismatched resume writes nothing. The client keeps the
operation and collection IDs for retries and skips parts the server holds.
Workspace reset deletes any stage. Account deletion cascades through it.

## Resume deletion

`/api/account/workspace/resumes` derives the owner from the verified session.

- **`GET ?scope=`** returns the affected version IDs, their share IDs, the legacy links
  whose latest URL stops working, the pinned releases that stop working, and the
  legacy links that stay live. It
  also returns the request that confirms exactly that set.
- **`POST`** commits a `resume-delete` or `resume-restore`. Under the owner lock a
  delete rechecks the collection, resume lifetime, saved resume, versions and links.
  It then removes the resume, deletes the counted shares, moves its versions to an
  inactive collection with a `resume_deletion` row, deletes the eligible links and
  writes the receipt in one transaction. A changed set returns `conflict`. A restore returns the resume and
  every version, or fails without writing.
- **`DELETE`** retires an unresolved request, so a delayed copy cannot commit.
- **`PATCH`** discards deletions that no history entry can restore. The daily prune
  also removes those older than seven days, and retained deletions stay within
  32 MiB per account.

An ordinary Save that would remove a resume with versions or eligible links returns
`review_required`. Uploads reviewed before a deletion are rejected after the resume is
restored.

A deletion revokes every share of the resume's versions. It revokes a legacy link
only when every unrevoked PDF it serves is verified to belong to the active
collection and resume. Each release records its collection.
Older releases match by workspace ID and generation, and the migration records the
collection for those of the active and previous workspaces. Any other link keeps all
its URLs and can be revoked in Settings › Public PDFs. Revoked URLs return the shared
404 on the next request and stay revoked after Undo, which restores the versions
unshared. Sharing again creates a new URL.

## Public PDFs

### Version shares

- Storage: `version_share` (`id`, 256-bit base64url `token`, `collectionId`,
  `versionId`, the creating `operationId`, `viewCount`) references `resume_version` with
  `ON DELETE CASCADE` and `ON UPDATE RESTRICT`. Each version has at most one
  share (`(userId, collectionId, versionId)` is unique). Deleting a version, or
  discarding its collection, revokes its share in the same statement; a shared
  version cannot be moved to an inactive collection, so resume deletion deletes
  the shares it counted first. Server modules: `lib/account/version-share-repository.ts`
  and `lib/account/public-pdf.ts`; constants in `types-and-constants/releases.ts`.
- `POST /api/account/versions/shares` (strict `{operationId, collectionId,
versionId}`) locks the owner, then replays a matching `version_receipt`
  (different hash → `operation_mismatch`; the replay reports the share that
  operation created, or `null` once it was revoked). Otherwise the collection
  must be the active one (`conflict` after replacement), the version must exist,
  must not already be shared, and the account must hold fewer than
  `VERSION_SHARE_LIMIT` (10) shares across the active and previous collections,
  independent of the legacy quotas. The share and its receipt commit together.
  `DELETE /api/account/versions/shares/<id>` removes an owned share and is
  idempotent. Both return the full list.
- Public `/pdf/v/<token>` calls `connection()` and needs no session. A GET
  increments the link's counter and returns the stored PDF in one SQL statement.
  Repeat visits, owners, and automated requests that retrieve the PDF each
  count. HEAD requests and requests that find no PDF do not count. The route serves the stored bytes
  unchanged as inline `resume.pdf` with `no-store`, nosniff, noindex and
  no-referrer, and shares the common 404. The response exposes no separate capture history, titles or notes.
  The PDF itself, including its embedded metadata, is public. Filename
  settings never change the served name. The count is available only in the
  owner's release list. Existing links start at zero on rollout. Revoking a
  share deletes its counter along with its URL.
- Replacement keeps shares with their collection: the outgoing pair becomes the
  previous workspace and its shares stay live; a replacement that discards the
  previous collection revokes its shares. Rollback swaps both slots, so sharing
  status follows. `GET /api/account/workspace/collections` returns the sorted
  share IDs per slot, the review counts them (which stay live, which stop) and
  the replace request carries them; a different set at commit is `conflict`. A
  review without share lists counted none. Undo of Delete resume restores its
  versions unshared. An imported or staged copy never carries shares.
- Client: `stores/releases/release-store.ts` keeps one prepared operation ID per
  version and retains it only after an unanswered request, so **Retry share**
  replays the same request. `components/career/share-version.tsx` reviews the
  exact stored PDF before **Share PDF**, then offers Copy link and Stop sharing.
  Version rows (`components/career/resume-versions.tsx`) show **Shared** with its
  view count or **Private**. A shared row's menu also offers Copy link. The
  workspace reloads the list when the account generation changes, when the owner
  opens Versions, and when they return to the editor tab with Versions open.

### Legacy links

- `public_link` and `public_release` keep serving latest (`/pdf/<token>`) and
  pinned (`/pdf/<token>/<number>`) URLs with the same headers and 404. The
  cutover migration turned off `autoRelease`; latest pointers are frozen.
- New legacy publications are rejected with `conflict`, including uploads from
  stale tabs. A request whose operation ID already has a committed release, or a
  consumed automatic authorization on its Save receipt, replays that receipt
  (different hash → `operation_mismatch`). Saves no longer authorize automatic
  uploads; a stale tab's `automaticResumeId` is accepted and ignored.
- Owners may revoke or delete a non-latest release and revoke a whole link. `set-latest`, automatic-release toggles and
  restoring a revoked release return `conflict`.
- Settings › Public PDFs (`components/account/releases-panel.tsx`) marks each
  link with its provenance (`legacyProvenance` in `lib/career/resume-deletion.ts`):
  every unrevoked release is attributed through its recorded `collectionId`, or
  through the workspace ID and generation of a retained head. All current,
  all previous, all from a discarded copy (`gone`), `mixed`, `unverified`, or
  `none` when nothing is served.
- Database statement regression bounds (`tests/db/accounts/operation-counts.db.test.ts`, including the 2-read
  session lookup for owner routes): public version GET 1 update returning the PDF,
  legacy public download 1 read, list 10 reads, share 17 (2 writes), and stop
  sharing 11 (1 write). Treat these as regression bounds and justify new
  public-download cost before adding queries.

## Review links

A review link gives an agent one package from **Review a resume with AI**: the exact
review JSON and, unless the review is JSON-only, its PDF. It is optional; the
[file workflow](../guides/resume-review.md#share-files-yourself) needs no server storage.

- **Storage:** `review_link` holds a 256-bit base64url `token`, the creating
  `operationId`, the resume and revision, the JSON text, the PDF, their sizes and
  SHA-256 digests, `expiresAt`, and `records`, the sections and entries the JSON
  contains, which the server derives from the validated JSON. Rows never change.
  Server modules: `lib/account/review-link-repository.ts`,
  `lib/account/review-link-cleanup.ts` and `lib/account/public-review.ts`. Limits:
  `REVIEW_LINK_LIMITS` in `types-and-constants/releases.ts`.
- **Owner routes:** `POST /api/account/review-links` creates a link and `DELETE
/api/account/review-links/<id>` revokes one, both through `accountRequest`
  (verified session, same origin, session binding). Revoking is idempotent. The
  release list includes the owner's unexpired links.
- **Public routes:** `/review/<token>` is a static HTML page without scripts or
  resume content. `/review/<token>/review.json` and `/review/<token>/resume.pdf`
  serve the stored bytes. They call `connection()`, need no session, make one read,
  and use the version share headers, including `no-store` and noindex. Every read
  requires `expiresAt` to be in the future. Unknown, expired and revoked links, and
  the PDF address of a JSON-only link, return the shared 404.
- **Size:** the complete multipart request, including metadata, is limited to 4 MiB +
  64 KiB while it streams, and the PDF and JSON together to 4 MiB. Both stay below
  Vercel's default 4.5 MB request and response limits. Larger packages use the file
  workflow.

### What the server checks

`lib/career/review-upload.ts` validates the JSON with a strict schema for the
complete export: unknown keys and missing sections are rejected. The parts must
also match `review.areas`: for example, Layout needs a PDF, and a layout-only
review cannot contain resume text, contact information, or unused details. It keeps
the identities of printed records, because the server derives the
[revocation](#lifecycle) records from the JSON. The proposal importer's own
parser must accept it too.

A Layout review must have `template` and `styles` and may have `layoutTests`. Other
reviews have none of them. They hold known keys and values, field keys, sections and entries of the same review, and
bounded numbers and lists. No free text is accepted. The server rebuilds `template` and
`styles` from saved content and compares them like the rest of the export. It cannot
render the tests again, so that comparison ignores `layoutTests`, as it does readiness
issues.

The other checks run under the owner lock:

| Check                                                                                                                    | Reviewed revision is current | Older revision |
| ------------------------------------------------------------------------------------------------------------------------ | ---------------------------- | -------------- |
| Workspace, collection, generation and resume lifetime are the active ones                                                | Yes                          | Yes            |
| The JSON names the requested resume and revision, and its `pdfAvailable` matches whether a PDF was sent                  | Yes                          | Yes            |
| The received bytes match the SHA-256 digests in the request                                                              | Yes                          | Yes            |
| Every section, entry and attached certification in the JSON still exists in its section                                  | Yes                          | Yes            |
| The JSON equals the export the server builds from the saved document with the same choices, apart from `readinessIssues` | Yes                          | **No**         |
| The claimed render fingerprint equals the one computed from the saved document                                           | Yes                          | **No**         |
| The PDF has a PDF header and end marker                                                                                  | Yes                          | Yes            |

What this establishes:

- At the current revision, the JSON is what Verso would export, except
  `readinessIssues`, which the browser's renderer can add to. The client also claims
  a render of the same content.
- At an older revision, the server no longer has the reviewed document. It checks
  structure, identity and surviving records, but not that the wording matches what
  was saved.
- In neither case does the server render or parse the PDF. It cannot prove that the
  PDF shows the JSON's content, only that the owner's session submitted both files
  together. They match because the dialog prepares both from one pinned revision.

### Lifecycle

| Event                                                                                      | Review links                                     |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------ |
| Section or entry permanently deleted, including unused entries and attached certifications | Every link whose `records` contain it is revoked |
| Resume deleted                                                                             | Its links are revoked                            |
| Workspace replaced or rolled back                                                          | All are revoked                                  |
| Workspace data or account deleted                                                          | All are deleted                                  |
| Undo of any of these                                                                       | They stay revoked                                |
| Archiving, ordinary edits, and removing an achievement or link inside an entry             | No effect                                        |

Revocation happens in the transaction that commits the event. `endReviewLinks`
compares the documents before and after, and runs no statement when nothing was
removed. Creation takes the same owner lock, so it cannot pass a deletion.

- **Replay:** a create stores a `version_receipt` for 30 days. Repeating the request
  returns its link only while that link is unexpired by the server's clock, whether
  or not the expired row has been cleaned up. Otherwise it returns `linkId: null`
  and writes nothing. A replay never recreates or extends a link; a new link needs
  a new confirmed request.
- **Cleanup:** creating a link and the daily prune in an account's first Save each
  delete up to 100 expired packages across all accounts, skipping rows another
  transaction holds. Expired files are unreachable at once but stay stored until
  then, or until the [daily cleanup](#expiry-and-deletion) where it is configured.
- **Client:** `hooks/output/use-resume-review.ts` ties a link to the exact package
  and reloads the release list before copying an existing link again.
  `stores/releases/release-store.ts` keeps an unanswered request, including its
  files, so **Retry** sends the same bytes and operation ID.

## Connected AI apps

A signed-in user can connect an AI app once, send it a review from **Review with your
AI**, and get its proposal back without files or pasted JSON. Suggestions use the
same import checks, staging, and explicit Saves.
[Turn it on](../development/deployment.md#turn-on-connected-ai-apps) with
`REVIEW_CONNECTOR=1` and `CRON_SECRET`.

- **Switch:** `reviewConnectorEnabled()` in `lib/account/auth.ts` guards the
  endpoint, OAuth discovery, consent data, Better Auth plugins, and sending. When
  off, `/api/mcp` and `/.well-known/*` return 404. Owners can still list, open, and
  remove what is stored.
- **Limits:** `AGENT_REVIEW_LIMITS` in `types-and-constants/agent-review.ts`.
- **Settings › AI** (`components/account/ai-panel.tsx`) manages connected apps, sent
  reviews, and [review links](#review-links), whose section reads the release store.
  Opening suggestions there leaves Settings first, so unsaved drafts can keep the user
  in place, then uses the same checks as the AI menu.

### Connection and authorization

- `/api/mcp` accepts OAuth access tokens issued for that exact URL. AI apps identify
  themselves with an HTTPS client metadata document and PKCE. Dynamic registration
  stays off. Only the document's host is verified, so screens show it beside the name
  the app chose.
- **Add to Claude** (`claudeConnectorLink`) only fills in Claude's own form with the
  connector name and public endpoint. It carries no user data and grants nothing; the
  user still confirms in Claude and approves access at `/connect`. ChatGPT has no known
  equivalent, so its button copies the endpoint and opens `CHATGPT_PLUGINS_URL`.
- A signed-in user chooses permission groups at `/connect`: `review:read` and
  `review:propose` for resume reviews, `career:read` and `career:propose` for Career
  details. Sending needs both scopes of its group. Career details starts unselected, and
  the page sends only the chosen scopes to the consent endpoint.
- **Scope upgrades:** the 401 challenge names all four scopes, because apps request only
  what it lists. An existing consent never gains a scope that way. The app must
  authorize again and the user must select the group. Better Auth stores allowed scopes
  in `oauth_resource` and `oauth_client` when each row is first created, so a new scope in
  `lib/account/auth.ts` also needs a migration that extends those rows, as
  `20261231000001_career_shares` does. Never change `oauth_consent` or tokens there.
- Access tokens last an hour and are renewed with a refresh token, which Better Auth
  issues only for `offline_access`. `withRenewal` (`lib/account/agent-request.ts`)
  adds that scope to authorization requests that omit it, because MCP servers should
  not name it in a 401 or resource metadata. `needsReconnect` in the connected
  apps list marks an allowed app that has no valid refresh token and whose first
  access token has expired. It never blocks sending, because the app can read a
  waiting review once it reconnects.
- `agentCaller` (`lib/account/agent-access.ts`) rechecks the stored consent on every
  request. The user can stay signed out of Verso while the app is connected.
- **Disconnect** (`DELETE /api/account/agent-apps/<id>`) deletes the consent, tokens,
  Career details shares, and that app's unanswered reviews, and ends reading of answered ones, in one
  transaction. The app's next request gets 401. Received suggestions stay until they
  expire.

### Sent reviews

- **Storage:** `agent_review` holds the chosen app, the workspace identity, the exact
  JSON, instructions the server built, `records`, `expiresAt`, `keepUntil`, and the
  latest proposal. `images` describes each picture: a page, half a page, or a tested
  layout. It is null for reviews sent before color images, which had one grayscale image
  per page. `agent_review_page` holds the PNGs in the same order, separately so that
  lists and JSON reads never load them.
- **Sending:** `POST /api/account/agent-reviews` runs the
  [review link checks](#what-the-server-checks) through
  `lib/account/review-package.ts`, with page images in place of the PDF, and requires
  a connected app. The image descriptions must match the number of images, list whole pages in order from
  the first, and name only tests in the JSON. It never accepts prompt text from the browser. The server does not
  check what the images show, just as it cannot for a review link's PDF.
- **Page images:** `lib/output/page-images.ts` draws the pinned PDF in the browser
  after the user confirms. Images use a small palette that keeps the resume's configured
  colors exact. Resumes of up to `detailedPages` also get each half page at a larger
  size. A dense image is retried with fewer colors, then smaller. Each stays under
  100,000 base64 characters, which the apps accept.
- **Tested layouts:** with Layout, up to `previews` tests from different categories are
  rendered again and sent last, whole or not at all. They are the first images dropped
  when the package nears its limit.
- **Isolation:** every connector query filters by the token's user **and** app.
  Unknown, expired, and other apps' reviews give the same answer.
- **Replay:** a send stores a 30-day `version_receipt`. Repeating it returns the
  review only while it exists and never recreates it.

### Tools and proposals

`lib/agent-review/mcp.ts` serves `list_reviews`, `fetch_review`, and
`submit_proposal`. A review is numbered parts: instructions, valid JSON objects of at
most 30,000 characters whose lists continue across parts, and the images. Each image is
labeled with its page, or with its test ID and a note that it is not the saved resume.

- Submitting locks the owner, rechecks the connection and expiry, and runs the same
  [scope checks](architecture.md#resume-review-exports) as import. A malformed or mismatched
  proposal is refused and not stored. A valid one is stored whole, including edits
  that cannot be staged.
- The reply names the edits to fix. For edits that conflict with newer saved or draft
  content it says only that the content changed. Keep it that way: the detailed
  message can name records the user did not share.
- For Layout reviews it also names design dimensions without an assessment, parts it could
  not read, missing details of Layout edits, and test IDs that do not match the edit. The
  proposal is stored anyway, and the app can send it again.
- Repeating a proposal changes nothing. A different one replaces it and raises its
  number, up to 10 per review. Removing suggestions names the number the user saw, so
  a newer arrival is refused instead of removed.
- `PATCH /api/account/agent-reviews/<id>?proposal=<number>` records in
  `handledProposal` that changes staged from those suggestions were saved. The browser
  sends it when the controller's `onSaved` reports the staged draft, so canceled,
  failed, and tab-only Saves leave the AI menu's mark. A higher proposal number is
  announced again.
- `agent_usage` counts requests per user and app in the database, so the limits of 60
  a minute and 1,000 a day hold across servers. Disconnecting does not reset them.
  Requests over 1 MiB are refused while they stream.
- Never log review content, proposals, or tokens.

### Career details shares

An app reads only a copy the user sent, never the live workspace.

- **Storage:** `career_share` holds the chosen app, workspace identity, revision,
  record IDs, and the exact JSON. `career_proposal` holds the latest version of each
  proposal, unique per user, app, `handoffId`, and `proposalId`. Limits are in
  `CAREER_SHARE_LIMITS`: 2 MiB per share, 20 open shares, 20 stored proposals, and 10
  versions of each. When proposals are full, the oldest one already saved from makes room.
- **Sending:** `POST /api/account/career-shares` takes the user's choices and a hash, not
  the details. `sendCareerShare` rebuilds the export from the saved workspace under the
  owner lock and refuses a different revision or hash. The 30-day receipt makes a retry safe.
- **Tools:** `lib/agent-review/career-tools.ts` serves `get_career_guide`,
  `list_career_shares`, `fetch_career_details`, and `submit_career_proposal`. Each checks
  its own scope and explains how to reconnect when it is missing.
- **Checks:** `checkCareerProposal` uses only the share. Without a share it accepts
  additions only. Unknown and unshared IDs give the same message. Never report
  duplicates, newer saved values, or Save outcomes to the app, because they reveal records the
  user did not send. The browser finds those during review.
- **Receiving:** the browser copies suggestions into its own review progress and never
  replaces a review in progress. A newer version is offered.

### Expiry and deletion

| Event                                                       | Sent reviews and suggestions               | Career details shares and suggestions                          |
| ----------------------------------------------------------- | ------------------------------------------ | -------------------------------------------------------------- |
| 24 hours after sending                                      | The app can no longer read or answer       | The share is unreadable. Suggestions stay                      |
| 7 days after suggestions arrive                             | Suggestions and their review are deleted   | Suggestions are deleted                                        |
| Resume, section, or entry in the review permanently deleted | The review and its suggestions are deleted | Shares with the section or entry are deleted. Suggestions stay |
| Workspace replaced, rolled back, or deleted                 | All are deleted. Connections stay          | All are deleted                                                |
| Account deleted                                             | Reviews, suggestions, and connections go   | All are deleted                                                |

Reads check both times, so cleanup only frees storage. `purgeExpired` in
`lib/account/review-link-cleanup.ts` removes expired reviews, page images, Career
details shares and suggestions, review links, OAuth tokens, and usage counts in batches of 100. The daily
`GET /api/cron/cleanup` runs it and returns 404 without `CRON_SECRET`. The first Save
of the day also removes one batch of reviews and links.

### Client and evidence

- `stores/agent-reviews/agent-review-store.ts` owns connections and sent reviews. It
  keeps an unanswered send, including its files, so **Retry** sends the same bytes and
  operation ID. `hooks/agent-reviews/use-agent-reviews.ts` checks for suggestions on
  load and on focus. While an answer or a correction is likely it also checks every
  30 seconds, and pauses after 15 minutes without input.
- The isolated suites simulate the apps' servers with the client metadata Claude and
  ChatGPT published on 2026-12-27. The earlier trial with a fictional resume worked in
  the hosted Claude and ChatGPT apps that day. Sending from the review dialog has not
  been verified with either hosted app.

## Release limits and verification boundaries

`VERSION_SHARE_LIMIT` permits 10 shared versions per account across the active and
previous collections; reaching it rejects sharing without revoking anything. The
legacy quotas in `types-and-constants/releases.ts` (10 links, 25 retained releases
per link, 50 MiB per account) still bound existing rows; nothing prunes them.
Unlisted URLs are bearer access, not authentication. Keep career data, backups,
recovery, and credentials out of public artifacts and metadata except the intended
resume output. A failed share must leave existing shares and links unchanged.

Use the [isolated database checks](../development/testing.md#database-isolation)
to verify owner locking. Seeded sessions leave hosted provider callbacks and
hosted access to shared PDFs and review links for separate verification.

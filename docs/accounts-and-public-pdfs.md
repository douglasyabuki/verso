# Accounts and public PDFs

This reference owns the account and release security, persistence, and resource
contracts. Code paths in backticks are relative to the repository root.
See the [README](../README.md#configuration) for setup and
[Save and recovery](recovery-files.md#save-and-recovery-protocol) for shared commit rules.

Guests and configured accounts use the same multiscript renderer for previews
and saved PDF downloads. Configured accounts can also review a saved PDF for
publication and opt into automatic release after an acknowledged Save. The
isolated account suite uses seeded sessions to check reviewed publication,
release replay, and size-limit handling alongside full-size previews and
downloads; `npm run test:e2e:renderer` checks font-only changes across two builds. See the
[integration results](compilation-proof.md#desktop-chromium-integration-follow-up).
Live hosted OAuth and the hosted rollout remain unverified.

## Account storage and sessions

- Stack: Better Auth 1.7.x with its Prisma adapter; Prisma ORM 7.10.x using the `prisma-client` generator (gitignored output), `@prisma/adapter-pg` with `pg`, and `prisma.config.ts` loading env through `@next/env`. Preserve the installed versions; a major upgrade requires a separate compatibility review.
- Hosting: Prisma Postgres through the Vercel Marketplace. Local development defaults to Docker PostgreSQL; `dev:prisma` uses the configured hosted PostgreSQL URL. Automated database tests (`tests/db/`) and account E2E (`tools/database/accounts-e2e.mjs`) apply the checked-in migrations to isolated in-process PGlite servers; never point tests at shared or hosted data. PGlite serializes connections, so real concurrent row locking remains an owner check against an isolated Postgres database.
- `getPrisma()` and `getAuth()` are lazy, `server-only` singletons. Building without account env must succeed and keep the app guest-only. Accounts activate only when `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, and at least one provider's `GITHUB_CLIENT_ID`/`GITHUB_CLIENT_SECRET` or `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` are present. See [configuration and deployment](../README.md#configuration) for environment settings.
- Sessions are database-backed with the cookie cache disabled, so expiry and revocation apply on the next request. Google/GitHub sign-ins automatically link only when resolved emails match and both incoming and existing local emails are verified. Keep trustedProviders empty and requireLocalEmailVerified enabled; preserve the existing profile and workspace. Different-email sign-ins remain separate accounts. No password auth. Display safe OAuth callback errors (`lib/account/auth-feedback.ts`) on the auth pages and in Settings › Account without exposing provider descriptions.
- Account data uses Node-runtime Route Handlers, not Server Actions, so retries and uncertainty receive explicit status codes. Each handler derives `userId` from the verified session using `request.headers`, requires a same-origin `Origin` on mutations, binds the request to the client's session ID to reject writes from a previous session, rejects unknown body fields, and responds `no-store`. With Cache Components enabled, the workspace page stays a static client shell; any server component that reads the session sits behind `<Suspense>`.
- Server storage keeps one schema-2 snapshot per account plus one previous workspace and an operation-receipt table. Saves lock the user row, return a matching receipt unchanged, reject reused IDs with different fingerprints, and apply `lib/career/commit.ts` scope checks so unrelated changes never conflict.
- Workspace transfers are bounded by the 4-MiB workspace ceiling without chunking. Request bodies above that ceiling plus 64 KiB are rejected as `payload_too_large`. A Save request containing values and baselines can exceed that request limit even for a valid workspace; reject it while retaining recovery.
- Client ownership: `components/account/account-root.tsx` resolves the session (`stores/account/session.ts`) and mounts `CareerWorkspace` keyed by `account:<userId>:<sessionId>` or `guest`, so an owner change disposes the controller, its storage, and in-flight requests. `stores/career/account-backend.ts` implements `CareerBackend`, reusing `CareerStorage` against `verso-account-<userId>` for drafts, pending requests, and cleanup intents; device preferences stay in `verso-local`. Expired sessions keep the owner mounted. Server modules live in `lib/account/`; the shared Save decision lives in `lib/career/commit.ts` for both guest and server commits.
- Database statement regression bounds, including the database session lookup (2 reads) (`tests/db/accounts/operation-counts.db.test.ts`): load 3, freshness check 3 (unchanged or changed), first load 7, Save 7 (2 writes), the day's first Save 9 (receipt pruning inside its transaction), replayed retry 5 reads. Reads never write. Treat these as regression bounds; one request is not one billable operation. New account traffic must justify its database operation cost and update the operation-count regression coverage.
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

- `components/account/delete-account.tsx` in Settings › Account refuses deletion while account drafts or Saves are unconfirmed, offers a workspace backup, lists what is deleted and kept, and enables the action only after the user types `DELETE`.
- `app/api/account/route.ts` with `lib/account/deletion.ts`, through `accountRequest` (origin, session, and session-binding checks; `no-store`). `POST {intent:"prepare"}` requires a session created within `ACCOUNT_DELETION.freshMs` (otherwise `reauthenticate`: the user signs in again, and a tab-scoped marker reopens deletion only for the same user), cancels earlier attempts, stores one intent, and returns an HMAC-signed capability bound to owner and session. `DELETE {confirmation:"DELETE"}` with the capability header locks the owner row (serializing with Saves, replacements, and releases), rechecks the session and intent, removes the owner's OAuth link states and intents, and deletes the user. Cascades remove sessions, provider links, the workspace, the previous workspace, receipts, public links, and releases. The response expires Better Auth cookies.
- Unknown outcomes are settled, never replayed: `PATCH` with the capability (no session required, same origin) reports `deleted: true` when the user is gone, or cancels the intent so a delayed request cannot delete later.
- After success the client publishes the guest owner (unmounting and closing the account workspace), deletes only `verso-account-<userId>` from IndexedDB, and loads `/`. The guest workspace and other accounts are untouched. Public PDF links stop working immediately; downloaded copies cannot be recalled.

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
published versions independent of the editable records. Workspace and account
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
  - deletes the owner's public links and releases, the previous workspace, and
    every receipt;
  - installs a fresh document under a new workspace ID (revision and generation
    - 1);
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
- **Release store**: `ReleaseStore.reset()` forgets prepared uploads and reloads
  the empty list.
- **Statement bounds**: the regression bounds in
  `tests/db/accounts/operation-counts.db.test.ts` are 6 writes and at most 11
  statements after the session lookup, with zero writes on replay.

## Public PDFs

- Storage: `public_link` (one per `(userId, resumeId)`, 256-bit base64url token,
  `latestReleaseId`, `nextNumber`, `autoRelease`) and `public_release` (immutable
  `bytea` PDF plus content/locale/template/runtime/settings/PDF identities, per-link
  `number`, `(userId, operationId)` receipt with request hash, optional `revokedAt`).
  Server modules: `lib/account/release-repository.ts`, `lib/account/release-api.ts`,
  `lib/account/public-pdf.ts`; contracts and quotas in `types-and-constants/releases.ts`.
- Release upload is multipart (strict JSON `metadata` + `pdf`), capped at 4 MiB + 64 KiB
  before parsing, behind `accountRequest`. Under the owner lock, one transaction
  replays a matching receipt (different hash → `operation_mismatch`), validates the
  committed account workspace (an unsupported format publishes nothing), resolves the
  resume with `resolveResumeOutput`, and recomputes the output fingerprint
  (`outputFingerprint`, SHA-256) from that input and the server's
  `tools/compiler-proof/renderer/assets.lock.json`. It requires the same
  workspace/generation and fingerprint (the claimed revision may be older than the
  head when output is unchanged). The browser worker computed the claimed
  fingerprint from the renderer assets it loaded, so a tab running other assets, or
  older content, is rejected as `conflict` and must refresh. It then checks the
  template and PDF markers, enforces quotas (`quota_exceeded`, never pruning), creates
  the link, inserts the release, and moves latest when `advance` (default). Runtime
  identity comes from the server's renderer lock. Reviewed publication always creates
  the release it confirmed.
  `sourceSha256` stores the fingerprint's digest; `pdfSha256` hashes the PDF bytes.
  The 4 MiB limit applies to publishing only; previews and downloads have none.
- Latest moves only through explicit release, `set-latest`, or opted-in automatic
  release. The current latest cannot be revoked or deleted. Revoking a link deletes it
  and its releases. Owner actions are `PATCH`/`DELETE` on
  `/api/account/releases/links/[linkId]` and `/api/account/releases/[releaseId]`, each
  returning the full list.
- Public `/pdf/[token]` and `/pdf/[token]/[number]` call `connection()`, need no
  session, read with one SQL statement, answer `no-store` with nosniff/noindex/
  no-referrer and an inline RFC 5987 file name, and share one 404 for unknown,
  malformed, revoked, deleted, or accounts-disabled requests. Never add caching
  without an owner-approved freshness bound and purge path.
- Client: `stores/releases/release-store.ts` (per-owner, session header, stable
  in-memory operation IDs reused on unanswered retries), `hooks/releases/use-releases.ts`,
  `components/career/release-dialog.tsx`, and `components/account/releases-panel.tsx`.
  **Publish saved PDF** prepares the current committed PDF and opens review for
  those exact bytes. The dialog links to the reviewed PDF. Confirm **Publish PDF**
  to update latest or **Publish pinned version** to preserve the latest selection.
  A pending preparation follows a newer committed head for the same resume and
  clears when the resume, owner, or workspace generation changes. A stale review
  requires fresh confirmation. An unanswered upload retains its original request
  for receipt-aware retry.
- Settings › Public PDFs manages versions and automatic publishing. A prepared Save
  can name one eligible previewed resume in its immutable request and request hash.
  Under the owner lock, the server resolves the newly committed output. When it is
  ready and its link is opted in, the Save receipt records the workspace, resume,
  and output fingerprint with the result generation and revision. The acknowledgment,
  Save replay, and matching receipt lookup return the original authorization.
- An automatic upload includes the triggering Save ID separately from the artifact
  revision. Under the same owner lock it must match the authorization, current
  workspace generation, opted-in link, and current head fingerprint. A newer head
  with the same fingerprint is eligible. Creation and latest advancement commit
  together with the `published` outcome on the receipt. If latest already has the
  fingerprint, the receipt records `unchanged` without advancing latest.
- Both outcomes consume the authorization and retain the upload ID, request hash,
  and link and release IDs until workspace or account deletion. The exact upload
  replays that outcome alongside the current list, with no writes. Retrying with
  different bytes or metadata under the upload ID, or using a new upload ID for
  a consumed authorization, conflicts. Rollback, revocation, release deletion,
  and routine receipt pruning preserve consumed authorization records. Rejected or
  rolled-back uploads leave the authorization available.
- Database statement regression bounds (`tests/db/accounts/operation-counts.db.test.ts`, including the 2-read
  session lookup for owner routes): public download 1 read; list 4; release 12
  (2 writes); first release 14 (4 writes); set-latest 8 (1 write). Treat these as
  regression bounds and justify new public-download cost before adding queries.

## Release limits and verification boundaries

Quotas in `types-and-constants/releases.ts` permit 10 links per account, 25 retained
releases per link, 50 MiB of stored PDFs per account, and 4 MiB per PDF. Reaching a
quota rejects publication; it never silently prunes existing or revoked releases.
Unlisted URLs are bearer access, not authentication. Keep career data, backups,
recovery, and credentials out of public artifacts and metadata except the intended
resume output. Failed publication must preserve prior links and latest identity.

The database tests apply checked-in migrations to isolated PGlite by default.
To verify real PostgreSQL locking, run the release and workspace repository tests
with `VERSO_TEST_POSTGRES_URL` pointing to a disposable `verso_test_…` database on
`127.0.0.1`. The tests create a test schema and use a separate connection to hold
the owner lock while both uploads wait. Account E2E seeds authenticated sessions.
Hosted provider callbacks and hosted release access require separate verification.

# Deploy Verso

## Choose a build

| Mode                                    | Build command          | Database behavior                                                                      |
| --------------------------------------- | ---------------------- | -------------------------------------------------------------------------------------- |
| Guest only                              | `npm run build`        | Needs no account variables or database connection.                                     |
| Accounts with migrations during build   | `npm run vercel-build` | Requires the target PostgreSQL connection and applies checked-in migrations.           |
| Accounts with a separate migration step | `npm run build`        | Deploy migrations explicitly against the intended database before serving the new app. |

Both builds run `npm run compiler:build`, `npm run renderer:build`, `prisma generate`, and
`next build` in order. Only `vercel-build` inserts `prisma migrate deploy`
between generation and Next.js. A later build failure can therefore leave
migrations applied. For a separate migration step, verify `DATABASE_URL`
and run `npm run db:migrate:deploy`. Use `npm start` to serve built output
on a Node host.

## Account configuration

Use [.env.example](../../.env.example) for variable names. For local
development use `.env.development.local`. Set deployment values in the
host's environment for the appropriate target. Keep secrets and database
URLs server-side, out of source control and out of `NEXT_PUBLIC_*` variables.

| Variable                                   | Required value                                                                            |
| ------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `DATABASE_URL`                             | PostgreSQL connection URL (`postgresql://` or `postgres://`) for the intended environment |
| `BETTER_AUTH_SECRET`                       | Stable random secret of at least 32 characters                                            |
| `BETTER_AUTH_URL`                          | Exact application origin including scheme and any port, locally `http://localhost:3000`   |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | Complete GitHub OAuth application pair to enable GitHub                                   |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Complete Google OAuth client pair to enable Google                                        |

[Account detection](../../lib/account/auth.ts) requires the first three
values and at least one complete provider pair. Leave account variables
unset for guest-only hosting. A partial configuration may hide providers.
Presence checks alone cannot verify credentials or database readiness.

### Turn on the connector trial

Leave `REVIEW_CONNECTOR_TRIAL` unset for normal hosting. Set it to `1` on an
account-enabled target to test whether an AI app can connect to Verso, read a
fictional resume review, and send suggestions back. Redeploy after changing it.

1. Add `<BETTER_AUTH_URL>/api/mcp` as a custom connector in the AI app and
   approve access while signed in to Verso.
2. Ask the app to review your resume in Verso. It can read only the fictional
   resume. Verso checks its proposal but keeps nothing.
3. Remove the variable and redeploy when testing ends. The endpoint then
   returns 404.

Any Verso account holder who knows the address can connect while the trial is
on. The account migrations create the empty OAuth tables even when it is off.
See the [connector contract](../reference/accounts-and-public-pdfs.md#review-connector-trial).

### Register callbacks

Create OAuth applications for the target environment. Register the exact
callback for each enabled provider, substituting the actual origin without
a trailing slash for `<BETTER_AUTH_URL>`.

- GitHub — `<BETTER_AUTH_URL>/api/auth/callback/github`
- Google — `<BETTER_AUTH_URL>/api/auth/callback/google`

For example, local GitHub development uses
`http://localhost:3000/api/auth/callback/github`. Update the origin and
registration together when changing hosts or ports. Keep preview and
production settings separate. Preserve same-origin mutations, session
checks, validated return paths, and the [account linking rules](../reference/accounts-and-public-pdfs.md#entry-routing-and-sign-in).

### Select the database

Provision PostgreSQL for account deployments, for example Prisma Postgres
through Vercel Marketplace. Ensure the migration step can access the target
and the running app uses the same database. [Prisma configuration](../../prisma.config.ts)
loads environment files via `@next/env` and uses [checked-in migrations](../../prisma/migrations).
Client generation alone works without a connection.

Only the [local Docker workflow](setup.md#run-locally) forces the local URL.
Hosted development reads the configured URL and requires explicit migrations.
Switching targets never copies data. Account Saves, private versions, public
PDFs, and review links use the account database. Sharing needs no additional
credentials or scheduled jobs. Expired review files become inaccessible at
expiry and are cleaned up during later account activity.

## Configure Vercel and assets

1. Use Node 24.x from 24.22.1, npm with the lockfile, Python 3.10+ with
   `lzma`, and outbound HTTPS for dependencies, compiler downloads, and
   Google fonts. Use `npm ci` for a clean install.
2. Enable **Settings › Git › Git LFS** before checkout so the build receives
   `tools/compiler-proof/multiscript/renderer-cache.tar.gz` instead of a
   pointer. Set the build command for your chosen mode explicitly.
3. Set the account variables for an account-enabled target. Review the
   migration target before triggering the build.
4. Check the build log for both preparation steps. `compiler:build` uses
   `--assets-only --if-needed` and reuses verified assets. Under `VERCEL`,
   compiler downloads default to `.next/cache/verso-compiler-downloads`
   unless `VERSO_COMPILER_CACHE` overrides the cache directory.
   `renderer:build` verifies the archive and renderer lock against
   [the cache pin](../../tools/compiler-proof/multiscript/cache.lock.json)
   when restoring missing packs. A verification failure stops the build.
   [Rebuild and pin assets](../reference/compilation-proof.md#update-locked-renderer-assets)
   separately after intentional renderer changes.

## Check the running deployment

- Open `/` as a guest, then `/app`. Check a Save, reload, preview, and PDF
  download. Serve the generated compiler and renderer directories from
  the application origin. Allow WebAssembly execution and workers under
  your content security policy. Keep the renderer manifest revalidating.
- Preserve the served `/compiler/SOURCE.txt`, SwiftLaTeX AGPL source
  availability, attributions, and third-party notices. See
  [licenses and maintenance](../reference/compilation-proof.md#licenses-and-maintenance).
- With accounts enabled, verify real provider sign-up, sign-in, return
  paths, and server-confirmed persistence. With fictional data, check
  version sharing and review links in a signed-out session and confirm
  revocation takes effect on the next request. Keep private responses and
  public file routes uncached. Check upload limits against the
  [account contracts](../reference/accounts-and-public-pdfs.md) and
  [portable file limits](../reference/recovery-files.md#backup-with-versions).
- Record hosted verification separately. A build and seeded local
  [tests](testing.md) cannot establish provider or hosted acceptance.

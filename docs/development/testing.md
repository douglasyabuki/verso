# Verify a change

Use the smallest check that exercises the changed behavior. Start with
[setup](setup.md). Run from the repository root, use non-watch commands,
and check the file and test counts. Report failures, skips, and unavailable
infrastructure. A filter matching zero tests provides no coverage.

## Static checks

| Command                | What it checks                                                                                                 |
| ---------------------- | -------------------------------------------------------------------------------------------------------------- |
| `npm run format:check` | Prettier across supported files. Both skill trees are excluded, so inspect their changes and links separately. |
| `npm run lint`         | ESLint, import sorting, and test timeout rules.                                                                |
| `npm run typecheck`    | Prisma Client generation, Next route types, then TypeScript without emitting.                                  |
| `npm run build`        | Production assets and framework, server/client, and bundling boundaries. No database migration.                |

Use `npm run format`, `npm run lint:fix`, or `npm run fix` (both) only
when you intend to rewrite files. Review the diff. Documentation-only work
needs formatting, link, path, anchor, command and configuration checks and
diff review. No application suite or renderer rebuild is needed.

## Install browsers

Vitest and Playwright default to `.cache/ms-playwright` unless
`PLAYWRIGHT_BROWSERS_PATH` is already set. Install Chromium for core tests.
Add Firefox and WebKit for the optional matrix. From the repository root,
use one of these shells. Keep the variable set for standalone proof scripts.

```sh
export PLAYWRIGHT_BROWSERS_PATH="$PWD/.cache/ms-playwright"
npx playwright install chromium firefox webkit
```

```powershell
$env:PLAYWRIGHT_BROWSERS_PATH = Join-Path (Get-Location) ".cache/ms-playwright"
npx playwright install chromium firefox webkit
```

Use the lockfile's Playwright (1.65.0) for browser revisions. The
[Vitest projects](../../vitest.config.ts) use Vitest 4.1.12 and
vitest-browser-react 2.2.0. Browser Mode uses headless Chromium with its
API on port 43315. Playwright retains traces on failure under each suite's
own `test-results/` directory.

## Choose a focused check

| Boundary           | Command                     | Coverage                                                                 |
| ------------------ | --------------------------- | ------------------------------------------------------------------------ |
| Node               | `npm run test:unit`         | Pure rules, validation, and controlled races in `tests/unit/`            |
| Database           | `npm run test:db`           | Account routes, authorization, transactions, and receipts in `tests/db/` |
| Real browser       | `npm run test:browser`      | Components, focus, IndexedDB, and interactions in `tests/browser/`       |
| Production guest   | `npm run test:e2e`          | Chromium journeys in `tests/e2e/guest/`                                  |
| Production account | `npm run test:e2e:accounts` | Chromium journeys in `tests/e2e/accounts/` with seeded sessions          |

Use `npm run test:related -- <source files>` for Vitest tests whose imports
reach selected files, or `npm run test:changed` for uncommitted changes.
Neither selects Playwright specs. For dynamic dependencies or configuration
changes, choose files directly from the [feature map](../../tests/AGENTS.md#choosing-tests).
Runner-specific harnesses live in `tests/support/` and fixtures in
`tests/fixtures/`. For example, run just the relevant commands below.

```sh
npm run test:related -- lib/career/readiness.ts
npm run test:unit -- tests/unit/output/readiness.unit.test.ts
npm run test:db -- tests/db/releases/version-shares.db.test.ts
npm run test:browser -- tests/browser/career/recovery.browser.test.tsx
npm run test:vitest -- tests/unit/career tests/browser/career
npm run test:e2e -- tests/e2e/guest/workspace.spec.ts
npm run test:e2e:accounts -- tests/e2e/accounts/releases.spec.ts
```

Use E2E for routes, configuration, cross-tab behavior, storage quotas,
and output through the production worker. Every E2E invocation builds
fresh production output. Run these commands sequentially to avoid
competing builds. Type-check changed TypeScript separately.

## Database isolation

By default the [database harness](../../tests/support/db/database.ts)
applies checked-in migrations to isolated PGlite. It serializes connections.
For real row locking, set `VERSO_TEST_POSTGRES_URL` only to a disposable
PostgreSQL database on `127.0.0.1` with a name starting with `verso_test_`.
The harness creates a fresh schema. The concurrency suite uses a separate
connection to hold the owner lock while two writes queue. Never point tests
at shared or production data or at the development workspace. With the isolated variable set, run the relevant
repository tests, including the concurrency and deletion cases.

```sh
npm run test:db -- tests/db/accounts/concurrency.db.test.ts tests/db/accounts/record-deletion.db.test.ts tests/db/releases
```

The PostgreSQL-only record deletion case skips without that variable.
Unset it to return to PGlite. Browser and account E2E environments are
separate from this override.

## Production servers and timeouts

- [Guest](../../playwright.config.ts) builds with account access disabled,
  even with local OAuth settings, on `127.0.0.1:3100`.
- [Account](../../playwright.accounts.config.ts) starts a migrated in-memory
  PGlite server on an OS-assigned loopback port, then builds and serves on
  `127.0.0.1:3101`. Fixtures use the suite's database URL and seeded sessions.
  No live OAuth credentials are needed.
- [Renderer gate](../../playwright.renderer.config.ts) adds a second account
  build at `127.0.0.1:3102` with a different Arabic font pack.

**Individual regression tests and waits must stay at or below 120,000 ms
(two minutes).** This is a ceiling. Shorter defaults apply unless overridden.
The database project sets 30 seconds per test and 60 seconds per hook.
The browser project sets 60 seconds per test because its files run in parallel.
[ESLint](../../eslint.config.mjs) checks literal timeout patterns outside
`tests/measurements/`. Investigate or split a slow test. Put production builds
in Playwright's `webServer`, outside tests and hooks.

Server startup has independent allowances of 60 seconds for the account
database, 300 seconds per ordinary production server, and 600 seconds for
the alternate renderer build. These allowances do not extend test timeouts.

## Full suites and separate acceptance

- `npm run test:vitest` generates Prisma Client and runs unit, database, and
  browser projects. The database, related, and changed scripts also generate
  the client first.
- `npm test` runs unit, database, browser, guest E2E, then account E2E.
  Use it for tooling and release checks. Core E2E uses Chromium.
- `npm run test:e2e:all` and `npm run test:e2e:accounts:all` add Firefox
  and WebKit. Guest storage-quota coverage remains Chromium-only.
- `npm run test:e2e:renderer` runs the dedicated Chromium `@renderer-gate`
  excluded from both account commands. Use it for renderer, font pack, or
  capture changes. It checks rejection of a mismatched capture and byte
  preservation of an existing share across builds. Also follow the
  [compiler gates](../reference/compilation-proof.md#multiscript-release-gate)
  for rendering, text extraction, selection, and asset changes.
- `npm run test:measure` runs the separate [production measurements](../../playwright.measure.config.ts)
  in Chromium. The [measurement spec](../../tests/measurements/workspace-performance.spec.ts)
  allows 720,000 ms per scenario. Record the environment, fixtures, and
  distributions against the [engineering budgets](../reference/architecture.md#capacity-and-measurement).

Mocked APIs cannot establish transactional correctness. Reproduce browser
abort, quota, and multi-tab races on isolated real origins. Verify hosted
OAuth, deployment, and live PostgreSQL locking separately. Inspect actual
PDF pages, fonts, links, and copied text. Mobile emulation cannot establish
physical selection or clipboard behavior. Historical results are evidence
for their recorded builds only.

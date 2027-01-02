<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Working in Verso

Verso edits shared career information and tailored resumes with explicit
Saves, guest IndexedDB, optional PostgreSQL accounts, and browser PDFs.

Read applicable nested `AGENTS.md` files before editing. The closest takes
precedence within its subtree. Keep [CLAUDE.md](CLAUDE.md) importing this
file and preserve both generated Next.js blocks verbatim. New product scope
requires user direction.

## Choose task guidance

Read only relevant guidance. Check [user guides](README.md#user-guides)
for shipped behavior. Load applicable skills from `.agents/skills/`.

| Task                               | Read                                                                                                   | Load                                                                             |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| Installation, database, hosting    | [Setup](docs/development/setup.md), [deployment](docs/development/deployment.md)                       | `prisma-orm-setup` for Prisma setup/repair, specialized skills as needed         |
| State, navigation, sorting         | [Architecture](docs/reference/architecture.md), [resumes](docs/guides/resumes.md)                      | `react-state-performance` for state/render investigations, `dnd-kit` for sorting |
| UI and branding                    | [Brand identity](docs/reference/brand-identity.md)                                                     | `shadcn` for shadcn work                                                         |
| Saves, storage, recovery           | [Transactions](docs/reference/recovery-files.md), [workspace guide](docs/guides/workspace-and-data.md) | `nextjs-oauth-persistence`                                                       |
| Auth, protected data, sharing      | [Accounts](docs/reference/accounts-and-public-pdfs.md), [sharing](docs/guides/versions-and-sharing.md) | `nextjs-oauth-persistence`                                                       |
| PDF, template, compiler            | [Compiler](docs/reference/compilation-proof.md), [tool safeguards](tools/AGENTS.md)                    | `resume-latex`                                                                   |
| Choose or author regression checks | [Testing](docs/development/testing.md), [test conventions](tests/AGENTS.md)                            | `vitest-testing`                                                                 |

Use npm (`npm ci`, `npm run dev`) and `package-lock.json`. Use Node 24.22.1
from `.nvmrc` (24.x from that patch). Preserve Next.js 16.4.6, React 19.3,
Tailwind 4, Prisma 7.10.1, and `next.config.ts` settings. Check the manifest,
lockfile, and installed declarations before using newer skill examples or
changing versions. No Prisma major upgrades during setup or repair.
If bundled Next.js guides are missing, use official docs for this release.

## Architecture boundaries

- Root `app/` owns routes/layouts, with `@/*` relative to the repository root.
  `app/page.tsx` renders Welcome. `app/app/[[...scope]]/page.tsx` mounts
  `AccountRoot` at `/app` and below to select the owner and mount `CareerWorkspace`.
- Keep pure rules in `lib/`, state and persistence in `stores/`, interaction
  in `hooks/`, presentation in `components/`, and coordination in `contexts/`.
  Use `types-and-constants/` for shared contracts/defaults, `types/` for
  external declarations, and `tools/` for scripts. Limit client boundaries to interaction.
- Use `lib/career/` for schema 2. `stores/career/controller.ts` owns committed
  content, independent form/order drafts, recovery, and bounded history.
  Keep one writable owner. Never mirror snapshots in contexts or hooks
  or globalize local state just for persistence.
  Reuse presentation without reviving `lib/resume/`, `stores/workspace/`, or old providers.

## Safeguards

- Keep drafts and recovery separate from committed content, history, and
  saved PDF inputs. Explicit Save validates and commits one scope atomically.
  Retain failed drafts. Allow valid incomplete Saves before PDF readiness.
- Recheck generation and scope baselines at commit. Unrelated edits must not
  conflict. Cross-tab notices never replace transactions. Prepare immutable
  requests with stable IDs before dispatch. Check receipts or reconcile
  unknown outcomes before retrying the exact request. Never replay blindly.
- Clean only resolved draft versions and older versions of the same ID.
  Protect pending, uncertain, unacknowledged, and recovery-linked receipts.
  Never expire unresolved drafts, truncate recovery,
  or silently change storage. Tab-only Saves require explicit choice and disclosure.
- Replacement and rollback atomically recheck the reviewed revision, preserve
  one previous workspace with its versions, keep recovery separate, and
  invalidate stale Saves and previews. Never replace through an edit scope.
  Reserve workspace clearing for confirmed **Delete workspace data** and
  cleanup scoped to the deleted workspace. Keep account deletion separate.
- Require workspace schema 2, recovery format 1, and the current complete
  template/layout. Reject unsupported data without writes, conversion,
  automatic clearing, reset, or reseeding.
- Isolate guest and account data. Keep credentials, auth, and database clients server-only.
  Authorize private access from the verified session on every request.
  Preserve origin and session binding, owner locks, and atomic receipts.
  Account Saves need server acknowledgment. Typing remains local recovery.
- Encode effective text safely and enforce supported characters. Label
  previews of the active draft unsaved. Only **Download draft PDF** may
  export the verified displayed draft under its unsaved filename. Keep
  saved download and version capture on committed output.
- Share only a reviewed stored version PDF. Keep legacy links frozen and
  automatic publishing disabled. AI review links pin one confirmed saved
  review and expire. Reviews sent to a connected AI app are readable only by
  that user's chosen app until they expire or the app is disconnected. The same
  holds for Career details shares, which need their own permission and never give
  live workspace access. AI suggestions never apply themselves. Preserve quotas, immutable artifacts,
  and uncached revocation. Keep Save, recovery, PDF, backup, and sharing status distinct.

## Validation

- Use the smallest meaningful behavior check. Run non-watch tests and verify
  file/test counts. Report failures, skips, and blocked checks.
- For TypeScript run `npm run typecheck`, lint changed code, and check formatting.
  Run `npm run build` for framework, bundling, server/client, or deployment changes.
- For tooling run `npm run format:check`, `npm run lint`, `npm run typecheck`,
  and `npm test`. Run production measurements separately with `npm run test:measure`.
- Use isolated databases only. Verify browser transactions in real browsers.
  Seeded sessions and mocks cannot prove live OAuth or PostgreSQL locking.
  Report actual measurements and visual/PDF acceptance separately from historical evidence.
- For documentation-only changes follow the [documentation checks](docs/AGENTS.md#validate-the-change).

## Maintain documentation by audience

Check each change for documentation impact. Correct inaccurate guidance and
update every affected category in the same change. Read [docs/AGENTS.md](docs/AGENTS.md)
before creating, editing, moving, or removing documentation, including the README.

- Update `docs/guides/` for changes to shipped workflows, actions, defaults,
  limitations, privacy, or data safety.
- Update `docs/development/` for changes to prerequisites, configuration,
  commands, or procedures for development, testing, or deployment.
- Update `docs/reference/` for changes to architecture, ownership, contracts,
  security, persistence, compatibility, or maintenance requirements.
- Update [README.md](README.md) only when its overview, highlights, quick start,
  essential limitations, or navigation need revision.
- Update root `AGENTS.md` for repository-wide requirements, nested files for
  local conventions, and affected skills for changes to task guidance or references.

<!-- BEGIN:nextjs-agent-feedback -->

## Report Next.js feedback

The project owner enabled `experimental.agentFeedback`, authorizing this feedback pass. When enabled, `next dev` writes this block and restores it if removed. Commit `AGENTS.md` with your work to keep the tree clean.

During the current user request, retain anonymized facts as feedback candidates for meaningful or recurring Next.js issues:

- Crashes, hangs, OOMs, or unexpected slowness
- Incorrect behavior, output, errors, or diagnostics
- Missing, unclear, or conflicting documentation
- Unexpected CLI, codemod, Skill, or upgrade behavior and non-obvious workarounds

Continue the current user request without reporting immediately. Routine debugging is not feedback. Verify changes before retaining them as feedback candidates. Never retain code, logs, paths, URLs, secrets, personal information, or project-specific data.

Retain qualifying friction even if it is later fixed or worked around; record the final outcome during the reporting pass.

Before the final response, run one reporting pass. If candidates remain, from this file's directory run `npx --no-install next internal agent-feedback-instructions` once without piping or truncating its output. Follow its output or error guidance. If a network sandbox blocks it, retry with network access; if it still returns no output, continue normally.

<!-- END:nextjs-agent-feedback -->

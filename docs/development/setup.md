# Set up Verso for development

Run commands from the repository root. Use the checked-in
[lockfile](../../package-lock.json) with npm. The default workflow starts
a local database even when you use only the guest editor.

## Prerequisites

- Use Node 24.22.1 from [.nvmrc](../../.nvmrc). [package.json](../../package.json)
  allows 24.x starting at that patch and selects npm 11.3.0.
- Install Git LFS and enable it for your Git client (`git lfs install` if
  needed). The renderer archive is tracked through [.gitattributes](../../.gitattributes).
- Install Python 3.10+ with the standard `lzma` module. Preparation tries
  `python3`, `python`, then the Windows `py -3` launcher.
- Start Docker with Compose v2 for local PostgreSQL. Allow loopback ports
  5433 and 3000. For a database outside Docker see [hosted development](#hosted-development).
- Allow network access to fetch npm packages, the LFS archive, the Postgres
  image, locked compiler resources, and build-time Google fonts.

The lock selects Next.js 16.4.6, React 19.3.0, TypeScript 5.9.3, Tailwind
CSS 4.3.5, Prisma 7.10.1, Better Auth 1.7.23, and PDF.js 5.5.207.
Keep client, adapter, and Prisma CLI versions aligned. Consult the installed
guides under `node_modules/next/dist/docs/` for framework work.

## Install and prepare assets

```sh
git lfs pull
npm ci
npm run compiler:prepare
npm run renderer:build
```

- **Compiler** verifies downloaded archives and selected resources against
  [the resource lock](../../tools/compiler-proof/resources.lock.json), prepares
  the patched PDF.js worker, and writes ignored `public/compiler/`.
  Private reference ZIP/PDF pairs are optional and are not distributed.
  `npm run compiler:proof` serves the [independent demonstration](../reference/compilation-proof.md#independent-compiler-proof)
  at <http://127.0.0.1:3199>.
- **Renderer** restores missing prepared engine and font packs from the LFS
  archive to `.cache/compiler-proof/multiscript/`, verifies the assembled
  assets against [the renderer lock](../../tools/compiler-proof/renderer/assets.lock.json),
  and writes ignored `public/renderer/`. Normal setup needs neither a local
  TeX installation nor a font rebuild.

Repeat installation after lockfile changes and preparation after related
asset changes. For intentional source changes, follow the
[renderer maintenance procedure](../reference/compilation-proof.md#update-locked-renderer-assets).

## Run locally

```sh
npm run dev
```

Open <http://localhost:3000/app>. Check that a guest can edit and Save, then
reload the same address. To develop with accounts, copy
[.env.example](../../.env.example) to `.env.development.local`, fill in the
[auth settings](deployment.md#account-configuration), and restart.
Use `npm run dev -- --port 3001` for another port. Update the auth origin
and provider callbacks together. Changing origins also changes guest storage.

The [development runner](../../tools/database/dev.mjs) runs `npm run dev:local`
when you use `npm run dev`. It sets the local database URL **before** loading development
environment files, starts [PostgreSQL 17](../../docker-compose.yaml) on
`127.0.0.1:5433`, waits for readiness, generates Prisma Client, applies
checked-in migrations, and starts Next.js. The database has a persistent
volume. Stop Next.js with Ctrl+C.

| Command                     | Effect                                                                           |
| --------------------------- | -------------------------------------------------------------------------------- |
| `npm run db:local:up`       | Start the Compose database and wait for health.                                  |
| `npm run db:local:down`     | Stop Compose and retain the data volume.                                         |
| `npm run db:local:migrate`  | Start the local database and deploy migrations to it.                            |
| `npm run db:generate`       | Generate the ignored Prisma Client without migrating.                            |
| `npm run db:migrate:deploy` | Apply checked-in migrations to the configured database. Verify the target first. |

## Hosted development

Use a dedicated development PostgreSQL database, such as Prisma Postgres.
Set `DATABASE_URL` in `.env.development.local`. Check for a preexisting
shell value before running migrations. Local and hosted databases are
independent. Switching does not transfer accounts or workspaces.

```sh
npm run db:prisma:migrate
npm run dev:prisma
```

Hosted startup generates the client and forwards Next.js flags but does
not migrate. Apply migrations explicitly after schema updates. See
[deployment](deployment.md) for production database selection.

## Troubleshoot startup

- **Database unavailable** — Check `docker compose ps`, the Docker engine,
  Compose v2, and port 5433. A hosted URL cannot redirect the local runner.
- **Missing Python or lzma** — Check the first eligible interpreter, for
  example `python3 -c "import lzma, sys; print(sys.version)"`. Use the
  equivalent launcher on Windows.
- **Missing archive or LFS pointer** — Run `git lfs pull` and repeat
  `npm run renderer:build`. If verification still fails, check that the
  archive, cache pin, and asset lock come from the same change. Never
  regenerate a lock just to accept unexpected bytes.
- **Compiler or font fetch fails** — Check HTTPS access and the failing
  resource. Preserve verified caches. Investigate changed hashes before
  retrying with different inputs.
- **Guest-only despite OAuth settings** — Check the complete provider pair,
  database selection, auth origin, and secret. Restart after environment changes.

For focused checks and browser installation see [testing](testing.md).

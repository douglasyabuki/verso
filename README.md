# Verso

Verso is a career-information and resume editor for people who maintain several
resumes. Keep one record of your experience and tailor what each employer sees.

- Write shared career details and reuse them across roles and languages.
- Choose the content, order, wording, and layout of each resume independently.
- Preview changes, compare saved resumes, and download PDFs in your browser.
- Capture the exact version you sent, add private application notes, and
  optionally share its PDF from an account.
- Ask an AI you already use for suggestions and review them before saving.
  With an account, connect it once to send reviews and get suggestions back.

Verso uses Next.js, React, TypeScript, Tailwind CSS, and shadcn/Base UI.
Guests use IndexedDB. Optional accounts use Better Auth, Prisma, and PostgreSQL.
A self-hosted browser renderer uses HarfBuzz, WebAssembly pdfTeX, and a
JavaScript PDF exporter. PDF.js displays the result.

## Quick start

Use a fresh checkout with the following prerequisites.

- Node **24.22.1** ([.nvmrc](.nvmrc)) and npm **11.3.0**.
- Python **3.10+** with `lzma`, available as `python3`, `python`, or `py -3`.
- Git LFS and a running Docker engine with Compose v2.
- Free ports 3000 and 5433 and network access for dependencies, the database
  image, renderer archive, locked compiler downloads, and Google fonts.

Run from the repository root.

```sh
git lfs pull
npm ci
npm run compiler:prepare
npm run renderer:build
npm run dev
```

Open <http://localhost:3000> and choose **Continue as guest**, or go directly
to <http://localhost:3000/app>. Start with **Career details**, then choose
**Create resume** under **Resumes**. To explore with fictional content, use
**Load sample workspace** in Settings › Data and review the replacement first.

No credentials or private reference files are needed. The default development
command starts PostgreSQL 17 on `127.0.0.1:5433`, generates Prisma Client,
applies local migrations, and starts Next.js. Verso stays guest-only until you
[configure accounts](docs/development/deployment.md#account-configuration).
Stop the server with Ctrl+C and run `npm run db:local:down` to stop PostgreSQL
while keeping its data. For hosted development or troubleshooting, see
[local setup](docs/development/setup.md).

## Before you rely on a workspace

**Save** commits one editor at a time. Draft recovery, PDF generation, version
capture, and backup are separate. Account Saves require server confirmation.
Signing in opens a separate workspace. Copying guest data into it requires
reviewing a replacement.

Guest work and unsent account edits can be lost if the browser clears or
evicts site data. Download a backup in **Settings › Data** before switching
browsers or replacing data. Include private versions if you need them and
export unsaved drafts separately. Only one previous workspace is retained.
Older templates and unsupported formats cannot be converted on import.

PDFs use a single-column template and bundled fonts. Unsupported visible
characters can block output even when a Save succeeds. Check the finished
PDF, especially on mobile or with assistive technology. Anyone with a share
or review link can access its files. Revocation cannot recall downloaded copies.

## Documentation

### User guides

- [Career details](docs/guides/career-details.md) — build and maintain your shared record.
- [Resumes](docs/guides/resumes.md) — tailor content, languages, and wording and compare results.
- [Layout and PDFs](docs/guides/layout-and-pdfs.md) — style, preview, troubleshoot, and download.
- [Versions and sharing](docs/guides/versions-and-sharing.md) — keep a private history and manage public links.
- [Workspace and data](docs/guides/workspace-and-data.md) — manage accounts, recover drafts, back up, and restore.
- [Career details with your AI](docs/guides/career-details-ai.md) — build, correct, or translate your record with an AI you use.
- [Resume review](docs/guides/resume-review.md) — share a review with your AI and stage suggestions.

### Development

- [Setup](docs/development/setup.md) — install dependencies, prepare assets, and run locally.
- [Testing](docs/development/testing.md) — choose focused checks, run suites, and verify output.
- [Deployment](docs/development/deployment.md) — configure OAuth, migrations, and production builds.

### Technical references

- [Architecture](docs/reference/architecture.md)
- [Save, recovery, and portable data](docs/reference/recovery-files.md)
- [Accounts and public PDFs](docs/reference/accounts-and-public-pdfs.md)
- [Compiler maintenance and historical evidence](docs/reference/compilation-proof.md)
- [Brand identity](docs/reference/brand-identity.md)

### Coding-agent instructions

Start with [AGENTS.md](AGENTS.md) and follow the instructions for the
directory you edit. [CLAUDE.md](CLAUDE.md) imports the same root instructions.

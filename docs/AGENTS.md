# Maintaining Verso documentation

Use the [root instructions](../AGENTS.md#maintain-documentation-by-audience)
to identify affected readers. Start with what they need to do, decide, or
preserve. Change only the guidance that matters to them.

## Choose the right home

- **`guides/`** helps people use Verso. Walk through a goal using the
  application's labels. Explain when to take an action and what happens next.
  Put defaults, limits, exceptions, and recovery options where readers
  encounter them. Warn before destructive steps. Leave out implementation details.
- **`development/`** helps developers run, test, maintain, and deploy Verso.
  Separate local development, isolated tests, and deployment. Give prerequisites,
  runnable commands, configuration examples, expected results, side effects,
  and troubleshooting steps where useful.
- **`reference/`** explains internals to engineers and coding agents. Identify
  owners, invariants, constraints, and maintenance procedures. Explain why
  decisions matter for security, persistence, compatibility, and data integrity.
  Link to tutorials and development procedures.

Keep [README.md](../README.md) a short introduction, quick start, and human
index. Keep repository rules in the root `AGENTS.md`, local conventions in
nested instructions, and specialized task workflows in project skills.

## Decide how much to document

Describe current behavior and maintained contracts. Include exceptions when
omitting them could mislead readers, risk data loss, or cause maintenance
errors. For example, explain what can be lost after **Save in this tab only**.
Skip cosmetic tweaks, refactors that preserve contracts, obvious controls,
and incidental implementation details.

Remove obsolete advice. Keep temporary plans, handoffs, progress reports,
and commit history out of permanent docs. Retain historical evidence when
it informs a technical decision or release check. Label its scope and date
when known.

## Write for the reader

- Lead with the task or decision. Prefer plain language and active voice.
  Use stable, descriptive headings, short paragraphs, and scannable lists.
  Skip promotional copy and introductions that repeat the heading.
- Number sequential steps. Use tables for comparisons and mappings. Put commands
  and configuration examples in fenced code blocks. Use concise, realistic
  fictional data and placeholders for secrets.
- Match product terminology and capitalization. Bold interface labels such as
  **Download draft PDF**. Use inline code for identifiers, filenames, paths,
  and short command mentions. Explain unfamiliar terms as needed.

## Keep navigation simple

Give each detailed subject one home. Extend it first. Elsewhere, summarize
only what readers need to continue and link to the details.

Create a document for a distinct audience, purpose, or substantial independent
workflow. Split material that's hard to find and merge overlapping coverage
when that improves navigation. Use lowercase, hyphen-separated filenames
and shallow directories. Add a directory index or deeper `AGENTS.md` only
for a distinct recurring need.

Update the [README index](../README.md#documentation) when adding, moving,
renaming, merging, or removing reader documentation.

## Validate the change

1. Verify affected claims against the implementation, interface labels and
   workflows, tests, and technical contracts. Check commands and configuration
   against `package.json`, `package-lock.json`, scripts, configuration files,
   environment examples, and installed dependency versions and docs as relevant.
2. Separate supported behavior from proposals, experiments, and assumptions.
   Distinguish historical measurements from current results, automated coverage
   from manual acceptance, local checks from production verification, and mocks
   from live services. Claim only checks performed. Report conflicts requiring
   a product or engineering decision. Never change behavior to match prose.
3. Use relative Markdown links. Check paths and heading anchors from each file.
   Before moving, renaming, or removing files or headings, search the repository
   for incoming links, literal paths, and reading instructions. Update affected
   docs, README, and agent instructions. Report stale references in generated
   files, protected assets, or hash-locked sources without editing them.
4. When references or responsibilities change, inspect both `.agents/skills/`
   and `.claude/skills/`, including supporting resources. Update affected skills
   individually, preserving activation rules and local customizations. Review
   them manually because formatting excludes them.
5. Run `npm run format:check` and review the diff, including new files, for
   unintended edits, contradictions, broken links, or lost guidance. For
   documentation-only work, skip application suites and asset regeneration.

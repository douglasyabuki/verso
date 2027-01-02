# Manage your workspace and protect your data

## Choose where to work

At the welcome page (`/`), choose **Continue as guest**, **Sign up**, or
**Sign in**. The workspace lives at `/app`. You can bookmark destinations
such as `/app/settings/account` and return after a reload or sign-in.

- **Guest** work stays in this browser's storage for this site. Switching
  browsers, profiles, or site addresses can show a different workspace.
  Clearing or eviction can erase guest work and local draft recovery.
- **Account** work is saved on the server after acknowledgment. Typing and
  recovery stay in this browser. Signing in opens the account workspace
  and leaves your guest copy separate. Account features require a
  [configured deployment](../development/deployment.md#account-configuration).

The welcome page includes fictional examples of two resumes drawn from one
career record, comparisons, versions, and entry arrangements. With JavaScript,
explore example PDF pages in English, Arabic, Japanese, Traditional Chinese,
Korean, and Russian. The page respects reduced motion. To edit fictional data
yourself, **Load sample workspace** in Settings › Data starts a replacement.
Back up first if you already have work here.

### Sign in and manage providers

Use **Sign up** to create an account with an available Google or GitHub
identity. **Sign in** requires an existing account. A second provider can
link automatically when both email addresses are verified and match.
Different email addresses ordinarily sign in to separate accounts.

In **Settings › Account**, check connected providers and connect another
sign-in method before disconnecting your last one. Disconnecting requires
a recent sign-in. If your session expires, sign in again to finish saving.
Export unresolved drafts before switching devices or signing out.

An active, visible tab checks for account updates about every five minutes.
Returning to the tab, reconnecting, or resuming work can trigger an earlier
check. Hidden or idle tabs pause periodic checks. Avoid simultaneous edits
to the same item. When offline, the last synced copy may be available.
Wait for confirmation before assuming a Save reached another device.

### Choose settings

Open the account menu in the left rail or the sidebar footer on phones.
**Appearance** (system, light, or dark) and [Live preview](layout-and-pdfs.md#preview-saved-work-and-drafts)
apply immediately in this browser, outside Undo and backups. Use **Settings**
for Data, [Resume defaults](layout-and-pdfs.md#reuse-a-layout),
[Content languages](resumes.md#set-up-content-languages), and
[Public PDFs](versions-and-sharing.md#share-one-pdf). Language and default
changes require Save. You can view Data and export while editing.

## Save, cancel, or undo

**Save** commits one editor. A section's entry order and its open entry are
independent. Save each separately. Valid incomplete work can be saved even
if PDF generation is blocked. A failed Save keeps your changes. **Cancel**
in a form discards its edits. When leaving a dirty form, **Cancel** in the
navigation prompt keeps you editing. Choose **Discard** or **Save** to leave.

Keyboard undo while editing acts on the draft. Resolve drafts before using
workspace **Undo** or **Redo**, then invoke the action again. Undo after
Save undoes that Save. Undoing creation of a shared record archives it.
History holds at most 100 steps or 32 MiB and can drop older steps.
An oversized change may have no Undo. Keep backups outside the browser.

## Recover unsaved edits

Verso periodically stores changed drafts locally. A sudden close can still
lose recent typing. Reopen the editor or visit **Settings › Data › Draft
recovery** to review stored work.

1. Use **Show changes** or **Preview** to compare with the starting values,
   excluding unrelated later Saves. For example, a recovered attachment
   change names its language, certificate, and detail.
2. **Continue editing** restores an unsaved draft. Correct incomplete values
   and **Save**. **Decide later** keeps the draft available. **Discard changes**
   removes the reviewed edits after confirmation.
3. If the saved item changed elsewhere, compare both versions. **Keep my
   draft** sets up a new Save against the newer content. **Use saved version**
   discards your draft after confirmation. If the original item is missing,
   review any restore-as-new option or export the draft for reconciliation.

If a Save has an unknown outcome, let Verso check it and use the offered
status, comparison, or **Retry save** action. A cleanup warning after a
confirmed Save means recovery cleanup still needs attention. Retry cleanup
without repeating the edit.

### Move drafts separately

**Export unsaved drafts** preserves edits without discarding them. Keep
every file until you have restored and saved the work. **Import unsaved
drafts** puts edits in recovery for review and never commits them. Choose one
or more files, or drop them there. Each file shows its own result, and a file
that fails does not stop the others. **Dismiss** only hides the result; the
imported drafts stay. If an import is incomplete, check Draft recovery before
choosing that file again, because repeating it adds the same drafts twice.
Unresolved drafts do not expire automatically.

Normal recovery files allow 32 MiB each and 8 MiB per draft including its
starting values. Import every normal file when a collection is split.
Manifests are inventories, so Verso skips them. If a draft is too large, keep the tab open and
choose **Export raw recovery chunks**. Keep every chunk of that version.
These require [manual reassembly](../reference/recovery-files.md#recovery-exports)
and cannot be imported as normal drafts.

## Handle storage failures

If recovery fails, keep the tab open and export your edits. When offered,
**Save in this tab only** is an explicit temporary choice. It leaves durable
storage unchanged. Closing the tab loses those Saves unless you export or
keep them. Private versions cannot be captured or included in backups in
this mode.

To **Return to durable saving**, resolve outstanding edits, review both
copies, and export the tab's workspace if needed. **Discard tab-only Saves**
reloads durable content. **Keep this tab's workspace** uses replacement.
If that displaces an older retained snapshot, export it or explicitly
continue without exporting. If storage cannot open, export the tab's saved
workspace from Data before leaving.

## Back up saved work

Under **Settings › Data › Workspace › Backups**, choose **Download backup**.

| Choice                           | Included                                                                           | File limit |
| -------------------------------- | ---------------------------------------------------------------------------------- | ---------- |
| **Workspace only**               | Saved career details, resumes, presets, and workspace settings                     | 4 MiB      |
| **Workspace + private versions** | The same workspace plus all active private versions, their PDFs, titles, and notes | 72 MiB     |

Neither includes the previous workspace, public URLs, device preferences,
unsaved drafts, or [AI suggestions you have not saved](career-details-ai.md#review).
A PDF download is separate. Treat backup and recovery
files as private. Keep copies somewhere safe before clearing site data.
The workspace itself is limited to 4 MiB. File metadata can push a workspace-only
export over its separate limit. See [capacity](../reference/architecture.md#capacity-and-measurement)
and [backup limits](../reference/recovery-files.md#backup-with-versions).

## Replace or restore a workspace

Under Backups, choose a file in **Import backup** or drop it there. Review the filename, incoming and
outgoing resumes, and counts of private versions and affected shares. A
workspace-only file starts with **no private versions**. A backup with
versions imports every version in the file. Imported copies are unshared.

**Replacement takes the place of the entire workspace.** Confirm only
after reviewing the one previous copy that will be kept and any older copy
that will be lost. The outgoing workspace keeps its versions and live version
shares. Discarding an older copy ends those shares. Replacement and rollback
both revoke all [AI review links](resume-review.md#use-a-review-link) and delete
suggestions and [Career details sent to connected AI apps](career-details-ai.md#use-a-connected-ai).
Draft recovery remains separate and workspace Undo history starts over.

After replacement, Settings closes. **Undo** on the **Workspace replaced**
notification immediately restores the previous saved copy. After a reload,
use **Settings › Data › Workspace › Undo replacement** to review and restore
it while available. Restoration swaps the two copies, including their
versions and shares. Replacing again discards the older copy.

### Copy guest work into an account

Sign in from the same browser and site where the guest workspace is saved.
In **Settings › Account**, choose **Review guest workspace import**. Confirm
the replacement to copy the guest workspace and its active private versions
into your account. Your outgoing account workspace becomes the previous
copy. Guest data stays in the browser. Export guest drafts separately.

### Check compatibility

Use workspace schema 2, recovery format 1, and the complete
`yabuki-reference@2.0.0` template and layout, even for empty workspaces.
Earlier templates (including `1.0.3`) and incomplete layouts are rejected
without conversion or writes. Older builds may reject newer fields such as
internal names, icons, language evidence, test results, arrangements, links,
weights, header and date controls, filenames, titles, and notes.

Resume starters have been retired. An empty `starters` list is accepted and
omitted on export. Saved starters, copied starter field defaults, created-section
records, and recovery files with starter drafts are rejected. If stored data
cannot be opened, download its JSON from the blocked screen before considering
deletion. See [unsupported formats](../reference/recovery-files.md#unsupported-formats).

## Delete workspace data or an account

**Both actions are permanent.** Download backups and export drafts first.
Neither Undo nor the previous workspace can restore deleted data. Files
already downloaded remain with their recipients.

- **Settings › Data › Delete workspace data** starts fresh after you hold
  the confirmation button for two seconds. It removes saved and archived
  content, both version collections, the previous workspace, open and stored
  drafts, recovery, and history. Guests clear only this site's guest workspace
  in this browser. Account owners stay signed in, but version shares, review
  links, and legacy URLs including pinned PDFs stop working. Reviews and Career
  details sent to connected AI apps are deleted with their suggestions, while the apps stay connected. Other devices
  stop saving to the old workspace and clear its local recovery when they
  next reconcile. Offline devices retain it until then. Import a backup to
  recover saved content. If confirmation is interrupted, use **Check status**
  before deciding whether to retry or keep the workspace.
- **Settings › Account** lets you delete the account after resolving
  unconfirmed work. Sign in again if requested, review the list, and hold
  **Hold to delete** for two seconds. This also removes account workspaces,
  private versions, public and review links, connected AI apps with what
  you sent and received, connected sign-in methods, and sessions. The separate guest workspace remains.

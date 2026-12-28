# Keep and share versions

Capture a version when you want to remember exactly what you sent.
A version preserves saved content, wording, layout, and the original PDF.
Later edits leave it unchanged. Guests keep versions in this browser.
Signed-in users keep them in their account.

## Capture a private version

1. Open the resume's **Versions** view. Resolve open drafts first. Save
   changes you want to include and discard only those you can lose.
2. Choose **Create version**. The saved resume must print a summary or
   a section with entries and have no blocking [PDF issues](layout-and-pdfs.md#resolve-pdf-issues).
   Check the reason shown when capture is unavailable. You need durable
   storage. Manual preview can prepare the saved PDF on demand.
3. Keep the suggested **Version title** (resume name and today's date) or
   enter your own, then confirm. A failed attempt keeps your title. On
   success the dialog closes and Verso confirms the capture.

The editable resume stays unchanged and private. **Overview** shows the
count and latest capture date. **Versions** lists newest first.

### Record an application

Use **Rename** for a private title such as “Platform engineer, first round”.
Older untitled versions show the capture date until renamed. Use **Add note**
for the first note. After that, open the note count to read, edit, delete,
or add notes, newest first. **Application details** can include organization,
role, and the date you used the resume. Include text, an organization, or a
role along with the date.

Titles and notes stay out of the PDF, filename, share link, and workspace
Undo. They are included in a backup with private versions.

## Inspect and compare

**Preview PDF** opens the stored file even if the editable resume can no
longer generate a PDF. Use **Compare** for two captures of the same resume,
or **Compare with current saved resume** to see what has changed since a
submission. A single capture compares with the current resume.

Check **Content** for wording, selection, and order changes. **PDFs** uses
the stored files for versions and prepares the current saved PDF when needed.
If the current PDF is blocked you can still compare content. Drafts stay out
of both views. To compare different resumes, use [Compare resumes](resumes.md#compare-saved-resumes).

## Download a version

**Download PDF** uses the [saved filename](layout-and-pdfs.md#download-and-name-a-pdf)
at capture, even after a rename. To date all private downloads for this
resume, enable **Add capture date to version downloads** in **Edit properties**
and Save. Verso adds the capture's UTC date, for example
`Douglas-Yabuki-Resume-2026-12-24.pdf`. This may differ from your local date
or the application date in your notes.

## Share one PDF

Signed in, choose **Share PDF** on the version row. Inspect the actual file,
including contact information, links, and PDF properties. Confirm to create
an unlisted public URL at `/pdf/v/…`. **Anyone with the URL can download
the PDF** as `resume.pdf` without signing in. The link gives no access to
your notes, version history, or later Saves.

- **Copy link** copies the same URL. Each version has at most one share.
  To send an update, capture and share a new version.
- The row counts requests that retrieved the PDF, including your own,
  repeat visits, and automated requests. Reopen Versions or return to the
  editor tab with Versions open to refresh the count.
- **Stop sharing** on the row or in Settings › Public PDFs ends the link.
  Sharing again gives a new URL with zero views. You cannot retrieve copies
  already downloaded.

For suggestions from an AI, use a [review link](resume-review.md#use-a-review-link)
instead. That temporary link includes review JSON and may include a PDF.
A version share serves only the captured PDF and has no 24-hour expiry.

### Manage legacy public links

Settings › Public PDFs also lists legacy links and shows whether their PDFs
come from the current, previous, discarded, mixed, or unverifiable workspaces.
Existing latest and numbered URLs keep serving their stored PDFs.
Publishing new PDFs to them, changing the latest PDF, and automatic publishing
have ended. Revoke or delete a non-latest release individually. Use **Revoke
link** to remove the whole link, including latest and pinned URLs. Revoked
releases cannot be restored.

## Delete a version or resume

**Delete version** permanently removes that capture and its notes and stops
its public link. **Delete resume** reviews the private versions and public
URLs it will remove. Legacy links stay live unless every PDF they still
serve is verified to belong to this resume in this workspace. Check Settings
for links that remain. Related AI review links end too, and reviews sent to a
connected AI are deleted with their suggestions.

Undo can restore a deleted resume and its private versions **unshared** only
while the deleting tab retains the history step and the data is still
available. Check the warning when the deletion exceeds the 32 MiB history
budget. Undo or Redo that would remove a resume may require another review.
Revoked URLs stay revoked.

[Workspace replacement](workspace-and-data.md#replace-or-restore-a-workspace)
keeps shares live with the previous workspace. Discarding that copy ends
its version shares. Workspace data deletion and account deletion remove
both collections and their public links.

## Check capacity before capture

| Limit                     | Maximum                                                        |
| ------------------------- | -------------------------------------------------------------- |
| Versions                  | 20 per resume, 100 per workspace collection                    |
| Snapshot and PDF          | 4 MiB each, 50 MiB combined across the collection              |
| Title, organization, role | 120 characters each                                            |
| Notes                     | 50 per version, 4,000 characters of text each                  |
| Titles and notes together | 512 KiB per collection                                         |
| Shared versions           | 10 per account across current and previous workspaces combined |

A failed capture leaves older versions in place. Before making room, consider
a [backup with private versions](workspace-and-data.md#back-up-saved-work).

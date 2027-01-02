# Manage Career details with your AI

Let an AI you already use build, correct, or translate your
[Career details](career-details.md). It can turn an old resume or notes into
records, interview you about what is missing, or add another language to what
you have. You review every suggestion and **Save** the ones you want. This does
not need an account or a resume. To tailor one resume to a job, use
[Review with your AI](resume-review.md) instead.

Choose **AI** › **Manage Career details with your AI** in the left rail. On
phones, the AI button is at the bottom of the sidebar. You can also choose
**Manage with your AI** in the actions of **Career details** or of one section.
From a section, only that section is shared at first.

The dialog has four steps:

1. **Choose what to share.** Say what your AI should do and what it receives.
2. **Give it to your AI.** Copy the text, download files, or send it to a
   connected app.
3. **Add suggestions.** Paste what your AI returned or choose the file.
4. **Review.** Select, edit, or skip suggestions, then prepare one update.

## Choose what to share

Select one or more goals: **Add information**, **Improve and correct**, or
**Translate**. To translate, name the language in your AI if it is not one of
your content languages yet.

Then choose what your AI receives:

- **Career details I choose** is needed to correct or translate existing records.
  Active sections, their entries, and the summary are selected at first. Use
  **Choose entries** to leave some out.
- **Nothing I saved** gives your AI only your content languages. It can add
  records but cannot change any.

**Contact details** are off by default. Without them, your AI learns only which
contact fields are filled in, not their values. Turn them on if you want
your name, contact information, or profile links corrected. Free text such as
achievements can still identify you. **Include archived records** is also off.

Open **See exactly what is shared** to read the file before it leaves Verso.

## Give it to your AI

Choose **Copy instructions and details** and paste the text into a new
conversation, or download both files and attach them. If the text is too long to
paste, Verso offers only the files. Attach an old resume, notes, or
certificates in the same conversation if you have them.

Verso prepares all of this in your browser and its servers do not receive it. The
provider of your AI does, so check that provider's privacy settings first.

Your AI is told to ask you questions, never to invent facts, and to put anything
you have not confirmed under questions. Check its facts anyway. When you finish,
it returns a block of JSON.

### Use a connected AI

Signed-in users can send the details to a
[connected AI app](resume-review.md#send-to-a-connected-ai) and get suggestions
back without copying anything. This appears when your Verso host has turned it on.

1. Connect the app and select **Career details** when Verso asks what the app can
   use. It starts unselected.
2. Choose **Send to** followed by the app's name and check the confirmation.
3. Copy the short message Verso shows and paste it into your AI.
4. When suggestions arrive, the **AI** button shows a dot. Open them from its menu
   or from **Settings › AI › Career details**.

An app you connected earlier keeps the permissions it had. If Verso says it **can
use resume reviews only**, reconnect Verso in that app's own settings and select
**Career details**.

You can also start in your AI: ask it to use Verso to add your career
information. It can suggest new records right away. To change or translate
existing ones, it needs details that you send from Verso.

Only the app you chose can read what you sent, for 24 hours. It never sees later
changes. Sending again in the same conversation replaces the earlier copy.
Suggestions are kept for 7 days after they arrive. You can keep 20 open shares
and 20 sets of suggestions. Use **Remove** in **Settings › AI › Career details**
to end either sooner. Verso cannot recall what an app already read.

## Add suggestions

Paste the JSON, with or without a code fence around it, or choose the file. A file can
hold up to 1 MiB and 500 suggestions. Ask your AI to split a longer history into several
sets, and add them one at a time. Adding the same set twice does not create
records twice. A corrected set replaces the earlier one and keeps your choices
for suggestions that did not change.

Suggestions made for another workspace can only add records. Check those for
duplicates.

## Review

Suggestions are grouped by section and entry, with filters for **Additions**,
**Changes**, and **Needs attention**. A change shows the saved value beside the
suggested one with your AI's reason and source. Dates, links, and other shared
facts apply to every language.

Select what you want, use **Edit text** to correct wording, or **Skip** the rest.
Selecting an item also selects the new entry or section it belongs to. **Select
all ready** leaves out possible duplicates, outdated suggestions, and changes to
existing facts, so you decide those one by one.

| Label              | What to do                                                                                                |
| ------------------ | --------------------------------------------------------------------------------------------------------- |
| Possible duplicate | Open the existing record and compare. Then choose **Add anyway** or **Skip**. Verso never merges records. |
| Changed since      | You changed the value after your AI read it. **Replace the saved value** accepts the suggestion anyway.   |
| Has unsaved edits  | Save or cancel the open edits to that record first.                                                       |
| Archived           | Restore the record before you apply the suggestion.                                                       |
| Not found          | The record was deleted or was not shared. Skip the suggestion.                                            |
| Invalid            | Read the reason and ask your AI for a corrected set. Other suggestions still work.                        |

**Questions and notes** lists what your AI could not confirm, duplicates it noticed,
and recommendations. Archiving, deleting, moving, and reordering are yours to do in
the editors.

Your progress stays in this browser, also after a reload. It is not in backups or on
your other devices, and signing in does not copy it to your account. If the browser
cannot store it, Verso says so, and reloading loses it.

## Save the update

1. Choose **Prepare update**. The selected suggestions become one unsaved **Career
   update**. If it is too large for one Save, select fewer and continue with the rest
   afterward.
2. Check each record. Choose **Edit** to change it or **Remove from update** to leave
   it out. The page lists every resume the update changes.
3. Choose **Save**. All records are saved together or none are. **Undo** reverses the
   whole update.
4. Choose **Continue reviewing** if suggestions are left.

New records are not added to existing resumes. Select them in
[Content & order](resumes.md#choose-what-prints). One exception is a new profile link,
which appears on resumes that show all contact details. The impact list names them.
Resumes keep their own wording, order, and layout. Captured versions and shared PDFs do
not change.

If a record changed in another tab, nothing is saved and your update is kept. Compare
the versions, or remove that record to save the rest.

Undo archives added records and deactivates added languages instead of deleting them.
If you add the same suggestions again, Verso marks those records as already added.
Restore them in their editors.

## Remove suggestions

Choose **Remove** beside a set in **Add suggestions**. Saved details and an unsaved
Career update stay. Replacing or deleting the workspace removes all suggestions and
everything you sent to connected apps.

"use client";

import { Pencil, Plus, Trash2 } from "lucide-react";
import {
  type ReactNode,
  type SyntheticEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { versionDate, versionTitle } from "@/components/career/resume-versions";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DisclosureChevron,
  DisclosureGuide,
  DisclosureLabel,
  disclosureTriggerClassName,
} from "@/components/ui/disclosure";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { QuickActionsMenu } from "@/components/ui/quick-actions";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import {
  NOTE_LIMIT,
  versionNoteContent,
  versionNoteProblem,
} from "@/lib/career/version-details";
import { errorMessage } from "@/lib/error-message";
import type { CareerController } from "@/stores/career/controller";
import {
  VERSION_DETAIL_LIMITS,
  type VersionDetails as Details,
  type VersionListItem,
  type VersionNote,
  type VersionNoteContent,
} from "@/types-and-constants/versions";

type NoteFields = Required<VersionNoteContent>;

/** Open form: the edited note's reviewed revision, or null for a new note. */
type NoteDraft = {
  noteId: string;
  revision: number | null;
  initial: NoteFields;
  fields: NoteFields;
};

const noteFields = (note?: VersionNoteContent): NoteFields => ({
  body: note?.body ?? "",
  organization: note?.organization ?? "",
  role: note?.role ?? "",
  usedOn: note?.usedOn ?? "",
});

const startDraft = (note?: VersionNote): NoteDraft => ({
  noteId: note?.noteId ?? crypto.randomUUID(),
  revision: note?.revision ?? null,
  initial: noteFields(note),
  fields: noteFields(note),
});

const sameFields = (a: NoteFields, b: NoteFields) =>
  (Object.keys(a) as (keyof NoteFields)[]).every((key) => a[key] === b[key]);

/** Calendar date in the browser's locale, without a time zone shift. */
const calendarDate = (value: string) =>
  new Date(`${value}T00:00:00`).toLocaleDateString(undefined, {
    dateStyle: "medium",
  });

const addedDate = (value: string) =>
  new Date(value).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });

const applicationName = ({ organization, role }: VersionNoteContent) =>
  [organization, role].filter(Boolean).join(" · ");

function NoteText({ note }: { note: VersionNote }) {
  const application = applicationName(note);
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      {application && (
        <p dir="auto" className="font-medium wrap-anywhere">
          {application}
        </p>
      )}
      {note.body && (
        <p dir="auto" className="wrap-anywhere whitespace-pre-wrap">
          {note.body}
        </p>
      )}
      <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
        {note.usedOn && (
          <span>
            Used on{" "}
            <time dateTime={note.usedOn}>{calendarDate(note.usedOn)}</time>
          </span>
        )}
        <span>
          Added{" "}
          <time dateTime={note.createdAt}>{addedDate(note.createdAt)}</time>
        </span>
      </p>
    </div>
  );
}

/** Scrolls between the dialog's header and footer without clipping focus rings. */
const scrollAreaClassName =
  "-mx-4 -my-1 flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain px-4 py-1";

function NoteForm({
  draft,
  saved,
  deleted,
  busy,
  disabled,
  error,
  notices,
  onChange,
  onSave,
  onCancel,
}: {
  draft: NoteDraft;
  /** Newer saved note that this draft would replace. */
  saved?: VersionNote;
  deleted: boolean;
  busy: boolean;
  disabled: boolean;
  error: string;
  notices: ReactNode;
  onChange: (fields: NoteFields) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const id = useId();
  const { fields, initial } = draft;
  const [application, setApplication] = useState(
    Boolean(initial.organization || initial.role || initial.usedOn),
  );
  const field = (name: keyof NoteFields) => ({
    id: `${id}-${name}`,
    value: fields[name],
    readOnly: busy,
    onChange: ({
      target,
    }: {
      target: HTMLInputElement | HTMLTextAreaElement;
    }) => onChange({ ...fields, [name]: target.value }),
  });
  return (
    <form
      className="flex min-h-0 flex-col gap-4"
      onSubmit={(event: SyntheticEvent) => {
        event.preventDefault();
        onSave();
      }}
    >
      <div className={scrollAreaClassName}>
        {notices}
        <FieldGroup className="gap-4">
          {(saved || deleted) && (
            <Alert>
              <AlertTitle>
                {deleted
                  ? "This note was deleted elsewhere"
                  : "The saved note changed elsewhere"}
              </AlertTitle>
              <AlertDescription>
                {deleted
                  ? "Save adds your text as a new note. Cancel keeps it deleted."
                  : "Save replaces the note below. Cancel keeps it."}
                {saved && <NoteText note={saved} />}
              </AlertDescription>
            </Alert>
          )}
          <Field>
            <FieldLabel htmlFor={`${id}-body`}>Note</FieldLabel>
            <Textarea
              {...field("body")}
              data-note-body
              dir="auto"
              maxLength={VERSION_DETAIL_LIMITS.note}
              className="max-h-80 min-h-24"
              aria-invalid={Boolean(error)}
              aria-describedby={error ? `${id}-error` : undefined}
            />
          </Field>
          <Collapsible open={application} onOpenChange={setApplication}>
            <CollapsibleTrigger
              render={<Button variant="ghost" size="sm" />}
              className={disclosureTriggerClassName}
            >
              <DisclosureChevron />
              <DisclosureLabel>Application details</DisclosureLabel>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <DisclosureGuide>
                <FieldGroup className="gap-4">
                  <Field>
                    <FieldLabel htmlFor={`${id}-organization`}>
                      Organization
                    </FieldLabel>
                    <Input
                      {...field("organization")}
                      maxLength={VERSION_DETAIL_LIMITS.organization}
                      autoComplete="off"
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor={`${id}-role`}>Role</FieldLabel>
                    <Input
                      {...field("role")}
                      maxLength={VERSION_DETAIL_LIMITS.role}
                      autoComplete="off"
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor={`${id}-usedOn`}>Used on</FieldLabel>
                    <Input {...field("usedOn")} type="date" max="9999-12-31" />
                  </Field>
                </FieldGroup>
              </DisclosureGuide>
            </CollapsibleContent>
          </Collapsible>
        </FieldGroup>
      </div>
      {error && (
        <FieldError id={`${id}-error`} className="wrap-anywhere">
          {error}
        </FieldError>
      )}
      <DialogFooter>
        <Button variant="outline" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || disabled} aria-busy={busy}>
          {busy ? "Saving…" : "Save"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Read and edit one version's private notes in a centered dialog.
 * It shows either the notes or one note's form. Mount it with a new key each time it
 * opens. A version without notes opens on the form, which closes the dialog when done.
 * @param props Version owner, the listed version, whether that version is gone, visibility, and focus return.
 * @returns The dialog. Closing it with an unsaved note asks first.
 * @example <VersionDetails key={session} controller={controller} version={version} missing={false} open onClose={close} finalFocus={focus} />
 */
export function VersionDetails({
  controller,
  version,
  missing,
  open,
  onClose,
  finalFocus,
}: {
  controller: CareerController;
  version: VersionListItem;
  missing: boolean;
  open: boolean;
  onClose: () => void;
  finalFocus: () => HTMLElement | null;
}) {
  const [details, setDetails] = useState<Details | null>(null);
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  /** Opened to add the first note, so there is no list to return to. */
  const [adding] = useState(!version.noteCount);
  const [draft, setDraft] = useState<NoteDraft | null>(() =>
    adding ? startDraft() : null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [leaving, setLeaving] = useState(false);
  const [removal, setRemoval] = useState<{
    note: VersionNote;
    open: boolean;
    busy: boolean;
    error: string;
  } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const content = useRef<HTMLDivElement>(null);
  /** Selector to focus once the next render has placed it. */
  const focus = useRef("");
  const afterRemoval = useRef("");
  const find = (selector: string) =>
    content.current?.querySelector<HTMLElement>(selector) ?? heading.current;
  const noteActions = (noteId: string) =>
    `[data-note-actions="${CSS.escape(noteId)}"]`;

  useLayoutEffect(() => {
    if (!focus.current) return;
    find(focus.current)?.focus();
    focus.current = "";
  });

  const stale = !details || version.detailRevision > details.revision;
  const adopt = (next: Details) =>
    setDetails((current) =>
      current && current.revision > next.revision ? current : next,
    );
  useEffect(() => {
    if (!open || missing || !stale) return;
    let current = true;
    controller.versionDetails(version).then(
      (next) => {
        if (!current) return;
        adopt(next);
        setLoadError("");
      },
      (failure: unknown) => {
        if (current) setLoadError(errorMessage(failure));
      },
    );
    return () => {
      current = false;
    };
  }, [attempt, controller, missing, open, stale, version]);

  const notes = details?.notes ?? [];
  const edited =
    draft && draft.revision !== null
      ? notes.find(({ noteId }) => noteId === draft.noteId)
      : undefined;
  const deleted = Boolean(
    draft && draft.revision !== null && details && !edited,
  );
  const changed =
    !busy &&
    draft &&
    edited &&
    edited.revision !== draft.revision &&
    !sameFields(
      noteFields(edited),
      noteFields(versionNoteContent(draft.fields)),
    )
      ? edited
      : undefined;
  const dirty = Boolean(draft && !sameFields(draft.fields, draft.initial));
  const full = notes.length >= VERSION_DETAIL_LIMITS.notes;

  const edit = (note?: VersionNote) => {
    setError("");
    setDraft(startDraft(note));
    focus.current = "[data-note-body]";
  };
  const stop = () => {
    if (adding && !notes.length) return onClose();
    focus.current = edited ? noteActions(edited.noteId) : "[data-add-note]";
    setDraft(null);
    setError("");
  };
  const close = () => {
    if (busy || removal?.busy) return;
    if (dirty) setLeaving(true);
    else onClose();
  };
  const save = async () => {
    if (!open || !draft || busy) return;
    const note = versionNoteContent(draft.fields);
    const problem = versionNoteProblem(note);
    if (problem) return setError(problem);
    const target = deleted
      ? { ...draft, noteId: crypto.randomUUID(), revision: null }
      : draft;
    setDraft(target);
    setBusy(true);
    setError("");
    const { noteId } = target;
    try {
      adopt(
        await controller.changeVersionDetails(
          version,
          target.revision === null
            ? { kind: "note-add", noteId, note }
            : {
                kind: "note-edit",
                noteId,
                note,
                revision: edited?.revision ?? target.revision,
              },
        ),
      );
      if (adding && target.revision === null && !notes.length) {
        onClose();
        toast.add({ type: "success", title: "Note added" });
        return;
      }
      setDraft(null);
      focus.current = noteActions(noteId);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  };
  const removed = removal
    ? (notes.find(({ noteId }) => noteId === removal.note.noteId) ??
      removal.note)
    : null;
  const remove = async () => {
    if (!removal || !removed || removal.busy) return;
    setRemoval({ ...removal, busy: true, error: "" });
    const index = notes.findIndex(({ noteId }) => noteId === removed.noteId);
    const neighbor = notes[index + 1] ?? notes[index - 1];
    try {
      adopt(
        await controller.changeVersionDetails(version, {
          kind: "note-delete",
          noteId: removed.noteId,
          revision: removed.revision,
        }),
      );
      afterRemoval.current = neighbor
        ? noteActions(neighbor.noteId)
        : "[data-add-note]";
      setRemoval({ note: removed, open: false, busy: false, error: "" });
    } catch (failure) {
      setRemoval({
        note: removed,
        open: true,
        busy: false,
        error: errorMessage(failure),
      });
    }
  };
  const notices = (
    <>
      {missing && (
        <Alert>
          <AlertTitle>This version is no longer available.</AlertTitle>
        </Alert>
      )}
      {!missing && loadError && stale && (
        <Alert variant="destructive">
          <AlertTitle>Notes could not be loaded</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-2">
            {loadError}
            <Button
              size="sm"
              variant="outline"
              onClick={() => setAttempt(attempt + 1)}
            >
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      )}
    </>
  );
  const title = versionTitle(version);
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent
        ref={content}
        className="flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] flex-col data-[size=default]:max-w-lg data-[size=default]:sm:max-w-lg"
        initialFocus={() => find("[data-note-body]")}
        finalFocus={finalFocus}
      >
        <DialogHeader className="shrink-0">
          <DialogTitle
            ref={heading}
            tabIndex={-1}
            className="focus-visible:outline-offset-2"
          >
            {!draft
              ? "Notes"
              : draft.revision === null
                ? "Add note"
                : "Edit note"}
          </DialogTitle>
          <DialogDescription className="wrap-anywhere">
            <bdi>{title}</bdi>, captured{" "}
            <time dateTime={version.capturedAt}>
              {versionDate(version.capturedAt)}
            </time>
            . Notes are private and never part of the resume or its PDF.
          </DialogDescription>
        </DialogHeader>
        {draft ? (
          <NoteForm
            draft={draft}
            saved={changed}
            deleted={deleted && !busy}
            busy={busy}
            disabled={missing}
            error={error}
            notices={notices}
            onChange={(fields) => setDraft({ ...draft, fields })}
            onSave={() => void save()}
            onCancel={stop}
          />
        ) : (
          <>
            <div className={scrollAreaClassName}>
              {notices}
              {!details && !loadError && !missing && (
                <p role="status" className="text-sm text-muted-foreground">
                  Loading notes…
                </p>
              )}
              {details && !notes.length && !missing && (
                <p className="text-sm text-muted-foreground">No notes yet.</p>
              )}
              {notes.length > 0 && (
                <ul aria-label="Notes" className="flex flex-col gap-3">
                  {notes.map((note) => (
                    <li key={note.noteId}>
                      <div
                        data-quick-actions-row
                        className="flex items-start gap-2 rounded-lg border p-3"
                      >
                        <NoteText note={note} />
                        <QuickActionsMenu
                          actions={[
                            {
                              key: "edit",
                              label: "Edit",
                              icon: Pencil,
                              disabled: missing,
                              onSelect: () => edit(note),
                            },
                            {
                              key: "delete",
                              label: "Delete",
                              icon: Trash2,
                              destructive: true,
                              disabled: busy || missing,
                              onSelect: () => {
                                afterRemoval.current = noteActions(note.noteId);
                                setRemoval({
                                  note,
                                  open: true,
                                  busy: false,
                                  error: "",
                                });
                              },
                            },
                          ]}
                          trigger={
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              className="shrink-0"
                              data-note-actions={note.noteId}
                              aria-label={`Actions for note${applicationName(note) ? ` about ${applicationName(note)}` : ""} added ${addedDate(note.createdAt)}`}
                            />
                          }
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <DialogFooter className="items-center">
              {full && (
                <span className="me-auto text-xs text-muted-foreground">
                  {NOTE_LIMIT}
                </span>
              )}
              <Button variant="outline" onClick={close}>
                Close
              </Button>
              {!missing && (
                <Button data-add-note disabled={full} onClick={() => edit()}>
                  <Plus aria-hidden="true" data-icon="inline-start" />
                  Add note
                </Button>
              )}
            </DialogFooter>
          </>
        )}
        <AlertDialog
          open={Boolean(removal?.open)}
          onOpenChange={(next) => {
            if (!next && removal && !removal.busy)
              setRemoval({ ...removal, open: false });
          }}
        >
          <AlertDialogContent
            className="max-h-[90dvh] max-w-[calc(100%-2rem)] overflow-y-auto sm:max-w-lg"
            finalFocus={() => find(afterRemoval.current || "[data-add-note]")}
          >
            <AlertDialogHeader>
              <AlertDialogTitle>Delete note?</AlertDialogTitle>
              <AlertDialogDescription>
                This note will be permanently deleted. The version and its PDF
                stay.
              </AlertDialogDescription>
            </AlertDialogHeader>
            {removed && (
              <div className="max-h-48 overflow-y-auto rounded-lg border p-3 text-sm">
                <NoteText note={removed} />
              </div>
            )}
            {removal?.error && (
              <p role="alert" className="text-sm">
                {removal.error}
              </p>
            )}
            <AlertDialogFooter>
              <Button
                variant="outline"
                disabled={removal?.busy}
                onClick={() =>
                  removal && setRemoval({ ...removal, open: false })
                }
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                disabled={removal?.busy}
                onClick={() => void remove()}
              >
                {removal?.busy ? "Deleting…" : "Delete note"}
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        <AlertDialog open={leaving} onOpenChange={setLeaving}>
          <AlertDialogContent finalFocus={() => find("[data-note-body]")}>
            <AlertDialogHeader>
              <AlertDialogTitle>Discard unsaved note?</AlertDialogTitle>
              <AlertDialogDescription>
                Your changes to this note have not been saved.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <Button variant="outline" onClick={() => setLeaving(false)}>
                Keep editing
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  setLeaving(false);
                  onClose();
                }}
              >
                Discard
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}

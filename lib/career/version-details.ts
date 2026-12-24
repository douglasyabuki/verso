import { z } from "zod";

import {
  VERSION_DETAIL_LIMITS,
  type VersionDetailChange,
  type VersionDetails,
  type VersionNote,
  type VersionNoteContent,
} from "@/types-and-constants/versions";

export const TITLE_CHANGED =
  "This title changed in another tab or on another device. Review the saved title, then save again.";
export const NOTE_CHANGED =
  "This note changed in another tab or on another device. Review the saved note, then try again.";
export const NOTE_DELETED =
  "This note was deleted in another tab or on another device.";
export const NOTE_LIMIT = `A version can have up to ${VERSION_DETAIL_LIMITS.notes} notes.`;
export const DETAILS_FULL =
  "This collection has reached the 512 KiB limit for version titles and notes. Shorten or delete a note first.";
export const VERSION_UNAVAILABLE = "This version is no longer available.";
export const VERSION_SCOPE_CHANGED =
  "This resume changed. Review its versions again.";

/** A rejected title or note change; nothing was stored. */
export class VersionDetailError extends Error {
  constructor(
    readonly code: "conflict" | "quota_exceeded",
    message: string,
  ) {
    super(message);
  }
}

/** Trim text and drop characters that database text cannot store.
 * @param value Entered text.
 * @returns {string} Trimmed text without NUL characters or lone surrogates.
 * @example storedText(" Applied ") // "Applied"
 */
function storedText(value: string): string {
  return value.replaceAll(String.fromCharCode(0), "").toWellFormed().trim();
}

/** Normalize one single-line field, such as a version title.
 * @param value Entered text.
 * @returns {string} Trimmed text on one line; empty when nothing was entered.
 * @example singleLine(" Product  Designer ") // "Product Designer"
 */
export function singleLine(value: string): string {
  return storedText(value).replace(/\s+/g, " ");
}

const line = (limit: number) =>
  z
    .string()
    .min(1)
    .max(limit)
    .refine((value) => singleLine(value) === value);

/** Normalized private title of one version. */
export const versionTitleSchema = line(VERSION_DETAIL_LIMITS.title);

const noteShape = {
  body: z
    .string()
    .max(VERSION_DETAIL_LIMITS.note)
    .refine((value) => storedText(value) === value),
  organization: line(VERSION_DETAIL_LIMITS.organization).optional(),
  role: line(VERSION_DETAIL_LIMITS.role).optional(),
  usedOn: z.iso.date().optional(),
};

/** Whether a note says anything: a date alone does not. */
const hasContent = ({ body, organization, role }: VersionNoteContent) =>
  Boolean(body || organization || role);

const noteContentSchema: z.ZodType<VersionNoteContent> = z
  .strictObject(noteShape)
  .refine(hasContent);

const recordRevision = z.number().int().positive().max(2_147_483_647);

/** Titles and notes packaged with one version. */
export const versionDetailsSchema: z.ZodType<VersionDetails> = z.strictObject({
  revision: recordRevision,
  title: versionTitleSchema.nullable(),
  titleRevision: z.number().int().nonnegative().max(2_147_483_647),
  notes: z
    .array(
      z
        .strictObject({
          noteId: z.uuid(),
          ...noteShape,
          createdAt: z.iso.datetime(),
          updatedAt: z.iso.datetime(),
          revision: recordRevision,
        })
        .refine(hasContent),
    )
    .max(VERSION_DETAIL_LIMITS.notes)
    .refine(
      (notes) =>
        new Set(notes.map(({ noteId }) => noteId)).size === notes.length,
    ),
});

/** One title or note change as a request carries it. */
export const versionDetailChangeSchema: z.ZodType<VersionDetailChange> =
  z.discriminatedUnion("kind", [
    z.strictObject({
      kind: z.literal("rename"),
      title: versionTitleSchema,
      revision: z.number().int().nonnegative(),
    }),
    z.strictObject({
      kind: z.literal("note-add"),
      noteId: z.uuid(),
      note: noteContentSchema,
    }),
    z.strictObject({
      kind: z.literal("note-edit"),
      noteId: z.uuid(),
      revision: recordRevision,
      note: noteContentSchema,
    }),
    z.strictObject({
      kind: z.literal("note-delete"),
      noteId: z.uuid(),
      revision: recordRevision,
    }),
  ]);

/** Details of a version that never had a title or note.
 * @returns {VersionDetails} Untitled details at revision 0.
 * @example emptyVersionDetails().notes // []
 */
export function emptyVersionDetails(): VersionDetails {
  return { revision: 0, title: null, titleRevision: 0, notes: [] };
}

/** Details stored with a new capture.
 * @param title Normalized title from the capture request.
 * @returns {VersionDetails} Details at their first revision, without notes.
 * @example capturedVersionDetails("Designer · Dec 23").titleRevision // 1
 */
export function capturedVersionDetails(title: string): VersionDetails {
  return { revision: 1, title, titleRevision: 1, notes: [] };
}

/** Measure the details one version adds to its collection's budget.
 * @param details Stored or packaged details, if any.
 * @returns {number} UTF-8 bytes of their JSON; 0 without details.
 * @example versionDetailsBytes(undefined) // 0
 */
export function versionDetailsBytes(
  details: VersionDetails | undefined,
): number {
  return details?.revision
    ? new TextEncoder().encode(JSON.stringify(details)).byteLength
    : 0;
}

/** Suggest a title for a new version, shortening a long resume name to fit.
 * @param resumeName Saved resume name.
 * @param date Capture day in local time.
 * @returns {string} Resume name and day in the browser's locale.
 * @example suggestedVersionTitle("Product Designer", new Date(2026, 11, 23)) // "Product Designer · Dec 23"
 */
export function suggestedVersionTitle(resumeName: string, date: Date): string {
  const suffix = ` · ${date.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
  const name = singleLine(resumeName) || "Untitled resume";
  const room = VERSION_DETAIL_LIMITS.title - suffix.length;
  if (name.length <= room) return name + suffix;
  // Whole code points, so a shortened emoji never leaves half a character.
  const points = [...name.slice(0, room)];
  while (points.join("").length > room - 1) points.pop();
  return singleLine(points.join("")) + "…" + suffix;
}

/** Turn composer fields into the content a note stores.
 * @param fields Entered text; empty optional fields are omitted.
 * @returns {VersionNoteContent} Normalized content, not yet checked.
 * @example versionNoteContent({ body: " Sent ", organization: "", role: "", usedOn: "" }) // { body: "Sent" }
 */
export function versionNoteContent(
  fields: Required<VersionNoteContent>,
): VersionNoteContent {
  const organization = singleLine(fields.organization);
  const role = singleLine(fields.role);
  return {
    body: storedText(fields.body),
    ...(organization ? { organization } : {}),
    ...(role ? { role } : {}),
    ...(fields.usedOn ? { usedOn: fields.usedOn } : {}),
  };
}

/** Explain why a note cannot be saved.
 * @param content Normalized content.
 * @returns {string | null} The reason, or null when the note is valid.
 * @example versionNoteProblem({ body: "" }) // "Enter a note, an organization, or a role."
 */
export function versionNoteProblem(content: VersionNoteContent): string | null {
  if (!hasContent(content)) return "Enter a note, an organization, or a role.";
  return noteContentSchema.safeParse(content).success
    ? null
    : "Check the length of each field and the date.";
}

/** Order notes newest first by when they were added. */
const newestFirst = (a: VersionNote, b: VersionNote) =>
  b.createdAt.localeCompare(a.createdAt) || b.noteId.localeCompare(a.noteId);

/** Apply one change to the details read inside the committing transaction.
 * Only the changed title or note is compared, so edits to different records never conflict.
 * @param details Stored details.
 * @param change Validated change with the revision its author saw.
 * @param now ISO time of the commit.
 * @returns {VersionDetails} Next details, or the same object when a deleted note is already gone. Throws `VersionDetailError` for a competing edit or a full version.
 * @example applyVersionDetailChange(details, { kind: "rename", title: "Final", revision: 1 }, now)
 */
export function applyVersionDetailChange(
  details: VersionDetails,
  change: VersionDetailChange,
  now: string,
): VersionDetails {
  const next = { ...details, revision: details.revision + 1 };
  if (change.kind === "rename") {
    if (change.revision !== details.titleRevision)
      throw new VersionDetailError("conflict", TITLE_CHANGED);
    return {
      ...next,
      title: change.title,
      titleRevision: details.titleRevision + 1,
    };
  }
  const { noteId } = change;
  const saved = details.notes.find((note) => note.noteId === noteId);
  const others = details.notes.filter((note) => note !== saved);
  if (change.kind === "note-add") {
    if (saved) throw new VersionDetailError("conflict", NOTE_CHANGED);
    if (others.length >= VERSION_DETAIL_LIMITS.notes)
      throw new VersionDetailError("quota_exceeded", NOTE_LIMIT);
    const note = {
      noteId,
      ...change.note,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    };
    return { ...next, notes: [note, ...others].sort(newestFirst) };
  }
  if (!saved) {
    if (change.kind === "note-delete") return details;
    throw new VersionDetailError("conflict", NOTE_DELETED);
  }
  if (saved.revision !== change.revision)
    throw new VersionDetailError("conflict", NOTE_CHANGED);
  if (change.kind === "note-delete") return { ...next, notes: others };
  const note = {
    noteId,
    ...change.note,
    createdAt: saved.createdAt,
    updatedAt: now,
    revision: saved.revision + 1,
  };
  return { ...next, notes: [note, ...others].sort(newestFirst) };
}

/** Enforce the collection's details budget; changes that free space always fit.
 * @param others Bytes used by the collection's other versions.
 * @param before This version's stored details.
 * @param after This version's next details.
 * @returns {void} No value. Throws `VersionDetailError` when growth exceeds the budget.
 * @example checkVersionDetailsBudget(0, details, next)
 */
export function checkVersionDetailsBudget(
  others: number,
  before: VersionDetails,
  after: VersionDetails,
): void {
  const bytes = versionDetailsBytes(after);
  if (
    bytes > versionDetailsBytes(before) &&
    others + bytes > VERSION_DETAIL_LIMITS.collectionBytes
  )
    throw new VersionDetailError("quota_exceeded", DETAILS_FULL);
}

/** Rebase a change onto an earlier change to the same record that has now committed.
 * @param earlier Confirmed change.
 * @param change Different change made while the earlier one was unanswered.
 * @returns {VersionDetailChange} Change expecting the earlier one's revision; a repeated addition becomes an edit.
 * @example followDetailChange(pending.change, { kind: "note-add", noteId, note })
 */
export function followDetailChange(
  earlier: VersionDetailChange,
  change: VersionDetailChange,
): VersionDetailChange {
  const committed = "revision" in earlier ? earlier.revision + 1 : 1;
  if (change.kind === "note-add")
    return { ...change, kind: "note-edit", revision: committed };
  return { ...change, revision: Math.max(change.revision, committed) };
}

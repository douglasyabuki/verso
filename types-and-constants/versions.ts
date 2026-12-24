export const VERSION_LIMITS = {
  perResume: 20,
  perCollection: 100,
  collectionBytes: 50 * 1024 * 1024,
  snapshotBytes: 4 * 1024 * 1024,
  pdfBytes: 4 * 1024 * 1024,
} as const;

/** Limits of private version titles and notes, in characters unless named otherwise. */
export const VERSION_DETAIL_LIMITS = {
  title: 120,
  /** Notes per version. */
  notes: 50,
  /** Text of one note. */
  note: 4_000,
  organization: 120,
  role: 120,
  /** Serialized titles and notes of one collection, in UTF-8 bytes. */
  collectionBytes: 512 * 1024,
} as const;

export type VersionRequest = Readonly<{
  operationId: string;
  collectionId: string;
  workspaceId: string;
  generation: number;
  revision: number;
  resumeId: string;
  snapshotSha256: string;
  pdfSha256: string;
  fingerprint: string;
  /** Initial private title; absent in requests prepared before titles existed. */
  title?: string;
  /** Reviewed PDF filename without `.pdf`; absent in requests and versions that predate it. */
  pdfBaseFilename?: string;
}>;

/** Resume lifetime that a version request or deletion was reviewed in. */
export type VersionScope = Pick<
  VersionRequest,
  "collectionId" | "workspaceId" | "generation" | "revision" | "resumeId"
>;

export type VersionDeleteRequest = VersionScope & { versionId: string };

/** Immutable description of one capture. Titles and notes are kept separately. */
export type VersionMetadata = Omit<VersionRequest, "operationId" | "title"> & {
  versionId: string;
  capturedAt: string;
  rendererId: string;
  snapshotBytes: number;
  pdfBytes: number;
};

/** What a user records in one private note. */
export type VersionNoteContent = {
  body: string;
  organization?: string;
  role?: string;
  /** Calendar date (`YYYY-MM-DD`) without a time zone. */
  usedOn?: string;
};

export type VersionNote = VersionNoteContent & {
  noteId: string;
  createdAt: string;
  updatedAt: string;
  /** Increments with each edit, to detect competing edits and deletions. */
  revision: number;
};

/** Private title and notes of one version, newest note first. */
export type VersionDetails = {
  /** Increments with every title or note change; 0 when nothing was ever stored. */
  revision: number;
  /** Null for a version captured before titles existed. */
  title: string | null;
  titleRevision: number;
  notes: VersionNote[];
};

/** Version list row: capture metadata with a summary of its private details. */
export type VersionListItem = VersionMetadata &
  Pick<VersionDetails, "title" | "titleRevision"> & {
    noteCount: number;
    /** `revision` of the full details, to notice when loaded notes are stale. */
    detailRevision: number;
  };

/** One title or note change with the record revision its author saw. */
export type VersionDetailChange =
  | { kind: "rename"; title: string; revision: number }
  | { kind: "note-add"; noteId: string; note: VersionNoteContent }
  | {
      kind: "note-edit";
      noteId: string;
      revision: number;
      note: VersionNoteContent;
    }
  | { kind: "note-delete"; noteId: string; revision: number };

/** Immutable change request; an unanswered one is retried unchanged. */
export type VersionDetailRequest = VersionDeleteRequest & {
  operationId: string;
  change: VersionDetailChange;
};

export type PreparedVersion = {
  readonly request: VersionRequest;
  readonly pdf: Blob;
  readonly snapshot: string;
};

export type VersionReceipt = { status: "committed" | "retired" | "unknown" };

/** Provisional ceiling of one Backup with versions file, including base64 PDFs. */
export const VERSION_BACKUP_BYTES = 72 * 1024 * 1024;

/** Portable description of one packaged version; the collection is assigned on import. */
export type VersionArchiveEntry = Omit<VersionMetadata, "collectionId"> & {
  /** Private title and notes; absent when the version has none. */
  details?: VersionDetails;
};

/** A validated version ready to adopt: original canonical snapshot text and PDF bytes. */
export type IncomingVersion = {
  readonly metadata: VersionArchiveEntry;
  readonly snapshot: string;
  readonly pdf: Blob;
};

/** Version IDs of the active and previous collections, sorted, as one review saw them. */
export type CollectionReview = {
  active: string[];
  previous: string[] | null;
  /** Accounts only: sorted IDs of the version shares in each slot. */
  shares?: { active: string[]; previous: string[] };
};

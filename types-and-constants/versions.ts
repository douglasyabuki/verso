export const VERSION_LIMITS = {
  perResume: 20,
  perCollection: 100,
  collectionBytes: 50 * 1024 * 1024,
  snapshotBytes: 4 * 1024 * 1024,
  pdfBytes: 4 * 1024 * 1024,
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
}>;

/** Resume lifetime that a version request or deletion was reviewed in. */
export type VersionScope = Pick<
  VersionRequest,
  "collectionId" | "workspaceId" | "generation" | "revision" | "resumeId"
>;

export type VersionDeleteRequest = VersionScope & { versionId: string };

export type VersionMetadata = Omit<VersionRequest, "operationId"> & {
  versionId: string;
  capturedAt: string;
  rendererId: string;
  snapshotBytes: number;
  pdfBytes: number;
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
export type VersionArchiveEntry = Omit<VersionMetadata, "collectionId">;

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

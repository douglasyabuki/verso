/** Retention quotas for public PDF releases. Reaching a cap refuses the new
 * release; nothing is pruned automatically, so pinned URLs never break silently. */
export const RELEASE_LIMITS = {
  /** Public links per account (one per resume). */
  links: 10,
  /** Retained releases per link, including revoked ones until deleted. */
  releasesPerLink: 25,
  /** Total stored PDF bytes per account. */
  accountBytes: 50 * 1024 * 1024,
  /** One released PDF; keeps the upload below Vercel's 4.5 MB request cap. */
  pdfBytes: 4 * 1024 * 1024,
} as const;

/** Active version shares per account, across the active and previous workspaces. */
export const VERSION_SHARE_LIMIT = 10;

/** Bounds of private review packages shared with an agent through a link. */
export const REVIEW_LINK_LIMITS = {
  /** Active links per account. */
  links: 10,
  /** How long a link and its files can be opened. */
  hours: 24,
  /** PDF and JSON together; also keeps each response below the hosting limit. */
  packageBytes: 4 * 1024 * 1024,
  /** Complete multipart request with metadata, below Vercel's default 4.5 MB. */
  requestBytes: 4 * 1024 * 1024 + 64 * 1024,
} as const;

/** Message for legacy publication and latest-pointer changes after the cutover. */
export const LEGACY_RELEASES_FROZEN =
  "Publishing to legacy public links has ended. Share a version from the resume's Overview instead. Existing links keep serving their current PDFs until you revoke them.";

/** Release API and public PDF routes. */
export const RELEASE_ROUTES = {
  releases: "/api/account/releases",
  shares: "/api/account/versions/shares",
  share: (shareId: string) =>
    `/api/account/versions/shares/${encodeURIComponent(shareId)}`,
  reviewLinks: "/api/account/review-links",
  reviewLink: (linkId: string) =>
    `/api/account/review-links/${encodeURIComponent(linkId)}`,
  review: (token: string) => `/review/${encodeURIComponent(token)}`,
  reviewJson: (token: string) =>
    `/review/${encodeURIComponent(token)}/review.json`,
  reviewPdf: (token: string) =>
    `/review/${encodeURIComponent(token)}/resume.pdf`,
  shared: (token: string) => `/pdf/v/${encodeURIComponent(token)}`,
  link: (linkId: string) =>
    `/api/account/releases/links/${encodeURIComponent(linkId)}`,
  release: (releaseId: string) =>
    `/api/account/releases/${encodeURIComponent(releaseId)}`,
  latest: (token: string) => `/pdf/${encodeURIComponent(token)}`,
  pinned: (token: string, number: number) =>
    `/pdf/${encodeURIComponent(token)}/${number}`,
} as const;

/** Metadata sent with one explicit or automatic release upload. The server
 * re-renders the resume from its committed account workspace and requires the
 * same generation and output fingerprint before storing the PDF. */
export type ReleaseRequestMetadata = {
  /** Stable ID reused by retries of this exact release. */
  operationId: string;
  resumeId: string;
  workspaceId: string;
  /** Committed revision the PDF was compiled from (embedded in PDF metadata). */
  revision: number;
  generation: number;
  /** Revision-independent output fingerprint of the compiled source. */
  fingerprint: string;
  /** Template identity reported by the compiler result. */
  templateId: string;
  /** Advance the link's latest URL to this release (default for explicit releases). */
  advance: boolean;
  /** Automatic releases skip storage when the latest release has identical output. */
  automatic: boolean;
  /** The authorizing account Save, independent of the PDF's revision. */
  saveOperationId?: string;
};

/** Stored release metadata; the PDF bytes are only served through public URLs. */
export type ReleaseSummary = {
  id: string;
  number: number;
  resumeId: string;
  revision: number;
  generation: number;
  fingerprint: string;
  locale: string;
  templateId: string;
  runtimeId: string;
  settingsSha256: string;
  sourceSha256: string;
  pdfSha256: string;
  bytes: number;
  fileName: string;
  revokedAt: string | null;
  createdAt: string;
};

/** Which workspace verifiably owns every PDF a legacy link still serves.
 * `current` and `previous` name the retained workspaces; `gone` is a collection
 * that is no longer kept; `mixed` spans collections; `unverified` includes a PDF
 * without authoritative provenance; `none` serves nothing. Only `current` links
 * can be revoked by Delete resume. */
export type LegacyProvenance =
  "current" | "previous" | "gone" | "mixed" | "unverified" | "none";

/** One legacy public link with its retained release history, newest first. */
export type PublicLinkSummary = {
  id: string;
  token: string;
  resumeId: string;
  /** Resume name when the link was created or last released. */
  resumeName: string;
  latestReleaseId: string | null;
  provenance: LegacyProvenance;
  createdAt: string;
  releases: ReleaseSummary[];
};

/** One live public URL for a stored version PDF. Its token never changes; revoking deletes it. */
export type VersionShareSummary = {
  id: string;
  token: string;
  collectionId: string;
  versionId: string;
  viewCount: number;
  resumeId: string;
  capturedAt: string;
  /** Whether the version belongs to the active or the previous workspace. */
  slot: "active" | "previous";
  createdAt: string;
};

/** One active review link. Its files never change; it ends at `expiresAt` or on revocation. */
export type ReviewLinkSummary = {
  id: string;
  token: string;
  resumeId: string;
  /** Resume name in the shared JSON. */
  resumeName: string;
  revision: number;
  /** Null for a JSON-only review. */
  pdfBytes: number | null;
  reviewBytes: number;
  createdAt: string;
  expiresAt: string;
};

/** Identity and digests of one review package. The files travel beside it. */
export type ReviewLinkRequest = {
  operationId: string;
  collectionId: string;
  workspaceId: string;
  generation: number;
  revision: number;
  resumeId: string;
  reviewSha256: string;
  /** Present together, and only when the review includes a PDF. */
  pdf?: { sha256: string; fingerprint: string };
};

/** Outcome of one create request. `linkId` is null when the link this request
 * created has expired or been revoked; sharing again needs a new request. */
export type ReviewLinkResponse = {
  list: ReleaseList;
  linkId: string | null;
  replayed: boolean;
};

/** All of an owner's public URLs plus quota usage. */
export type ReleaseList = {
  links: PublicLinkSummary[];
  shares: VersionShareSummary[];
  /** Links the server considers unexpired, oldest first. */
  reviewLinks: ReviewLinkSummary[];
  usage: { links: number; bytes: number; shares: number };
};

/** Share one stored version PDF; retries reuse the operation ID. */
export type ShareVersionRequest = {
  operationId: string;
  collectionId: string;
  versionId: string;
};

/** Outcome of one share request. `shareId` is null when the share this request
 * created has since been revoked; sharing again needs a new request. */
export type ShareVersionResponse = {
  list: ReleaseList;
  shareId: string | null;
  replayed: boolean;
};

/** Outcome of one release upload. */
export type CreateReleaseResponse = {
  list: ReleaseList;
  linkId: string;
  /** Stored (or replayed) release; for an unchanged automatic release, the current latest. */
  releaseId: string;
  /** A retry with the same operation ID returned the recorded release. */
  replayed: boolean;
  /** Automatic release found identical output already latest; nothing was stored. */
  unchanged: boolean;
};

/** Link-level actions. Legacy links are frozen, so the server refuses both. */
export type LinkAction =
  | { action: "set-latest"; releaseId: string }
  | { action: "auto-release"; enabled: boolean };

/** Release-level actions; deletion uses the DELETE method. Restoring a revoked legacy release is refused. */
export type ReleaseAction = { action: "revoke" } | { action: "restore" };

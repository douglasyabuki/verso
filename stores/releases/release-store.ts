import { sha256Hex } from "@/lib/career/output";
import {
  ACCOUNT_SESSION_HEADER,
  type AccountErrorCode,
} from "@/types-and-constants/account";
import {
  RELEASE_ROUTES,
  type ReleaseList,
  REVIEW_LINK_LIMITS,
  type ReviewLinkRequest,
  type ReviewLinkResponse,
  type ShareVersionResponse,
} from "@/types-and-constants/releases";
import type { VersionMetadata } from "@/types-and-constants/versions";

/** Observable release state for one signed-in owner. */
export type ReleaseStoreState = {
  list: ReleaseList | null;
  loading: boolean;
  /** Key of the action in flight (`share`, a share, link, or release ID), if any. */
  busy: string | null;
  /** Last failure, cleared by the next successful request. */
  error: string | null;
};

/** Typed release request failure. */
export class ReleaseError extends Error {
  constructor(
    readonly code: AccountErrorCode | "offline",
    message: string,
  ) {
    super(message);
    this.name = "ReleaseError";
  }
}

/** One review package to share: its saved identity and the exact files. */
export type ReviewLinkPackage = {
  scope: Omit<ReviewLinkRequest, "operationId" | "reviewSha256" | "pdf">;
  review: string;
  pdf?: { bytes: Uint8Array; fingerprint: string };
};

export type ReleaseStoreOptions = {
  fetch?: typeof fetch;
  onSessionInvalid?: () => void;
  createId?: () => string;
};

const OFFLINE =
  "Account storage did not answer. Nothing is shared until the server confirms it; retry to check again.";

/** Client store for one owner's version shares and legacy public links.
 * Requests carry the session-binding header; each share request is prepared once
 * with a stable operation ID that retries reuse, so an interrupted request never
 * creates two links. Prepared requests live in memory only: after a reload, the
 * refreshed list shows whether an interrupted share landed.
 * @param identity Session-derived owner and session ID.
 * @param options Optional fetch/ID factories for tests and a session-invalid callback.
 * @example const store = new ReleaseStore({ userId, sessionId }); await store.load();
 */
export class ReleaseStore {
  private state: ReleaseStoreState = {
    list: null,
    loading: false,
    busy: null,
    error: null,
  };
  private listeners = new Set<() => void>();
  private abort = new AbortController();
  private pendingLoad: Promise<ReleaseList> | null = null;
  private prepared = new Map<string, string>();
  /** Unanswered review uploads, kept whole so a retry sends the same request. */
  private preparedReviews = new Map<string, FormData>();
  private readonly fetcher: typeof fetch;
  private readonly createId: () => string;

  constructor(
    private readonly identity: { userId: string; sessionId: string },
    private readonly options: ReleaseStoreOptions = {},
  ) {
    this.fetcher = options.fetch ?? ((...args) => fetch(...args));
    this.createId = options.createId ?? (() => crypto.randomUUID());
  }

  /** Owner this store belongs to. */
  get userId() {
    return this.identity.userId;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = () => this.state;

  private publish(patch: Partial<ReleaseStoreState>) {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  private async request<T>(
    path: string,
    init: { method?: string; body?: BodyInit; json?: unknown } = {},
  ): Promise<T> {
    const signal = this.abort.signal;
    let response: Response;
    try {
      response = await this.fetcher(path, {
        method: init.method ?? "GET",
        credentials: "same-origin",
        cache: "no-store",
        signal,
        headers: {
          [ACCOUNT_SESSION_HEADER]: this.identity.sessionId,
          ...(init.json === undefined
            ? {}
            : { "content-type": "application/json" }),
        },
        body: init.json === undefined ? init.body : JSON.stringify(init.json),
      });
    } catch {
      throw new ReleaseError("offline", OFFLINE);
    }
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new ReleaseError("offline", OFFLINE);
    }
    if (signal.aborted) throw new ReleaseError("offline", OFFLINE);
    if (response.ok) return payload as T;
    const { code, message } = (payload ?? {}) as {
      code?: AccountErrorCode;
      message?: string;
    };
    if (code === "unauthorized" || code === "session_mismatch")
      this.options.onSessionInvalid?.();
    throw new ReleaseError(
      code ?? "offline",
      code === "unavailable" || !code
        ? OFFLINE
        : (message ?? "Release request rejected."),
    );
  }

  private async run<T>(
    busy: string,
    work: () => Promise<T>,
    adopt: (result: T) => ReleaseList,
  ): Promise<T> {
    const signal = this.abort.signal;
    this.pendingLoad = null;
    this.publish({ busy, loading: false, error: null });
    try {
      const result = await work();
      if (signal.aborted) throw new ReleaseError("offline", OFFLINE);
      this.pendingLoad = null;
      this.publish({
        list: adopt(result),
        busy: null,
        loading: false,
        error: null,
      });
      return result;
    } catch (error) {
      if (!signal.aborted)
        this.publish({ busy: null, error: (error as Error).message });
      throw error;
    }
  }

  /** Load links, release history, and usage, sharing an in-flight load by default.
   * @param options Set `supersede` after a workspace change to start a fresh request.
   * @returns {Promise<ReleaseList>} The list returned by the server.
   * @example await store.load()
   */
  async load({
    supersede = false,
  }: { supersede?: boolean } = {}): Promise<ReleaseList> {
    if (this.pendingLoad && !supersede) return this.pendingLoad;
    const request = this.request<ReleaseList>(RELEASE_ROUTES.releases);
    this.pendingLoad = request;
    this.publish({ loading: true, error: null });
    try {
      const list = await request;
      if (this.pendingLoad === request) {
        this.pendingLoad = null;
        this.publish({ list, loading: false });
      }
      return list;
    } catch (error) {
      if (this.pendingLoad === request) {
        this.pendingLoad = null;
        this.publish({ loading: false, error: (error as Error).message });
      }
      throw error;
    }
  }

  /** Share one stored version PDF. A retry of the same version reuses its operation ID
   * until the server answers, so a lost response is checked, never replayed blindly.
   * @param version Version in the active collection.
   * @returns {Promise<ShareVersionResponse>} Created or replayed share; `shareId` is null when it was revoked since.
   * @example await store.share(version)
   */
  async share(version: VersionMetadata): Promise<ShareVersionResponse> {
    const key = `${version.collectionId}/${version.versionId}`;
    let operationId = this.prepared.get(key);
    if (!operationId) {
      operationId = this.createId();
      this.prepared.set(key, operationId);
    }
    try {
      const result = await this.run(
        "share",
        () =>
          this.request<ShareVersionResponse>(RELEASE_ROUTES.shares, {
            method: "POST",
            json: {
              operationId,
              collectionId: version.collectionId,
              versionId: version.versionId,
            },
          }),
        (response) => response.list,
      );
      this.prepared.delete(key);
      return result;
    } catch (error) {
      if (!(error instanceof ReleaseError && error.code === "offline"))
        this.prepared.delete(key);
      throw error;
    }
  }

  /** Whether a share request for this version is waiting for a confirmed answer.
   * @param version Version being shared.
   * @returns {boolean} True after a request ended without an answer.
   * @example store.unconfirmed(version)
   */
  unconfirmed(version: VersionMetadata): boolean {
    return this.prepared.has(`${version.collectionId}/${version.versionId}`);
  }

  /** Revoke one version share; its URL stops working for good.
   * @param shareId Share identity.
   * @returns {Promise<ReleaseList>} Updated list.
   * @example await store.revokeShare(share.id)
   */
  revokeShare(shareId: string): Promise<ReleaseList> {
    return this.run(
      shareId,
      () =>
        this.request<ReleaseList>(RELEASE_ROUTES.share(shareId), {
          method: "DELETE",
        }),
      (list) => list,
    );
  }

  /** Share one review package. A retry with the same key resends the same request
   * until the server answers, so a lost response is checked, never replayed blindly.
   * @param key Identity of this exact package.
   * @param content Saved identity and files; ignored while a request for the key is unanswered.
   * @returns {Promise<ReviewLinkResponse>} Created or replayed link; `linkId` is null when it has expired or been revoked since.
   * @example await store.createReviewLink(key, { scope, review, pdf })
   */
  async createReviewLink(
    key: string,
    content: ReviewLinkPackage,
  ): Promise<ReviewLinkResponse> {
    try {
      const result = await this.run(
        "review-link",
        async () => {
          let body = this.preparedReviews.get(key);
          if (!body) {
            body = await this.reviewUpload(content);
            this.preparedReviews.set(key, body);
          }
          return this.request<ReviewLinkResponse>(RELEASE_ROUTES.reviewLinks, {
            method: "POST",
            body,
          });
        },
        (response) => response.list,
      );
      this.preparedReviews.delete(key);
      return result;
    } catch (error) {
      if (!(error instanceof ReleaseError && error.code === "offline"))
        this.preparedReviews.delete(key);
      throw error;
    }
  }

  private async reviewUpload({
    scope,
    review,
    pdf,
  }: ReviewLinkPackage): Promise<FormData> {
    const text = new TextEncoder().encode(review);
    if (
      text.byteLength + (pdf?.bytes.byteLength ?? 0) >
      REVIEW_LINK_LIMITS.packageBytes
    )
      throw new ReleaseError(
        "payload_too_large",
        "These files are too large for a review link. Download them and attach them to your AI.",
      );
    const request: ReviewLinkRequest = {
      ...scope,
      operationId: this.createId(),
      reviewSha256: await sha256Hex(text),
      ...(pdf && {
        pdf: {
          sha256: await sha256Hex(pdf.bytes),
          fingerprint: pdf.fingerprint,
        },
      }),
    };
    const form = new FormData();
    form.set("metadata", JSON.stringify(request));
    // A string field would have its line breaks rewritten in transit.
    form.set("review", new Blob([text]), "review.json");
    if (pdf)
      form.set("pdf", new Blob([new Uint8Array(pdf.bytes)]), "resume.pdf");
    return form;
  }

  /** Revoke one review link; its page and files stop working for good.
   * @param linkId Link identity.
   * @returns {Promise<ReleaseList>} Updated list.
   * @example await store.revokeReviewLink(link.id)
   */
  revokeReviewLink(linkId: string): Promise<ReleaseList> {
    return this.run(
      linkId,
      () =>
        this.request<ReleaseList>(RELEASE_ROUTES.reviewLink(linkId), {
          method: "DELETE",
        }),
      (list) => list,
    );
  }

  /** Revoke a link, deleting it with its releases.
   * @param linkId Link identity.
   * @returns {Promise<ReleaseList>} Updated list.
   * @example await store.revokeLink(link.id)
   */
  revokeLink(linkId: string): Promise<ReleaseList> {
    return this.run(
      linkId,
      () =>
        this.request<ReleaseList>(RELEASE_ROUTES.link(linkId), {
          method: "DELETE",
        }),
      (list) => list,
    );
  }

  /** Revoke one numbered legacy release.
   * @param releaseId Release identity.
   * @returns {Promise<ReleaseList>} Updated list.
   * @example await store.revokeRelease(release.id)
   */
  revokeRelease(releaseId: string): Promise<ReleaseList> {
    return this.run(
      releaseId,
      () =>
        this.request<ReleaseList>(RELEASE_ROUTES.release(releaseId), {
          method: "PATCH",
          json: { action: "revoke" },
        }),
      (list) => list,
    );
  }

  /** Permanently delete one release.
   * @param releaseId Release identity.
   * @returns {Promise<ReleaseList>} Updated list.
   * @example await store.deleteRelease(release.id)
   */
  deleteRelease(releaseId: string): Promise<ReleaseList> {
    return this.run(
      releaseId,
      () =>
        this.request<ReleaseList>(RELEASE_ROUTES.release(releaseId), {
          method: "DELETE",
        }),
      (list) => list,
    );
  }

  /** Forget prepared requests and reload the list after the workspace's data was deleted.
   * Every share, link and release was deleted with it; a prepared request would be rejected anyway.
   * @returns {Promise<void>} Completion of the reload; failures are kept in `error`.
   * @example await store.reset()
   */
  async reset(): Promise<void> {
    this.abort.abort();
    this.start();
    this.pendingLoad = null;
    this.prepared.clear();
    this.preparedReviews.clear();
    this.publish({ list: null, busy: null, loading: false, error: null });
    await this.load().catch(() => {});
  }

  /** Accept requests again after `dispose`. A store kept across an unmount and
   * remount, such as React Strict Mode's development remount, would otherwise
   * fail every later request at once and report it as unanswered.
   * @example store.start()
   */
  start() {
    if (this.abort.signal.aborted) this.abort = new AbortController();
  }

  /** Abort in-flight requests and drop listeners when the owner unmounts. */
  dispose() {
    this.abort.abort();
    this.pendingLoad = null;
    this.listeners.clear();
  }
}

import { sha256Hex } from "@/lib/career/output";
import {
  ownerRequest,
  OwnerRequestError,
} from "@/stores/account/owner-request";
import {
  AGENT_REVIEW_LIMITS,
  AGENT_REVIEW_ROUTES,
  type AgentConnections,
  type AgentReviewRequest,
  type AgentReviewResponse,
  type AgentReviewSummary,
  type AgentSuggestions,
  type CareerProposalSummary,
  type CareerShareRequest,
  type CareerShareResponse,
  type CareerShareSummary,
  type CareerSuggestions,
  type ReviewImage,
} from "@/types-and-constants/agent-review";

/** Observable connector state for one signed-in owner. */
export type AgentReviewState = {
  connections: AgentConnections | null;
  /** Key of the action in flight (`send`, or an app or review ID), if any. */
  busy: string | null;
  /** Last failed action or first load, cleared by the next successful one. */
  error: string | null;
};

/** One review to send: its saved identity and the exact files. */
export type AgentReviewPackage = {
  scope: Omit<AgentReviewRequest, "operationId" | "reviewSha256" | "pdf">;
  review: string;
  pdf: {
    fingerprint: string;
    images: (ReviewImage & { bytes: Uint8Array })[];
  } | null;
};

export type AgentReviewStoreOptions = {
  fetch?: typeof fetch;
  onSessionInvalid?: () => void;
  createId?: () => string;
};

const OFFLINE =
  "Account storage did not answer. Retry to check what happened before trying anything else.";

/** Apps often correct refused edits right after answering, so keep looking this long. */
const CORRECTION_MS = 600_000;

/** Whether suggestions for a review are likely to arrive soon.
 * @param review Listed review.
 * @param now Reference time in milliseconds.
 * @returns {boolean} True before expiry while there is no answer, or one that may still be corrected.
 * @example reviews.some((review) => awaitsAnswer(review))
 */
export function awaitsAnswer(
  { proposal, expiresAt }: AgentReviewSummary,
  now = Date.now(),
): boolean {
  return (
    Date.parse(expiresAt) > now &&
    (!proposal || Date.parse(proposal.receivedAt) > now - CORRECTION_MS)
  );
}

/** Reviews whose suggestions the user has not saved changes from yet.
 * @param connections Loaded list, or null before the first load.
 * @returns {AgentReviewSummary[]} Reviews to announce in the AI menu.
 * @example const ready = readySuggestions(state.connections)
 */
export function readySuggestions(
  connections: AgentConnections | null | undefined,
): AgentReviewSummary[] {
  return (
    connections?.reviews.filter(
      ({ proposal }) => proposal && !proposal.handled,
    ) ?? []
  );
}

/** Whether Career details suggestions are likely to arrive or be corrected soon.
 * @param connections Loaded list.
 * @param now Reference time in milliseconds.
 * @returns {boolean} True while an open share has no answer, or an answer is recent.
 * @example awaitsCareerAnswer(connections)
 */
export function awaitsCareerAnswer(
  { careerShares, careerProposals }: AgentConnections,
  now = Date.now(),
): boolean {
  return (
    careerShares.some(
      ({ handoffId, expiresAt }) =>
        Date.parse(expiresAt) > now &&
        !careerProposals.some((item) => item.handoffId === handoffId),
    ) ||
    careerProposals.some(
      ({ receivedAt }) => Date.parse(receivedAt) > now - CORRECTION_MS,
    )
  );
}

/** Client store for one owner's connected AI apps and the reviews sent to them.
 * Each send is prepared once with a stable operation ID that retries reuse, so an
 * interrupted request never sends a review twice. Prepared requests live in memory.
 * @param identity Session-derived owner session.
 * @param options Optional fetch/ID factories for tests and a session-invalid callback.
 * @example const store = new AgentReviewStore({ sessionId }); await store.load();
 */
export class AgentReviewStore {
  private state: AgentReviewState = {
    connections: null,
    busy: null,
    error: null,
  };
  private listeners = new Set<() => void>();
  private abort = new AbortController();
  private pendingLoad: Promise<AgentConnections> | null = null;
  private prepared = new Map<string, FormData>();
  private preparedShares = new Map<string, CareerShareRequest>();

  constructor(
    private readonly identity: { sessionId: string },
    private readonly options: AgentReviewStoreOptions = {},
  ) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = () => this.state;

  private publish(patch: Partial<AgentReviewState>) {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  private request<T>(
    path: string,
    init: { method?: string; body?: BodyInit; json?: unknown } = {},
  ) {
    return ownerRequest<T>(path, {
      ...init,
      sessionId: this.identity.sessionId,
      fetcher: this.options.fetch ?? ((...args) => fetch(...args)),
      signal: this.abort.signal,
      offline: OFFLINE,
      onSessionInvalid: this.options.onSessionInvalid,
    });
  }

  private async run<T>(
    busy: string,
    work: () => Promise<T>,
    adopt: (result: T) => AgentConnections,
  ): Promise<T> {
    const { signal } = this.abort;
    this.pendingLoad = null;
    this.publish({ busy, error: null });
    try {
      const result = await work();
      // A list requested before this change would undo it on screen.
      this.pendingLoad = null;
      this.publish({ connections: adopt(result), busy: null });
      return result;
    } catch (error) {
      if (!signal.aborted)
        this.publish({ busy: null, error: (error as Error).message });
      throw error;
    }
  }

  /** Load apps and reviews, sharing an in-flight load by default. A failure
   * keeps the last known list and is reported only when there is none.
   * @param options Set `supersede` after a workspace change to start a fresh request.
   * @returns {Promise<AgentConnections>} The list returned by the server.
   * @example await store.load()
   */
  async load({
    supersede = false,
  }: { supersede?: boolean } = {}): Promise<AgentConnections> {
    if (this.pendingLoad && !supersede) return this.pendingLoad;
    const request = this.request<AgentConnections>(AGENT_REVIEW_ROUTES.reviews);
    this.pendingLoad = request;
    try {
      const connections = await request;
      if (this.pendingLoad === request) {
        this.pendingLoad = null;
        this.publish({
          connections,
          ...(!this.state.connections && { error: null }),
        });
      }
      return connections;
    } catch (error) {
      if (this.pendingLoad === request) {
        this.pendingLoad = null;
        if (!this.state.connections)
          this.publish({ error: (error as Error).message });
      }
      throw error;
    }
  }

  /** Send one confirmed review. A retry with the same key resends the same request
   * until the server answers, so a lost response is checked, never replayed blindly.
   * @param key Identity of this exact package and app.
   * @param prepare Builds the package; not called while a request for the key is unanswered.
   * @returns {Promise<AgentReviewResponse>} Created or replayed review; `sentId` is null when it has ended since.
   * @example await store.send(key, async () => ({ scope, review, pdf: null }))
   */
  async send(
    key: string,
    prepare: () => Promise<AgentReviewPackage>,
  ): Promise<AgentReviewResponse> {
    try {
      const result = await this.run(
        "send",
        async () => {
          let body = this.prepared.get(key);
          if (!body) {
            body = await this.upload(await prepare());
            this.prepared.set(key, body);
          }
          return this.request<AgentReviewResponse>(
            AGENT_REVIEW_ROUTES.reviews,
            { method: "POST", body },
          );
        },
        (response) => response.connections,
      );
      this.prepared.delete(key);
      return result;
    } catch (error) {
      if (!(error instanceof OwnerRequestError && error.code === "offline"))
        this.prepared.delete(key);
      throw error;
    }
  }

  /** Send chosen Career details to one app. A retry with the same key resends the
   * same request until the server answers.
   * @param key Identity of this exact selection, revision, and app.
   * @param request Selection and saved identity without the operation ID.
   * @returns {Promise<CareerShareResponse>} Created or replayed share; `sentId` is null when it has ended since.
   * @example await store.sendCareer(key, request)
   */
  async sendCareer(
    key: string,
    request: Omit<CareerShareRequest, "operationId">,
  ): Promise<CareerShareResponse> {
    const json = this.preparedShares.get(key) ?? {
      ...request,
      operationId: (this.options.createId ?? (() => crypto.randomUUID()))(),
    };
    this.preparedShares.set(key, json);
    try {
      const result = await this.run(
        "send",
        () =>
          this.request<CareerShareResponse>(AGENT_REVIEW_ROUTES.careerShares, {
            method: "POST",
            json,
          }),
        (response) => response.connections,
      );
      this.preparedShares.delete(key);
      return result;
    } catch (error) {
      if (!(error instanceof OwnerRequestError && error.code === "offline"))
        this.preparedShares.delete(key);
      throw error;
    }
  }

  /** Read received Career details suggestions.
   * @param id Listed proposal.
   * @returns {Promise<CareerSuggestions>} Exact proposal text.
   * @example await store.careerSuggestions(proposal.id)
   */
  careerSuggestions(id: string): Promise<CareerSuggestions> {
    return this.request<CareerSuggestions>(
      AGENT_REVIEW_ROUTES.careerProposal(id),
    );
  }

  /** Mark Career details suggestions as used after the user saved changes from them.
   * @param id Received proposal.
   * @param version Version the changes came from; a newer one stays announced.
   * @returns {Promise<void>} Completion.
   * @example await store.markCareerHandled(received.id, received.number)
   */
  async markCareerHandled(id: string, version: number): Promise<void> {
    const connections = await this.request<AgentConnections>(
      `${AGENT_REVIEW_ROUTES.careerProposal(id)}?proposal=${version}`,
      { method: "PATCH" },
    );
    this.pendingLoad = null;
    this.publish({ connections });
  }

  /** Delete received Career details suggestions from the account.
   * @param proposal Proposal as listed; a newer version refuses it.
   * @returns {Promise<AgentConnections>} Updated list.
   * @example await store.removeCareerProposal(proposal)
   */
  removeCareerProposal({
    id,
    number,
  }: Pick<CareerProposalSummary, "id" | "number">): Promise<AgentConnections> {
    return this.run(
      id,
      () =>
        this.request<AgentConnections>(
          `${AGENT_REVIEW_ROUTES.careerProposal(id)}?proposal=${number}`,
          { method: "DELETE" },
        ),
      (connections) => connections,
    );
  }

  /** Stop an app from reading one share of Career details.
   * @param share Share as listed.
   * @returns {Promise<AgentConnections>} Updated list.
   * @example await store.removeCareerShare(share)
   */
  removeCareerShare({
    id,
  }: Pick<CareerShareSummary, "id">): Promise<AgentConnections> {
    return this.run(
      id,
      () =>
        this.request<AgentConnections>(AGENT_REVIEW_ROUTES.careerShare(id), {
          method: "DELETE",
        }),
      (connections) => connections,
    );
  }

  private async upload({
    scope,
    review,
    pdf,
  }: AgentReviewPackage): Promise<FormData> {
    const text = new TextEncoder().encode(review);
    const pages = (pdf?.images ?? []).map(({ bytes }) => bytes);
    if (
      pages.reduce((sum, page) => sum + page.byteLength, text.byteLength) >
      AGENT_REVIEW_LIMITS.packageBytes
    )
      throw new OwnerRequestError(
        "payload_too_large",
        "This review is too large to send. Download the files and attach them to your AI.",
      );
    const request: AgentReviewRequest = {
      ...scope,
      operationId: (this.options.createId ?? (() => crypto.randomUUID()))(),
      reviewSha256: await sha256Hex(text),
      pdf: pdf && {
        fingerprint: pdf.fingerprint,
        pages: await Promise.all(pages.map((page) => sha256Hex(page))),
        images: pdf.images.map(({ bytes, ...image }) => {
          void bytes;
          return image;
        }),
      },
    };
    const form = new FormData();
    form.set("metadata", JSON.stringify(request));
    // A string field would have its line breaks rewritten in transit.
    form.set("review", new Blob([text]), "review.json");
    pages.forEach((page, index) =>
      form.append(
        "page",
        new Blob([new Uint8Array(page)], { type: "image/png" }),
        `page-${index + 1}.png`,
      ),
    );
    return form;
  }

  /** Read received suggestions with the review they answer.
   * @param id Listed review.
   * @returns {Promise<AgentSuggestions>} Exact proposal and review JSON.
   * @example await store.suggestions(review.id)
   */
  suggestions(id: string): Promise<AgentSuggestions> {
    return this.request<AgentSuggestions>(AGENT_REVIEW_ROUTES.review(id));
  }

  /** Stop announcing suggestions after the user saved changes staged from them.
   * @param id Reviewed suggestions' review.
   * @param proposal Number of those suggestions; newer ones stay announced.
   * @returns {Promise<void>} Completion; a failure leaves them announced.
   * @example await store.markHandled(received.id, received.number)
   */
  async markHandled(id: string, proposal: number): Promise<void> {
    const connections = await this.request<AgentConnections>(
      `${AGENT_REVIEW_ROUTES.review(id)}?proposal=${proposal}`,
      { method: "PATCH" },
    );
    // A list requested before this change would undo it on screen.
    this.pendingLoad = null;
    this.publish({ connections });
  }

  /** Remove one review with the suggestions shown for it. Newer ones refuse it.
   * @param review Review as listed.
   * @returns {Promise<AgentConnections>} Updated list.
   * @example await store.remove(review)
   */
  remove({ id, proposal }: AgentReviewSummary): Promise<AgentConnections> {
    return this.run(
      id,
      () =>
        this.request<AgentConnections>(
          `${AGENT_REVIEW_ROUTES.review(id)}?proposal=${proposal?.number ?? 0}`,
          { method: "DELETE" },
        ),
      (connections) => connections,
    );
  }

  /** Disconnect one app; its next request is refused.
   * @param appId Listed connection.
   * @returns {Promise<AgentConnections>} Updated list.
   * @example await store.disconnect(app.id)
   */
  disconnect(appId: string): Promise<AgentConnections> {
    return this.run(
      appId,
      () =>
        this.request<AgentConnections>(AGENT_REVIEW_ROUTES.app(appId), {
          method: "DELETE",
        }),
      (connections) => connections,
    );
  }

  /** Forget prepared requests and reload after the workspace's data was deleted.
   * @returns {Promise<void>} Completion of the reload; failures are kept in `error`.
   * @example await store.reset()
   */
  async reset(): Promise<void> {
    this.abort.abort();
    this.start();
    this.pendingLoad = null;
    this.prepared.clear();
    this.preparedShares.clear();
    this.publish({ connections: null, busy: null, error: null });
    await this.load().catch(() => {});
  }

  /** Accept requests again after `dispose`, as in Strict Mode's development remount.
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

import {
  ACCOUNT_SESSION_HEADER,
  type AccountErrorCode,
} from "@/types-and-constants/account";

/** Typed failure of one owner request; `offline` means the server gave no answer. */
export class OwnerRequestError extends Error {
  constructor(
    readonly code: AccountErrorCode | "offline",
    message: string,
  ) {
    super(message);
    this.name = "OwnerRequestError";
  }
}

export type OwnerRequestOptions = {
  sessionId: string;
  fetcher: typeof fetch;
  signal: AbortSignal;
  method?: string;
  body?: BodyInit;
  json?: unknown;
  /** Message for a request whose outcome is unknown. */
  offline: string;
  onSessionInvalid?: () => void;
};

/** Send one account request bound to the mounted session.
 * @param path Same-origin route.
 * @param options Session, transport, body, and feedback for an unanswered request.
 * @returns Parsed response; throws `OwnerRequestError` for a refusal, an unreadable answer, or an aborted request.
 * @example await ownerRequest<ReleaseList>(RELEASE_ROUTES.releases, options)
 */
export async function ownerRequest<T>(
  path: string,
  {
    sessionId,
    fetcher,
    signal,
    method = "GET",
    body,
    json,
    offline,
    onSessionInvalid,
  }: OwnerRequestOptions,
): Promise<T> {
  let response: Response;
  let payload: unknown;
  try {
    response = await fetcher(path, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      signal,
      headers: {
        [ACCOUNT_SESSION_HEADER]: sessionId,
        ...(json === undefined ? {} : { "content-type": "application/json" }),
      },
      body: json === undefined ? body : JSON.stringify(json),
    });
    payload = await response.json();
  } catch {
    throw new OwnerRequestError("offline", offline);
  }
  if (signal.aborted) throw new OwnerRequestError("offline", offline);
  if (response.ok) return payload as T;
  const { code, message } = (payload ?? {}) as {
    code?: AccountErrorCode;
    message?: string;
  };
  if (code === "unauthorized" || code === "session_mismatch")
    onSessionInvalid?.();
  throw new OwnerRequestError(
    code ?? "offline",
    code === "unavailable" || !code
      ? offline
      : (message ?? "The request was rejected."),
  );
}

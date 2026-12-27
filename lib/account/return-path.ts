import { workspaceBasePath } from "@/lib/career/navigation";

/** Keep a sign-in return path same-origin and inside the workspace.
 * @param path Candidate path including query, usually an untrusted `next` parameter.
 * @returns {string} The path and query when it is a same-origin `/app` URL; otherwise `/app`.
 * @example safeReturnPath("/app/resumes?x=1") // "/app/resumes?x=1"
 */
export function safeReturnPath(path: string | null | undefined): string {
  if (
    typeof path !== "string" ||
    !path.startsWith("/") ||
    path.startsWith("//") ||
    path.includes("\\")
  )
    return workspaceBasePath;
  try {
    const url = new URL(path, "https://verso.invalid");
    const inside =
      url.pathname === workspaceBasePath ||
      url.pathname.startsWith(`${workspaceBasePath}/`);
    return url.origin === "https://verso.invalid" && inside
      ? `${url.pathname}${url.search}`
      : workspaceBasePath;
  } catch {
    return workspaceBasePath;
  }
}

/** Read the signed agent authorization that sent the user to an auth page.
 * The server verifies the signature; this only keeps the request intact.
 * @param search Query string of the current page.
 * @returns {string | null} The query without provider errors, or null for an ordinary sign-in.
 * @example agentAuthorization("?client_id=…&sig=…&error=access_denied") // "client_id=…&sig=…"
 */
export function agentAuthorization(search: string): string | null {
  const params = new URLSearchParams(search);
  if (!params.has("sig") || !params.has("client_id")) return null;
  params.delete("error");
  params.delete("error_description");
  return params.toString();
}

/** Build the sign-in or sign-up page URL that returns to an intended workspace destination.
 * @param mode Auth page to open.
 * @param next Intended destination; unsafe values fall back to `/app`.
 * @param authorization Signed agent authorization to continue instead of `next`.
 * @returns {string} `/sign-in` or `/sign-up`, with `next` only when it differs from `/app`.
 * @example authPagePath("sign-in", "/app/resumes") // "/sign-in?next=%2Fapp%2Fresumes"
 */
export function authPagePath(
  mode: "sign-in" | "sign-up",
  next?: string | null,
  authorization?: string | null,
): string {
  if (authorization) return `/${mode}?${authorization}`;
  const destination = safeReturnPath(next);
  return destination === workspaceBasePath
    ? `/${mode}`
    : `/${mode}?${new URLSearchParams({ next: destination })}`;
}

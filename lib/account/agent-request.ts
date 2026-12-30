import "server-only";

import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";

import { getAuth, reviewConnectorEnabled } from "@/lib/account/auth";
import { getPrisma } from "@/lib/account/prisma";
import {
  type AgentRequest,
  REVIEW_SCOPES,
} from "@/types-and-constants/agent-review";

/** Let every connected app renew its access instead of losing it after an hour.
 * Refresh tokens are issued only for `offline_access`, but MCP tells servers not to
 * name that scope in a 401, so apps that request just the named scopes never ask for it.
 * @param request Request to any auth endpoint.
 * @returns {Request} The authorization request with `offline_access` added, or the request unchanged.
 * @example await getAuth().handler(withRenewal(request))
 */
export function withRenewal(request: Request): Request {
  const url = new URL(request.url);
  const scopes = url.searchParams.get("scope")?.split(" ").filter(Boolean);
  if (
    url.pathname !== "/api/auth/oauth2/authorize" ||
    !scopes?.length ||
    scopes.includes("offline_access")
  )
    return request;
  url.searchParams.set("scope", [...scopes, "offline_access"].join(" "));
  return new Request(url, request);
}

/** Describe a pending agent authorization to the signed-in user who must decide it.
 * @param query Signed query from the consent page URL.
 * @param headers Request headers carrying the session cookie.
 * @returns The agent and the account it would use, or null when the request expired, was changed, or has no session.
 * @example const pending = await readAgentRequest(query, await headers())
 */
export async function readAgentRequest(
  query: string,
  headers: Headers,
): Promise<{ agent: AgentRequest; email: string } | null> {
  if (!reviewConnectorEnabled()) return null;
  const auth = getAuth();
  const { secret } = await auth.$context;
  if (!(await verifyOAuthQueryParams(query, secret))) return null;
  const params = new URLSearchParams(query);
  const clientId = params.get("client_id") ?? "";
  const [session, client] = await Promise.all([
    auth.api.getSession({ headers, query: { disableCookieCache: true } }),
    getPrisma().oauthClient.findUnique({
      where: { clientId },
      select: { name: true, disabled: true },
    }),
  ]);
  if (!session || !client || client.disabled) return null;
  const redirect = new URL(params.get("redirect_uri") ?? "");
  const requested = new Set(params.get("scope")?.split(" "));
  return {
    email: session.user.email,
    agent: {
      name: client.name ?? "An AI agent",
      clientHost: new URL(clientId).host,
      redirectHost: redirect.host,
      local: ["localhost", "127.0.0.1", "[::1]"].includes(redirect.hostname),
      scopes: (
        Object.keys(REVIEW_SCOPES) as (keyof typeof REVIEW_SCOPES)[]
      ).filter((scope) => requested.has(scope)),
    },
  };
}

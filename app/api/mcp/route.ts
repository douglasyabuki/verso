import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler } from "@modelcontextprotocol/server";

import { agentCaller } from "@/lib/account/agent-access";
import { recordAgentUse } from "@/lib/account/agent-review-repository";
import {
  getAuth,
  reviewConnectorEnabled,
  reviewConnectorUrl,
} from "@/lib/account/auth";
import { readBoundedBody } from "@/lib/account/release-api";
import { AccountStoreError } from "@/lib/account/workspace-repository";
import { createReviewServer } from "@/lib/agent-review/mcp";
import {
  AGENT_REVIEW_LIMITS,
  AGENT_SCOPES,
  REVIEW_CONNECTOR_PATH,
} from "@/types-and-constants/agent-review";

/** Refuse a request before any tool runs.
 * @param status HTTP status.
 * @param message Reason the agent can show or act on.
 * @param headers Extra response headers.
 * @returns {Response} JSON-RPC error response.
 * @example return refuse(413, "This request is too large.")
 */
const refuse = (
  status: number,
  message: string,
  headers?: Record<string, string>,
) =>
  Response.json(
    { jsonrpc: "2.0", id: null, error: { code: -32000, message } },
    { status, headers },
  );

/** Answer one MCP request from an agent the user connected. Each request is
 * independent; the token names the user and agent, never the request body. */
export async function POST(request: Request): Promise<Response> {
  if (!reviewConnectorEnabled()) return new Response(null, { status: 404 });
  const response = await requireMcpAuth(
    getAuth(),
    async (verified, claims) => {
      const caller = await agentCaller(claims);
      if (!caller)
        return refuse(401, "The user disconnected this agent from Verso.", {
          "WWW-Authenticate": `Bearer error="invalid_token", resource_metadata="${new URL(
            `/.well-known/oauth-protected-resource${REVIEW_CONNECTOR_PATH}`,
            reviewConnectorUrl(),
          )}"`,
        });
      const wait = await recordAgentUse(caller);
      if (wait)
        return refuse(429, `Too many requests. Try again in ${wait} seconds.`, {
          "Retry-After": String(wait),
        });
      let body: Uint8Array<ArrayBuffer>;
      try {
        body = await readBoundedBody(
          verified,
          AGENT_REVIEW_LIMITS.connectorBytes,
          "This request is too large.",
        );
      } catch (error) {
        if (error instanceof AccountStoreError)
          return refuse(413, error.message);
        throw error;
      }
      return createMcpHandler(() => createReviewServer(caller)).fetch(
        new Request(verified.url, {
          method: verified.method,
          headers: verified.headers,
          body,
        }),
      );
    },
    {
      resource: reviewConnectorUrl(),
      // Apps request only the scopes named here. The user still chooses each
      // group on the consent page, where Career details starts unselected.
      challengeScopes: Object.keys(AGENT_SCOPES),
    },
  )(request);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

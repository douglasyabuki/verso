import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler } from "@modelcontextprotocol/server";

import { agentCaller } from "@/lib/account/agent-access";
import {
  getAuth,
  reviewConnectorEnabled,
  reviewConnectorUrl,
} from "@/lib/account/auth";
import { createReviewServer } from "@/lib/agent-review/mcp";
import {
  REVIEW_CONNECTOR_PATH,
  REVIEW_SCOPES,
} from "@/types-and-constants/agent-review";

/** Answer one MCP request from an agent the user connected. Each request is
 * independent; the token names the user and agent, never the request body. */
export async function POST(request: Request): Promise<Response> {
  if (!reviewConnectorEnabled()) return new Response(null, { status: 404 });
  const response = await requireMcpAuth(
    getAuth(),
    async (verified, claims) => {
      const caller = await agentCaller(claims);
      if (!caller)
        return Response.json(
          {
            jsonrpc: "2.0",
            id: null,
            error: {
              code: -32000,
              message: "The user disconnected this agent from Verso.",
            },
          },
          {
            status: 401,
            headers: {
              "WWW-Authenticate": `Bearer error="invalid_token", resource_metadata="${new URL(
                `/.well-known/oauth-protected-resource${REVIEW_CONNECTOR_PATH}`,
                reviewConnectorUrl(),
              )}"`,
            },
          },
        );
      return createMcpHandler(() => createReviewServer(caller)).fetch(verified);
    },
    {
      resource: reviewConnectorUrl(),
      challengeScopes: Object.keys(REVIEW_SCOPES),
    },
  )(request);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

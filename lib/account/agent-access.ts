import "server-only";

import { getPrisma } from "@/lib/account/prisma";

/** Verified identity of one connector call. */
export type AgentCaller = {
  userId: string;
  clientId: string;
  /** Connection the request belongs to; it ends when the user disconnects. */
  consentId: string;
  scopes: ReadonlySet<string>;
};

/** Confirm that the user still allows the agent named by a verified access token.
 * Access tokens stay valid until they expire, so the stored consent decides
 * whether an agent is still connected. A token issued before the current consent
 * belongs to an earlier connection.
 * @param claims Claims of a token whose signature, audience, and expiry were verified.
 * @returns {Promise<AgentCaller | null>} The caller, or null after the user disconnected the agent.
 * @example const caller = await agentCaller(claims)
 */
export async function agentCaller(claims: {
  sub?: string;
  azp?: unknown;
  iat?: number;
  scope?: unknown;
}): Promise<AgentCaller | null> {
  const { sub, azp, iat, scope } = claims;
  if (!sub || typeof azp !== "string" || !iat || typeof scope !== "string")
    return null;
  const consent = await getPrisma().oauthConsent.findFirst({
    where: {
      userId: sub,
      clientId: azp,
      createdAt: { lt: new Date((iat + 1) * 1000) },
      client: { NOT: { disabled: true } },
    },
    select: { id: true, scopes: true },
  });
  if (!consent) return null;
  const granted = new Set(consent.scopes);
  return {
    userId: sub,
    clientId: azp,
    consentId: consent.id,
    scopes: new Set(scope.split(" ").filter((name) => granted.has(name))),
  };
}

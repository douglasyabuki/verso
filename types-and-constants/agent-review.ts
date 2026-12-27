/** Path of the MCP endpoint; its absolute URL is the OAuth resource identifier. */
export const REVIEW_CONNECTOR_PATH = "/api/mcp";

/** Page where a signed-in user approves one agent. */
export const REVIEW_CONSENT_PATH = "/connect";

/** Permissions an agent can request, with the wording shown before approval. */
export const REVIEW_SCOPES = {
  "review:read": "Read the resume reviews available to it in Verso",
  "review:propose": "Send suggested edits back for you to review",
} as const;

/** Identity shown when an agent asks for access. */
export type AgentRequest = {
  name: string;
  /** Host of the metadata document that identifies the agent. */
  clientHost: string;
  /** Host that receives the authorization, including the port. */
  redirectHost: string;
  /** Whether the authorization goes to a program on this device. */
  local: boolean;
  scopes: (keyof typeof REVIEW_SCOPES)[];
};

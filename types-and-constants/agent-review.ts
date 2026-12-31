import type { ReviewPageGoal } from "@/types-and-constants/resume-review";

/** Path of the MCP endpoint; its absolute URL is the OAuth resource identifier. */
export const REVIEW_CONNECTOR_PATH = "/api/mcp";

/** Name suggested when a customer adds the connector to their AI. */
export const REVIEW_CONNECTOR_NAME = "Verso Resume";

/** Where ChatGPT users add a custom MCP server; it accepts no prefilled values. */
export const CHATGPT_PLUGINS_URL = "https://chatgpt.com/plugins";

/** Link to Claude's form for adding a custom connector, already filled in.
 * Values are percent-encoded as Claude documents, so spaces never become "+".
 * @param url Absolute connector address.
 * @returns {string} Link that adds nothing until the user confirms in Claude.
 * @example claudeConnectorLink("https://verso.example/api/mcp")
 */
export function claudeConnectorLink(url: string): string {
  return `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=${encodeURIComponent(REVIEW_CONNECTOR_NAME)}&connectorUrl=${encodeURIComponent(url)}`;
}

/** Page where a signed-in user approves one agent. */
export const REVIEW_CONSENT_PATH = "/connect";

/** Permissions an agent can request, with the wording shown before approval. */
export const REVIEW_SCOPES = {
  "review:read": "Read the resume reviews you send to it from Verso",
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

/** How long one access token works before the app has to renew it. */
export const AGENT_ACCESS_SECONDS = 3_600;

/** Bounds of reviews sent to connected AI apps. */
export const AGENT_REVIEW_LIMITS = {
  /** Stored reviews per account, waiting or answered. */
  reviews: 20,
  /** How long the app can read and answer a review. */
  hours: 24,
  /** How long received suggestions are kept. */
  suggestionDays: 7,
  /** Different proposals one review accepts. */
  proposals: 10,
  /** Pages of one resume. */
  pages: 20,
  /** Resumes up to this length also get a closer image of each half page. */
  detailedPages: 4,
  /** Tested layouts shown as images, and the images they may use together. */
  previews: 3,
  previewImages: 6,
  /** One page image; its base64 text stays below 100,000 characters. */
  pageBytes: 74_000,
  /** JSON and page images together. */
  packageBytes: 4 * 1024 * 1024,
  /** Complete multipart request, below Vercel's default 4.5 MB. */
  requestBytes: 4 * 1024 * 1024 + 64 * 1024,
  /** One connector request, including a complete proposal. */
  connectorBytes: 1024 * 1024,
  /** Connector requests per user and app. */
  perMinute: 60,
  perDay: 1_000,
} as const;

/** Account routes for connected apps and the reviews sent to them. */
export const AGENT_REVIEW_ROUTES = {
  reviews: "/api/account/agent-reviews",
  review: (id: string) =>
    `/api/account/agent-reviews/${encodeURIComponent(id)}`,
  app: (id: string) => `/api/account/agent-apps/${encodeURIComponent(id)}`,
} as const;

/** One AI app the user connected. */
export type AgentApp = {
  /** Identity of the current connection; reconnecting issues another. */
  id: string;
  /** Name the app gives itself; only `host` is verified. */
  name: string;
  host: string;
  scopes: (keyof typeof REVIEW_SCOPES)[];
  connectedAt: string;
  lastUsedAt: string | null;
  /** The app is still allowed, but it can no longer renew its access. */
  needsReconnect: boolean;
};

/** One review sent to an app, without any resume content. */
export type AgentReviewSummary = {
  id: string;
  /** Review ID printed in the JSON, which the user can quote to the app. */
  reviewId: string;
  appName: string;
  resumeId: string;
  resumeName: string;
  workspaceId: string;
  generation: number;
  revision: number;
  createdAt: string;
  /** When the app stops being able to read or answer it. */
  expiresAt: string;
  /** Latest suggestions; null while the app has not answered. */
  proposal: {
    number: number;
    edits: number;
    receivedAt: string;
    keptUntil: string;
    /** The owner saved changes staged from these suggestions. */
    handled: boolean;
  } | null;
};

/** Connected apps and stored reviews of one account. */
export type AgentConnections = {
  /** Address customers add to their AI, or null while sending is switched off. */
  connectorUrl: string | null;
  apps: AgentApp[];
  /** Oldest first. */
  reviews: AgentReviewSummary[];
};

/** What one image of a sent review shows. */
export type ReviewImage =
  /** A saved page: all of it, or a closer look at one half. */
  | { kind: "page" | "top" | "bottom"; page: number }
  /** A page of a layout Verso only tested. */
  | { kind: "preview"; page: number; testId: string };

/** Identity and digests of one review to send. The files travel beside it. */
export type AgentReviewRequest = {
  operationId: string;
  /** Connection that may read the review. */
  appId: string;
  collectionId: string;
  workspaceId: string;
  generation: number;
  revision: number;
  resumeId: string;
  reviewSha256: string;
  goal: ReviewPageGoal;
  /** Saved output the images show, or null for a JSON-only review. `images`
   * describes each image; without it, there is one per page. */
  pdf: { fingerprint: string; pages: string[]; images?: ReviewImage[] } | null;
};

/** Outcome of one send. `sentId` is null when the review it created has ended. */
export type AgentReviewResponse = {
  connections: AgentConnections;
  sentId: string | null;
  replayed: boolean;
};

/** Received suggestions with the exact review JSON they answer. */
export type AgentSuggestions = {
  summary: AgentReviewSummary;
  proposal: string;
  review: string;
};

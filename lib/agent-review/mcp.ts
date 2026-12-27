import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

import type { AgentCaller } from "@/lib/account/agent-access";
import {
  trialDocument,
  type TrialReview,
  trialReviews,
} from "@/lib/agent-review/trial";
import {
  originalReviewMismatch,
  parseOriginalReview,
} from "@/lib/career/content-review";
import {
  parseReviewProposal,
  reviewProposalRows,
} from "@/lib/career/review-proposal";

const reviewId = z
  .string()
  .max(100)
  .describe("Review ID returned by list_reviews.");

/** Hosts may keep only the first 512 characters. */
const INSTRUCTIONS =
  "Verso holds resume reviews the user prepared. To review a resume: call list_reviews, then fetch_review for every part of the chosen review in order. Part 1 has the user's review instructions; follow them. Read all JSON and page image parts before suggesting edits. Finish by sending one complete proposal with submit_proposal. The user reviews every suggestion in Verso.";

const reply = (text: string) => ({
  content: [{ type: "text" as const, text }],
});

/** Return a message the agent can act on instead of a protocol error. */
const refuse = (text: string) => ({ isError: true, ...reply(text) });

const UNREADABLE = "The user has not allowed this agent to read reviews.";
const UNKNOWN_REVIEW =
  "No open review has this ID. Call list_reviews and use one of its review IDs.";

const partCount = ({ json, pages }: TrialReview) =>
  1 + json.length + pages.length;

/** Check a proposal the way importing it into Verso would.
 * @param trial Review the proposal answers.
 * @param proposal Untrusted proposal from the agent.
 * @returns {string | { summary: string }} Reason the whole proposal was refused, or the result for each edit.
 * @example checkProposal(trialReviews()[0], proposal)
 */
function checkProposal(
  { resume, review }: TrialReview,
  proposal: object,
): string | { summary: string } {
  const original = parseOriginalReview(JSON.stringify(review));
  if (typeof original === "string") return original;
  const parsed = parseReviewProposal(JSON.stringify(proposal), resume.id);
  if (typeof parsed === "string") return parsed;
  const mismatch = originalReviewMismatch(parsed, original);
  if (mismatch) return mismatch;
  const rows = reviewProposalRows(
    parsed,
    trialDocument,
    resume,
    undefined,
    undefined,
    { original },
  );
  const rejected = rows.filter(({ status }) => status !== "eligible");
  return {
    summary: [
      `Verso received ${rows.length} edits. ${rows.length - rejected.length} can be staged. This is a trial, so the proposal was checked but not kept.`,
      ...rejected.map(
        ({ index, status, message }) =>
          `- Edit ${index + 1} (${status}): ${message ?? "Cannot be staged automatically."}`,
      ),
    ].join("\n"),
  };
}

/** Define the review operations for one authorized request.
 * @param caller Verified user, agent, and permissions.
 * @returns {McpServer} Server for a single request.
 * @example createMcpHandler(() => createReviewServer(caller))
 */
export function createReviewServer(caller: AgentCaller): McpServer {
  const server = new McpServer(
    { name: "verso", title: "Verso", version: "1" },
    { instructions: INSTRUCTIONS },
  );
  const readOnly = { readOnlyHint: true, openWorldHint: false };
  const canRead = caller.scopes.has("review:read");
  const find = (id: string) => trialReviews().find((item) => item.id === id);

  server.registerTool(
    "list_reviews",
    {
      title: "List resume reviews",
      description:
        "Use this first when the user asks to review their resume in Verso. Returns each open review with its ID, resume, areas to review, and number of parts. If more than one could match, ask the user which to use.",
      inputSchema: z.object({}),
      annotations: readOnly,
    },
    () =>
      canRead
        ? reply(
            JSON.stringify(
              trialReviews().map((item) => ({
                reviewId: item.id,
                resume: item.review.resume.name,
                language: item.review.resume.language,
                areas: item.review.review.areas,
                parts: partCount(item),
              })),
            ),
          )
        : refuse(UNREADABLE),
  );

  server.registerTool(
    "fetch_review",
    {
      title: "Read a resume review",
      description:
        "Use this to read one part of a review from list_reviews. Part 1 is the user's instructions, followed by the review JSON and then an image of each resume page. Request every part in order before suggesting edits.",
      inputSchema: z.object({
        reviewId,
        part: z
          .int()
          .min(1)
          .default(1)
          .describe("Part to return, starting at 1."),
      }),
      annotations: readOnly,
    },
    ({ reviewId, part }) => {
      if (!canRead) return refuse(UNREADABLE);
      const item = find(reviewId);
      if (!item) return refuse(UNKNOWN_REVIEW);
      const { instructions, json, pages } = item;
      const total = partCount(item);
      if (part > total) return refuse(`This review has ${total} parts.`);
      const intro = (label: string) => ({
        type: "text" as const,
        text: `Part ${part} of ${total}: ${label}. ${part < total ? `Request part ${part + 1} next.` : "This is the last part."}`,
      });
      if (part === 1)
        return {
          content: [
            intro("review instructions"),
            { type: "text" as const, text: instructions },
          ],
        };
      const jsonPart = json[part - 2];
      if (jsonPart !== undefined)
        return {
          content: [
            intro(`review JSON, ${part - 1} of ${json.length}`),
            { type: "text" as const, text: jsonPart },
          ],
        };
      const page = part - 2 - json.length;
      return {
        content: [
          intro(`resume page ${page + 1} of ${pages.length}, in grayscale`),
          { type: "image" as const, ...pages[page] },
        ],
      };
    },
  );

  server.registerTool(
    "submit_proposal",
    {
      title: "Send suggested edits to Verso",
      description:
        "Use this once your verso.review-proposal is complete. Verso reports which edits can be staged and why others cannot. The user reviews every suggestion in Verso, and nothing changes in their resume until they save.",
      inputSchema: z.object({
        reviewId,
        proposal: z
          .looseObject({
            format: z.literal("verso.review-proposal"),
            schemaVersion: z.literal(2),
            resumeId: z.string(),
            language: z.string(),
            baseRevision: z.int(),
            reviewId: z.string(),
            selectionContextId: z.string(),
            edits: z.array(z.looseObject({})).max(200),
            questions: z.array(z.string()).optional(),
          })
          .describe(
            "Complete proposal in the format given in part 1 of the review.",
          ),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    ({ reviewId, proposal }) => {
      if (!caller.scopes.has("review:propose"))
        return refuse("The user has not allowed this agent to send edits.");
      const item = find(reviewId);
      if (!item) return refuse(UNKNOWN_REVIEW);
      const result = checkProposal(item, proposal);
      return typeof result === "string"
        ? refuse(result)
        : reply(result.summary);
    },
  );
  return server;
}

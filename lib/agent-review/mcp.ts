import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

import type { AgentCaller } from "@/lib/account/agent-access";
import {
  type AgentReviewContent,
  listAgentReviews,
  readAgentPage,
  readAgentReview,
  storeProposal,
} from "@/lib/account/agent-review-repository";
import { reviewParts } from "@/lib/agent-review/parts";
import {
  originalReviewMismatch,
  parseOriginalReview,
} from "@/lib/career/content-review";
import {
  parseReviewProposal,
  type ProposalRow,
  reviewProposalRows,
} from "@/lib/career/review-proposal";
import { AGENT_REVIEW_LIMITS } from "@/types-and-constants/agent-review";
import type { CareerDocument } from "@/types-and-constants/career";
import type { ResumeReviewExport } from "@/types-and-constants/resume-review";

const reviewId = z
  .string()
  .max(100)
  .describe("Review ID returned by list_reviews.");

/** Hosts may keep only the first 512 characters. */
const INSTRUCTIONS =
  "Verso holds resume reviews the user sent to you. To review a resume: call list_reviews, then fetch_review for every part of the chosen review in order. Part 1 has the user's review instructions; follow them. Read all JSON and page image parts before suggesting edits. Finish by sending one complete proposal with submit_proposal. The user reviews every suggestion in Verso.";

const reply = (text: string) => ({
  content: [{ type: "text" as const, text }],
});

/** Return a message the agent can act on instead of a protocol error. */
const refuse = (text: string) => ({ isError: true, ...reply(text) });

const UNREADABLE = "The user has not allowed this agent to read reviews.";
const UNKNOWN_REVIEW =
  "No open review has this ID. It may have expired or been removed. Call list_reviews and use one of its review IDs.";
const NO_REVIEWS = `No review is waiting. Ask the user to open Verso, choose AI > Review with your AI, and choose "Send to connected AI" with this app. A sent review stays open for ${AGENT_REVIEW_LIMITS.hours} hours.`;

/** Split one stored review into its JSON parts and count every part.
 * @param item Stored review.
 * @returns Parsed export, JSON parts, and total parts including instructions and pages.
 * @example const { json, total } = contents(item)
 */
function contents({ review, pageCount }: AgentReviewContent) {
  const parsed = JSON.parse(review) as ResumeReviewExport;
  const json = reviewParts(parsed);
  return { parsed, json, total: 1 + json.length + pageCount };
}

/** Explain why one edit cannot be staged without describing newer saved content.
 * The review is all the agent may know, so a difference from the workspace is
 * reported as a change and nothing more.
 * @param row Checked edit.
 * @returns {string} Reason the agent can act on.
 * @example editIssue(row) // "The original review lists this record as included."
 */
export function editIssue({ status, message }: ProposalRow): string {
  if (status === "stale" || status === "applied" || status === "local")
    return "The before value does not match the resume. Check that you quoted the review exactly. If you did, the user changed the resume after sending it, so leave the edit as it is.";
  return message ?? "Cannot be staged automatically.";
}

/** Refusal of a whole proposal, with a reason for the agent. */
class ProposalRefused extends Error {}

/** Check a proposal the way opening it in Verso will.
 * @param proposal Untrusted proposal text from the agent.
 * @param review Exact review JSON the agent received.
 * @param document Current saved workspace.
 * @returns Number of edits and a report on each one that cannot be staged; throws `ProposalRefused`.
 * @example checkProposal(text, stored.review, document)
 */
export function checkProposal(
  proposal: string,
  review: string,
  document: CareerDocument,
): { edits: number; report: string } {
  const original = parseOriginalReview(review);
  if (typeof original === "string") throw new ProposalRefused(original);
  const { id } = (JSON.parse(review) as ResumeReviewExport).resume;
  const parsed = parseReviewProposal(proposal, id);
  if (typeof parsed === "string") throw new ProposalRefused(parsed);
  const mismatch = originalReviewMismatch(parsed, original);
  if (mismatch) throw new ProposalRefused(mismatch);
  const resume = document.resumes.find((item) => item.id === id);
  if (!resume) throw new ProposalRefused(UNKNOWN_REVIEW);
  const rows = reviewProposalRows(
    parsed,
    document,
    resume,
    undefined,
    undefined,
    { original },
  );
  const rejected = rows.filter(({ status }) => status !== "eligible");
  return {
    edits: rows.length,
    report: [
      `Verso received ${rows.length} edits. ${rows.length - rejected.length} can be staged. Tell the user their suggestions are ready to review in Verso.`,
      ...rejected.map(
        (row) => `- Edit ${row.index + 1} (${row.status}): ${editIssue(row)}`,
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

  server.registerTool(
    "list_reviews",
    {
      title: "List resume reviews",
      description:
        "Use this first when the user asks to review their resume in Verso. Returns each open review with its ID, resume, areas to review, and number of parts. If more than one could match, ask the user which to use.",
      inputSchema: z.object({}),
      annotations: readOnly,
    },
    async () => {
      if (!canRead) return refuse(UNREADABLE);
      const reviews = await listAgentReviews(caller);
      if (!reviews.length) return reply(NO_REVIEWS);
      return reply(
        JSON.stringify(
          reviews.map((item) => {
            const { parsed, total } = contents(item);
            return {
              reviewId: item.reviewId,
              resume: parsed.resume.name,
              language: parsed.resume.language,
              areas: parsed.review.areas,
              parts: total,
            };
          }),
        ),
      );
    },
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
    async ({ reviewId, part }) => {
      if (!canRead) return refuse(UNREADABLE);
      const item = await readAgentReview(caller, reviewId);
      if (!item) return refuse(UNKNOWN_REVIEW);
      const { json, total } = contents(item);
      if (part > total) return refuse(`This review has ${total} parts.`);
      const intro = (label: string) => ({
        type: "text" as const,
        text: `Part ${part} of ${total}: ${label}. ${part < total ? `Request part ${part + 1} next.` : "This is the last part."}`,
      });
      if (part === 1)
        return {
          content: [
            intro("review instructions"),
            { type: "text" as const, text: item.instructions },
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
      const page = part - 1 - json.length;
      const image = await readAgentPage(caller, item.id, page);
      if (!image) return refuse(UNKNOWN_REVIEW);
      return {
        content: [
          intro(`resume page ${page} of ${item.pageCount}, in grayscale`),
          {
            type: "image" as const,
            mimeType: "image/png",
            data: Buffer.from(image).toString("base64"),
          },
        ],
      };
    },
  );

  server.registerTool(
    "submit_proposal",
    {
      title: "Send suggested edits to Verso",
      description:
        "Use this once your verso.review-proposal is complete. Sending a corrected proposal replaces the earlier one. Verso reports which edits can be staged and why others cannot. The user reviews every suggestion in Verso, and nothing changes in their resume until they save.",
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
    async ({ reviewId, proposal }) => {
      if (!caller.scopes.has("review:propose"))
        return refuse("The user has not allowed this agent to send edits.");
      const text = JSON.stringify(proposal);
      try {
        const result = await storeProposal(
          caller,
          reviewId,
          text,
          (review, document) => checkProposal(text, review, document),
        );
        if (!result) return refuse(UNKNOWN_REVIEW);
        if (result === "full")
          return refuse(
            `This review already received ${AGENT_REVIEW_LIMITS.proposals} proposals. The user can review the latest one, or send a new review.`,
          );
        return reply(result.report);
      } catch (error) {
        if (error instanceof ProposalRefused) return refuse(error.message);
        throw error;
      }
    },
  );
  return server;
}

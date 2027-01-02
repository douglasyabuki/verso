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
import { registerCareerTools } from "@/lib/agent-review/career-tools";
import { reviewParts } from "@/lib/agent-review/parts";
import { refuse, reply } from "@/lib/agent-review/reply";
import {
  originalReviewMismatch,
  parseOriginalReview,
} from "@/lib/career/content-review";
import {
  parseReviewProposal,
  type ProposalRow,
  type ReviewProposal,
  reviewProposalRows,
} from "@/lib/career/review-proposal";
import {
  AGENT_REVIEW_LIMITS,
  type ReviewImage,
} from "@/types-and-constants/agent-review";
import type { CareerDocument } from "@/types-and-constants/career";
import {
  DESIGN_DIMENSIONS,
  type ResumeReviewExport,
} from "@/types-and-constants/resume-review";

const reviewId = z
  .string()
  .max(100)
  .describe("Review ID returned by list_reviews.");

/** Hosts may keep only the first 512 characters. */
const INSTRUCTIONS =
  "Verso manages resumes and the career details behind them. Resume review: list_reviews, then fetch_review for every part in order, then submit_proposal once. Career details: get_career_guide to add records, or list_career_shares and fetch_career_details to improve or translate what the user sent, then submit_career_proposal. Follow the instructions these tools return. The user reviews every suggestion in Verso; nothing is saved until they save it.";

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

/** Name what one image shows, so a tested layout is never mistaken for the saved resume.
 * @param images Stored descriptions, or null for reviews from before images were described.
 * @param position Position of the image, starting at 1.
 * @param count Number of stored images.
 * @returns {string} Label for the part.
 * @example imageLabel([{ kind: "top", page: 1 }], 1, 1) // "top half of resume page 1 of 1, closer"
 */
export function imageLabel(
  images: readonly ReviewImage[] | null,
  position: number,
  count: number,
): string {
  const image = images?.[position - 1];
  if (!image) return `resume page ${position} of ${count}, in grayscale`;
  const same = images!.filter((item) =>
    image.kind === "preview"
      ? item.kind === "preview" && item.testId === image.testId
      : item.kind === "page",
  ).length;
  if (image.kind === "preview")
    return `layout test ${image.testId}, page ${image.page} of ${same}. A tested alternative, not the saved resume`;
  return image.kind === "page"
    ? `resume page ${image.page} of ${same}`
    : `${image.kind} half of resume page ${image.page} of ${same}, closer`;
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

/** List what a Layout review still lacks, so the agent can send it again complete.
 * It reads only the review and the proposal, never newer saved content.
 * @param proposal Parsed proposal.
 * @param rows Checked edits.
 * @returns {string[]} One line per gap; empty when nothing is missing.
 * @example layoutGaps(proposal, rows) // ["- The assessment is missing these dimensions: links."]
 */
function layoutGaps(
  { edits, design }: ReviewProposal,
  rows: readonly ProposalRow[],
): string[] {
  const missing = DESIGN_DIMENSIONS.filter(
    ({ id }) => !design?.dimensions.some(({ dimension }) => dimension === id),
  ).map(({ id }) => id);
  const details = edits.flatMap((item, index) => {
    if (!("edit" in item) || item.edit.area !== "Layout") return [];
    const { edit } = item;
    const absent = (
      ["problem", "improvement", "effective", "overrides"] as const
    ).filter((key) => !edit[key]);
    const { status, tested } = rows[index];
    return [
      absent.length && `- Edit ${index + 1}: add ${absent.join(", ")}.`,
      edit.testId &&
        status === "eligible" &&
        tested?.id !== edit.testId &&
        `- Edit ${index + 1}: test ${edit.testId.slice(0, 40)} did not render this value. ${tested ? `Use ${tested.id}.` : "Leave testId out."}`,
    ].filter((line) => typeof line === "string");
  });
  return [
    ...(missing.length
      ? [`- The assessment is missing these dimensions: ${missing.join(", ")}.`]
      : []),
    ...(design?.unreadable
      ? [
          `- ${design.unreadable} assessment, recommendation, or checklist items do not follow the format in part 1.`,
        ]
      : []),
    ...details,
  ];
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
  const gaps = original.review.areas?.includes("Layout")
    ? layoutGaps(parsed, rows)
    : [];
  return {
    edits: rows.length,
    report: [
      `Verso received ${rows.length} edits. ${rows.length - rejected.length} can be staged. Tell the user their suggestions are ready to review in Verso.`,
      ...rejected.map(
        (row) => `- Edit ${row.index + 1} (${row.status}): ${editIssue(row)}`,
      ),
      ...(gaps.length
        ? [
            "The design review is incomplete. Send the complete proposal again with:",
            ...gaps,
          ]
        : []),
    ].join("\n"),
  };
}

/** Define the resume review and Career details tools for one authorized request.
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
        "Use this to read one part of a review from list_reviews. Part 1 is the user's instructions, followed by the review JSON and then images of the resume pages and any tested layouts. Request every part in order before suggesting edits.",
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
          intro(
            imageLabel(
              item.images as ReviewImage[] | null,
              page,
              item.pageCount,
            ),
          ),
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
            assessment: z
              .looseObject({})
              .optional()
              .describe("Required when the review covers Layout."),
            recommendations: z.array(z.looseObject({})).optional(),
            checklist: z.array(z.string()).optional(),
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
  registerCareerTools(server, caller);
  return server;
}

import { randomUUID } from "node:crypto";

import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

import type { AgentCaller } from "@/lib/account/agent-access";
import {
  type AgentCareerShare,
  agentCareerShares,
  careerDestination,
  storeCareerProposal,
} from "@/lib/account/career-exchange";
import { careerDetailsParts } from "@/lib/agent-review/parts";
import { refuse, reply } from "@/lib/agent-review/reply";
import { careerInstructions } from "@/lib/career/career-guide";
import { checkCareerProposal } from "@/lib/career/career-proposal-check";
import type { CareerGoal } from "@/lib/career/career-share";
import {
  CAREER_PROPOSAL_FORMAT,
  CAREER_PROPOSAL_LIMITS,
} from "@/lib/career/career-update-proposal";
import {
  AGENT_REVIEW_LIMITS,
  CAREER_SHARE_LIMITS,
} from "@/types-and-constants/agent-review";

const WHERE = "Verso › AI › Manage Career details with your AI";
const NOT_ALLOWED =
  "The user has not allowed this app to use Career details. Ask them to reconnect Verso in this app's settings and select Career details.";
const NO_SHARES = `The user has not sent you any Career details, or they expired after ${AGENT_REVIEW_LIMITS.hours} hours. You can still add new records: call get_career_guide. To correct or translate existing ones, ask the user to open ${WHERE} and send them to you.`;
const UNKNOWN_SHARE =
  "No open share has this ID. It may have expired or been removed. Call list_career_shares and use one of its share IDs.";

/** Split one share into its instructions and JSON parts.
 * @param share Stored share.
 * @returns {string[]} Instructions first, then the details in order.
 * @example shareParts(share).length
 */
function shareParts({ details, goals }: AgentCareerShare): string[] {
  return [
    careerInstructions({
      handoffId: details.handoffId,
      handoff: { via: "connector", details: true },
      goals: goals as CareerGoal[],
      languages: details.languages,
    }),
    ...careerDetailsParts(details),
  ];
}

/** Add the Career details tools to one request's server.
 * They read only shares sent to this app and store suggestions the user must review.
 * @param server Server for a single request.
 * @param caller Verified user, agent, and permissions.
 * @returns {void} The tools are registered on `server`.
 * @example registerCareerTools(server, caller)
 */
export function registerCareerTools(
  server: McpServer,
  caller: AgentCaller,
): void {
  const readOnly = { readOnlyHint: true, openWorldHint: false };
  const canRead = caller.scopes.has("career:read");
  const canPropose = caller.scopes.has("career:propose");

  server.registerTool(
    "get_career_guide",
    {
      title: "Learn how to manage Career details",
      description:
        "Use this first when the user wants to add career information to Verso, for example from an old resume or an interview. It explains what Verso can store and how to propose it, and returns no user data. To correct or translate existing details, call list_career_shares first.",
      inputSchema: z.object({}),
      annotations: readOnly,
    },
    async () =>
      canRead || canPropose
        ? reply(
            careerInstructions({
              handoffId: `h-${randomUUID()}`,
              handoff: { via: "connector", details: false },
            }),
          )
        : refuse(NOT_ALLOWED),
  );

  server.registerTool(
    "list_career_shares",
    {
      title: "List shared Career details",
      description:
        "Use this when the user wants to improve, correct, or translate their Career details in Verso. Returns each set of details the user sent to you, with its number of parts. If there is none, you can still propose new records.",
      inputSchema: z.object({}),
      annotations: readOnly,
    },
    async () => {
      if (!canRead) return refuse(NOT_ALLOWED);
      const shares = await agentCareerShares(caller);
      if (!shares.length) return reply(NO_SHARES);
      return reply(
        JSON.stringify(
          shares.map((share) => ({
            shareId: share.id,
            sentAt: share.createdAt.toISOString(),
            expiresAt: share.expiresAt.toISOString(),
            goals: share.goals,
            languages: share.details.languages.map(({ tag }) => tag),
            sections: share.details.sections.map(({ name, kind }) => ({
              name,
              kind,
            })),
            parts: shareParts(share).length,
          })),
        ),
      );
    },
  );

  server.registerTool(
    "fetch_career_details",
    {
      title: "Read shared Career details",
      description:
        "Use this to read one part of a share from list_career_shares. Part 1 is the user's instructions; the others hold the details as JSON. Request every part in order before you suggest changes.",
      inputSchema: z.object({
        shareId: z
          .string()
          .max(100)
          .describe("Share ID returned by list_career_shares."),
        part: z
          .int()
          .min(1)
          .default(1)
          .describe("Part to return, starting at 1."),
      }),
      annotations: readOnly,
    },
    async ({ shareId, part }) => {
      if (!canRead) return refuse(NOT_ALLOWED);
      const [share] = await agentCareerShares(caller, { id: shareId });
      if (!share) return refuse(UNKNOWN_SHARE);
      const parts = shareParts(share);
      if (part > parts.length)
        return refuse(`These details have ${parts.length} parts.`);
      const label = part === 1 ? "instructions" : "Career details JSON";
      return {
        content: [
          {
            type: "text" as const,
            text: `Part ${part} of ${parts.length}: ${label}. ${part < parts.length ? `Request part ${part + 1} next.` : "This is the last part."}`,
          },
          { type: "text" as const, text: parts[part - 1] },
        ],
      };
    },
  );

  server.registerTool(
    "submit_career_proposal",
    {
      title: "Suggest Career details changes",
      description:
        "Use this once your verso.career-proposal is complete. The user reviews every suggestion in Verso, and nothing is saved until they save it. To correct a proposal, send all of it again with the same proposalId.",
      inputSchema: z.object({
        proposal: z
          .looseObject({
            format: z.literal(CAREER_PROPOSAL_FORMAT),
            schemaVersion: z.literal(1),
            handoffId: z.string(),
            proposalId: z.string(),
            changes: z
              .array(z.looseObject({}))
              .max(CAREER_PROPOSAL_LIMITS.changes),
          })
          .describe(
            "Complete proposal in the format given by get_career_guide or part 1 of the share.",
          ),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ proposal }) => {
      if (!canPropose) return refuse(NOT_ALLOWED);
      const text = JSON.stringify(proposal);
      const workspace = await careerDestination(caller);
      if (!workspace)
        return refuse(
          "The user has no saved workspace yet. Ask them to open Verso once, then try again.",
        );
      const [share] = canRead
        ? await agentCareerShares(caller, { handoffId: proposal.handoffId })
        : [];
      const checked = await checkCareerProposal(
        text,
        workspace.workspaceId,
        share?.details ?? null,
      );
      if ("refused" in checked)
        return refuse(
          [
            checked.refused,
            ...(checked.issues.length ? [JSON.stringify(checked.issues)] : []),
          ].join("\n"),
        );
      const stored = await storeCareerProposal(caller, text, checked, {
        ...workspace,
        shareId: share?.id,
      });
      if (stored === "ended")
        return refuse(
          "Verso stored nothing, because the user changed their workspace, removed these details, or disconnected this app. Ask them how to continue.",
        );
      if (stored === "versions")
        return refuse(
          `This proposal already has ${CAREER_SHARE_LIMITS.versions} versions. The user can review the latest one. Send further changes with a new proposalId.`,
        );
      if (stored === "full")
        return refuse(
          "The user has too many unreviewed suggestions. Ask them to review or remove some in Verso first.",
        );
      return reply(
        JSON.stringify({
          received: checked.changes,
          additions: checked.additions,
          changes: checked.changes - checked.additions,
          questions: checked.questions,
          version: stored,
          issues: checked.issues,
          next: `${checked.issues.length ? "Fix the issues you can and send the complete proposal again with the same proposalId. " : ""}Tell the user to review the suggestions in ${WHERE}. Nothing is saved yet.${share ? "" : " Verso checks for duplicates when they review."}`,
        }),
      );
    },
  );
}

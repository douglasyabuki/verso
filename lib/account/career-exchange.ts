import "server-only";

import { randomUUID } from "node:crypto";

import type { AgentCaller } from "@/lib/account/agent-access";
import { getPrisma } from "@/lib/account/prisma";
import { sha256 } from "@/lib/account/review-package";
import {
  AccountStoreError,
  lockOwner,
  TRANSACTION,
} from "@/lib/account/workspace-repository";
import type { CheckedCareerProposal } from "@/lib/career/career-proposal-check";
import type { CareerDetailsExport } from "@/lib/career/career-share";
import type { Prisma } from "@/lib/generated/prisma/client";
import {
  AGENT_REVIEW_LIMITS,
  type AgentConnections,
  CAREER_SHARE_LIMITS,
  type CareerProposalSummary,
  type CareerSuggestions,
} from "@/types-and-constants/agent-review";

const shareSelect = {
  id: true,
  handoffId: true,
  clientName: true,
  entries: true,
  contact: true,
  createdAt: true,
  expiresAt: true,
} as const;
const proposalSelect = {
  id: true,
  handoffId: true,
  clientName: true,
  workspaceId: true,
  generation: true,
  number: true,
  changes: true,
  receivedAt: true,
  keepUntil: true,
  handledProposal: true,
} as const;

/** Describe received suggestions without their content.
 * @param row Selected columns.
 * @returns {CareerProposalSummary} Summary safe for lists.
 * @example rows.map(summarizeProposal)
 */
function summarizeProposal({
  clientName,
  receivedAt,
  keepUntil,
  handledProposal,
  ...row
}: Prisma.CareerProposalGetPayload<{
  select: typeof proposalSelect;
}>): CareerProposalSummary {
  return {
    ...row,
    appName: clientName,
    receivedAt: receivedAt.toISOString(),
    keptUntil: keepUntil.toISOString(),
    handled: handledProposal >= row.number,
  };
}

/** List the Career details an owner sent and the suggestions received for them.
 * @param db Transaction, or the client for a plain read.
 * @param userId Session-derived owner.
 * @returns Summaries, oldest first, never career content.
 * @example await readCareerExchanges(getPrisma(), userId)
 */
export async function readCareerExchanges(
  db: Prisma.TransactionClient | ReturnType<typeof getPrisma>,
  userId: string,
): Promise<Pick<AgentConnections, "careerShares" | "careerProposals">> {
  const now = new Date();
  const shares = await db.careerShare.findMany({
    where: { userId, expiresAt: { gt: now } },
    orderBy: { createdAt: "asc" },
    select: shareSelect,
  });
  const proposals = await db.careerProposal.findMany({
    where: { userId, keepUntil: { gt: now } },
    orderBy: { receivedAt: "asc" },
    select: proposalSelect,
  });
  return {
    careerShares: shares.map(({ clientName, ...share }) => ({
      ...share,
      appName: clientName,
      createdAt: share.createdAt.toISOString(),
      expiresAt: share.expiresAt.toISOString(),
    })),
    careerProposals: proposals.map(summarizeProposal),
  };
}

/** Read received suggestions.
 * @param userId Session-derived owner.
 * @param id Stored proposal.
 * @returns {Promise<CareerSuggestions>} Exact proposal text; throws `not_found` when it expired or was removed.
 * @example await readCareerSuggestions(userId, id)
 */
export async function readCareerSuggestions(
  userId: string,
  id: string,
): Promise<CareerSuggestions> {
  const row = await getPrisma().careerProposal.findFirst({
    where: { id, userId, keepUntil: { gt: new Date() } },
    select: { ...proposalSelect, content: true },
  });
  if (!row)
    throw new AccountStoreError(
      "not_found",
      "These suggestions expired or were removed.",
    );
  const { content, ...summary } = row;
  return { summary: summarizeProposal(summary), proposal: content };
}

/** Record that the owner saved changes from one version of some suggestions.
 * @param userId Session-derived owner.
 * @param id Stored proposal.
 * @param version Version the saved changes came from; a newer one stays announced.
 * @returns {Promise<void>} Completion, also when the proposal already ended.
 * @example await markCareerProposalHandled(userId, id, 1)
 */
export async function markCareerProposalHandled(
  userId: string,
  id: string,
  version: number,
): Promise<void> {
  await getPrisma().careerProposal.updateMany({
    where: {
      id,
      userId,
      number: { gte: version },
      handledProposal: { lt: version },
    },
    data: { handledProposal: version },
  });
}

/** Delete received suggestions.
 * @param userId Session-derived owner.
 * @param id Stored proposal.
 * @param version Version the owner saw.
 * @returns {Promise<void>} Completion, also when it had already ended; throws `conflict` when a newer version arrived.
 * @example await removeCareerProposal(userId, id, 1)
 */
export async function removeCareerProposal(
  userId: string,
  id: string,
  version: number,
): Promise<void> {
  await getPrisma().$transaction(async (tx) => {
    await lockOwner(tx, userId);
    const row = await tx.careerProposal.findFirst({
      where: { id, userId },
      select: { number: true },
    });
    if (row && row.number !== version)
      throw new AccountStoreError(
        "conflict",
        "A newer version of these suggestions arrived. Check it before removing them.",
      );
    await tx.careerProposal.deleteMany({ where: { id, userId } });
  }, TRANSACTION);
}

/** Stop an app from reading one share.
 * @param userId Session-derived owner.
 * @param id Stored share.
 * @returns {Promise<void>} Completion, also when it had already ended. Received suggestions stay.
 * @example await removeCareerShare(userId, id)
 */
export async function removeCareerShare(
  userId: string,
  id: string,
): Promise<void> {
  await getPrisma().careerShare.deleteMany({ where: { id, userId } });
}

/** One share as its app reads it. */
export type AgentCareerShare = {
  id: string;
  goals: string[];
  createdAt: Date;
  expiresAt: Date;
  details: CareerDetailsExport;
};

/** Read the shares one app may use right now, newest first. Unknown, expired and
 * other apps' shares are indistinguishable.
 * @param caller Verified user and app.
 * @param filter Share or handoff to look for; all shares when empty.
 * @returns {Promise<AgentCareerShare[]>} Shares with their details.
 * @example const [share] = await agentCareerShares(caller, { id })
 */
export async function agentCareerShares(
  { userId, clientId }: AgentCaller,
  filter: { id?: string; handoffId?: string } = {},
): Promise<AgentCareerShare[]> {
  const rows = await getPrisma().careerShare.findMany({
    where: { ...filter, userId, clientId, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      goals: true,
      createdAt: true,
      expiresAt: true,
      content: true,
    },
  });
  return rows.map(({ content, ...share }) => ({
    ...share,
    details: JSON.parse(content) as CareerDetailsExport,
  }));
}

/** Identify the workspace that would receive an app's suggestions.
 * @param caller Verified user and app.
 * @returns Workspace ID and generation, or null before the first Save.
 * @example const target = await careerDestination(caller)
 */
export async function careerDestination({ userId }: AgentCaller) {
  return getPrisma().accountWorkspace.findUnique({
    where: { userId },
    select: { workspaceId: true, generation: true },
  });
}

/** Store checked Career details suggestions for the owner to review.
 * The connection, workspace, and share are rechecked under the owner lock, so
 * nothing arrives after the owner disconnects the app or removes the share.
 * @param caller Verified user and app.
 * @param proposal Exact proposal text.
 * @param checked Result of checking that text.
 * @param target Workspace the check used.
 * @param target.workspaceId Workspace identity.
 * @param target.generation Workspace generation.
 * @param target.shareId Share the check used, if any.
 * @returns Version number, or why nothing was stored: `ended` connection, workspace or share, too many `versions`, or `full` storage.
 * @example await storeCareerProposal(caller, text, checked, { ...workspace, shareId })
 */
export async function storeCareerProposal(
  { userId, clientId, consentId }: AgentCaller,
  proposal: string,
  { handoffId, proposalId, changes }: CheckedCareerProposal,
  {
    workspaceId,
    generation,
    shareId,
  }: { workspaceId: string; generation: number; shareId?: string },
): Promise<number | "ended" | "versions" | "full"> {
  return getPrisma().$transaction(async (tx) => {
    await lockOwner(tx, userId);
    const now = new Date();
    const consent = await tx.oauthConsent.findFirst({
      where: { id: consentId, userId, clientId },
      select: { client: { select: { name: true } } },
    });
    const workspace = await tx.accountWorkspace.count({
      where: { userId, workspaceId, generation },
    });
    const shared =
      !shareId ||
      (await tx.careerShare.count({
        where: { id: shareId, userId, clientId, expiresAt: { gt: now } },
      }));
    if (!consent || !workspace || !shared) return "ended";
    const digest = sha256(proposal);
    const identity = { userId, clientId, handoffId, proposalId };
    const existing = await tx.careerProposal.findUnique({
      where: { userId_clientId_handoffId_proposalId: identity },
      select: { id: true, sha256: true, number: true, keepUntil: true },
    });
    const current = existing && existing.keepUntil > now ? existing : null;
    if (current?.sha256 === digest) return current.number;
    if (current && current.number >= CAREER_SHARE_LIMITS.versions)
      return "versions";
    const data = {
      content: proposal,
      sha256: digest,
      changes,
      receivedAt: now,
      keepUntil: new Date(
        now.getTime() + AGENT_REVIEW_LIMITS.suggestionDays * 86_400_000,
      ),
    };
    if (current) {
      const { number } = await tx.careerProposal.update({
        where: { id: current.id },
        data: { ...data, number: { increment: 1 } },
        select: { number: true },
      });
      return number;
    }
    // Expired rows and versions the owner already used make room for new ones.
    await tx.careerProposal.deleteMany({
      where: { userId, keepUntil: { lte: now } },
    });
    const kept = await tx.careerProposal.findMany({
      where: { userId },
      orderBy: { receivedAt: "asc" },
      select: { id: true, number: true, handledProposal: true },
    });
    if (kept.length >= CAREER_SHARE_LIMITS.proposals) {
      const used = kept.find((item) => item.handledProposal >= item.number);
      if (!used) return "full";
      await tx.careerProposal.delete({ where: { id: used.id } });
    }
    await tx.careerProposal.create({
      data: {
        ...data,
        ...identity,
        id: randomUUID(),
        clientName: consent.client.name ?? "An AI app",
        workspaceId,
        generation,
      },
      select: { id: true },
    });
    return 1;
  }, TRANSACTION);
}

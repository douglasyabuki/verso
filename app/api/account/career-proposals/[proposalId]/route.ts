import { proposalNumber } from "@/lib/account/agent-review-api";
import { readAgentConnections } from "@/lib/account/agent-review-repository";
import { accountJson, accountRequest } from "@/lib/account/api";
import {
  markCareerProposalHandled,
  readCareerSuggestions,
  removeCareerProposal,
} from "@/lib/account/career-exchange";
import { getPrisma } from "@/lib/account/prisma";
import { routeId } from "@/lib/account/release-api";

type Context = RouteContext<"/api/account/career-proposals/[proposalId]">;

/** Read received Career details suggestions. */
export async function GET(
  request: Request,
  context: Context,
): Promise<Response> {
  const { proposalId } = await context.params;
  return accountRequest(request, async (userId) =>
    accountJson(await readCareerSuggestions(userId, routeId(proposalId))),
  );
}

/** Record that changes from the version named by `?proposal=` were saved. */
export async function PATCH(
  request: Request,
  context: Context,
): Promise<Response> {
  const { proposalId } = await context.params;
  return accountRequest(request, async (userId) => {
    await markCareerProposalHandled(
      userId,
      routeId(proposalId),
      proposalNumber(request),
    );
    return accountJson(await readAgentConnections(getPrisma(), userId));
  });
}

/** Remove suggestions. `?proposal=` names the version the owner saw. */
export async function DELETE(
  request: Request,
  context: Context,
): Promise<Response> {
  const { proposalId } = await context.params;
  return accountRequest(request, async (userId) => {
    await removeCareerProposal(
      userId,
      routeId(proposalId),
      proposalNumber(request),
    );
    return accountJson(await readAgentConnections(getPrisma(), userId));
  });
}

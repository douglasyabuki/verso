import { readAgentConnections } from "@/lib/account/agent-review-repository";
import { accountJson, accountRequest } from "@/lib/account/api";
import { removeCareerShare } from "@/lib/account/career-exchange";
import { getPrisma } from "@/lib/account/prisma";
import { routeId } from "@/lib/account/release-api";

/** Stop an app from reading one share of Career details. */
export async function DELETE(
  request: Request,
  context: RouteContext<"/api/account/career-shares/[shareId]">,
): Promise<Response> {
  const { shareId } = await context.params;
  return accountRequest(request, async (userId) => {
    await removeCareerShare(userId, routeId(shareId));
    return accountJson(await readAgentConnections(getPrisma(), userId));
  });
}

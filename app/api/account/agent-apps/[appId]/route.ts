import { connectionId } from "@/lib/account/agent-review-api";
import { disconnectAgent } from "@/lib/account/agent-review-repository";
import { accountJson, accountRequest } from "@/lib/account/api";

/** Disconnect one AI app; its next connector request is refused. */
export async function DELETE(
  request: Request,
  context: RouteContext<"/api/account/agent-apps/[appId]">,
): Promise<Response> {
  const { appId } = await context.params;
  return accountRequest(request, async (userId) =>
    accountJson(await disconnectAgent(userId, connectionId(appId))),
  );
}

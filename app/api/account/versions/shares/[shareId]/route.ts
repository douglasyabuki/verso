import { accountJson, accountRequest } from "@/lib/account/api";
import { routeId } from "@/lib/account/release-api";
import { revokeAccountVersionShare } from "@/lib/account/version-share-repository";

/** Revoke one version share; its URL stops working on the next request. */
export async function DELETE(
  request: Request,
  context: RouteContext<"/api/account/versions/shares/[shareId]">,
): Promise<Response> {
  const { shareId } = await context.params;
  return accountRequest(request, async (userId) =>
    accountJson(await revokeAccountVersionShare(userId, routeId(shareId))),
  );
}

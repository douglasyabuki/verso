import { accountJson, accountRequest } from "@/lib/account/api";
import { routeId } from "@/lib/account/release-api";
import { revokeReviewLink } from "@/lib/account/review-link-repository";

/** Revoke one review link; its page and files stop working on the next request. */
export async function DELETE(
  request: Request,
  context: RouteContext<"/api/account/review-links/[linkId]">,
): Promise<Response> {
  const { linkId } = await context.params;
  return accountRequest(request, async (userId) =>
    accountJson(await revokeReviewLink(userId, routeId(linkId))),
  );
}

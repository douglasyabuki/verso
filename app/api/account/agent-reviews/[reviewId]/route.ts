import { proposalNumber } from "@/lib/account/agent-review-api";
import {
  markAgentReviewHandled,
  readAgentSuggestions,
  removeAgentReview,
} from "@/lib/account/agent-review-repository";
import { accountJson, accountRequest } from "@/lib/account/api";
import { routeId } from "@/lib/account/release-api";

type Context = RouteContext<"/api/account/agent-reviews/[reviewId]">;

/** Read received suggestions and the review they answer. */
export async function GET(
  request: Request,
  context: Context,
): Promise<Response> {
  const { reviewId } = await context.params;
  return accountRequest(request, async (userId) =>
    accountJson(await readAgentSuggestions(userId, routeId(reviewId))),
  );
}

/** Record that changes from the suggestions named by `?proposal=` were saved. */
export async function PATCH(
  request: Request,
  context: Context,
): Promise<Response> {
  const { reviewId } = await context.params;
  return accountRequest(request, async (userId) =>
    accountJson(
      await markAgentReviewHandled(
        userId,
        routeId(reviewId),
        proposalNumber(request),
      ),
    ),
  );
}

/** Remove one review. `?proposal=` names the suggestions the owner saw. */
export async function DELETE(
  request: Request,
  context: Context,
): Promise<Response> {
  const { reviewId } = await context.params;
  return accountRequest(request, async (userId) =>
    accountJson(
      await removeAgentReview(
        userId,
        routeId(reviewId),
        proposalNumber(request),
      ),
    ),
  );
}

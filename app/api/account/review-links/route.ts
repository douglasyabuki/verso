import { accountJson, accountRequest } from "@/lib/account/api";
import { readReviewLinkUpload } from "@/lib/account/release-api";
import { createReviewLink } from "@/lib/account/review-link-repository";

/** Share one reviewed package; retries with the same operation ID replay it. */
export async function POST(request: Request): Promise<Response> {
  return accountRequest(request, async (userId) => {
    const { metadata, files } = await readReviewLinkUpload(request);
    return accountJson(await createReviewLink(userId, metadata, files));
  });
}

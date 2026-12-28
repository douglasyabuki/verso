import { readAgentReviewUpload } from "@/lib/account/agent-review-api";
import {
  readAgentConnections,
  sendAgentReview,
} from "@/lib/account/agent-review-repository";
import { accountJson, accountRequest } from "@/lib/account/api";
import { getPrisma } from "@/lib/account/prisma";

/** List connected AI apps and the reviews sent to them, without resume content. */
export async function GET(request: Request): Promise<Response> {
  return accountRequest(request, async (userId) =>
    accountJson(await readAgentConnections(getPrisma(), userId)),
  );
}

/** Send one confirmed review to one app; retries with the same operation ID replay it. */
export async function POST(request: Request): Promise<Response> {
  return accountRequest(request, async (userId) => {
    const { metadata, files } = await readAgentReviewUpload(request);
    return accountJson(await sendAgentReview(userId, metadata, files));
  });
}

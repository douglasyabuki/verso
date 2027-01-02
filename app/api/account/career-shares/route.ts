import {
  accountJson,
  accountRequest,
  readAccountBody,
} from "@/lib/account/api";
import { careerShareRequestSchema } from "@/lib/account/career-share-api";
import { sendCareerShare } from "@/lib/account/career-share-repository";

/** Send chosen Career details to one app; retries with the same operation ID replay it. */
export async function POST(request: Request): Promise<Response> {
  return accountRequest(request, async (userId) =>
    accountJson(
      await sendCareerShare(
        userId,
        await readAccountBody(request, careerShareRequestSchema),
      ),
    ),
  );
}

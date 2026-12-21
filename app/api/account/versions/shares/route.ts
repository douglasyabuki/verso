import { z } from "zod";

import {
  accountJson,
  accountRequest,
  readAccountBody,
} from "@/lib/account/api";
import { shareAccountVersion } from "@/lib/account/version-share-repository";
import type { ShareVersionRequest } from "@/types-and-constants/releases";

const schema: z.ZodType<ShareVersionRequest> = z.strictObject({
  operationId: z.uuid(),
  collectionId: z.uuid(),
  versionId: z.uuid(),
});

/** Share one stored version PDF; retries with the same operation ID replay it. */
export async function POST(request: Request): Promise<Response> {
  return accountRequest(request, async (userId) =>
    accountJson(
      await shareAccountVersion(userId, await readAccountBody(request, schema)),
    ),
  );
}

import { z } from "zod";

import {
  accountJson,
  accountRequest,
  readAccountBody,
} from "@/lib/account/api";
import {
  changeAccountVersionDetails,
  readAccountVersionDetails,
} from "@/lib/account/version-details-repository";
import { versionDetailChangeSchema } from "@/lib/career/version-details";

const schema = z.strictObject({
  operationId: z.uuid(),
  collectionId: z.uuid(),
  workspaceId: z.string().min(1).max(200),
  generation: z.number().int().nonnegative(),
  revision: z.number().int().nonnegative(),
  resumeId: z.string().min(1).max(200),
  change: versionDetailChangeSchema,
});

type Context = RouteContext<"/api/account/versions/[versionId]/details">;

/** Return one active version's private title and notes. */
export async function GET(
  request: Request,
  context: Context,
): Promise<Response> {
  const { versionId } = await context.params;
  return accountRequest(request, async (userId) =>
    accountJson(
      await readAccountVersionDetails(userId, {
        versionId: z.uuid().parse(versionId),
        collectionId: z
          .uuid()
          .parse(new URL(request.url).searchParams.get("collectionId")),
      }),
    ),
  );
}

/** Rename one version, or add, edit or delete one of its notes. */
export async function POST(
  request: Request,
  context: Context,
): Promise<Response> {
  const { versionId } = await context.params;
  return accountRequest(request, async (userId) =>
    accountJson(
      await changeAccountVersionDetails(userId, {
        ...(await readAccountBody(request, schema)),
        versionId: z.uuid().parse(versionId),
      }),
    ),
  );
}

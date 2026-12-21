import { z } from "zod";

import {
  accountJson,
  accountRequest,
  readAccountBody,
} from "@/lib/account/api";
import { deleteAccountVersion } from "@/lib/account/version-repository";

const schema = z.strictObject({
  collectionId: z.uuid(),
  workspaceId: z.string().min(1).max(200),
  generation: z.number().int().nonnegative(),
  revision: z.number().int().nonnegative(),
  resumeId: z.string().min(1).max(200),
});

/** Permanently delete one private version. */
export async function DELETE(
  request: Request,
  context: RouteContext<"/api/account/versions/[versionId]">,
): Promise<Response> {
  const { versionId } = await context.params;
  return accountRequest(request, async (userId) => {
    const scope = await readAccountBody(request, schema);
    await deleteAccountVersion(userId, { ...scope, versionId });
    return accountJson({ deleted: true });
  });
}

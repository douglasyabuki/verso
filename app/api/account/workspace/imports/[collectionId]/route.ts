import { z } from "zod";

import { accountJson, accountRequest } from "@/lib/account/api";
import { discardAccountImport } from "@/lib/account/version-import-repository";

/** Discard a staged import that the review closed without adopting. */
export async function DELETE(
  request: Request,
  context: RouteContext<"/api/account/workspace/imports/[collectionId]">,
): Promise<Response> {
  const { collectionId } = await context.params;
  return accountRequest(request, async (userId) => {
    await discardAccountImport(userId, z.uuid().parse(collectionId));
    return accountJson({ discarded: true });
  });
}

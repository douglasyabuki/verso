import { accountJson, accountRequest } from "@/lib/account/api";
import { readAccountCollections } from "@/lib/account/version-import-repository";

/** Return the committed identity with its active versions and the previous collection's version IDs. */
export async function GET(request: Request): Promise<Response> {
  return accountRequest(request, async (userId) =>
    accountJson(await readAccountCollections(userId)),
  );
}

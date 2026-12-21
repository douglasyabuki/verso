import { z } from "zod";

import {
  accountJson,
  accountRequest,
  readAccountBody,
} from "@/lib/account/api";
import { stageAccountImport } from "@/lib/account/version-import-repository";
import { versionArchiveSchema } from "@/lib/career/version-backup";
import { VERSION_LIMITS } from "@/types-and-constants/versions";

const schema = z.strictObject({
  collectionId: z.uuid(),
  versions: z
    .array(versionArchiveSchema)
    .min(1)
    .max(VERSION_LIMITS.perCollection),
});

/** Start or resume the account's one private staged import and report its uploaded parts. */
export async function POST(request: Request): Promise<Response> {
  return accountRequest(request, async (userId) => {
    const { collectionId, versions } = await readAccountBody(request, schema);
    return accountJson(
      await stageAccountImport(userId, collectionId, versions),
    );
  });
}

import { z } from "zod";

import { accountJson, accountRequest } from "@/lib/account/api";
import { readBoundedBody } from "@/lib/account/release-api";
import { uploadStagedPart } from "@/lib/account/version-import-repository";
import { VERSION_LIMITS } from "@/types-and-constants/versions";

const params = z.strictObject({
  collectionId: z.uuid(),
  versionId: z.uuid(),
  part: z.enum(["snapshot", "pdf"]),
});

/** Upload one staged version's canonical snapshot or original PDF as the raw request body. */
export async function PUT(
  request: Request,
  context: RouteContext<"/api/account/workspace/imports/[collectionId]/versions/[versionId]">,
): Promise<Response> {
  const route = await context.params;
  return accountRequest(request, async (userId) => {
    const { collectionId, versionId, part } = params.parse({
      ...route,
      part: new URL(request.url).searchParams.get("part"),
    });
    const bytes = await readBoundedBody(
      request,
      part === "pdf" ? VERSION_LIMITS.pdfBytes : VERSION_LIMITS.snapshotBytes,
      `A private version ${part === "pdf" ? "PDF" : "snapshot"} exceeds 4 MiB.`,
    );
    await uploadStagedPart(userId, collectionId, versionId, part, bytes);
    return accountJson({ stored: true });
  });
}

import { z } from "zod";

import {
  accountJson,
  accountRequest,
  readAccountBody,
} from "@/lib/account/api";
import {
  accountResumeOperation,
  discardAccountDeletions,
  reviewAccountResumeDeletion,
} from "@/lib/account/resume-deletion-repository";
import {
  resumeDeleteSchema,
  resumeOperationSchema,
} from "@/lib/career/resume-deletion";

const discardSchema = z.strictObject({
  deletionIds: z.array(z.uuid()).min(1).max(200),
});

/** Review the versions and public URLs one resume deletion affects. */
export function GET(request: Request) {
  return accountRequest(request, async (userId) =>
    accountJson(
      await reviewAccountResumeDeletion(
        userId,
        resumeDeleteSchema.shape.scope.parse(
          new URL(request.url).searchParams.get("scope"),
        ),
      ),
    ),
  );
}

/** Commit a reviewed deletion or its Undo; retries replay the receipt. */
export function POST(request: Request) {
  return accountRequest(request, async (userId) =>
    accountJson(
      await accountResumeOperation(
        userId,
        await readAccountBody(request, resumeOperationSchema),
        "commit",
      ),
    ),
  );
}

/** Retire an unresolved operation so a delayed copy cannot commit. */
export function DELETE(request: Request) {
  return accountRequest(request, async (userId) =>
    accountJson(
      await accountResumeOperation(
        userId,
        await readAccountBody(request, resumeOperationSchema),
        "retire",
      ),
    ),
  );
}

/** Discard deleted versions that no history entry can restore. */
export function PATCH(request: Request) {
  return accountRequest(request, async (userId) => {
    const { deletionIds } = await readAccountBody(request, discardSchema);
    await discardAccountDeletions(userId, deletionIds);
    return accountJson({ discarded: true });
  });
}

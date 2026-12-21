import {
  accountJson,
  accountRequest,
  readAccountBody,
  saveRequestSchema,
} from "@/lib/account/api";
import {
  commitAccountRecordOperation,
  commitAccountSave,
} from "@/lib/account/workspace-repository";
import { recordOperationSchema } from "@/lib/career/record-deletion";

/** Commit one prepared scope Save; retries with the same ID replay its receipt. */
export async function POST(request: Request): Promise<Response> {
  return accountRequest(request, async (userId) => {
    const body = await readAccountBody(
      request,
      saveRequestSchema.or(recordOperationSchema),
    );
    return accountJson(
      "kind" in body
        ? await commitAccountRecordOperation(userId, body, "first")
        : await commitAccountSave(userId, body),
    );
  });
}

/** Explicit retry of the original immutable record operation. */
export async function PATCH(request: Request): Promise<Response> {
  return accountRequest(request, async (userId) =>
    accountJson(
      await commitAccountRecordOperation(
        userId,
        await readAccountBody(request, recordOperationSchema),
        "retry",
      ),
    ),
  );
}

/** Retire an unresolved record operation so delayed copies cannot commit. */
export async function DELETE(request: Request): Promise<Response> {
  return accountRequest(request, async (userId) =>
    accountJson(
      await commitAccountRecordOperation(
        userId,
        await readAccountBody(request, recordOperationSchema),
        "retire",
      ),
    ),
  );
}

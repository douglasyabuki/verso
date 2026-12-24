import { z } from "zod";

import {
  accountJson,
  accountRequest,
  readAccountBody,
} from "@/lib/account/api";
import { readPdfUpload } from "@/lib/account/release-api";
import {
  accountVersionOperation,
  readAccountVersions,
} from "@/lib/account/version-repository";
import { pdfBaseSchema } from "@/lib/career/pdf-filename";
import { versionTitleSchema } from "@/lib/career/version-details";
import { VERSION_PDF_LIMIT } from "@/lib/career/versions";
import {
  VERSION_LIMITS,
  type VersionRequest,
} from "@/types-and-constants/versions";

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const schema: z.ZodType<VersionRequest> = z.strictObject({
  operationId: z.uuid(),
  collectionId: z.uuid(),
  workspaceId: z.string().min(1).max(200),
  generation: z.number().int().nonnegative(),
  revision: z.number().int().nonnegative(),
  resumeId: z.string().min(1).max(200),
  snapshotSha256: digest,
  pdfSha256: digest,
  fingerprint: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  title: versionTitleSchema.optional(),
  pdfBaseFilename: pdfBaseSchema.optional(),
});
const selection = z.strictObject({
  collectionId: z.uuid(),
  versionId: z.uuid(),
  part: z.enum(["pdf", "snapshot"]),
});

export function GET(request: Request) {
  return accountRequest(request, async (userId) => {
    const params = new URL(request.url).searchParams;
    const result = await readAccountVersions(
      userId,
      params.size ? selection.parse(Object.fromEntries(params)) : undefined,
    );
    if (result instanceof Uint8Array)
      return new Response(Uint8Array.from(result), {
        headers: {
          "Cache-Control": "no-store",
          "Content-Type": "application/pdf",
          "Content-Disposition": 'attachment; filename="resume.pdf"',
          "X-Content-Type-Options": "nosniff",
        },
      });
    return accountJson(result);
  });
}

export function POST(request: Request) {
  return accountRequest(request, async (userId) => {
    const { metadata, pdf } = await readPdfUpload(
      request,
      schema,
      VERSION_LIMITS.pdfBytes + 64 * 1024,
      VERSION_PDF_LIMIT,
    );
    return accountJson(await accountVersionOperation(userId, metadata, pdf));
  });
}

export function PATCH(request: Request) {
  return accountRequest(request, async (userId) =>
    accountJson(
      await accountVersionOperation(
        userId,
        await readAccountBody(request, schema),
        "check",
      ),
    ),
  );
}

export function DELETE(request: Request) {
  return accountRequest(request, async (userId) =>
    accountJson(
      await accountVersionOperation(
        userId,
        await readAccountBody(request, schema),
        "retire",
      ),
    ),
  );
}

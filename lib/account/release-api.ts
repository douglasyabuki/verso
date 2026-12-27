import "server-only";

import { z } from "zod";

import { AccountStoreError } from "@/lib/account/workspace-repository";
import type {
  LinkAction,
  ReleaseAction,
  ReleaseRequestMetadata,
  ReviewLinkRequest,
} from "@/types-and-constants/releases";
import {
  RELEASE_LIMITS,
  REVIEW_LINK_LIMITS,
} from "@/types-and-constants/releases";

/** Upload bodies carry one PDF plus small multipart metadata. */
const MAX_UPLOAD_BYTES = RELEASE_LIMITS.pdfBytes + 64 * 1024;

const opaqueId = z.string().min(1).max(200);
const count = z.number().int().nonnegative();

/** Strict release metadata schema; unknown fields are rejected. */
export const releaseMetadataSchema: z.ZodType<ReleaseRequestMetadata> =
  z.strictObject({
    operationId: z.uuid(),
    resumeId: opaqueId,
    workspaceId: opaqueId,
    revision: count,
    generation: count,
    fingerprint: z.string().min(1).max(200),
    templateId: z.string().min(1).max(200),
    advance: z.boolean(),
    automatic: z.boolean(),
    saveOperationId: z.uuid().optional(),
  });

const digest = z.string().regex(/^[a-f0-9]{64}$/);

/** Strict review link metadata; the server derives everything else from the files. */
const reviewLinkSchema: z.ZodType<ReviewLinkRequest> = z.strictObject({
  operationId: z.uuid(),
  collectionId: z.uuid(),
  workspaceId: opaqueId,
  generation: count,
  revision: count,
  resumeId: opaqueId,
  reviewSha256: digest,
  pdf: z
    .strictObject({
      sha256: digest,
      fingerprint: z.string().regex(/^sha256:[a-f0-9]{64}$/),
    })
    .optional(),
});

/** Strict link action schema. */
export const linkActionSchema: z.ZodType<LinkAction> = z.discriminatedUnion(
  "action",
  [
    z.strictObject({ action: z.literal("set-latest"), releaseId: z.uuid() }),
    z.strictObject({ action: z.literal("auto-release"), enabled: z.boolean() }),
  ],
);

/** Strict release action schema. */
export const releaseActionSchema: z.ZodType<ReleaseAction> = z.strictObject({
  action: z.enum(["revoke", "restore"]),
});

/** Validate a path identity before it reaches the database.
 * @param value Route parameter.
 * @returns {string} The UUID; throws `invalid` otherwise.
 * @example const linkId = routeId((await context.params).linkId)
 */
export function routeId(value: string): string {
  const parsed = z.uuid().safeParse(value);
  if (!parsed.success)
    throw new AccountStoreError("invalid", "The request is malformed.");
  return parsed.data;
}

/** Read one bounded multipart release upload: a strict JSON `metadata` field and a `pdf` file.
 * @param request Incoming request.
 * @returns Parsed metadata and PDF bytes; throws typed errors for oversized or malformed input.
 * @example const { metadata, pdf } = await readReleaseUpload(request)
 */
export async function readReleaseUpload(
  request: Request,
): Promise<{ metadata: ReleaseRequestMetadata; pdf: Uint8Array }> {
  return readPdfUpload(
    request,
    releaseMetadataSchema,
    MAX_UPLOAD_BYTES,
    "This PDF is larger than the 4 MiB release limit.",
  );
}

/** Read a request body without buffering more than its limit.
 * @param request Authenticated upload.
 * @param maximum Byte limit.
 * @param message Action-specific size feedback.
 * @returns {Promise<Uint8Array<ArrayBuffer>>} The original bytes; throws `payload_too_large` past the limit.
 * @example await readBoundedBody(request, VERSION_LIMITS.pdfBytes, "Too large.")
 */
export async function readBoundedBody(
  request: Request,
  maximum: number,
  message: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const tooLarge = () => new AccountStoreError("payload_too_large", message);
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > maximum) throw tooLarge();
  const reader = request.body?.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maximum) {
      await reader.cancel();
      throw tooLarge();
    }
    chunks.push(Uint8Array.from(value));
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/** Read multipart fields after bounding the complete request.
 * @param request Authenticated upload.
 * @param maximum Byte limit including metadata and multipart overhead.
 * @param message Action-specific size feedback.
 * @returns {Promise<FormData>} Parsed fields; throws `payload_too_large` or `invalid`.
 * @example const form = await readBoundedForm(request, limit, "Too large.")
 */
export async function readBoundedForm(
  request: Request,
  maximum: number,
  message: string,
): Promise<FormData> {
  const body = new Blob([await readBoundedBody(request, maximum, message)]);
  try {
    return await new Response(body, {
      headers: { "content-type": request.headers.get("content-type") ?? "" },
    }).formData();
  } catch {
    throw new AccountStoreError("invalid", "The request is malformed.");
  }
}

/** Parse one bounded multipart PDF with strict metadata.
 * @param request Authenticated upload.
 * @param schema Metadata validator.
 * @param maximum Request byte limit including multipart overhead.
 * @param message Action-specific size feedback.
 * @returns Parsed metadata and original bytes, or a typed rejection.
 * @example await readPdfUpload(request,schema,limit,message)
 */
export async function readPdfUpload<T>(
  request: Request,
  schema: z.ZodType<T>,
  maximum: number,
  message: string,
) {
  const form = await readBoundedForm(request, maximum, message);
  const keys = [...new Set(form.keys())].sort();
  const metadata = form.get("metadata");
  const pdf = form.get("pdf");
  if (
    keys.join(",") !== "metadata,pdf" ||
    form.getAll("metadata").length !== 1 ||
    form.getAll("pdf").length !== 1 ||
    typeof metadata !== "string" ||
    !(pdf instanceof Blob)
  )
    throw new AccountStoreError("invalid", "The request is malformed.");
  return {
    metadata: schema.parse(JSON.parse(metadata)),
    pdf: new Uint8Array(await pdf.arrayBuffer()),
  };
}

/** Read one review package: strict JSON `metadata`, a `review` file, and an optional `pdf` file.
 * The limit covers the whole request, so metadata cannot exceed it either.
 * @param request Authenticated upload.
 * @returns Parsed metadata and the original file bytes; throws typed errors for oversized or malformed input.
 * @example const { metadata, files } = await readReviewLinkUpload(request)
 */
export async function readReviewLinkUpload(request: Request): Promise<{
  metadata: ReviewLinkRequest;
  files: { review: Uint8Array<ArrayBuffer>; pdf?: Uint8Array<ArrayBuffer> };
}> {
  const form = await readBoundedForm(
    request,
    REVIEW_LINK_LIMITS.requestBytes,
    "These files are too large for a review link. Download them and attach them to your AI.",
  );
  const metadata = form.get("metadata");
  const review = form.get("review");
  const pdf = form.get("pdf");
  if (
    !["metadata,review", "metadata,pdf,review"].includes(
      [...form.keys()].sort().join(","),
    ) ||
    typeof metadata !== "string" ||
    !(review instanceof Blob) ||
    (pdf !== null && !(pdf instanceof Blob))
  )
    throw new AccountStoreError("invalid", "The request is malformed.");
  return {
    metadata: reviewLinkSchema.parse(JSON.parse(metadata)),
    files: {
      review: new Uint8Array(await review.arrayBuffer()),
      ...(pdf && { pdf: new Uint8Array(await pdf.arrayBuffer()) }),
    },
  };
}

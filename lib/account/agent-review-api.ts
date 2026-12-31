import "server-only";

import { z } from "zod";

import { readBoundedForm } from "@/lib/account/release-api";
import { AccountStoreError } from "@/lib/account/workspace-repository";
import {
  AGENT_REVIEW_LIMITS,
  type AgentReviewRequest,
} from "@/types-and-constants/agent-review";

const opaqueId = z.string().min(1).max(200);
const count = z.int().nonnegative();
const digest = z.string().regex(/^[a-f0-9]{64}$/);

const pageNumber = z.int().min(1).max(500);
const imageSchema = z.union([
  z.strictObject({
    kind: z.enum(["page", "top", "bottom"]),
    page: pageNumber,
  }),
  z.strictObject({
    kind: z.literal("preview"),
    page: pageNumber,
    testId: z.string().max(40),
  }),
]);

const requestSchema: z.ZodType<AgentReviewRequest> = z.strictObject({
  operationId: z.uuid(),
  appId: opaqueId,
  collectionId: z.uuid(),
  workspaceId: opaqueId,
  generation: count,
  revision: count,
  resumeId: opaqueId,
  reviewSha256: digest,
  goal: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("none") }),
    z.strictObject({ kind: z.literal("keep") }),
    z.strictObject({ kind: z.literal("max"), pages: z.int().min(1) }),
  ]),
  pdf: z
    .strictObject({
      fingerprint: z.string().regex(/^sha256:[a-f0-9]{64}$/),
      pages: z.array(digest).min(1).max(AGENT_REVIEW_LIMITS.pages),
      images: z.array(imageSchema).max(AGENT_REVIEW_LIMITS.pages).optional(),
    })
    .nullable(),
});

/** Read one review to send: strict JSON `metadata`, a `review` file, and `page` images in order.
 * @param request Authenticated upload.
 * @returns Parsed metadata and the original file bytes; throws typed errors for oversized or malformed input.
 * @example const { metadata, files } = await readAgentReviewUpload(request)
 */
export async function readAgentReviewUpload(request: Request) {
  const form = await readBoundedForm(
    request,
    AGENT_REVIEW_LIMITS.requestBytes,
    "This review is too large to send. Download the files and attach them to your AI.",
  );
  const metadata = form.getAll("metadata");
  const review = form.getAll("review");
  const pages = form.getAll("page");
  const known = metadata.length + review.length + pages.length;
  if (
    [...form.keys()].length !== known ||
    metadata.length !== 1 ||
    typeof metadata[0] !== "string" ||
    review.length !== 1 ||
    !(review[0] instanceof Blob) ||
    !pages.every((page) => page instanceof Blob)
  )
    throw new AccountStoreError("invalid", "The request is malformed.");
  const bytes = async (file: Blob) => new Uint8Array(await file.arrayBuffer());
  return {
    metadata: requestSchema.parse(JSON.parse(metadata[0])),
    files: {
      review: await bytes(review[0]),
      pages: await Promise.all(pages.map(bytes)),
    },
  };
}

/** Validate a connection identity from a path before it reaches the database.
 * @param value Route parameter.
 * @returns {string} The ID; throws `invalid` otherwise.
 * @example const appId = connectionId((await context.params).appId)
 */
export function connectionId(value: string): string {
  const parsed = opaqueId.safeParse(value);
  if (!parsed.success)
    throw new AccountStoreError("invalid", "The request is malformed.");
  return parsed.data;
}

/** Read which suggestions a change to a stored review refers to.
 * @param request Request with a `proposal` query parameter.
 * @returns {number} Proposal number, or 0 when the owner saw none; throws `invalid` otherwise.
 * @example await removeAgentReview(userId, id, proposalNumber(request))
 */
export function proposalNumber(request: Request): number {
  const parsed = z
    .string()
    .regex(/^\d{1,4}$/)
    .safeParse(new URL(request.url).searchParams.get("proposal"));
  if (!parsed.success)
    throw new AccountStoreError("invalid", "The request is malformed.");
  return Number(parsed.data);
}

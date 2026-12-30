import { randomUUID } from "node:crypto";

import type { AgentCaller } from "@/lib/account/agent-access";
import type { AgentReviewFiles } from "@/lib/account/agent-review-repository";
import { savedOutputFingerprint } from "@/lib/account/saved-output";
import { loadAccountWorkspace } from "@/lib/account/workspace-repository";
import { validateDocument } from "@/lib/career/model";
import { sha256Hex } from "@/lib/career/output";
import {
  exportResumeReview,
  prepareResumeReview,
} from "@/lib/career/resume-review";
import { encodeIndexedPng } from "@/lib/output/indexed-png";
import largeWorkspace from "@/tests/fixtures/large-review-workspace.json";
import type { TestDatabase } from "@/tests/support/db/database";
import {
  type AgentReviewRequest,
  REVIEW_SCOPES,
} from "@/types-and-constants/agent-review";
import {
  REVIEW_AREAS,
  type ReviewArea,
  type ReviewLayoutTests,
} from "@/types-and-constants/resume-review";

/** Fictional four-page resume whose complete review needs several JSON parts. */
export const largeReviewDocument = () =>
  validateDocument(structuredClone(largeWorkspace));

/** Connect one app without going through its sign-in.
 * @param database Isolated test database.
 * @param userId Owner.
 * @param host Host of the app's client document.
 * @param scopes Granted permissions.
 * @returns {Promise<AgentCaller>} Identity its verified token would have.
 * @example const caller = await connectAgent(database, "owner")
 */
export async function connectAgent(
  { prisma }: Pick<TestDatabase, "prisma">,
  userId: string,
  host = "agent.example",
  scopes: string[] = Object.keys(REVIEW_SCOPES),
): Promise<AgentCaller> {
  const clientId = `https://${host}/client.json`;
  await prisma.oauthClient.upsert({
    where: { clientId },
    create: { id: randomUUID(), clientId, name: host },
    update: {},
  });
  const consentId = randomUUID();
  const now = new Date();
  await prisma.oauthConsent.create({
    data: {
      id: consentId,
      clientId,
      userId,
      scopes,
      createdAt: now,
      updatedAt: now,
    },
  });
  return { userId, clientId, consentId, scopes: new Set(scopes) };
}

/** Prepare one review exactly as the review dialog would.
 * @param userId Owner of a saved workspace.
 * @param appId Connection that receives it.
 * @param options Areas, review ID, layout test results, and number of pages; no pages means a JSON-only review.
 * @returns Request, files, and the exported review.
 * @example const { request, files } = await prepareReview("owner", caller.consentId)
 */
export async function prepareReview(
  userId: string,
  appId: string,
  {
    areas = REVIEW_AREAS,
    id = `v2-${randomUUID().slice(0, 8)}`,
    pages = 2,
    layoutTests,
  }: {
    areas?: readonly ReviewArea[];
    id?: string;
    pages?: number;
    layoutTests?: ReviewLayoutTests;
  } = {},
) {
  const head = (await loadAccountWorkspace(userId))!;
  const [resume] = head.document.resumes;
  const review = exportResumeReview(
    {
      ...prepareResumeReview(head.document, resume.id, head.revision)!,
      layoutTests,
    },
    head.revision,
    id,
    new Set(),
    true,
    pages > 0,
    randomUUID(),
    [...areas],
  );
  const bytes = new TextEncoder().encode(JSON.stringify(review, null, 2));
  const images = Array.from({ length: pages }, (_, index) =>
    encodeIndexedPng(
      new Uint8Array(8 * 8 * 4).fill(index * 40),
      8,
      8,
      ["#000000"],
      16,
    ),
  );
  const request: AgentReviewRequest = {
    operationId: randomUUID(),
    appId,
    collectionId: head.collectionId!,
    workspaceId: head.workspaceId,
    generation: head.generation,
    revision: head.revision,
    resumeId: resume.id,
    reviewSha256: await sha256Hex(bytes),
    goal: { kind: "none" },
    pdf: pages
      ? {
          fingerprint: (await savedOutputFingerprint(
            head.document,
            resume.id,
          ))!,
          pages: await Promise.all(images.map((image) => sha256Hex(image))),
        }
      : null,
  };
  const files: AgentReviewFiles = { review: bytes, pages: images };
  return { request, files, review };
}

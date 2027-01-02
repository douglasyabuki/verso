import "server-only";

import { randomUUID } from "node:crypto";

import type { AgentCaller } from "@/lib/account/agent-access";
import { reviewConnectorEnabled, reviewConnectorUrl } from "@/lib/account/auth";
import { readCareerExchanges } from "@/lib/account/career-exchange";
import { getPrisma } from "@/lib/account/prisma";
import { purgeAgentReviews } from "@/lib/account/review-link-cleanup";
import {
  checkSavedReview,
  packageReplayed,
  readReviewJson,
  recordPackage,
  sha256,
} from "@/lib/account/review-package";
import {
  AccountStoreError,
  lockOwner,
  requestHash,
  TRANSACTION,
} from "@/lib/account/workspace-repository";
import { validateDocument } from "@/lib/career/model";
import { canonicalJson } from "@/lib/career/output";
import { reviewInstructions } from "@/lib/career/review-instructions";
import type { Prisma } from "@/lib/generated/prisma/client";
import {
  AGENT_ACCESS_SECONDS,
  AGENT_REVIEW_LIMITS,
  type AgentConnections,
  type AgentReviewRequest,
  type AgentReviewResponse,
  type AgentReviewSummary,
  type AgentSuggestions,
  knownScopes,
  REVIEW_SCOPES,
  type ReviewImage,
} from "@/types-and-constants/agent-review";
import type { CareerDocument } from "@/types-and-constants/career";

type Transaction = Prisma.TransactionClient;

const CHANGED =
  "The saved workspace no longer matches this review. Reopen the review and send it again.";

/** Uploaded files of one review. */
export type AgentReviewFiles = {
  review: Uint8Array<ArrayBuffer>;
  pages: Uint8Array<ArrayBuffer>[];
};

const summarySelect = {
  id: true,
  reviewId: true,
  clientName: true,
  resumeId: true,
  resumeName: true,
  workspaceId: true,
  generation: true,
  revision: true,
  createdAt: true,
  expiresAt: true,
  keepUntil: true,
  proposalNumber: true,
  proposalEdits: true,
  proposalAt: true,
  handledProposal: true,
} as const;

/** Describe one stored review without its content.
 * @param row Selected columns.
 * @returns {AgentReviewSummary} Summary safe for lists.
 * @example rows.map(summarize)
 */
function summarize({
  clientName,
  createdAt,
  expiresAt,
  keepUntil,
  proposalNumber,
  proposalEdits,
  proposalAt,
  handledProposal,
  ...row
}: Prisma.AgentReviewGetPayload<{
  select: typeof summarySelect;
}>): AgentReviewSummary {
  return {
    ...row,
    appName: clientName,
    createdAt: createdAt.toISOString(),
    expiresAt: expiresAt.toISOString(),
    proposal: proposalAt && {
      number: proposalNumber,
      edits: proposalEdits,
      receivedAt: proposalAt.toISOString(),
      keptUntil: keepUntil.toISOString(),
      handled: handledProposal >= proposalNumber,
    },
  };
}

/** Read the owner's connected apps, stored reviews, and Career details exchanges.
 * @param db Transaction, or the client for a plain read.
 * @param userId Session-derived owner.
 * @returns {Promise<AgentConnections>} Apps and summaries, never resume or career content.
 * @example accountJson(await readAgentConnections(getPrisma(), userId))
 */
export async function readAgentConnections(
  db: Transaction | ReturnType<typeof getPrisma>,
  userId: string,
): Promise<AgentConnections> {
  const consents = await db.oauthConsent.findMany({
    where: { userId, client: { NOT: { disabled: true } } },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      clientId: true,
      scopes: true,
      createdAt: true,
      updatedAt: true,
      client: { select: { name: true } },
    },
  });
  const renewable = new Set(
    (
      await db.oauthRefreshToken.findMany({
        where: { userId, revoked: null, expiresAt: { gt: new Date() } },
        select: { clientId: true },
      })
    ).map(({ clientId }) => clientId),
  );
  // Without a refresh token, an approval works only while its first access token lasts.
  const firstAccess = Date.now() - AGENT_ACCESS_SECONDS * 1000;
  const usage = await db.agentUsage.findMany({
    where: { userId },
    select: { clientId: true, lastUsedAt: true },
  });
  const reviews = await db.agentReview.findMany({
    where: { userId, keepUntil: { gt: new Date() } },
    orderBy: { createdAt: "asc" },
    select: summarySelect,
  });
  const career = await readCareerExchanges(db, userId);
  const used = new Map(
    usage.map(({ clientId, lastUsedAt }) => [clientId, lastUsedAt]),
  );
  return {
    connectorUrl: reviewConnectorEnabled() ? reviewConnectorUrl() : null,
    apps: consents.map((consent) => {
      const { id, clientId, scopes, createdAt, updatedAt, client } = consent;
      const last = used.get(clientId);
      return {
        id,
        name: client.name ?? "An AI app",
        host: new URL(clientId).host,
        scopes: knownScopes(scopes),
        connectedAt: createdAt.toISOString(),
        // An earlier connection of the same app does not count as using this one.
        lastUsedAt: last && last >= createdAt ? last.toISOString() : null,
        needsReconnect:
          !renewable.has(clientId) && updatedAt.getTime() <= firstAccess,
      };
    }),
    reviews: reviews.map(summarize),
    ...career,
  };
}

/** Check that bytes are a PNG no wider or taller than a resume page needs.
 * @param bytes Uploaded image.
 * @returns {boolean} True for a plausible PNG header.
 * @example isPageImage(files.pages[0])
 */
function isPageImage(bytes: Uint8Array): boolean {
  const header = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (
    header.length < 33 ||
    header.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a" ||
    header.subarray(12, 16).toString("latin1") !== "IHDR"
  )
    return false;
  return [header.readUInt32BE(16), header.readUInt32BE(20)].every(
    (side) => side > 0 && side <= 4_000,
  );
}

/** Check that image descriptions match the files and name only pages and tests of this review.
 * @param images Declared description of each image.
 * @param count Number of uploaded images.
 * @param tests Layout tests in the review.
 * @returns {boolean} True when every saved page has one whole image and previews come last, each with all pages of a listed test.
 * @example describesImages(request.pdf.images, files.pages.length, review.layoutTests?.tests ?? [])
 */
function describesImages(
  images: readonly ReviewImage[],
  count: number,
  tests: readonly { id: string; pages: number }[],
): boolean {
  const previews = images.filter((image) => image.kind === "preview");
  const saved = images.slice(0, images.length - previews.length);
  const whole = saved.filter(({ kind }) => kind === "page");
  const keys = images.map((image) => JSON.stringify(image));
  const shown = new Set(previews.map(({ testId }) => testId));
  return (
    images.length === count &&
    new Set(keys).size === keys.length &&
    saved.every(({ kind }) => kind !== "preview") &&
    whole.length > 0 &&
    whole.every(({ page }, index) => page === index + 1) &&
    saved.every(({ page }) => page <= whole.length) &&
    shown.size <= AGENT_REVIEW_LIMITS.previews &&
    [...shown].every((id) => {
      const test = tests.find((item) => item.id === id);
      return (
        test?.pages === previews.filter(({ testId }) => testId === id).length &&
        previews.every(
          ({ testId, page }) => testId !== id || page <= test.pages,
        )
      );
    })
  );
}

/** Validate one upload without the saved workspace.
 * @param request Declared identity and digests.
 * @param files Uploaded bytes.
 * @returns The export and its exact text; throws `invalid` or `payload_too_large`.
 * @example const { review, text } = checkUpload(request, files)
 */
function checkUpload(request: AgentReviewRequest, files: AgentReviewFiles) {
  const { pages } = files;
  if (
    pages.length > AGENT_REVIEW_LIMITS.pages ||
    pages.some(
      ({ byteLength }) => byteLength > AGENT_REVIEW_LIMITS.pageBytes,
    ) ||
    files.review.byteLength +
      pages.reduce((sum, { byteLength }) => sum + byteLength, 0) >
      AGENT_REVIEW_LIMITS.packageBytes
  )
    throw new AccountStoreError(
      "payload_too_large",
      "This review is too large to send. Download the files and attach them to your AI.",
    );
  if (
    pages.length !== (request.pdf?.pages.length ?? 0) ||
    pages.some((page, index) => sha256(page) !== request.pdf!.pages[index])
  )
    throw new AccountStoreError(
      "invalid",
      "The files differ from the reviewed files.",
    );
  if (!pages.every(isPageImage))
    throw new AccountStoreError("invalid", "A page image is not a PNG.");
  const read = readReviewJson(request, files.review, request.pdf !== null);
  const images = request.pdf?.images;
  if (
    images &&
    !describesImages(images, pages.length, read.review.layoutTests?.tests ?? [])
  )
    throw new AccountStoreError(
      "invalid",
      "The page images do not match this review.",
    );
  return read;
}

/** Store one confirmed review for one connected app.
 * Sending the same review to the same app again replaces the unanswered one.
 * The instructions are built here from the validated JSON, never uploaded.
 * @param userId Session-derived owner.
 * @param request Reviewed identity, chosen connection, digests and stable operation ID.
 * @param files Exact JSON and page images prepared by the review dialog.
 * @returns {Promise<AgentReviewResponse>} Updated connections with the created or replayed review; `sentId` is null when a replayed review has ended. Throws `invalid`, `payload_too_large`, `conflict`, `quota_exceeded` or `operation_mismatch` without storing anything.
 * @example await sendAgentReview(userId, request, { review, pages })
 */
export async function sendAgentReview(
  userId: string,
  request: AgentReviewRequest,
  files: AgentReviewFiles,
): Promise<AgentReviewResponse> {
  const { operationId, resumeId, revision } = request;
  const { review, text } = checkUpload(request, files);
  const hash = requestHash(canonicalJson(["agent-review", request]));
  return getPrisma().$transaction(async (tx) => {
    await lockOwner(tx, userId);
    const now = new Date();
    if (await packageReplayed(tx, userId, operationId, hash)) {
      const sent = await tx.agentReview.findFirst({
        where: { userId, operationId, keepUntil: { gt: now } },
        select: { id: true },
      });
      return {
        connections: await readAgentConnections(tx, userId),
        sentId: sent?.id ?? null,
        replayed: true,
      };
    }
    if (!reviewConnectorEnabled())
      throw new AccountStoreError(
        "unavailable",
        "Sending to connected AI apps is switched off.",
      );
    const app = await tx.oauthConsent.findFirst({
      where: {
        id: request.appId,
        userId,
        scopes: { hasEvery: Object.keys(REVIEW_SCOPES) },
        client: { NOT: { disabled: true } },
      },
      select: { clientId: true, client: { select: { name: true } } },
    });
    if (!app)
      throw new AccountStoreError(
        "conflict",
        "This AI app is no longer connected with permission to read and answer reviews. Connect it again.",
      );
    const records = await checkSavedReview(
      tx,
      userId,
      request,
      review,
      request.pdf?.fingerprint,
      CHANGED,
    );
    await purgeAgentReviews(tx, now);
    const earlier = {
      userId,
      clientId: app.clientId,
      reviewId: review.review.id,
    };
    await tx.agentReview.deleteMany({
      where: { ...earlier, proposalAt: null },
    });
    await tx.agentReview.updateMany({
      where: { ...earlier, expiresAt: { gt: now } },
      data: { expiresAt: now },
    });
    if (
      (await tx.agentReview.count({
        where: { userId, keepUntil: { gt: now } },
      })) >= AGENT_REVIEW_LIMITS.reviews
    )
      throw new AccountStoreError(
        "quota_exceeded",
        `You can keep at most ${AGENT_REVIEW_LIMITS.reviews} reviews sent to connected AI apps. Remove one to send another.`,
      );
    const sentId = randomUUID();
    const expiresAt = new Date(
      now.getTime() + AGENT_REVIEW_LIMITS.hours * 3_600_000,
    );
    await tx.agentReview.create({
      data: {
        id: sentId,
        ...earlier,
        clientName: app.client.name ?? "An AI app",
        operationId,
        workspaceId: request.workspaceId,
        generation: request.generation,
        resumeId,
        resumeName: review.resume.name,
        revision,
        records,
        review: text,
        instructions: reviewInstructions(review.resume, review.review, {
          goal: request.goal,
          pages: request.pdf
            ? (request.pdf.images?.filter(({ kind }) => kind === "page")
                .length ?? files.pages.length)
            : null,
          connector: true,
        }),
        pageCount: files.pages.length,
        ...(request.pdf?.images && { images: request.pdf.images }),
        createdAt: now,
        expiresAt,
        keepUntil: expiresAt,
      },
      select: { id: true },
    });
    if (files.pages.length)
      await tx.agentReviewPage.createMany({
        data: files.pages.map((image, index) => ({
          agentReviewId: sentId,
          number: index + 1,
          image,
        })),
      });
    await recordPackage(tx, userId, request, hash, now);
    return {
      connections: await readAgentConnections(tx, userId),
      sentId,
      replayed: false,
    };
  }, TRANSACTION);
}

/** Read received suggestions with the review they answer.
 * @param userId Session-derived owner.
 * @param id Stored review.
 * @returns {Promise<AgentSuggestions>} Exact proposal and review JSON; throws `not_found` when the review ended or has no answer.
 * @example await readAgentSuggestions(userId, id)
 */
export async function readAgentSuggestions(
  userId: string,
  id: string,
): Promise<AgentSuggestions> {
  const row = await getPrisma().agentReview.findFirst({
    where: { id, userId, keepUntil: { gt: new Date() } },
    select: { ...summarySelect, proposal: true, review: true },
  });
  if (!row?.proposal)
    throw new AccountStoreError(
      "not_found",
      "These suggestions expired or were removed.",
    );
  const { proposal, review, ...summary } = row;
  return { summary: summarize(summary), proposal, review };
}

/** Record that the owner saved changes from some suggestions, so they stop being announced.
 * They stay stored and can still be opened. Newer suggestions are announced again.
 * @param userId Session-derived owner.
 * @param id Stored review.
 * @param proposal Number of the suggestions the saved changes came from.
 * @returns {Promise<AgentConnections>} Updated connections, also when the review had already ended.
 * @example await markAgentReviewHandled(userId, id, 1)
 */
export async function markAgentReviewHandled(
  userId: string,
  id: string,
  proposal: number,
): Promise<AgentConnections> {
  await getPrisma().agentReview.updateMany({
    where: {
      id,
      userId,
      proposalNumber: { gte: proposal },
      handledProposal: { lt: proposal },
    },
    data: { handledProposal: proposal },
  });
  return readAgentConnections(getPrisma(), userId);
}

/** Delete one stored review with its suggestions.
 * @param userId Session-derived owner.
 * @param id Stored review.
 * @param proposal Number of the suggestions the owner saw, or 0 for none.
 * @returns {Promise<AgentConnections>} Updated connections, also when it had already ended; throws `conflict` when newer suggestions arrived.
 * @example await removeAgentReview(userId, id, 1)
 */
export async function removeAgentReview(
  userId: string,
  id: string,
  proposal: number,
): Promise<AgentConnections> {
  return getPrisma().$transaction(async (tx) => {
    await lockOwner(tx, userId);
    const row = await tx.agentReview.findFirst({
      where: { id, userId },
      select: { proposalNumber: true },
    });
    if (row && row.proposalNumber !== proposal)
      throw new AccountStoreError(
        "conflict",
        "Newer suggestions arrived for this review. Check them before removing it.",
      );
    await tx.agentReview.deleteMany({ where: { id, userId } });
    return readAgentConnections(tx, userId);
  }, TRANSACTION);
}

/** Disconnect one app. Its next request is refused, and it loses every review and Career details share.
 * Suggestions it already sent stay until they expire or are removed.
 * @param userId Session-derived owner.
 * @param appId Connection shown to the owner.
 * @returns {Promise<AgentConnections>} Updated connections, also when it was already disconnected.
 * @example await disconnectAgent(userId, app.id)
 */
export async function disconnectAgent(
  userId: string,
  appId: string,
): Promise<AgentConnections> {
  return getPrisma().$transaction(async (tx) => {
    await lockOwner(tx, userId);
    const consent = await tx.oauthConsent.findFirst({
      where: { id: appId, userId },
      select: { clientId: true },
    });
    if (consent) {
      const where = { userId, clientId: consent.clientId };
      const now = new Date();
      await tx.oauthAccessToken.deleteMany({ where });
      await tx.oauthRefreshToken.deleteMany({ where });
      await tx.oauthConsent.deleteMany({ where });
      await tx.agentReview.deleteMany({
        where: { ...where, proposalAt: null },
      });
      await tx.agentReviewPage.deleteMany({ where: { review: where } });
      await tx.careerShare.deleteMany({ where });
      await tx.agentReview.updateMany({
        where: { ...where, expiresAt: { gt: now } },
        data: { expiresAt: now },
      });
    }
    return readAgentConnections(tx, userId);
  }, TRANSACTION);
}

/** Count one connector request against the app's limits.
 * One statement updates the shared row, so limits hold across servers.
 * @param caller Verified user and app.
 * @param now Reference time.
 * @returns {Promise<number>} Seconds until the app may try again, or 0 when the request is allowed.
 * @example const wait = await recordAgentUse(caller)
 */
export async function recordAgentUse(
  { userId, clientId }: AgentCaller,
  now = new Date(),
): Promise<number> {
  const minute = 60_000;
  const day = 86_400_000;
  const start = (size: number) =>
    new Date(Math.floor(now.getTime() / size) * size);
  const at = (value: Date) => value.toISOString().replace("Z", "");
  const [thisMinute, today] = [at(start(minute)), at(start(day))];
  const [row] = await getPrisma().$queryRaw<
    { minuteCount: number; dayCount: number }[]
  >`
    INSERT INTO "agent_usage" AS u
      ("userId", "clientId", "minuteStart", "minuteCount", "dayStart", "dayCount", "lastUsedAt")
    VALUES (${userId}, ${clientId}, ${thisMinute}::timestamp, 1, ${today}::timestamp, 1, ${at(now)}::timestamp)
    ON CONFLICT ("userId", "clientId") DO UPDATE SET
      "minuteCount" = CASE WHEN u."minuteStart" = excluded."minuteStart" THEN u."minuteCount" + 1 ELSE 1 END,
      "dayCount" = CASE WHEN u."dayStart" = excluded."dayStart" THEN u."dayCount" + 1 ELSE 1 END,
      "minuteStart" = excluded."minuteStart",
      "dayStart" = excluded."dayStart",
      "lastUsedAt" = excluded."lastUsedAt"
    RETURNING "minuteCount", "dayCount"`;
  const wait = (size: number) =>
    Math.ceil((start(size).getTime() + size - now.getTime()) / 1000);
  if (row.dayCount > AGENT_REVIEW_LIMITS.perDay) return wait(day);
  return row.minuteCount > AGENT_REVIEW_LIMITS.perMinute ? wait(minute) : 0;
}

/** Match only reviews this app may read right now. Unknown, expired and other
 * apps' reviews are indistinguishable. */
const readable = ({ userId, clientId }: AgentCaller) => ({
  userId,
  clientId,
  expiresAt: { gt: new Date() },
});

const agentSelect = {
  id: true,
  reviewId: true,
  review: true,
  instructions: true,
  pageCount: true,
  images: true,
} as const;

/** One review as its app reads it. */
export type AgentReviewContent = Prisma.AgentReviewGetPayload<{
  select: typeof agentSelect;
}>;

/** List the reviews an app may read, newest first.
 * @param caller Verified user and app.
 * @returns {Promise<AgentReviewContent[]>} Reviews without page images.
 * @example await listAgentReviews(caller)
 */
export async function listAgentReviews(
  caller: AgentCaller,
): Promise<AgentReviewContent[]> {
  return getPrisma().agentReview.findMany({
    where: readable(caller),
    orderBy: { createdAt: "desc" },
    select: agentSelect,
  });
}

/** Read one review an app may read.
 * @param caller Verified user and app.
 * @param reviewId Review ID the app received.
 * @returns {Promise<AgentReviewContent | null>} The review, or null.
 * @example await readAgentReview(caller, "v2-1a2b3c4d")
 */
export async function readAgentReview(
  caller: AgentCaller,
  reviewId: string,
): Promise<AgentReviewContent | null> {
  return getPrisma().agentReview.findFirst({
    where: { ...readable(caller), reviewId },
    select: agentSelect,
  });
}

/** Read one image of a review an app may read.
 * @param caller Verified user and app.
 * @param id Stored review.
 * @param number Position of the image, starting at 1.
 * @returns {Promise<Uint8Array | null>} PNG bytes, or null when the review ended meanwhile.
 * @example await readAgentPage(caller, review.id, 1)
 */
export async function readAgentPage(
  caller: AgentCaller,
  id: string,
  number: number,
): Promise<Uint8Array | null> {
  const page = await getPrisma().agentReviewPage.findFirst({
    where: { number, review: { ...readable(caller), id } },
    select: { image: true },
  });
  return page && page.image;
}

/** Store suggestions for a review while its app may still answer.
 * The connection and expiry are rechecked under the owner lock, so nothing
 * arrives after the owner disconnects the app or removes the review.
 * @param caller Verified user and app.
 * @param reviewId Review ID the app received.
 * @param proposal Exact proposal text.
 * @param check Validates the proposal against the review and saved workspace; throws to refuse it.
 * @returns The check's result, `null` when the review is not available, or `"full"` when it already received its maximum number of proposals.
 * @example await storeProposal(caller, reviewId, text, check)
 */
export async function storeProposal<T extends { edits: number }>(
  caller: AgentCaller,
  reviewId: string,
  proposal: string,
  check: (review: string, document: CareerDocument) => T,
): Promise<T | null | "full"> {
  const { userId, clientId, consentId } = caller;
  return getPrisma().$transaction(async (tx) => {
    await lockOwner(tx, userId);
    const now = new Date();
    const review = await tx.agentReview.findFirst({
      where: { ...readable(caller), reviewId },
      select: {
        id: true,
        review: true,
        proposalSha256: true,
        proposalNumber: true,
      },
    });
    const consent = await tx.oauthConsent.count({
      where: { id: consentId, userId, clientId },
    });
    const workspace = await tx.accountWorkspace.findUnique({
      where: { userId },
      select: { document: true },
    });
    if (!review || !consent || !workspace) return null;
    const result = check(review.review, validateDocument(workspace.document));
    const digest = sha256(proposal);
    if (review.proposalSha256 === digest) return result;
    if (review.proposalNumber >= AGENT_REVIEW_LIMITS.proposals) return "full";
    await tx.agentReview.update({
      where: { id: review.id },
      data: {
        proposal,
        proposalSha256: digest,
        proposalNumber: { increment: 1 },
        proposalEdits: result.edits,
        proposalAt: now,
        keepUntil: new Date(
          now.getTime() + AGENT_REVIEW_LIMITS.suggestionDays * 86_400_000,
        ),
      },
      select: { id: true },
    });
    return result;
  }, TRANSACTION);
}

import "server-only";

import { readAgentConnections } from "@/lib/account/agent-review-repository";
import { reviewConnectorEnabled } from "@/lib/account/auth";
import { getPrisma } from "@/lib/account/prisma";
import { purgeCareerExchanges } from "@/lib/account/review-link-cleanup";
import {
  packageReplayed,
  recordPackage,
  sha256,
} from "@/lib/account/review-package";
import {
  AccountStoreError,
  lockOwner,
  requestHash,
  TRANSACTION,
} from "@/lib/account/workspace-repository";
import { exportCareerDetails, sharedRecords } from "@/lib/career/career-share";
import { validateDocument } from "@/lib/career/model";
import { canonicalJson } from "@/lib/career/output";
import {
  AGENT_REVIEW_LIMITS,
  CAREER_SCOPES,
  CAREER_SHARE_LIMITS,
  type CareerShareRequest,
  type CareerShareResponse,
} from "@/types-and-constants/agent-review";

/** Let one connected app read the Career details its owner chose.
 * The content is built here from the saved workspace and must equal what the
 * owner saw. Sending the same handoff to the same app replaces the earlier share.
 * @param userId Session-derived owner.
 * @param request Selection, saved identity, digest of the reviewed details, and stable operation ID.
 * @returns {Promise<CareerShareResponse>} Updated connections with the created or replayed share. Throws `conflict`, `payload_too_large`, `quota_exceeded`, `unavailable` or `operation_mismatch` without storing anything.
 * @example await sendCareerShare(userId, request)
 */
export async function sendCareerShare(
  userId: string,
  request: CareerShareRequest,
): Promise<CareerShareResponse> {
  const { operationId, handoffId, selection } = request;
  const hash = requestHash(canonicalJson(["career-share", request]));
  return getPrisma().$transaction(async (tx) => {
    await lockOwner(tx, userId);
    const now = new Date();
    if (await packageReplayed(tx, userId, operationId, hash)) {
      const sent = await tx.careerShare.findFirst({
        where: { id: operationId, userId, expiresAt: { gt: now } },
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
        scopes: { hasEvery: Object.keys(CAREER_SCOPES) },
        client: { NOT: { disabled: true } },
      },
      select: { clientId: true, client: { select: { name: true } } },
    });
    if (!app)
      throw new AccountStoreError(
        "conflict",
        "This AI app is not allowed to use Career details. Reconnect it and select Career details.",
      );
    const row = await tx.accountWorkspace.findUnique({ where: { userId } });
    const changed = new AccountStoreError(
      "conflict",
      "Your saved Career details changed. Check what you share, then send it again.",
    );
    if (
      !row ||
      row.collectionId !== request.collectionId ||
      row.workspaceId !== request.workspaceId ||
      row.generation !== request.generation ||
      row.revision !== request.revision
    )
      throw changed;
    const details = exportCareerDetails(
      validateDocument(row.document),
      { handoffId, workspaceId: row.workspaceId, revision: row.revision },
      selection,
    );
    if (sha256(canonicalJson(details)) !== request.detailsSha256) throw changed;
    const content = JSON.stringify(details);
    if (Buffer.byteLength(content) > CAREER_SHARE_LIMITS.bytes)
      throw new AccountStoreError(
        "payload_too_large",
        "These details are too large to send at once. Choose fewer sections or entries.",
      );
    await purgeCareerExchanges(tx, now);
    const identity = { userId, clientId: app.clientId, handoffId };
    await tx.careerShare.deleteMany({ where: identity });
    if (
      (await tx.careerShare.count({
        where: { userId, expiresAt: { gt: now } },
      })) >= CAREER_SHARE_LIMITS.shares
    )
      throw new AccountStoreError(
        "quota_exceeded",
        `You can keep at most ${CAREER_SHARE_LIMITS.shares} open shares of Career details. Remove one in Settings › AI to send another.`,
      );
    await tx.careerShare.create({
      data: {
        // The operation ID also identifies the share, so a retry finds it.
        id: operationId,
        ...identity,
        clientName: app.client.name ?? "An AI app",
        workspaceId: row.workspaceId,
        generation: row.generation,
        revision: row.revision,
        records: sharedRecords(details),
        goals: selection.goals,
        contact: selection.contact,
        entries: details.sections.reduce(
          (sum, { entries }) => sum + entries.length,
          0,
        ),
        content,
        createdAt: now,
        expiresAt: new Date(
          now.getTime() + AGENT_REVIEW_LIMITS.hours * 3_600_000,
        ),
      },
      select: { id: true },
    });
    await recordPackage(tx, userId, request, hash, now);
    return {
      connections: await readAgentConnections(tx, userId),
      sentId: operationId,
      replayed: false,
    };
  }, TRANSACTION);
}

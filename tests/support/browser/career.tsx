import { afterEach, expect } from "vitest";
import { cleanup } from "vitest-browser-react";

import { outputFingerprint, sha256Hex } from "@/lib/career/output";
import { freezeResume } from "@/lib/career/versions";
import { CareerController } from "@/stores/career/controller";
import {
  type CareerHead,
  CareerStorage,
  openCareerStorage,
  type SaveRequest,
} from "@/stores/career/persistence";
import { previewPdf } from "@/tests/fixtures/pdf";
import rendererLock from "@/tools/compiler-proof/renderer/assets.lock.json";
import type { CareerDraft } from "@/types-and-constants/career";

const owners: CareerStorage[] = [];
const controllers: CareerController[] = [];
const initialUrl = window.location.href;
const initialHistoryState = window.history.state;

/** Register a controller created by a failure-injection test for normal teardown. */
export function trackController(controller: CareerController) {
  controllers.push(controller);
}

/** Initialize a tracked controller whose timers and connection are released after each case. */
async function controllerOwner() {
  const controller = new CareerController();
  controllers.push(controller);
  await controller.initialize();
  return controller;
}

/** Build an uncommitted summary recovery record against the supplied durable head. */
function summaryDraft(head: CareerHead, wording = "Recovered"): CareerDraft {
  return {
    draftId: crypto.randomUUID(),
    draftVersion: 1,
    workspaceId: head.workspaceId,
    generation: head.generation,
    baselineRevision: head.revision,
    scope: "summary",
    baseline: head.document.summary,
    values: { ...head.document.summary, wording: { "en-US": wording } },
  };
}

/** Expect a draft as the controller stores it: identical values plus its write time. */
function storedDraft(draft: CareerDraft | null) {
  return { ...draft, updatedAt: expect.any(String) };
}

/** Prepare an immutable capture of the saved resume with distinct PDF bytes per title. */
export async function prepareVersion(
  head: CareerHead,
  resumeId = head.document.resumes[0].id,
  title?: string,
  pages?: 1 | 3,
) {
  const { workspaceId, generation, revision, collectionId, document } = head;
  const { input, packs, snapshot, pdfBaseFilename } = freezeResume(
    document,
    resumeId,
  );
  const bytes = previewPdf(title, pages);
  return {
    snapshot,
    pdf: new Blob([bytes], { type: "application/pdf" }),
    request: {
      operationId: crypto.randomUUID(),
      workspaceId,
      generation,
      revision,
      collectionId: collectionId!,
      resumeId,
      pdfSha256: await sha256Hex(bytes),
      snapshotSha256: await sha256Hex(snapshot),
      fingerprint: await outputFingerprint(input, packs, rendererLock),
      pdfBaseFilename: pdfBaseFilename as string | undefined,
    },
  };
}

async function storage() {
  const value = await openCareerStorage();
  owners.push(value);
  return value;
}

function request(
  head: CareerHead,
  scope: string,
  baseline: unknown,
  values: unknown,
  extra: Partial<SaveRequest> = {},
): SaveRequest {
  const result = {
    id: crypto.randomUUID(),
    workspaceId: head.workspaceId,
    generation: head.generation,
    scope,
    baseline,
    values,
    fingerprint: "",
    ...extra,
  };
  result.fingerprint = JSON.stringify([
    result.workspaceId,
    result.generation,
    scope,
    baseline,
    values,
    result.draftId,
    result.draftVersion,
  ]);
  return result;
}

/** Delete the guest database; fails when a test left a connection open.
 * A closed connection still blocks deletion until its running transactions finish,
 * for example a refresh started by another controller's Save, so `blocked` alone
 * is not a leak.
 */
export async function deleteLocalDatabase(waitMs = 5_000) {
  const deletion = indexedDB.deleteDatabase("verso-local");
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      deletion.onsuccess = () => resolve();
      deletion.onerror = () => reject(deletion.error);
      deletion.onblocked = () => {
        timer = setTimeout(
          () => reject(new Error("Test database still owned.")),
          waitMs,
        );
      };
    });
  } finally {
    clearTimeout(timer);
  }
}

export function setupCareerTests() {
  afterEach(async () => {
    await cleanup();
    for (const owner of controllers) {
      await expect.poll(() => owner.getSnapshot().saving).toBe(false);
      await owner.flushRecovery();
      await owner.dispose();
    }
    controllers.length = 0;
    owners.forEach((owner) => owner.close());
    owners.length = 0;
    await deleteLocalDatabase();
    window.history.replaceState(initialHistoryState, "", initialUrl);
  });
}

export { controllerOwner, request, storage, storedDraft, summaryDraft };

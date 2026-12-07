import "server-only";

import { outputFingerprint } from "@/lib/career/output";
import { resolveResumeOutput } from "@/lib/career/render-input";
import rendererLock from "@/tools/compiler-proof/renderer/assets.lock.json";
import type { CareerDocument } from "@/types-and-constants/career";

/** Identify the ready saved output using this deployment's renderer lock.
 * @param document Validated committed workspace.
 * @param resumeId Resume in the committed workspace.
 * @returns {Promise<string | null>} The output digest, or null when blocked or missing.
 * @example await savedOutputFingerprint(head.document, resumeId)
 */
export async function savedOutputFingerprint(
  document: CareerDocument,
  resumeId: string,
): Promise<string | null> {
  const { input, packs } = resolveResumeOutput(document, resumeId, null);
  return input ? outputFingerprint(input, packs, rendererLock) : null;
}

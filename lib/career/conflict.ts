import {
  type CommittedHead,
  sameScopedValues,
  scopeBaseline,
} from "@/lib/career/commit";
import { readScope } from "@/lib/career/model";
import type { CareerDraft } from "@/types-and-constants/career";

/** Both retained versions of one conflicted scope. */
export type DraftConflict = {
  scope: string;
  /** Committed values now saved for the scope (undefined when the record is missing). */
  saved: unknown;
  /** Values the draft would commit. */
  draft: unknown;
  /** Committed revision of the saved values. */
  revision: number;
  /** True when a replacement or rollback started a new generation since the draft opened. */
  replaced: boolean;
  wordingLanguage?: { from: string; to: string };
};

/** Read the destination tag for recovery tied to a resume's Wording scope.
 * @param head Current workspace.
 * @param scope Draft scope.
 * @returns {string | undefined} Tag of the destination resume, when it exists.
 * @example recoveryWordingLanguage(head, "resume-wording/application")
 */
export function recoveryWordingLanguage(
  head: CommittedHead,
  scope: string,
): string | undefined {
  if (!scope.startsWith("resume-wording/")) return undefined;
  const id = scope.slice("resume-wording/".length);
  return head.document.resumes.find((resume) => resume.id === id)?.language;
}

/** Detect whether committed content moved underneath a draft's scope baseline.
 * Only the draft's own scope is compared, so unrelated changes never conflict.
 * Derived on demand; nothing extra is persisted, so reload recomputes it from recovery.
 * @param head Current committed head.
 * @param draft Open or recovered draft.
 * @returns Both versions when the baseline no longer matches, otherwise null.
 * @example draftConflict(head, draft)?.saved
 */
export function draftConflict(
  head: CommittedHead,
  draft: CareerDraft,
): DraftConflict | null {
  const saved = readScope(head.document, draft.scope, draft.values);
  const replaced = head.generation !== draft.generation;
  const tag = recoveryWordingLanguage(head, draft.scope);
  const wordingLanguage =
    tag && draft.wordingLanguage && tag !== draft.wordingLanguage
      ? { from: draft.wordingLanguage, to: tag }
      : undefined;
  if (
    !replaced &&
    !wordingLanguage &&
    sameScopedValues(
      draft.scope,
      saved,
      scopeBaseline(draft.scope, draft.baseline, draft.values),
    )
  )
    return null;
  return {
    scope: draft.scope,
    saved,
    draft: draft.values,
    revision: head.revision,
    replaced,
    ...(wordingLanguage ? { wordingLanguage } : {}),
  };
}

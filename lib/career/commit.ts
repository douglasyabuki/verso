import { layoutScopeComparison } from "@/lib/career/layout";
import { applyScope, careerUpdateParts, readScope } from "@/lib/career/model";
import { comparableDetails } from "@/lib/career/pdf-filename";
import type {
  CareerDocument,
  CareerEntry,
  CareerSection,
} from "@/types-and-constants/career";

/** Committed workspace state shared by every storage backend. */
export type CommittedHead = {
  collectionId?: string;
  workspaceId: string;
  revision: number;
  generation: number;
  document: CareerDocument;
};

/** Immutable Save request content; identical retries reuse `id` and bytes. */
export type ScopeRequest = {
  id: string;
  workspaceId: string;
  generation: number;
  scope: string;
  baseline: unknown;
  values: unknown;
  draftId?: string;
  draftVersion?: number;
  fingerprint: string;
  baselineRevision?: number;
  automaticResumeId?: string;
};

/** Outcome of a pure scope commit or reviewed replacement decision. */
export type CommitDecision<H extends CommittedHead> =
  | { ok: true; head: H }
  | {
      ok: false;
      reason: "replaced" | "conflict" | "archived";
      message: string;
    };

/** Find the archive preventing a Career details edit.
 * @param document Current committed workspace.
 * @param scope Editing scope.
 * @param values Proposed values, including destinations for composite creation.
 * @returns The record that needs Restore, or undefined for an editable scope.
 * @example archiveBarrier(document, "entry/role-id")
 */
export function archiveBarrier(
  document: CareerDocument,
  scope: string,
  values?: unknown,
): { kind: "section" | "entry"; id: string } | undefined {
  const [kind, id] = scope.split("/");
  if (kind === "career-update") {
    for (const part of careerUpdateParts(values) ?? []) {
      const barrier = archiveBarrier(document, part.scope, part.values);
      if (barrier) return barrier;
    }
    return undefined;
  }
  let section: CareerSection | undefined;
  let entry: CareerEntry | undefined;
  if (kind === "entry" || kind === "language-evidence") {
    const attachment = (
      kind === "language-evidence"
        ? (readScope(document, scope) ?? values)
        : undefined
    ) as { sectionId?: string; languageEntryId?: string } | undefined;
    const entryId = kind === "entry" ? id : attachment?.languageEntryId;
    section = document.sections.find((item) => {
      entry = item.entries.find((candidate) => candidate.id === entryId);
      return !!entry;
    });
    if (kind === "language-evidence") {
      const destination = document.sections.find(
        (item) => item.id === attachment?.sectionId,
      );
      if (destination?.archived) return { kind: "section", id: destination.id };
    }
  } else if (["section", "entries", "new-entry"].includes(kind)) {
    section = document.sections.find((item) => item.id === id);
  }
  if (section?.archived) return { kind: "section", id: section.id };
  if (entry?.archived) return { kind: "entry", id: entry.id };
}

/** Pair a draft's recorded baseline with the records it still changes.
 * A combined Career update can drop records after it was prepared.
 * @param scope Exact editing scope.
 * @param baseline Recorded baseline.
 * @param values Current draft values.
 * @returns {unknown} The baseline unchanged for ordinary scopes; for a combined update, only the baselines of its current records in their order, or undefined when one is missing.
 * @example scopeBaseline(draft.scope, draft.baseline, draft.values)
 */
export function scopeBaseline(
  scope: string,
  baseline: unknown,
  values: unknown,
): unknown {
  if (!scope.startsWith("career-update/")) return baseline;
  const saved = new Map(
    careerUpdateParts(baseline)?.map((part) => [part.scope, part]),
  );
  const parts = careerUpdateParts(values)?.map((part) => saved.get(part.scope));
  return parts?.every((part) => part !== undefined) ? parts : undefined;
}

/** Detect an ordinary edit that would also change archive status.
 * @param scope Entry or section editing scope.
 * @param current Saved values.
 * @param values Proposed values.
 * @returns {boolean} True when both name an archive status and it differs.
 * @example changesArchiveStatus("entry/role", saved, draft)
 */
function changesArchiveStatus(
  scope: string,
  current: unknown,
  values: unknown,
): boolean {
  return (
    /^(entry|section)\//.test(scope) &&
    !!current &&
    typeof current === "object" &&
    "archived" in current &&
    !!values &&
    typeof values === "object" &&
    "archived" in values &&
    values.archived !== current.archived
  );
}

/** Compare JSON scope values structurally, keeping array order and ignoring object key order.
 * @param left First scope.
 * @param right Second scope.
 * @returns {boolean} Whether values match; omitted object properties match undefined, while null and array order remain meaningful.
 * @example sameScope({ title: "A" }, { title: "A" })
 */
export function sameScope(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (Array.isArray(left) || Array.isArray(right))
    return (
      Array.isArray(left) &&
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((value, index) => sameScope(value, right[index]))
    );
  if (!left || !right || typeof left !== "object" || typeof right !== "object")
    return false;
  const a = left as Record<string, unknown>;
  const b = right as Record<string, unknown>;
  const keys = Object.keys(a).filter((key) => a[key] !== undefined);
  return (
    keys.length ===
      Object.keys(b).filter((key) => b[key] !== undefined).length &&
    keys.every((key) => Object.hasOwn(b, key) && sameScope(a[key], b[key]))
  );
}

/** Compare scope values while ignoring hex case in appearance fields and the
 * spelling of equivalent PDF filename settings only.
 * @param scope Exact editing scope.
 * @param left First scope baseline or set of values.
 * @param right Second scope baseline or set of values.
 * @returns {boolean} True when the two scope values match, treating both hex spellings as equal in PDF colors and absent filename settings as their defaults.
 * @example sameScopedValues("defaults", savedDefaults, draft.values)
 */
export function sameScopedValues(
  scope: string,
  left: unknown,
  right: unknown,
): boolean {
  if (scope.startsWith("resume-details/"))
    return sameScope(comparableDetails(left), comparableDetails(right));
  return sameScope(
    layoutScopeComparison(scope, left),
    layoutScopeComparison(scope, right),
  );
}

/** Build the immutable fingerprint that binds an operation ID to its exact request content.
 * @param request Workspace identity, scope, baseline, values, and draft version.
 * @returns {string} Stable JSON fingerprint; any content change produces a different value.
 * @example scopeFingerprint({ workspaceId, generation: 0, scope: "profile", baseline, values })
 */
export function scopeFingerprint(
  request: Pick<
    ScopeRequest,
    | "workspaceId"
    | "generation"
    | "scope"
    | "baseline"
    | "values"
    | "draftId"
    | "draftVersion"
    | "automaticResumeId"
  >,
): string {
  return JSON.stringify([
    request.workspaceId,
    request.generation,
    request.scope,
    request.baseline,
    request.values,
    request.draftId,
    request.draftVersion,
    ...(request.automaticResumeId ? [request.automaticResumeId] : []),
  ]);
}

/** Decide one scope Save against current committed state without performing I/O.
 * Unrelated changes elsewhere in the workspace never conflict; only the request's
 * own scope baseline and workspace generation are compared.
 * @param head Current committed head, read inside the caller's atomic boundary.
 * @param request Prepared immutable request.
 * @returns Next head with revision + 1 and unchanged generation, or a typed rejection.
 * @example const decision = commitScopeRequest(head, request); if (decision.ok) write(decision.head)
 */
export function commitScopeRequest<H extends CommittedHead>(
  head: H,
  request: Pick<
    ScopeRequest,
    "workspaceId" | "generation" | "scope" | "baseline" | "values"
  >,
): CommitDecision<H> {
  if (
    head.workspaceId !== request.workspaceId ||
    head.generation !== request.generation
  )
    return {
      ok: false,
      reason: "replaced",
      message: "Workspace was replaced. Compare or restore this draft as new.",
    };
  const current = readScope(head.document, request.scope, request.values);
  const barrier = archiveBarrier(head.document, request.scope, request.values);
  if (barrier)
    return {
      ok: false,
      reason: "archived",
      message: `Restore ${barrier.kind} to edit. Your draft is retained.`,
    };
  const parts = request.scope.startsWith("career-update/")
    ? (careerUpdateParts(request.values) ?? [])
    : [{ scope: request.scope, values: request.values }];
  if (
    parts.some(({ scope, values }) =>
      changesArchiveStatus(scope, readScope(head.document, scope), values),
    )
  )
    return {
      ok: false,
      reason: "conflict",
      message: "Use the Archive or Restore action to change archive status.",
    };
  const baseline = scopeBaseline(
    request.scope,
    request.baseline,
    request.values,
  );
  if (!sameScopedValues(request.scope, current, baseline))
    return {
      ok: false,
      reason: "conflict",
      message:
        "This scope changed in another save. Compare and reconcile; your draft is retained.",
    };
  return {
    ok: true,
    head: applyCommitted(head, request.scope, request.values),
  };
}

/** Apply already-checked scope values as the next committed revision.
 * @param head Current committed head.
 * @param scope Exact editing scope.
 * @param values Validated scope values.
 * @returns {H} New head with revision + 1; generation and identity unchanged.
 * @example applyCommitted(head, "profile", values)
 */
export function applyCommitted<H extends CommittedHead>(
  head: H,
  scope: string,
  values: unknown,
): H {
  return {
    ...head,
    revision: head.revision + 1,
    document: applyScope(head.document, scope, values),
  };
}

/** Decide a reviewed replacement or rollback without performing I/O.
 * @param current Current committed head, read inside the caller's atomic boundary.
 * @param reviewed Destination head the user reviewed.
 * @param document Validated incoming or previous document.
 * @returns Next head with revision and generation incremented, or a conflict when the destination changed since review.
 * @example const decision = replaceHead(current, reviewed, incoming)
 */
export function replaceHead<H extends CommittedHead>(
  current: H,
  reviewed: Pick<CommittedHead, "workspaceId" | "revision" | "generation">,
  document: CareerDocument,
): CommitDecision<H> {
  if (
    current.workspaceId !== reviewed.workspaceId ||
    current.generation !== reviewed.generation ||
    current.revision !== reviewed.revision
  )
    return {
      ok: false,
      reason: "conflict",
      message:
        "Workspace changed since review. Review the current workspace again.",
    };
  return {
    ok: true,
    head: {
      ...current,
      revision: current.revision + 1,
      generation: current.generation + 1,
      document,
    },
  };
}

/** Decide a confirmed workspace-data deletion without performing I/O.
 * The fresh workspace receives a new identity, so every request prepared against
 * the deleted workspace is rejected by identity checks; revision and generation stay
 * monotonic so generation-ordered readers adopt it.
 * @param current Current committed head, read inside the caller's atomic boundary.
 * @param reviewed Workspace identity and revision the user confirmed deleting.
 * @param document Fresh validated schema-2 document.
 * @param workspaceId New workspace identity; never the reviewed one.
 * @returns Fresh head with a new identity and incremented revision/generation, or a conflict when the workspace changed since review.
 * @example const decision = resetHead(current, reviewed, createCareerDocument(), crypto.randomUUID())
 */
export function resetHead<H extends CommittedHead>(
  current: H,
  reviewed: Pick<CommittedHead, "workspaceId" | "revision" | "generation">,
  document: CareerDocument,
  workspaceId: string,
): CommitDecision<H> {
  if (
    current.workspaceId !== reviewed.workspaceId ||
    current.generation !== reviewed.generation ||
    current.revision !== reviewed.revision
  )
    return {
      ok: false,
      reason: "conflict",
      message:
        "Workspace changed since you reviewed it. Review the current workspace and confirm again.",
    };
  if (workspaceId === current.workspaceId)
    throw new Error("A fresh workspace requires a new identity.");
  return {
    ok: true,
    head: {
      ...current,
      workspaceId,
      revision: current.revision + 1,
      generation: current.generation + 1,
      document,
    },
  };
}

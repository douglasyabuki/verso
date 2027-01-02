import { sameScope } from "@/lib/career/commit";
import { layoutDefaults } from "@/lib/career/layout";
import { applyScope, careerUpdateParts, readScope } from "@/lib/career/model";
import { ACCOUNT_REQUEST_BYTES } from "@/types-and-constants/account";
import type {
  CareerDocument,
  CareerDraft,
  CareerEntry,
  CareerSection,
  CareerUpdatePart,
} from "@/types-and-constants/career";

type HistoryValues = { scope: string; before: unknown; after: unknown };

/** Turn one confirmed Save into the step that Undo and Redo apply.
 * Shared content is never erased, so undoing an addition archives it.
 * @param scope Saved editing scope.
 * @param baseline Values before the Save.
 * @param values Values the Save committed.
 * @param document Committed workspace after the Save.
 * @returns {HistoryValues} Scope with the values Undo and Redo restore. Creations use an archive scope.
 * @example historyStep("new-entry/section/role", null, entry, document) // { scope: "archive-entry/role", before: true, after: false }
 */
export function historyStep(
  scope: string,
  baseline: unknown,
  values: unknown,
  document: CareerDocument,
): HistoryValues {
  if (scope.startsWith("career-update/"))
    return updateHistory(scope, baseline, values, document);
  let before = structuredClone(baseline);
  const layout = scope.startsWith("resume-layout/");
  if (layout)
    before = { ...(before as object), defaults: layoutDefaults(before) };
  const after = structuredClone(
    layout || scope.startsWith("language-evidence/")
      ? readScope(document, scope)
      : values,
  );
  if (/^new-(entry|section)\//.test(scope)) {
    const [kind, first, second] = scope.split("/");
    return {
      scope:
        kind === "new-entry"
          ? `archive-entry/${second}`
          : `archive-section/${first}`,
      before: true,
      after: (after as { archived: boolean }).archived,
    };
  }
  if (scope === "languages" && Array.isArray(before) && Array.isArray(after)) {
    const known = before as { tag: string }[];
    before = [
      ...before,
      ...after
        .filter((item) => !known.some((old) => old.tag === item.tag))
        .map((item) => ({ ...item, active: false })),
    ];
  } else if (
    (scope === "profile" || scope.startsWith("entry/")) &&
    before &&
    after &&
    typeof before === "object" &&
    typeof after === "object"
  ) {
    const old = before as Record<string, unknown>;
    for (const key of ["links", "achievements", "evidence"] as const) {
      const newItems = (after as Record<string, unknown>)[key];
      // Evidence is optional; an absent baseline list means no attachments.
      const oldItems =
        old[key] ??
        (key === "evidence" && Array.isArray(newItems) ? [] : undefined);
      if (Array.isArray(oldItems) && Array.isArray(newItems))
        old[key] = [
          ...oldItems,
          ...newItems
            .filter((item) => !oldItems.some(({ id }) => id === item.id))
            .map((item) => ({ ...item, archived: true })),
        ];
    }
    // Fields cannot be removed either, so a later built-in field stays empty.
    const [oldFields, newFields] = [
      old.fields,
      (after as Record<string, unknown>).fields,
    ];
    if (Array.isArray(oldFields) && Array.isArray(newFields))
      old.fields = [
        ...oldFields,
        ...newFields
          .filter((item) => !oldFields.some(({ id }) => id === item.id))
          .map((item) => ({ ...item, fact: "", wording: {} })),
      ];
  }
  return { scope, before, after };
}

/** Combine the history of every record in a Career update.
 * @param scope Combined scope.
 * @param baseline Saved values of each record before the Save.
 * @param values Committed values of each record.
 * @param document Committed workspace after the Save.
 * @returns {HistoryValues} One reversible step; archive changes come first so attachments can be restored after their certification.
 * @example updateHistory(scope, draft.baseline, draft.values, next.document)
 */
function updateHistory(
  scope: string,
  baseline: unknown,
  values: unknown,
  document: CareerDocument,
): HistoryValues {
  const saved = new Map(
    careerUpdateParts(baseline)?.map((part) => [part.scope, part.values]),
  );
  const parts = careerUpdateParts(values) ?? [];
  const created = new Set(
    parts.flatMap(({ scope }) =>
      scope.startsWith("new-section/") ? [scope.split("/")[1]] : [],
    ),
  );
  const steps = parts
    // Archiving a created section already covers its entries.
    .filter(
      ({ scope }) =>
        !scope.startsWith("new-entry/") || !created.has(scope.split("/")[1]),
    )
    .map((part) =>
      historyStep(part.scope, saved.get(part.scope), part.values, document),
    )
    .sort(
      (left, right) =>
        Number(right.scope.startsWith("archive-")) -
        Number(left.scope.startsWith("archive-")),
    );
  return {
    scope,
    before: steps.map(({ scope, before }) => ({ scope, values: before })),
    after: steps.map(({ scope, after }) => ({ scope, values: after })),
  };
}

/** Align a Career update with records that another Save created meanwhile.
 * @param document Latest committed workspace.
 * @param draft Draft to reconcile; other scopes are returned unchanged.
 * @returns {{ values: unknown }} Draft values in which an entry or section that now exists is edited instead of created.
 * @example rebaseCareerUpdate(head.document, draft).values
 */
export function rebaseCareerUpdate(
  document: CareerDocument,
  draft: Pick<CareerDraft, "scope" | "values">,
): { values: unknown } {
  if (!draft.scope.startsWith("career-update/"))
    return { values: draft.values };
  const parts = careerUpdateParts(draft.values);
  return {
    values:
      parts?.map((part) => {
        const scope = savedPartScope(part.scope);
        return scope !== part.scope && readScope(document, scope) !== undefined
          ? { ...part, scope }
          : part;
      }) ?? draft.values,
  };
}

/** Find the records of a Career update that changed after it was prepared.
 * @param document Latest committed workspace.
 * @param draft Open or recovered Career update.
 * @returns {string[]} Scopes whose saved values no longer match the recorded baseline.
 * @example changedUpdateScopes(head.document, draft) // ["entry/northwind"]
 */
export function changedUpdateScopes(
  document: CareerDocument,
  draft: Pick<CareerDraft, "baseline" | "values">,
): string[] {
  const saved = new Map(
    careerUpdateParts(draft.baseline)?.map((part) => [part.scope, part.values]),
  );
  return (careerUpdateParts(draft.values) ?? []).flatMap(({ scope }) =>
    sameScope(readScope(document, scope) ?? null, saved.get(scope) ?? null)
      ? []
      : [scope],
  );
}

/** Check that a Career update fits one durable Save.
 * The request repeats its values in the fingerprint that identifies it.
 * @param document Saved workspace that supplies the baselines.
 * @param parts Records to save together.
 * @returns {boolean} True when the largest form of the request fits the account and recovery limits.
 * @example fitsOneSave(head.document, update.parts)
 */
export function fitsOneSave(
  document: CareerDocument,
  parts: CareerUpdatePart[],
): boolean {
  const content = JSON.stringify([
    readScope(document, "career-update/size", parts) ?? null,
    parts,
  ]);
  const bytes = new TextEncoder().encode(
    content + JSON.stringify(content),
  ).byteLength;
  // Leave room for request metadata.
  return bytes + 4_096 <= ACCOUNT_REQUEST_BYTES;
}

/** Name the saved record that a creation scope becomes once it exists.
 * @param scope Scope of one record in a Career update.
 * @returns {string} The matching editing scope; other scopes are unchanged.
 * @example savedPartScope("new-entry/work/role") // "entry/role"
 */
export function savedPartScope(scope: string): string {
  const [kind, first, second] = scope.split("/");
  if (kind === "new-entry") return `entry/${second}`;
  return kind === "new-section" ? `section/${first}` : scope;
}

/** Leave one record out of a Career update together with what depends on it.
 * New entries leave with their new section, and attachments with their new certification.
 * @param document Latest saved workspace.
 * @param parts Records of the update.
 * @param scope Record to leave out.
 * @returns {CareerUpdatePart[] | string} The records that still change something, or why the others need this one.
 * @example withoutUpdatePart(head.document, parts, "new-entry/work/role")
 */
export function withoutUpdatePart(
  document: CareerDocument,
  parts: readonly CareerUpdatePart[],
  scope: string,
): CareerUpdatePart[] | string {
  const [kind, target, child] = scope.split("/");
  const removed = new Set(
    parts.flatMap((part) => {
      const [, sectionId, entryId] = part.scope.split("/");
      return part.scope.startsWith("new-entry/") &&
        (kind === "new-entry"
          ? entryId === child
          : kind === "new-section" && sectionId === target)
        ? [entryId]
        : [];
    }),
  );
  const next = parts.flatMap((part): CareerUpdatePart[] => {
    if (part.scope === scope) return [];
    const values = part.values as Partial<CareerEntry> | null;
    if (part.scope.startsWith("new-entry/") && removed.has(values?.id ?? ""))
      return [];
    if (!values?.evidence?.some(({ entryId }) => removed.has(entryId)))
      return [part];
    const { evidence, ...rest } = values;
    const kept = evidence.filter(({ entryId }) => !removed.has(entryId));
    const saved = readScope(document, part.scope) as CareerEntry | null;
    const edited = {
      ...rest,
      ...((kept.length || saved?.evidence) && { evidence: kept }),
    };
    return sameScope(saved, edited) ? [] : [{ ...part, values: edited }];
  });
  if (next.length && !isUsable(document, next) && isUsable(document, parts))
    return "Other records in this update need this one. Remove them first.";
  return next;
}

/** Report whether the records of an update form a valid workspace. */
function isUsable(
  document: CareerDocument,
  parts: readonly CareerUpdatePart[],
): boolean {
  try {
    applyScope(document, "career-update/check", parts);
    return true;
  } catch {
    return false;
  }
}

/** Show a workspace as an unfinished Career update would leave it, for its editors.
 * Unlike `applyScope`, it accepts values that are not valid yet and ignores unreadable ones.
 * @param document Latest saved workspace; it is not changed.
 * @param parts Current draft values of each record.
 * @returns {CareerDocument} A display copy that must never be saved.
 * @example projectCareerUpdate(head.document, parts).sections
 */
export function projectCareerUpdate(
  document: CareerDocument,
  parts: readonly CareerUpdatePart[],
): CareerDocument {
  const sections = document.sections.map((section) => ({
    ...section,
    entries: [...section.entries],
  }));
  for (const { scope, values } of parts) {
    if (!values || typeof values !== "object") continue;
    const [kind, target] = scope.split("/");
    if (kind === "new-section" || kind === "section") {
      const section = sections.find(({ id }) => id === target);
      if (!("heading" in values)) continue;
      if (section) Object.assign(section, values);
      else sections.push({ ...(values as CareerSection), entries: [] });
    }
    if (kind !== "new-entry" && kind !== "entry") continue;
    if (!("fields" in values) || !Array.isArray(values.fields)) continue;
    const entry = values as CareerEntry;
    const owner = sections.find((section) =>
      kind === "new-entry"
        ? section.id === target
        : section.entries.some(({ id }) => id === target),
    );
    const index = owner?.entries.findIndex(({ id }) => id === entry.id) ?? -1;
    if (index >= 0) owner!.entries[index] = entry;
    else if (kind === "new-entry") owner?.entries.push(entry);
  }
  return { ...document, sections };
}

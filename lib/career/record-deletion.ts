import { z } from "zod";

import { type CommittedHead, sameScope } from "@/lib/career/commit";
import { validateDocument } from "@/lib/career/model";
import { resolveResumeOutput } from "@/lib/career/render-input";
import { ACCOUNT_REQUEST_BYTES } from "@/types-and-constants/account";
import type {
  CareerDocument,
  CareerEntry,
  CareerResume,
} from "@/types-and-constants/career";

const identity = z.string().regex(/^[A-Za-z0-9_-]{1,120}$/);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const selector = z.strictObject({
  key: z.enum(["id", "sectionId", "entryId"]),
  id: identity,
});
const path = z
  .array(z.union([z.string().max(200), selector]))
  .min(1)
  .max(12);
const inverseSchema = z.array(
  z.discriminatedUnion("kind", [
    z.strictObject({
      kind: z.literal("value"),
      path,
      before: z.unknown().optional(),
      after: z.unknown().optional(),
    }),
    z.strictObject({
      kind: z.literal("insert"),
      path,
      record: z.record(z.string(), z.unknown()),
      selector,
      next: selector.nullable(),
    }),
  ]),
);
const targetSchema = z.strictObject({
  kind: z.enum(["section", "entry"]),
  id: identity,
});
const transactionSchema = z.strictObject({
  operationId: z.uuid(),
  workspaceId: z.string().min(1).max(200),
  generation: z.number().int().nonnegative(),
  revision: z.number().int().nonnegative(),
  target: targetSchema,
});

export const recordDeleteSchema = transactionSchema.extend({
  kind: z.literal("record-delete"),
  review: digest,
  undo: z.boolean(),
});

export const recordHistorySchema = transactionSchema.extend({
  kind: z.enum(["record-undo", "record-redo"]),
  deletionId: z.uuid(),
  inverse: inverseSchema,
});

export const recordOperationSchema = z.union([
  recordDeleteSchema,
  recordHistorySchema,
]);

export type CareerRecordTarget = z.infer<typeof targetSchema>;
export type RecordDeleteRequest = z.infer<typeof recordDeleteSchema>;
export type RecordHistoryRequest = z.infer<typeof recordHistorySchema>;
export type RecordOperationRequest = z.infer<typeof recordOperationSchema>;
export type RecordInverse = z.infer<typeof inverseSchema>;

export type RecordReceipt = {
  requestHash: string;
  kind: RecordOperationRequest["kind"] | "record-cancelled";
  inverseHash?: string;
  revision: number;
};

export type RecordOperationResult =
  | { status: "committed"; head: CommittedHead }
  | { status: "cancelled"; head: CommittedHead };

export type RecordDeleteAttempt = {
  request: RecordDeleteRequest;
  /** Parent route for the open entry when a confirmed Delete is recovered. */
  sectionId?: string;
  inverse?: RecordInverse;
  claim?: { token: string; until: number };
};

export type DeleteImpact = {
  name: string;
  sectionId: string;
  archived: boolean;
  activeEntries: number;
  archivedEntries: number;
  attachments: {
    id: string;
    language: string;
    certification: string;
    detached: boolean;
  }[];
  resumes: {
    id: string;
    name: string;
    output: boolean;
    readiness: boolean;
    settings: string[];
  }[];
};

export const CAREER_HISTORY_BYTES = 32 * 1024 * 1024;

type Selector = z.infer<typeof selector>;
type Path = z.infer<typeof path>;

/** Read an own property, including valid IDs that also name prototype properties.
 * @param object JSON object.
 * @param key Property name.
 * @returns Its value or undefined.
 * @example own(overrides, fieldId)
 */
function own(object: object, key: string): unknown {
  return Object.hasOwn(object, key)
    ? (object as Record<string, unknown>)[key]
    : undefined;
}

/** Identify plain JSON records for recursive comparisons.
 * @param value Candidate JSON value.
 * @returns True for a non-array object.
 * @example isRecord({ id: "work" })
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Serialize JSON with stable object-key order across IndexedDB and PostgreSQL.
 * @param value Request, patch, or review.
 * @returns Canonical JSON text.
 * @example recordOperationText(request)
 */
export function recordOperationText(value: unknown): string {
  return JSON.stringify(value, (_, item: unknown) =>
    isRecord(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map((key) => [key, item[key]]),
        )
      : item,
  );
}

/** Bind a review or receipt to canonical JSON.
 * @param value Exact request, patch, or review.
 * @returns Hex SHA-256 digest.
 * @example await recordDigest(request)
 */
export async function recordDigest(value: unknown): Promise<string> {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(recordOperationText(value)),
  );
  return Array.from(new Uint8Array(bytes), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

/** Find a record in a keyed JSON list.
 * @param list Candidate list.
 * @param key Identity selector.
 * @returns Index or -1.
 * @example findRecord(sections, { key: "id", id: "work" })
 */
function findRecord(list: unknown[], key: Selector): number {
  return list.findIndex(
    (item) => isRecord(item) && own(item, key.key) === key.id,
  );
}

/** Record only removed data and changed values. Keyed lists retain unrelated records.
 * @param before Value before deletion.
 * @param after Value after deletion.
 * @param current Current JSON path.
 * @param inverse Accumulator in application order.
 * @example describeInverse(document, next, [], inverse)
 */
function describeInverse(
  before: unknown,
  after: unknown,
  current: Path,
  inverse: RecordInverse,
): void {
  if (before === after) return;
  if (isRecord(before) && isRecord(after)) {
    for (const key of Object.keys(before).sort())
      describeInverse(before[key], own(after, key), [...current, key], inverse);
    return;
  }
  if (Array.isArray(before) && Array.isArray(after) && before.length) {
    const key = (["id", "entryId", "sectionId"] as const).find(
      (key) =>
        before.every(
          (item) => isRecord(item) && typeof own(item, key) === "string",
        ) && new Set(before.map((item) => item[key])).size === before.length,
    );
    if (key) {
      const survivors = new Map<string, unknown>(
        after.map((item) => [item[key], item]),
      );
      let next: Selector | null = null;
      const removed: RecordInverse = [];
      for (let index = before.length - 1; index >= 0; index--) {
        const item = before[index];
        const id = item[key];
        const selector = { key, id };
        if (survivors.has(id)) {
          describeInverse(
            item,
            survivors.get(id),
            [...current, selector],
            inverse,
          );
          next = selector;
        } else {
          removed.push({
            kind: "insert",
            path: current,
            record: item,
            selector,
            next,
          });
        }
      }
      inverse.push(...removed.reverse());
      return;
    }
  }
  if (!sameScope(before, after))
    inverse.push({ kind: "value", path: current, before, after });
}

/** Remove reference keys from an optional record map.
 * @param values Reference map.
 * @param removed Deleted IDs.
 * @returns Remaining values.
 * @example withoutKeys(resume.overrides, removedIds)
 */
function withoutKeys<T>(
  values: Record<string, T>,
  removed: Set<string>,
): Record<string, T> {
  return Object.fromEntries(
    Object.entries(values).filter(([key]) => !removed.has(key)),
  );
}

/** Apply the career deletion cascade and validate the complete result.
 * @param document Current schema-2 workspace.
 * @param target Section or entry being deleted.
 * @returns Validated result, inverse, and impact details, or null when the record is missing.
 * @example cascadeRecordDeletion(document, { kind: "entry", id: "role" })
 */
export function cascadeRecordDeletion(
  document: CareerDocument,
  target: CareerRecordTarget,
) {
  const section = document.sections.find((section) =>
    target.kind === "section"
      ? section.id === target.id
      : section.entries.some((entry) => entry.id === target.id),
  );
  if (!section) return null;
  const entries =
    target.kind === "section"
      ? section.entries
      : section.entries.filter((entry) => entry.id === target.id);
  const entryIds = new Set(entries.map(({ id }) => id));
  const sectionIds = new Set(target.kind === "section" ? [section.id] : []);
  const removed = new Set([...sectionIds, ...entryIds]);
  for (const entry of entries)
    for (const item of [...entry.fields, ...entry.achievements, ...entry.links])
      removed.add(item.id);
  const evidenceIds = new Set<string>();
  const certifications = new Map(
    document.sections
      .filter(({ kind }) => kind === "certifications")
      .flatMap(({ entries }) =>
        entries.map((entry) => [entry.id, entry] as const),
      ),
  );
  const title = (entry: CareerEntry, key: string, fallback: string) => {
    const field = entry.fields.find((item) => item.key === key);
    return (
      entry.name.trim() ||
      (field?.type === "text" &&
        Object.values(field.wording).find((text) => text.trim())) ||
      fallback
    );
  };
  const attachments: DeleteImpact["attachments"] = [];
  for (const owner of document.sections.filter(
    ({ kind }) => kind === "languages",
  ))
    for (const language of owner.entries)
      for (const item of language.evidence ?? []) {
        if (!entryIds.has(language.id) && !entryIds.has(item.entryId)) continue;
        evidenceIds.add(item.id);
        attachments.push({
          id: item.id,
          language: title(language, "title", "Untitled language"),
          certification: title(
            certifications.get(item.entryId)!,
            "title",
            "Untitled certification",
          ),
          detached: item.archived,
        });
      }
  const keep = (ids: string[]) => ids.filter((id) => !removed.has(id));
  const next = validateDocument({
    ...document,
    sections: document.sections
      .filter(({ id }) => !sectionIds.has(id))
      .map((item) => ({
        ...item,
        entries: item.entries
          .filter(({ id }) => !entryIds.has(id))
          .map((entry) =>
            entry.evidence?.some(({ id }) => evidenceIds.has(id))
              ? {
                  ...entry,
                  evidence: entry.evidence.filter(
                    ({ id }) => !evidenceIds.has(id),
                  ),
                }
              : entry,
          ),
      })),
    resumes: document.resumes.map((resume): CareerResume => {
      const layouts = resume.layout.entryLayouts;
      const keepLayout = (item: { sectionId: string; entryId?: string }) =>
        !sectionIds.has(item.sectionId) &&
        (!item.entryId || !entryIds.has(item.entryId));
      return {
        ...resume,
        selection: resume.selection
          .filter(({ sectionId }) => !sectionIds.has(sectionId))
          .map((item) => {
            const omissions =
              item.hiddenEvidenceDetails &&
              withoutKeys(item.hiddenEvidenceDetails, evidenceIds);
            return {
              ...item,
              entryIds: keep(item.entryIds),
              fieldIds: keep(item.fieldIds),
              achievementIds: keep(item.achievementIds),
              linkIds: keep(item.linkIds),
              ...(item.hiddenEntryIds && {
                hiddenEntryIds: keep(item.hiddenEntryIds),
              }),
              ...(item.evidenceIds && {
                evidenceIds: item.evidenceIds.filter(
                  (id) => !evidenceIds.has(id),
                ),
              }),
              ...(item.hiddenEvidenceDetails && {
                hiddenEvidenceDetails: Object.keys(omissions!).length
                  ? omissions
                  : undefined,
              }),
            };
          }),
        ...(resume.createdSectionIds && {
          createdSectionIds: keep(resume.createdSectionIds),
        }),
        overrides: withoutKeys(resume.overrides, removed),
        layout: layouts
          ? {
              ...resume.layout,
              entryLayouts: {
                ...layouts,
                sections: layouts.sections.filter(keepLayout),
                entries: layouts.entries.filter(keepLayout),
                ...(layouts.entryColors && {
                  entryColors: layouts.entryColors.filter(keepLayout),
                }),
                ...(layouts.entryWeights && {
                  entryWeights: layouts.entryWeights.filter(keepLayout),
                }),
              },
            }
          : resume.layout,
      };
    }),
  });
  const inverse: RecordInverse = [];
  describeInverse(document, next, [], inverse);
  const name =
    target.kind === "section"
      ? section.name || section.kind
      : entries[0].name ||
        title(entries[0], entries[0].fields[0]?.key, "Untitled entry");
  return {
    next,
    inverse,
    impact: {
      name,
      sectionId: section.id,
      archived:
        section.archived || (target.kind === "entry" && entries[0].archived),
      activeEntries: entries.filter(({ archived }) => !archived).length,
      archivedEntries: entries.filter(({ archived }) => archived).length,
      attachments,
      resumes: document.resumes.flatMap((resume, index) => {
        const result = next.resumes[index];
        if (sameScope(resume, result)) return [];
        const beforeOutput = resolveResumeOutput(document, resume.id, null);
        const afterOutput = resolveResumeOutput(next, resume.id, null);
        const blocks = ({ resolved }: typeof beforeOutput) =>
          resolved && {
            ...resolved,
            sections: resolved.sections.filter(
              ({ entries }) => entries.length > 0,
            ),
          };
        const settings = [
          ...(!sameScope(resume.selection, result.selection) ||
          !sameScope(resume.createdSectionIds, result.createdSectionIds)
            ? ["Content & order"]
            : []),
          ...(!sameScope(resume.overrides, result.overrides)
            ? ["Wording"]
            : []),
          ...(!sameScope(resume.layout, result.layout)
            ? ["Layout and reset settings"]
            : []),
        ];
        return [
          {
            id: resume.id,
            name: resume.name,
            output: !sameScope(blocks(beforeOutput), blocks(afterOutput)),
            readiness: !sameScope(beforeOutput.issues, afterOutput.issues),
            settings,
          },
        ];
      }),
    } satisfies DeleteImpact,
  };
}

/** Restore the deleted data only where the recorded post-delete baselines still apply.
 * @param document Authoritative schema-2 head.
 * @param inverse Exact inverse of a confirmed deletion.
 * @returns Validated restored document, or throws on a changed destination or reference.
 * @example restoreDeletedRecord(document, attempt.inverse)
 */
export function restoreDeletedRecord(
  document: CareerDocument,
  inverse: RecordInverse,
): CareerDocument {
  const next = structuredClone(document);
  const changed = () =>
    new Error("Delete history no longer applies to the saved content.");
  for (const step of inverse) {
    const path = step.kind === "insert" ? step.path : step.path.slice(0, -1);
    let owner: unknown = next;
    for (const part of path) {
      if (typeof part === "string" && isRecord(owner)) owner = own(owner, part);
      else if (typeof part !== "string" && Array.isArray(owner))
        owner = owner[findRecord(owner, part)];
      else throw changed();
    }
    if (step.kind === "insert") {
      if (!Array.isArray(owner) || findRecord(owner, step.selector) !== -1)
        throw changed();
      const index = step.next ? findRecord(owner, step.next) : owner.length;
      if (index < 0) throw changed();
      owner.splice(index, 0, step.record);
    } else {
      const key = step.path.at(-1);
      if (
        typeof key !== "string" ||
        !isRecord(owner) ||
        !sameScope(own(owner, key), step.after)
      )
        throw changed();
      if (step.before === undefined) delete owner[key];
      else
        Object.defineProperty(owner, key, {
          value: step.before,
          enumerable: true,
          configurable: true,
          writable: true,
        });
    }
  }
  return validateDocument(next);
}

/** Check the exact serialized history request before offering Undo.
 * @param request Undo request with actual IDs and revision.
 * @returns Byte count, or undefined when schema or capacity checks fail.
 * @example recordUndoBytes(undoRequest)
 */
export function recordUndoBytes(
  request: RecordHistoryRequest,
): number | undefined {
  if (!recordHistorySchema.safeParse(request).success) return;
  const bytes = new TextEncoder().encode(
    recordOperationText(request),
  ).byteLength;
  if (bytes <= ACCOUNT_REQUEST_BYTES && bytes <= CAREER_HISTORY_BYTES)
    return bytes;
}

/** Prepare a review of exact saved data and the history request it would produce.
 * @param head Reviewed committed head.
 * @param target Target section or entry.
 * @param operationId Stable identity allocated before review.
 * @returns Review and immutable request, or null when the record is unavailable.
 * @example await reviewRecordDeletion(head, target, crypto.randomUUID())
 */
export async function reviewRecordDeletion(
  head: CommittedHead,
  target: CareerRecordTarget,
  operationId: string,
) {
  const cascade = cascadeRecordDeletion(head.document, target);
  if (!cascade) return null;
  const identity = {
    workspaceId: head.workspaceId,
    generation: head.generation,
    target,
  };
  const undo = !!recordUndoBytes({
    ...identity,
    kind: "record-undo",
    operationId,
    deletionId: operationId,
    revision: head.revision + 1,
    inverse: cascade.inverse,
  });
  return {
    ...cascade,
    request: {
      ...identity,
      kind: "record-delete",
      operationId,
      revision: head.revision,
      review: await recordDigest([cascade.impact, cascade.inverse]),
      undo,
    } satisfies RecordDeleteRequest,
  };
}

/** Validate and apply a record request against the authoritative head.
 * @param head Head checked under the repository write boundary.
 * @param request Immutable record operation.
 * @param retry True for explicit retry with no existing receipt.
 * @param original Compact deletion receipt used to authenticate history.
 * @returns Next head, or null when fresh confirmation or reconciliation is required.
 * @example await decideRecordOperation(head, request, false)
 */
export async function decideRecordOperation(
  head: CommittedHead,
  request: RecordOperationRequest,
  retry: boolean,
  original?: RecordReceipt,
) {
  if (
    head.workspaceId !== request.workspaceId ||
    head.generation !== request.generation ||
    request.revision > head.revision ||
    (retry && head.revision !== request.revision)
  )
    return null;
  if (request.kind === "record-delete") {
    const reviewed = await reviewRecordDeletion(
      head,
      request.target,
      request.operationId,
    );
    if (
      !reviewed ||
      reviewed.request.review !== request.review ||
      reviewed.request.undo !== request.undo
    )
      return null;
    return {
      head: { ...head, revision: head.revision + 1, document: reviewed.next },
      inverseHash: request.undo
        ? await recordDigest([request.target, reviewed.inverse])
        : undefined,
    };
  }
  if (
    !recordUndoBytes(request) ||
    original?.kind !== "record-delete" ||
    !original.inverseHash ||
    original.inverseHash !==
      (await recordDigest([request.target, request.inverse]))
  )
    return null;
  try {
    const document =
      request.kind === "record-undo"
        ? restoreDeletedRecord(head.document, request.inverse)
        : head.document;
    const cascade = cascadeRecordDeletion(document, request.target);
    if (!cascade || !sameScope(cascade.inverse, request.inverse)) return null;
    if (
      request.kind === "record-undo" &&
      !sameScope(head.document, cascade.next)
    )
      return null;
    return {
      head: {
        ...head,
        revision: head.revision + 1,
        document: request.kind === "record-undo" ? document : cascade.next,
      },
    };
  } catch {
    return null;
  }
}

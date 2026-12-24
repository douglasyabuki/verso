import { sameScope, sameScopedValues } from "@/lib/career/commit";
import { sameLayout } from "@/lib/career/layout";
import type { CareerDraft } from "@/types-and-constants/career";

const units: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 24 * 60 * 60 * 1000],
  ["month", 30 * 24 * 60 * 60 * 1000],
  ["week", 7 * 24 * 60 * 60 * 1000],
  ["day", 24 * 60 * 60 * 1000],
  ["hour", 60 * 60 * 1000],
  ["minute", 60 * 1000],
];

/** Describe when a recovery version was last written, relative to now.
 * @param iso ISO timestamp from `CareerDraft.updatedAt`; undefined for older recovery without one.
 * @param now Reference time in milliseconds (default `Date.now()`).
 * @param locale Display locale (default the runtime locale).
 * @returns {string} "just now" under a minute, a relative phrase such as "5 minutes ago" or "yesterday", or "time unknown" when the timestamp is absent or invalid.
 * @example draftAge("2026-11-20T10:00:00.000Z", Date.parse("2026-11-20T10:05:00.000Z")) // "5 minutes ago"
 */
export function draftAge(
  iso: string | undefined,
  now = Date.now(),
  locale?: string,
): string {
  const time = iso ? Date.parse(iso) : Number.NaN;
  if (Number.isNaN(time)) return "time unknown";
  const elapsed = now - time;
  const format = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  for (const [unit, size] of units)
    if (Math.abs(elapsed) >= size)
      return format.format(-Math.round(elapsed / size), unit);
  return "just now";
}

/** Order recovery so the most recently written versions come first.
 * @param drafts Unresolved recovery records.
 * @returns {CareerDraft[]} A new array sorted by `updatedAt` descending; records without a timestamp keep their relative order after timestamped ones.
 * @example newestFirst(state.recovery)[0]
 */
export function newestFirst(drafts: readonly CareerDraft[]): CareerDraft[] {
  const time = (draft: CareerDraft) =>
    draft.updatedAt ? Date.parse(draft.updatedAt) : Number.NEGATIVE_INFINITY;
  return [...drafts].sort((a, b) => time(b) - time(a));
}

/** Find the newest stored draft for one editing scope, excluding the draft already open.
 * @param drafts Unresolved recovery records.
 * @param scope Editing scope of the open form.
 * @param openDraftId Identity of the open draft, which never offers itself.
 * @returns {CareerDraft | null} The most recently written other draft for that scope, or null when none exists.
 * @example recoveryForScope(state.recovery, "profile", state.draft?.draftId)
 */
export function recoveryForScope(
  drafts: readonly CareerDraft[],
  scope: string,
  openDraftId?: string,
): CareerDraft | null {
  const selection = scope.startsWith("resume-content/")
    ? scope.replace(/^resume-content\//, "selection/")
    : null;
  return (
    newestFirst(
      drafts.filter(
        (draft) =>
          (draft.scope === scope || draft.scope === selection) &&
          draft.draftId !== openDraftId,
      ),
    )[0] ?? null
  );
}

/** Drop blank language entries, which read the same as text never written.
 * @param value Scope values, or one node of them.
 * @returns {unknown} A copy without empty text under `wording`, `heading`, and `label` language maps; other values, including blank resume overrides, are kept.
 * @example withoutBlankWording({ wording: { "en-US": "" } }) // { wording: {} }
 */
function withoutBlankWording(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutBlankWording);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      ["wording", "heading", "label"].includes(key) &&
      item &&
      typeof item === "object" &&
      !Array.isArray(item)
        ? Object.fromEntries(
            Object.entries(item).filter(
              ([, text]) =>
                text !== "" && !(Array.isArray(text) && text.length === 0),
            ),
          )
        : withoutBlankWording(item),
    ]),
  );
}

/** Decide whether a draft holds anything worth storing for recovery.
 * @param draft Draft scope, recorded starting values, current values, and prepared request.
 * @returns {boolean} False when the values match the starting values, ignoring color case, resolved layout defaults, and blank wording. Always true for a prepared Save, whose outcome can be unknown.
 * @example hasDraftChanges({ scope: "summary", baseline, values: baseline }) // false
 */
export function hasDraftChanges(
  draft: Pick<CareerDraft, "scope" | "baseline" | "values" | "operationId">,
): boolean {
  if (draft.operationId) return true;
  if (
    draft.scope.startsWith("resume-layout/") &&
    sameLayout(draft.values, draft.baseline)
  )
    return false;
  return !sameScopedValues(
    draft.scope,
    withoutBlankWording(draft.values),
    withoutBlankWording(draft.baseline),
  );
}

/** Compare the reviewed recovery version, ignoring its last-write time.
 * @param reviewed The version shown before an action.
 * @param current The version now offered or stored.
 * @returns Whether identity, editing values, and the prepared request still match.
 * @example matchesDraftVersion(draft, { ...draft, updatedAt: timestamp })
 */
export function matchesDraftVersion(
  reviewed: CareerDraft,
  current: CareerDraft,
): boolean {
  return (
    reviewed.draftId === current.draftId &&
    reviewed.draftVersion === current.draftVersion &&
    reviewed.workspaceId === current.workspaceId &&
    reviewed.scope === current.scope &&
    reviewed.generation === current.generation &&
    reviewed.baselineRevision === current.baselineRevision &&
    reviewed.operationId === current.operationId &&
    reviewed.fingerprint === current.fingerprint &&
    sameScope(reviewed.baseline, current.baseline) &&
    sameScope(reviewed.values, current.values)
  );
}

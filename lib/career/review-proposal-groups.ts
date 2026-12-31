import type { ProposalRow } from "@/lib/career/review-proposal";

export type ProposalEditor = "wording" | "content" | "layout" | "career";

/** One tab of the review: an editor, edits without a known editor, the agent's design assessment, or its questions. */
export type ProposalTab = ProposalEditor | "other" | "assessment" | "questions";

const areas: Record<string, ProposalEditor> = {
  Wording: "wording",
  "Content & order": "content",
  Layout: "layout",
  "Career details": "career",
};
const order: readonly (ProposalEditor | "other")[] = [
  "wording",
  "content",
  "layout",
  "career",
  "other",
];

/** Name the editor a suggestion belongs to.
 * @param row Classified suggestion.
 * @returns {ProposalEditor | "other"} The editor of its area, or `other` when the edit is unreadable or names an unknown area.
 * @example proposalEditor(row) // "wording"
 */
export function proposalEditor({
  edit,
}: ProposalRow): ProposalEditor | "other" {
  return edit && Object.hasOwn(areas, edit.area) ? areas[edit.area] : "other";
}

/** List the tabs a proposal needs, in editor order.
 * @param rows Classified suggestions.
 * @param questions Number of questions from the agent.
 * @param assessed Number of assessed design dimensions, or null without a design review.
 * @returns Tabs that have content, with their size and how many suggestions can be staged.
 * @example proposalTabs(rows, 2, null) // [{ id: "wording", count: 4, ready: 3 }, { id: "questions", count: 2, ready: 0 }]
 */
export function proposalTabs(
  rows: readonly ProposalRow[],
  questions: number,
  assessed: number | null,
): { id: ProposalTab; count: number; ready: number }[] {
  const tabs = order.flatMap((id) => {
    const own = rows.filter((row) => proposalEditor(row) === id);
    return own.length
      ? [
          {
            id: id as ProposalTab,
            count: own.length,
            ready: own.filter(({ status }) => status === "eligible").length,
          },
        ]
      : [];
  });
  if (assessed !== null)
    tabs.push({ id: "assessment", count: assessed, ready: 0 });
  if (questions) tabs.push({ id: "questions", count: questions, ready: 0 });
  return tabs;
}

/** Split one tab's suggestions by what the customer can do with them.
 * @param rows Suggestions of one tab.
 * @param selected Selected suggestion indexes.
 * @returns Ready, manual and blocked suggestions in file order. A selected one stays with the ready ones after it becomes stale, so it can still be cleared.
 * @example groupProposalRows(rows, [0]).ready
 */
export function groupProposalRows(
  rows: readonly ProposalRow[],
  selected: readonly number[],
): { ready: ProposalRow[]; manual: ProposalRow[]; blocked: ProposalRow[] } {
  const ready = rows.filter(
    ({ index, status }) => status === "eligible" || selected.includes(index),
  );
  const rest = rows.filter((row) => !ready.includes(row));
  return {
    ready,
    manual: rest.filter(({ status }) => status === "manual"),
    blocked: rest.filter(({ status }) => status !== "manual"),
  };
}

/** Split a location into the item's name and the path that leads to it.
 * @param location Verified location, or the agent's own description.
 * @returns {{ path: string; name: string }} Path without the leading editor name, empty when there is none.
 * @example splitLocation("Wording › Experience › Achievement 1") // { path: "Experience", name: "Achievement 1" }
 */
export function splitLocation(location: string): {
  path: string;
  name: string;
} {
  const parts = location.split(/\s+[›→]\s+/).filter(Boolean);
  if (parts.length > 1 && Object.hasOwn(areas, parts[0])) parts.shift();
  const name = parts.pop() ?? location;
  return { path: parts.join(" › "), name };
}

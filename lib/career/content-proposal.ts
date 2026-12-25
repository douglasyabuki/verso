import { sameScope } from "@/lib/career/commit";
import { type OriginalReview, stateKey } from "@/lib/career/content-review";
import {
  changeContentList,
  changeEvidenceDetail,
  type ContentChoices,
  contentChoices,
  contentListKey,
  type ContentNode,
  contentNodes,
  contentOwner,
} from "@/lib/career/content-selection";
import { resolveEvidenceDetails } from "@/lib/career/evidence-details";
import { previewResumeScope } from "@/lib/career/model";
import type { ResumeContent } from "@/lib/career/resumes";
import type { ProposalEdit, ProposalRow } from "@/lib/career/review-proposal";
import type {
  CareerDocument,
  CareerResume,
  EvidenceDetailKey,
} from "@/types-and-constants/career";
import {
  CURRENT_ROLE_WORDING,
  EVIDENCE_DETAIL_LABELS,
} from "@/types-and-constants/career";
import type { ReviewSelectionList } from "@/types-and-constants/resume-review";

type Neighbors = { afterId?: string | null; beforeId?: string | null };

export type ContentChange = {
  /** Record named by the verified target. */
  id: string;
  property?: EvidenceDetailKey;
} & (
  | { kind: "include" | "exclude" }
  | { kind: "move"; list: ReviewSelectionList; after: Neighbors }
);

export type ContentEffectItem = {
  id: string;
  label: string;
  value: string;
  /** Restored or selected by default, then left out by another selected row. */
  removed: boolean;
};

/** One record an approved inclusion adds to the resume. */
export type ContentEffect = ContentEffectItem & {
  groups: {
    label: string;
    items: (ContentEffectItem & { details?: ContentEffectItem[] })[];
  }[];
};

export type ContentApprovals = Record<number, ContentEffect[]>;

export type ContentBatch = {
  content: ResumeContent;
  issues: Map<number, string>;
  effects: Map<number, ContentEffect[]>;
  /** Unselected or redundant inclusions, mapped to the owner that restores them. */
  satisfied: Map<number, { label: string; owner: "section" | "entry" }>;
};

type Selected = { index: number; change: ContentChange };
type Nodes = ReadonlyMap<string, ContentNode>;

/** Quote a record name for a message.
 * @param nodes Current records.
 * @param id Record identity.
 * @returns {string} The quoted label, or a generic name for an unavailable record.
 * @example quoted(nodes, "projects") // "“Projects”"
 */
function quoted(nodes: Nodes, id: string) {
  const label = nodes.get(id)?.label;
  return label ? `“${label}”` : "an unavailable record";
}

/** Describe a position by the labels of its neighbors.
 * @param nodes Current records.
 * @param position Original or proposed immediate neighbors.
 * @returns {string} Readable position, including list boundaries.
 * @example positionText(nodes, { afterId: "atlas", beforeId: null })
 */
function positionText(nodes: Nodes, { afterId, beforeId }: Neighbors) {
  return [
    afterId === null
      ? "At the start"
      : afterId !== undefined && `After ${quoted(nodes, afterId)}`,
    beforeId === null
      ? "At the end"
      : beforeId !== undefined && `Before ${quoted(nodes, beforeId)}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Read the immediate neighbors of a selected item.
 * @param ids Ordered selected list.
 * @param id Item whose position is needed.
 * @returns {Required<Neighbors> | null} Neighbor IDs with null at boundaries, or null when the item is absent.
 * @example neighbors(["a", "b"], "a") // { afterId: null, beforeId: "b" }
 */
function neighbors(ids: string[], id: string): Required<Neighbors> | null {
  const index = ids.indexOf(id);
  return index < 0
    ? null
    : { afterId: ids[index - 1] ?? null, beforeId: ids[index + 1] ?? null };
}

/** Validate the neighbor object used by a move.
 * @param value Proposed `before` or `after` value.
 * @returns {Neighbors | null} IDs and explicit boundaries, or null for another shape or an empty object.
 * @example neighborValue({ afterId: "atlas" })
 */
function neighborValue(value: ProposalEdit["before"]): Neighbors | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const entries = Object.entries(value);
  return entries.length > 0 &&
    entries.every(
      ([key, id]) =>
        (key === "afterId" || key === "beforeId") &&
        (id === null || (typeof id === "string" && id !== "")),
    )
    ? (value as Neighbors)
    : null;
}

/** Check whether a list position satisfies every supplied destination anchor.
 * @param position Saved neighbors.
 * @param after Requested neighbors.
 * @returns {boolean} True when each supplied anchor already is the immediate neighbor.
 * @example inPosition({ afterId: "a", beforeId: null }, { afterId: "a" })
 */
function inPosition(position: Required<Neighbors> | null, after: Neighbors) {
  return Boolean(
    position &&
    (after.afterId === undefined || after.afterId === position.afterId) &&
    (after.beforeId === undefined || after.beforeId === position.beforeId),
  );
}

/** Capture the choices a proposal target controls, including choices inside a container.
 * @param content Baseline or draft selection.
 * @param choices Readers for the same selection.
 * @param nodes Current records.
 * @param change Verified target.
 * @returns Comparable values that differ when a local edit overlaps the change.
 * @example footprint(content, choices, nodes, { kind: "include", id: "projects" })
 */
function footprint(
  content: ResumeContent,
  choices: ContentChoices,
  nodes: Nodes,
  change: ContentChange,
): unknown {
  if (change.kind === "move") return choices.order(change.list);
  const { id, property } = change;
  const list = nodes.get(id)?.list;
  const config = content.selection.find(
    ({ sectionId }) => sectionId === (list?.sectionId ?? id),
  );
  const state = [choices.own(id, property), choices.included(id, property)];
  if (list?.list === "sections" && config) {
    const { hidden: _hidden, hiddenEntryIds, ...rest } = config;
    void _hidden;
    return [state, { ...rest, hiddenEntryIds: hiddenEntryIds ?? [] }];
  }
  if (list?.list === "entries")
    return [
      state,
      [...nodes.values()].flatMap((node) =>
        node.list?.entryId === id
          ? [
              [
                node.id,
                choices.own(node.id),
                config?.hiddenEvidenceDetails?.[node.id],
              ],
            ]
          : [],
      ),
      (["fields", "attachments", "achievements", "links"] as const).map(
        (list) =>
          choices.order({ list, sectionId: config?.sectionId, entryId: id }),
      ),
    ];
  return [state, !property && config?.hiddenEvidenceDetails?.[id]];
}

/** Verify Content & order edits against the export, then compare them with the latest saved state.
 * @param edits Parsed edits with their stable proposal indexes.
 * @param original Matching original review, or null while it is unavailable.
 * @param document Current saved workspace.
 * @param resume Current saved resume.
 * @param draft Active Content & order draft, if open.
 * @param baseline Saved selection that the active draft started from.
 * @returns {ProposalRow[]} One classified row per edit; only verified, current, non-overlapping changes are eligible.
 * @example contentProposalRows([{ index: 0, edit }], original, document, resume)
 */
export function contentProposalRows(
  edits: { index: number; edit: ProposalEdit }[],
  original: OriginalReview | null,
  document: CareerDocument,
  resume: CareerResume,
  draft?: ResumeContent,
  baseline?: ResumeContent,
): ProposalRow[] {
  if (!edits.length) return [];
  const nodes = contentNodes(document, resume);
  const saved = contentChoices(document, resume, nodes);
  const local =
    draft && baseline
      ? {
          draft,
          baseline,
          draftChoices: contentChoices(document, draft, nodes),
          baselineChoices: contentChoices(document, baseline, nodes),
        }
      : null;
  const unchangedMoves = new Set<number>();
  const rows = edits.map(({ index, edit }): ProposalRow => {
    const { operation, target, before, after } = edit;
    const hint = edit.location || edit.area;
    const result = (
      status: ProposalRow["status"],
      message?: string,
      extra: Partial<ProposalRow> = {},
    ): ProposalRow => ({
      index,
      edit,
      location: hint,
      status,
      ...(message && { message }),
      ...extra,
    });
    if (edit.manual)
      return result(
        "manual",
        "The review file marked this recommendation for manual application.",
      );
    if (!["include", "exclude", "move"].includes(operation))
      return result("manual", "Review this recommendation in Content & order.");
    if (before === null)
      return result(
        "manual",
        "The original value is unknown. Review this recommendation in Content & order.",
      );
    if (!original)
      return result(
        "manual",
        "Add the matching Original review JSON to stage this suggestion.",
      );
    const id = target.fieldId ?? target.entryId ?? target.sectionId;
    if (!id || target.settingKey || target.unit)
      return result(
        "malformed",
        "Use a section, entry, or field ID for a Content & order target.",
      );
    const from = operation === "move" ? neighborValue(before) : null;
    const to = operation === "move" ? neighborValue(after) : null;
    if (
      operation === "move"
        ? !to ||
          (before !== false &&
            (!from ||
              from.afterId === undefined ||
              from.beforeId === undefined)) ||
          to.afterId === id ||
          to.beforeId === id
        : typeof before !== "boolean" || after !== (operation === "include")
    )
      return result(
        "malformed",
        operation === "move"
          ? "Give both original neighbors, or false for an excluded item, and at least one destination neighbor other than the item itself."
          : `Use true or false for the original value and ${operation === "include"} for the result.`,
      );
    const state = original.states.get(stateKey(target));
    if (!state)
      return result(
        "manual",
        id === CURRENT_ROLE_WORDING
          ? "Use the current-role field’s selection ID. Review this recommendation in Content & order."
          : "The original review does not disclose this record’s selection state.",
      );
    if (
      (target.sectionId !== undefined &&
        target.sectionId !== state.target.sectionId) ||
      (target.entryId !== undefined && target.entryId !== state.target.entryId)
    )
      return result(
        "mismatch",
        "The original review lists this record under a different section or entry.",
      );
    const { sectionId, entryId, property } = state.target;
    const list = state.list && {
      list: state.list,
      ...(state.list !== "sections" && sectionId && { sectionId }),
      ...(state.list !== "sections" &&
        state.list !== "entries" &&
        entryId && { entryId }),
    };
    const node = nodes.get(id);
    const owners = [sectionId, entryId]
      .filter((owner) => owner !== undefined && owner !== id)
      .map((owner) => nodes.get(owner!)?.label);
    const place = node
      ? {
          location: [
            "Content & order",
            ...owners,
            node.label,
            property && EVIDENCE_DETAIL_LABELS[property],
          ]
            .filter(Boolean)
            .join(" › "),
        }
      : {};
    const wasOwn = state.selected || state.retained === true;
    const quote = to
      ? {
          original: from ? positionText(nodes, from) : "Outside the list",
          proposed: positionText(nodes, to),
        }
      : {
          original: before === true ? "Included" : "Excluded",
          proposed: operation === "include" ? "Included" : "Excluded",
        };

    if (to) {
      const values = { ...place, selection: quote };
      const order = list && original.orders.get(contentListKey(list));
      if (!list)
        return result(
          "malformed",
          "This record is not in a sortable list.",
          values,
        );
      if (!from && wasOwn)
        return result(
          "mismatch",
          "The original review lists this item inside its sortable list.",
          values,
        );
      if (from && !wasOwn)
        return result(
          "mismatch",
          "The original review lists this item outside its sortable list.",
          values,
        );
      if (!order)
        return result(
          "manual",
          "The original review does not disclose the complete order of this list.",
          values,
        );
      if (from && !sameScope(neighbors(order, id), from))
        return result(
          "mismatch",
          "The original neighbors differ from the original review.",
          values,
        );
      const anchors = [to.afterId, to.beforeId].filter(
        (anchor) => typeof anchor === "string",
      );
      for (const anchor of anchors) {
        const evidence = original.states.get(stateKey({ fieldId: anchor }));
        if (!evidence)
          return result(
            "manual",
            "The original review does not disclose a destination neighbor.",
            values,
          );
        if (
          evidence.list !== list.list ||
          (list.sectionId && evidence.target.sectionId !== list.sectionId) ||
          (list.entryId && evidence.target.entryId !== list.entryId)
        )
          return result(
            "malformed",
            "A destination neighbor belongs to a different sortable list.",
            values,
          );
      }
    } else if (before !== state.selected)
      return result(
        "mismatch",
        `The original review lists this record as ${state.selected ? "included" : "excluded"}.`,
        { ...place, selection: quote },
      );

    const selection = quote;
    if (!node)
      return result("stale", "This record was deleted.", { selection });
    const listChanged = (current: ContentNode) =>
      (list && contentListKey(list)) !==
      (current.list && contentListKey(current.list));
    if (
      property
        ? node.list?.sectionId !== sectionId || node.list?.entryId !== entryId
        : listChanged(node)
    )
      return result(
        "stale",
        "This record now belongs to a different section or entry.",
        { ...place, selection },
      );
    const record = { id, ...(property && { property }) };
    const change: ContentChange = to
      ? { ...record, kind: "move", list: list!, after: to }
      : { ...record, kind: operation as "include" | "exclude" };
    const values = { ...place, selection, change };
    const own = saved.own(id, property);
    const included = saved.included(id, property);

    if (change.kind === "move") {
      const position = neighbors(saved.order(change.list), id);
      const unchanged = from ? sameScope(position, from) : !position;
      const savedSelection = {
        ...selection,
        ...(!unchanged && {
          saved: position ? positionText(nodes, position) : "Outside the list",
        }),
      };
      if (inPosition(position, change.after)) {
        if (unchanged) unchangedMoves.add(index);
        return result("applied", "This position is already saved.", {
          ...values,
          selection: savedSelection,
        });
      }
      if (!unchanged)
        return result(
          "stale",
          from
            ? position
              ? "The saved neighbors changed."
              : "This item is no longer in the list."
            : "This item is now in the list.",
          { ...values, selection: savedSelection },
        );
      const exported = original.orders.get(contentListKey(change.list))!;
      for (const anchor of [change.after.afterId, change.after.beforeId]) {
        if (typeof anchor !== "string") continue;
        const current = nodes.get(anchor);
        if (
          !current ||
          listChanged(current) ||
          (!saved.own(anchor) &&
            (exported.includes(anchor) || current.archived))
        )
          return result(
            "stale",
            current
              ? `The destination neighbor ${quoted(nodes, anchor)} is unavailable in this list.`
              : "A destination neighbor was deleted.",
            values,
          );
      }
    } else {
      const include = change.kind === "include";
      const configured =
        !node.list?.entryId ||
        resume.selection.some(({ entryIds }) =>
          entryIds.includes(node.list!.entryId!),
        );
      // An exclusion can remove a retained choice or a first-inclusion default.
      const pending =
        !include &&
        !included &&
        (own || (!configured && !node.archived && !property));
      if (include ? included : !included && !pending)
        return result("applied", "This selection is already saved.", values);
      if (included !== state.selected)
        return result("stale", "The saved selection changed.", {
          ...values,
          selection: {
            ...selection,
            saved: included ? "Included" : "Excluded",
          },
        });
      if (include && node.archived && !own)
        return result(
          "stale",
          "This record is archived and unavailable for new selections.",
          values,
        );
    }
    if (
      local &&
      !sameScope(
        footprint(local.baseline, local.baselineChoices, nodes, change),
        footprint(local.draft, local.draftChoices, nodes, change),
      )
    )
      return result(
        "local",
        "This choice or its list has a local Content & order edit. Review it in the editor.",
        values,
      );
    return result("eligible", undefined, values);
  });
  // A move that asks to stay in place still matters beside another change to its list.
  const listOf = ({ change }: ProposalRow) =>
    change?.kind === "move"
      ? change.list
      : change?.kind === "include" && !change.property
        ? nodes.get(change.id)?.list
        : undefined;
  const active = new Set(
    rows.flatMap((row) => {
      const list = row.status === "eligible" && listOf(row);
      return list ? [contentListKey(list)] : [];
    }),
  );
  return rows.map((row) =>
    unchangedMoves.has(row.index) && active.has(contentListKey(listOf(row)!))
      ? {
          ...row,
          status: "eligible",
          message:
            "This position is already saved. Select it to keep the item here alongside other changes to this list.",
        }
      : row,
  );
}

/** Resolve requested immediate neighbors without using file or selection order.
 * @param ids List after inclusions and exclusions, including the moved items.
 * @param moves Selected moves in this list, each naming a different present item.
 * @param nodes Current records for messages.
 * @returns Final order, or the conflicting rows with one explanation.
 * @example resolveMoves(["a", "b", "c"], [{ index: 0, id: "c", after: { afterId: "a" } }], nodes)
 */
export function resolveMoves(
  ids: string[],
  moves: { index: number; id: string; after: Neighbors }[],
  nodes: Nodes = new Map(),
): { ids: string[] } | { conflicts: Map<number, string> } {
  const start = Symbol("start");
  const end = Symbol("end");
  type Point = string | symbol;
  const moved = new Map(moves.map((move) => [move.id, move]));
  const remaining = ids.filter((id) => !moved.has(id));
  const conflicts = new Map<number, string>();
  const next = new Map<Point, { to: Point; index: number }>();
  const previous = new Map<Point, { to: Point; index: number }>();
  const connect = (left: Point, right: Point, index: number) => {
    const following = next.get(left);
    const preceding = previous.get(right);
    for (const [point, link, expected] of [
      [left, following, right],
      [right, preceding, left],
    ] as const)
      if (link && link.to !== expected) {
        const where =
          typeof point === "string"
            ? `next to ${quoted(nodes, point)}`
            : `at the ${point === start ? "start" : "end"} of the list`;
        for (const row of [index, link.index])
          conflicts.set(row, `Selected moves compete for the place ${where}.`);
      }
    if (!following) next.set(left, { to: right, index });
    if (!preceding) previous.set(right, { to: left, index });
  };
  for (const { index, id, after } of moves) {
    if (after.afterId !== undefined) connect(after.afterId ?? start, id, index);
    if (after.beforeId !== undefined) connect(id, after.beforeId ?? end, index);
  }
  if (conflicts.size) return { conflicts };

  const isMoved = (point: Point | undefined): point is string =>
    typeof point === "string" && moved.has(point);
  const leading = new Map<number, string[]>();
  const trailing = new Map<number, string[]>();
  const placed = new Set<string>();
  for (const { id } of moves) {
    if (isMoved(previous.get(id)?.to)) continue;
    const chain = [id];
    placed.add(id);
    let following = next.get(id)?.to;
    while (isMoved(following)) {
      chain.push(following);
      placed.add(following);
      following = next.get(following)?.to;
    }
    const before = previous.get(id)?.to;
    const left =
      before === undefined
        ? undefined
        : typeof before === "symbol"
          ? 0
          : remaining.indexOf(before) + 1;
    const right =
      following === undefined
        ? undefined
        : typeof following === "symbol"
          ? remaining.length
          : remaining.indexOf(following);
    const message =
      left === undefined && right === undefined
        ? "These moves refer only to each other and do not identify one place in the list."
        : left !== undefined && right !== undefined && left !== right
          ? "The destination neighbors identify different places. A related move or exclusion may also need approval."
          : null;
    if (message)
      for (const item of chain) conflicts.set(moved.get(item)!.index, message);
    else (left === undefined ? trailing : leading).set((left ?? right)!, chain);
  }
  for (const { id, index } of moves)
    if (!placed.has(id))
      conflicts.set(index, "The selected moves form a cycle.");
  if (conflicts.size) return { conflicts };
  return {
    ids: Array.from({ length: remaining.length + 1 }, (_, gap) => [
      ...(leading.get(gap) ?? []),
      ...(trailing.get(gap) ?? []),
      ...remaining.slice(gap, gap + 1),
    ]).flat(),
  };
}

/** Apply a set of changes with the editor's rules, independently of row order.
 * @param document Shared career records.
 * @param base Active draft or saved selection.
 * @param nodes Current records in career order.
 * @param selected Changes to simulate.
 * @returns Selection after inclusions, the final selection, and an explanation for each invalid row.
 * @example simulate(document, resume, nodes, [{ index: 0, change }])
 */
function simulate(
  document: CareerDocument,
  base: ResumeContent,
  nodes: Nodes,
  selected: Selected[],
) {
  const issues = new Map<number, string>();
  const report = (index: number, message: string) => {
    if (!issues.has(index)) issues.set(index, message);
  };
  const depth = ({ id, property }: ContentChange) => {
    const list = nodes.get(id)?.list;
    return property ? 3 : list?.entryId ? 2 : list?.sectionId ? 1 : 0;
  };
  let content = base;
  let choices = contentChoices(document, content, nodes);
  const update = (value: ResumeContent) => {
    content = value;
    choices = contentChoices(document, content, nodes);
  };
  const ownerOf = ({ id, property }: ContentChange) =>
    property ? id : contentOwner(nodes.get(id));
  /** Change all rows at one depth, combining rows that share a list. */
  const applyLevel = (kind: "include" | "exclude", level: number) => {
    const include = kind === "include";
    const lists = new Map<
      string,
      { list: ReviewSelectionList; ids: Set<string> }
    >();
    for (const { change } of selected) {
      if (change.kind !== kind || depth(change) !== level) continue;
      const { id, property } = change;
      const owner = ownerOf(change);
      if (owner !== undefined && !choices.included(owner)) continue;
      const list = nodes.get(id)?.list;
      if (!list) update({ ...content, summaryIncluded: include });
      else if (property)
        update(
          changeEvidenceDetail(content, list.sectionId!, id, property, include),
        );
      else {
        const key = contentListKey(list);
        const group = lists.get(key) ?? { list, ids: new Set() };
        group.ids.add(id);
        lists.set(key, group);
      }
    }
    for (const { list, ids } of lists.values()) {
      const current = choices.order(list);
      const missing = [...nodes.keys()].filter(
        (id) => ids.has(id) && !current.includes(id),
      );
      if (include ? missing.length : current.some((id) => ids.has(id)))
        update(
          changeContentList(
            document,
            content,
            list,
            include
              ? [...current, ...missing]
              : current.filter((id) => !ids.has(id)),
          ),
        );
    }
  };
  for (const level of [0, 1, 2, 3]) applyLevel("include", level);
  const restored = content;
  const restoredChoices = choices;
  for (const level of [3, 2, 1, 0]) applyLevel("exclude", level);

  const excluded = (id: string, property?: EvidenceDetailKey) => {
    const owners = new Set<string>([id]);
    for (
      let owner = contentOwner(nodes.get(id));
      owner;
      owner = contentOwner(nodes.get(owner))
    )
      owners.add(owner);
    return selected.filter(
      ({ change }) =>
        change.kind === "exclude" &&
        owners.has(change.id) &&
        (!change.property ||
          (change.id === id && change.property === property)),
    );
  };
  /** Explain why a required record is absent from the final selection. */
  const requireIncluded = (
    index: number,
    id: string,
    property?: EvidenceDetailKey,
  ): boolean => {
    if (choices.included(id, property)) return true;
    const conflicts = excluded(id, property);
    for (const conflict of conflicts)
      report(
        conflict.index,
        `This exclusion conflicts with another selected change to ${quoted(nodes, id)}.`,
      );
    if (conflicts.length)
      report(
        index,
        `This conflicts with the selected exclusion of ${quoted(nodes, conflicts[0].change.id)}.`,
      );
    else {
      const missing: string[] = [];
      for (
        let owner: string | undefined = id;
        owner;
        owner = contentOwner(nodes.get(owner))
      )
        if (!choices.own(owner)) missing.unshift(owner);
      report(
        index,
        `Approve the inclusion of ${quoted(nodes, missing[0] ?? id)} too, or include it in Content & order first.`,
      );
    }
    return false;
  };
  const moveLists = new Map<
    string,
    {
      list: ReviewSelectionList;
      moves: { index: number; id: string; after: Neighbors }[];
    }
  >();
  for (const { index, change } of selected) {
    const { id, property } = change;
    if (change.kind === "move") {
      const present = [id, change.after.afterId, change.after.beforeId].every(
        (required) =>
          typeof required !== "string" || requireIncluded(index, required),
      );
      if (!present) continue;
      const key = contentListKey(change.list);
      const group = moveLists.get(key) ?? { list: change.list, moves: [] };
      const duplicate = group.moves.find((move) => move.id === id);
      if (duplicate)
        for (const row of [index, duplicate.index])
          report(row, `Select only one move for ${quoted(nodes, id)}.`);
      else group.moves.push({ index, id, after: change.after });
      moveLists.set(key, group);
    } else if (change.kind === "include") requireIncluded(index, id, property);
    else {
      const owner = ownerOf(change);
      if (owner !== undefined && !restoredChoices.included(owner))
        requireIncluded(index, owner);
    }
  }
  for (const { list, moves } of moveLists.values()) {
    if (moves.some(({ index }) => issues.has(index))) continue;
    const resolved = resolveMoves(choices.order(list), moves, nodes);
    if ("conflicts" in resolved)
      for (const [index, message] of resolved.conflicts) report(index, message);
    else update(changeContentList(document, content, list, resolved.ids));
  }
  return { content, choices, restored, restoredChoices, issues };
}

/** Evaluate selected Content & order rows together and describe what each inclusion adds.
 * @param rows Classified proposal rows.
 * @param selectedIndexes Rows currently approved, in any order.
 * @param document Current saved workspace.
 * @param resume Current saved resume, used for wording and the saved selection.
 * @param draft Active Content & order draft, if open.
 * @returns {ContentBatch} Combined selection, blocking issues, inclusion effects, and inclusions already satisfied by an owner.
 * @example reviewContentBatch(rows, [0, 2], document, resume)
 */
export function reviewContentBatch(
  rows: readonly ProposalRow[],
  selectedIndexes: readonly number[],
  document: CareerDocument,
  resume: CareerResume,
  draft?: ResumeContent,
): ContentBatch {
  const base: ResumeContent = draft ?? {
    selection: resume.selection,
    profileSelection: resume.profileSelection,
    summaryIncluded: resume.summaryIncluded,
  };
  const eligible = rows.flatMap((row): Selected[] =>
    row.status === "eligible" && row.change
      ? [{ index: row.index, change: row.change }]
      : [],
  );
  const effects = new Map<number, ContentEffect[]>();
  const satisfied: ContentBatch["satisfied"] = new Map();
  if (!eligible.length)
    return { content: base, issues: new Map(), effects, satisfied };
  const nodes = contentNodes(document, resume);
  const baseChoices = contentChoices(document, base, nodes);
  const selected = eligible.filter(({ index }) =>
    selectedIndexes.includes(index),
  );
  const { content, issues } = simulate(document, base, nodes, selected);
  const children = new Map<string, ContentNode[]>();
  for (const node of nodes.values())
    if (node.list?.entryId)
      children.set(node.list.entryId, [
        ...(children.get(node.list.entryId) ?? []),
        node,
      ]);
  const records = new Map(
    document.sections.flatMap(({ entries }) =>
      entries.map((entry) => [entry.id, entry] as const),
    ),
  );
  const owners = (id: string) => {
    const ids: string[] = [];
    for (
      let owner = contentOwner(nodes.get(id));
      owner;
      owner = contentOwner(nodes.get(owner))
    )
      ids.push(owner);
    return ids;
  };

  for (const row of eligible) {
    const { index, change } = row;
    const { id, property } = change;
    if (change.kind !== "include") {
      effects.set(index, []);
      continue;
    }
    const ancestors = property ? [id, ...owners(id)] : owners(id);
    const others = selected.filter((item) => item.index !== index);
    const restoring = others.filter(
      ({ change }) =>
        change.kind === "include" && ancestors.includes(change.id),
    );
    if (restoring.length) {
      const result = simulate(document, base, nodes, others).choices;
      if (result.included(id, property)) {
        const owner = nodes.get(restoring[0].change.id)!;
        satisfied.set(index, {
          label: owner.label,
          owner: owner.list?.list === "sections" ? "section" : "entry",
        });
      }
    }

    // Show this inclusion as it will print, with only the selected changes inside it.
    const result = simulate(document, base, nodes, [
      ...ancestors.map((ancestor): Selected => ({
        index: -1,
        change: { kind: "include", id: ancestor },
      })),
      row,
      ...others.filter(
        ({ change }) =>
          owners(change.id).includes(id) ||
          (change.id === id && change.property && !property),
      ),
    ]);
    const { choices: final, restoredChoices } = result;
    const item = (node: ContentNode): ContentEffectItem => ({
      id: node.id,
      label: node.label,
      value: node.value,
      removed: !final.included(node.id),
    });
    const attachmentDetails = (node: ContentNode) => {
      const record = records.get(node.certificationId ?? "");
      if (!record) return [];
      const read = (value: ResumeContent) => {
        const hidden = value.selection.find(
          ({ sectionId }) => sectionId === node.list?.sectionId,
        )?.hiddenEvidenceDetails;
        const { name, fields, links } = resolveEvidenceDetails(
          record,
          hidden && Object.hasOwn(hidden, node.id)
            ? hidden[node.id]
            : undefined,
        );
        return [...(name ? [name] : []), ...fields, ...links].map(
          ({ id }) => id,
        );
      };
      const printed = new Set(read(result.content));
      return [...new Set([...read(result.restored), ...printed])].flatMap(
        (detailId) => {
          const detail = nodes.get(detailId);
          return detail
            ? [
                {
                  id: detail.id,
                  label: detail.label,
                  value: detail.value,
                  removed: !printed.has(detailId),
                },
              ]
            : [];
        },
      );
    };
    const groups = (nodesInEntry: ContentNode[]): ContentEffect["groups"] =>
      (
        [
          ["fields", "Fields"],
          ["attachments", "Tests and certificates"],
          ["achievements", "Achievements and details"],
          ["links", "Links"],
        ] as const
      ).flatMap(([kind, label]) => {
        const list = nodesInEntry.find(
          (node) => node.list?.list === kind,
        )?.list;
        if (!list) return [];
        const allowed = new Set(nodesInEntry.map((node) => node.id));
        const ids = [
          ...new Set([...final.order(list), ...restoredChoices.order(list)]),
        ].filter((value) => allowed.has(value));
        return ids.length
          ? [
              {
                label,
                items: ids.map((value) => {
                  const node = nodes.get(value)!;
                  return {
                    ...item(node),
                    ...(kind === "attachments" && {
                      details: attachmentDetails(node),
                    }),
                  };
                }),
              },
            ]
          : [];
      });
    const node = nodes.get(id)!;
    const entryEffect = (entry: ContentNode): ContentEffect => ({
      ...item(entry),
      groups: groups(children.get(entry.id) ?? []),
    });
    if (property)
      effects.set(index, [
        {
          ...item(node),
          label: `${node.label} · ${EVIDENCE_DETAIL_LABELS[property]}`,
          groups: [],
        },
      ]);
    else if (node.list?.list === "sections") {
      const entries = { list: "entries" as const, sectionId: id };
      const retained = baseChoices.order(entries);
      effects.set(
        index,
        [...new Set([...final.order(entries), ...retained])]
          .filter((entryId) => retained.includes(entryId))
          .map((entryId) => entryEffect(nodes.get(entryId)!)),
      );
    } else if (node.list?.list === "entries")
      effects.set(index, [entryEffect(node)]);
    else
      effects.set(index, [
        {
          ...item(node),
          groups: node.certificationId ? groups([node]) : [],
        },
      ]);
  }
  return { content, issues, effects, satisfied };
}

/** Build one validated Content & order draft from an unchanged, approved batch.
 * @param reviewed Selected rows as displayed when staging started.
 * @param approvals Inclusion effects displayed when each row was approved.
 * @param current Reclassified rows from the latest workspace and draft.
 * @param document Latest saved workspace.
 * @param resume Latest saved resume.
 * @param draft Active Content & order draft, if open.
 * @returns {ResumeContent | null} The complete updated draft, or null when any row, effect, or placement changed or conflicts.
 * @example buildContentPatch(rows, approvals, latest, document, resume)
 */
export function buildContentPatch(
  reviewed: readonly ProposalRow[],
  approvals: ContentApprovals,
  current: readonly ProposalRow[],
  document: CareerDocument,
  resume: CareerResume,
  draft?: ResumeContent,
): ResumeContent | null {
  if (
    !reviewed.length ||
    reviewed.some((expected) => {
      const row = current[expected.index];
      return (
        !row?.change || row.status !== "eligible" || !sameScope(expected, row)
      );
    })
  )
    return null;
  const { content, issues, effects } = reviewContentBatch(
    current,
    reviewed.map(({ index }) => index),
    document,
    resume,
    draft,
  );
  if (
    issues.size ||
    reviewed.some(
      ({ index }) => !sameScope(effects.get(index), approvals[index]),
    )
  )
    return null;
  try {
    previewResumeScope(document, resume, "resume-content", content);
  } catch {
    return null;
  }
  return content;
}

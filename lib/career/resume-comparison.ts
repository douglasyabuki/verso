import { diffArrays } from "diff";

import { resolveEvidenceDetails } from "@/lib/career/evidence-details";
import { careerFieldLabel } from "@/lib/career/labels";
import {
  currentRoleLabel,
  effectiveResume,
  resolveResumeWording,
  type ResumeFieldOwner,
  resumeSelectedIds,
  resumeWordingFields,
} from "@/lib/career/resumes";
import {
  CAREER_TERMS,
  EVIDENCE_TERMS,
  sectionFieldLabel,
} from "@/lib/career/terminology";
import { wordingText } from "@/lib/career/wording";
import type {
  CareerDocument,
  CareerResume,
} from "@/types-and-constants/career";
import {
  CURRENT_ROLE_LABEL,
  EVIDENCE_DETAIL_KEYS,
  EVIDENCE_DETAIL_LABELS,
} from "@/types-and-constants/career";
import type { SectionIconId } from "@/types-and-constants/section-icons";

type Pair<T> = readonly [T, T];

type TextCell = { value: string; included: boolean };
type WordingCell = TextCell & { source: "career" | "custom" };
type OrderItem = { id: string; label: string };
type OrderCell = { items: OrderItem[]; included?: boolean };

type RowContent =
  | { kind: "wording"; cells: Pair<WordingCell> }
  | { kind: "fact"; cells: Pair<TextCell> }
  | { kind: "order"; cells: Pair<OrderCell> };

export type ComparisonChange = "wording" | "inclusion" | "order" | "source";

export type ComparisonRow = RowContent & {
  id: string;
  label: string;
  changes: ComparisonChange[];
  contentDifference: boolean;
};

type ComparisonEntry = { id: string; label: string; rows: ComparisonRow[] };

export type ComparisonGroup = {
  id: string;
  label: string;
  owner: ResumeFieldOwner;
  icon?: SectionIconId;
  rows: ComparisonRow[];
  entries: ComparisonEntry[];
};

/** One side of a comparison row, as frozen with a private version. */
type FrozenRow = { id: string; label: string } & (
  | ({ kind: "wording" } & WordingCell)
  | ({ kind: "fact" } & TextCell)
  | ({ kind: "order" } & OrderCell)
);

type FrozenEntry = { id: string; label: string; rows: FrozenRow[] };

export type FrozenGroup = Pick<
  ComparisonGroup,
  "id" | "label" | "owner" | "icon"
> & { rows: FrozenRow[]; entries: FrozenEntry[] };

export type ComparisonFilters = {
  show: "content" | "all";
  section: string;
  change: ComparisonChange | "all";
};

/** Apply the same projection to the left and right values.
 * @param pair Left then right value.
 * @param project Projection used on each value.
 * @returns {Pair<U>} Projected values in the original order.
 * @example mapPair([1, 2], String) // ["1", "2"]
 */
function mapPair<T, U>(
  pair: Pair<T>,
  project: (item: T, side: 0 | 1) => U,
): Pair<U> {
  return [project(pair[0], 0), project(pair[1], 1)];
}

/** Find a move among items present on both sides using stable IDs.
 * @param left Ordered items in the left resume.
 * @param right Ordered items in the right resume.
 * @returns {boolean} True when common items appear in a different relative order.
 * @example orderChanged([{ id: "one", label: "Example" }], []) // false
 */
function orderChanged(left: OrderItem[], right: OrderItem[]): boolean {
  const rank = new Map(right.map(({ id }, index) => [id, index]));
  let previous = -1;
  for (const { id } of left) {
    const index = rank.get(id);
    if (index === undefined) continue;
    if (index < previous) return true;
    previous = index;
  }
  return false;
}

/** Classify differences independently of value labels and badge presentation.
 * @param id Stable identity for the field or order row.
 * @param label Short title within its owning group.
 * @param content Paired wording, facts, or order values and their inclusion.
 * @returns {ComparisonRow} Row with change types and whether it belongs in Content differences.
 * @example comparisonRow("contacts", "Contact order", { kind: "order", cells: [{ items: [] }, { items: [] }] })
 */
function comparisonRow(
  id: string,
  label: string,
  content: RowContent,
): ComparisonRow {
  const [left, right] = content.cells;
  const changes: ComparisonChange[] = [];
  if (left.included !== right.included) changes.push("inclusion");
  let contentDifference = changes.length > 0;
  if (content.kind === "wording") {
    const [leftWording, rightWording] = content.cells;
    if (leftWording.value !== rightWording.value) {
      changes.push("wording");
      contentDifference ||= leftWording.included || rightWording.included;
    }
    if (leftWording.source !== rightWording.source) changes.push("source");
  }
  if (
    content.kind === "order" &&
    orderChanged(content.cells[0].items, content.cells[1].items)
  ) {
    changes.push("order");
    contentDifference = true;
  }
  return { ...content, id, label, changes, contentDifference };
}

/** Compare the same saved facts and URLs against each resume's inclusion.
 * @param fields Shared profile or entry fields.
 * @param links Shared links owned by the same profile or entry.
 * @param selected Effective selection IDs for each side.
 * @returns {ComparisonRow[]} Shared non-wording values, in their career-record order.
 * @example factRows(document.profile.fields, document.profile.links, selected)
 */
function factRows(
  fields: CareerDocument["profile"]["fields"],
  links: CareerDocument["profile"]["links"],
  selected: Pair<Set<string>>,
  evidence: { id: string; label: string; value: string }[] = [],
): ComparisonRow[] {
  const facts = [
    ...fields
      .filter((field) => field.type !== "text")
      .map((field) => ({
        id: field.id,
        selectionId: field.id,
        label: careerFieldLabel(field.key),
        value: field.fact,
      })),
    ...links.map((link, index) => ({
      id: `url:${link.id}`,
      selectionId: link.id,
      label: `${link.name?.trim() || `Link ${index + 1}`} URL`,
      value: link.url,
    })),
    ...evidence.map((item) => ({ ...item, selectionId: item.id })),
  ];
  return facts.map(({ id, selectionId, label, value }) =>
    comparisonRow(id, label, {
      kind: "fact",
      cells: mapPair(selected, (ids) => ({
        value,
        included: ids.has(selectionId),
      })),
    }),
  );
}

/** Describe a language entry's attached tests or certificates by their shared record.
 * @param document Saved workspace containing the certifications.
 * @param entry Language entry.
 * @returns Attachment identity, label, and the certification record and internal name.
 * @example evidenceRows(document, entry)
 */
function evidenceRows(
  document: CareerDocument,
  entry: CareerDocument["sections"][number]["entries"][number],
) {
  return (entry.evidence ?? []).map((item, index) => {
    const record = document.sections
      .flatMap((section) => section.entries)
      .find((candidate) => candidate.id === item.entryId);
    const value = record?.name || `${EVIDENCE_TERMS.item} ${index + 1}`;
    return { id: item.id, label: EVIDENCE_TERMS.item, value, record };
  });
}

/** Resolve the default labels that contribute effective values to the comparison.
 * @param document Saved workspace with link destinations.
 * @returns {Map<string, string>} Fallback link labels keyed by link ID.
 * @example wordingDefaults(document).get(link.id)
 */
function wordingDefaults(document: CareerDocument): Map<string, string> {
  const defaults = new Map(
    document.profile.links.map((link) => [link.id, link.url]),
  );
  for (const section of document.sections) {
    for (const entry of section.entries)
      for (const link of entry.links) defaults.set(link.id, link.url);
  }
  return defaults;
}

/** Build a contextual comparison for two saved resumes in their own languages.
 * @param document Saved workspace. Drafts are never supplied.
 * @param resumes Distinct left and right saved resumes.
 * @returns {ComparisonGroup[]} Profile, Summary, career sections in workspace order, and overall resume order.
 * @example buildResumeComparison(document, [application, portfolio])
 */
export function buildResumeComparison(
  document: CareerDocument,
  resumes: Pair<CareerResume>,
): ComparisonGroup[] {
  const states = mapPair(resumes, (resume) => {
    const effective = effectiveResume(document, resume);
    return {
      effective,
      selected: resumeSelectedIds(document, resume),
      selections: new Map(
        effective.selection.map((item) => [item.sectionId, item]),
      ),
      defaults: wordingDefaults(document),
      fields: resumeWordingFields(document, resume.language),
    };
  });
  const selected = mapPair(states, (state) => state.selected);
  const profile: ComparisonGroup = {
    id: "profile",
    label: "Profile",
    owner: "profile",
    rows: [],
    entries: [],
  };
  const summary: ComparisonGroup = {
    id: "summary",
    label: "Summary",
    owner: "summary",
    rows: [],
    entries: [],
  };
  const sectionGroups = new Map<string, ComparisonGroup>();
  const entryGroups = new Map<string, ComparisonEntry>();
  const wordingCells = mapPair(
    states,
    ({ effective, selected, defaults, fields }) =>
      new Map(
        fields.map((field) => {
          const custom = Object.hasOwn(effective.overrides, field.id);
          const text = wordingText(
            custom ? effective.overrides[field.id] : field.shared,
          );
          const cell: WordingCell = {
            value: text || defaults.get(field.id) || "",
            included: selected.has(field.id),
            source: custom ? "custom" : "career",
          };
          return [field.id, cell];
        }),
      ),
  );

  const contactLabels = new Map(
    document.profile.fields.map((field) => [
      field.id,
      careerFieldLabel(field.key),
    ]),
  );
  profile.rows.push(
    comparisonRow("order:contacts", "Contact order", {
      kind: "order",
      cells: mapPair(states, ({ effective }, side) => ({
        items: effective.profileSelection!.map((id) => ({
          id,
          label:
            contactLabels.get(id) ??
            (wordingCells[side].get(id)?.value || "Link"),
        })),
      })),
    }),
  );

  for (const section of document.sections) {
    const label = section.name || section.kind;
    const group: ComparisonGroup = {
      id: `section:${section.id}`,
      label,
      owner: section.kind,
      icon: section.icon,
      rows: [],
      entries: [],
    };
    sectionGroups.set(section.id, group);
    const entryNames = new Map(
      section.entries.map((entry) => [
        entry.id,
        entry.name || "Untitled entry",
      ]),
    );
    const configurations = mapPair(states, ({ selections }) =>
      selections.get(section.id),
    );
    group.rows.push(
      comparisonRow(`order:entries:${section.id}`, "Entry order", {
        kind: "order",
        cells: mapPair(configurations, (config) => ({
          items:
            config?.entryIds.map((id) => ({
              id,
              label: entryNames.get(id)!,
            })) ?? [],
          included: !!config,
        })),
      }),
    );
    const ranks = mapPair(
      configurations,
      (config) =>
        new Map(
          config &&
            [
              ...config.fieldIds,
              ...config.achievementIds,
              ...config.linkIds,
              ...(config.evidenceIds ?? []),
            ].map((id, index) => [id, index]),
        ),
    );
    for (const entry of section.entries) {
      const details = [
        ...entry.fields.map((field) => ({
          id: field.id,
          label:
            entry.ongoing && field.key === "end"
              ? CURRENT_ROLE_LABEL
              : sectionFieldLabel(field.key, section.kind),
        })),
        ...entry.achievements.map((item, index) => ({
          id: item.id,
          label:
            item.name?.trim() ||
            `${CAREER_TERMS[section.kind].detail} ${index + 1}`,
        })),
        ...entry.links.map((item, index) => ({
          id: item.id,
          label: item.name?.trim() || `Link ${index + 1}`,
        })),
        ...evidenceRows(document, entry).map(({ id, value }) => ({
          id,
          label: value,
        })),
      ];
      const row = comparisonRow(
        `order:details:${entry.id}`,
        "Detail, achievement, and link order",
        {
          kind: "order",
          cells: mapPair(ranks, (rank, side) => {
            const included = selected[side].has(entry.id);
            const items = included
              ? details
                  .filter(({ id }) => rank.has(id))
                  .sort((a, b) => rank.get(a.id)! - rank.get(b.id)!)
              : [];
            return { included, items };
          }),
        },
      );
      const entryGroup = {
        id: entry.id,
        label: entryNames.get(entry.id)!,
        rows: [row],
      };
      entryGroups.set(entry.id, entryGroup);
      group.entries.push(entryGroup);
    }
  }

  for (const field of states[0].fields) {
    const group =
      field.owner === "profile"
        ? profile
        : field.owner === "summary"
          ? summary
          : sectionGroups.get(field.groupId)!;
    const rows = field.entryId
      ? entryGroups.get(field.entryId)!.rows
      : group.rows;
    rows.push(
      comparisonRow(field.id, field.shortLabel, {
        kind: "wording",
        cells: mapPair(wordingCells, (cells) => cells.get(field.id)!),
      }),
    );
  }
  profile.rows.push(
    ...factRows(document.profile.fields, document.profile.links, selected),
  );
  for (const section of document.sections) {
    for (const entry of section.entries) {
      const attachments = evidenceRows(document, entry);
      const { rows } = entryGroups.get(entry.id)!;
      const end =
        entry.ongoing && entry.fields.find(({ key }) => key === "end");
      rows.push(
        ...factRows(
          entry.fields.filter((field) => field !== end),
          entry.links,
          selected,
          attachments,
        ),
      );
      if (end) {
        rows.push(
          comparisonRow(end.id, CURRENT_ROLE_LABEL, {
            kind: "wording",
            cells: mapPair(states, ({ effective, selected }) => {
              const value = currentRoleLabel(effective);
              return {
                value,
                included: selected.has(end.id) && !!value,
                source: "custom",
              };
            }),
          }),
        );
      }
      for (const { id, value, record } of attachments) {
        if (!record) continue;
        const { fields, links } = resolveEvidenceDetails(record, undefined);
        const website = fields.find(({ key }) => key === "url")?.fact;
        const urls = [
          ...(website ? [website] : []),
          ...links.map(({ url }) => url),
        ].join(", ");
        for (const key of EVIDENCE_DETAIL_KEYS) {
          const field = fields.find((item) => item.key === key);
          rows.push(
            comparisonRow(
              `${id}:${key}`,
              `${value} · ${EVIDENCE_DETAIL_LABELS[key]}`,
              {
                kind: "fact",
                cells: mapPair(
                  states,
                  ({ effective, selected, selections }) => ({
                    value:
                      key === "links"
                        ? urls
                        : field?.type === "text"
                          ? wordingText(
                              resolveResumeWording(
                                effective,
                                field.id,
                                field.wording,
                              ),
                            )
                          : (field?.fact ?? ""),
                    included:
                      selected.has(id) &&
                      !selections.get(section.id)?.hiddenEvidenceDetails?.[
                        id
                      ]?.[key],
                  }),
                ),
              },
            ),
          );
        }
      }
    }
  }

  const resumeOrder: ComparisonGroup = {
    id: "resume-order",
    label: "Resume order",
    owner: "resume",
    entries: [],
    rows: [
      comparisonRow("order:sections", "Section order", {
        kind: "order",
        cells: mapPair(states, ({ effective }, side) => ({
          items: effective.selection.map(({ sectionId: id }) => ({
            id,
            label:
              wordingCells[side].get(id)?.value || sectionGroups.get(id)!.label,
          })),
        })),
      }),
    ],
  };
  return [profile, summary, ...sectionGroups.values(), resumeOrder];
}

/** Match two lists by ID, placing right-only items after their right-side neighbor.
 * @param left Items on the left.
 * @param right Items on the right.
 * @returns {[T | undefined, T | undefined][]} Pairs in reading order; a missing side is undefined.
 * @example pairById([{ id: "a" }], [{ id: "b" }]) // [[undefined, { id: "b" }], [{ id: "a" }, undefined]]
 */
function pairById<T extends { id: string }>(
  left: T[],
  right: T[],
): [T | undefined, T | undefined][] {
  const ids = left.map(({ id }) => id);
  const known = new Set(ids);
  let previous = -1;
  for (const { id } of right) {
    if (known.has(id)) previous = ids.indexOf(id);
    else ids.splice(++previous, 0, id);
  }
  const sides = mapPair(
    [left, right],
    (items) => new Map(items.map((item) => [item.id, item])),
  );
  return ids.map((id) => [sides[0].get(id), sides[1].get(id)]);
}

/** Compare one frozen row. A row stored on one side only is an inclusion change.
 * @param left Row in the left version, if it was visible there.
 * @param right Row in the right version, if it was visible there.
 * @returns {ComparisonRow} Row with both cells and its change types.
 * @example versionRow(undefined, row).changes // ["inclusion"]
 */
function versionRow(
  left: FrozenRow | undefined,
  right: FrozenRow | undefined,
): ComparisonRow {
  const { id, label, kind } = (right ?? left)!;
  if (!left || !right) {
    const empty = { value: "", items: [], included: false, source: "career" };
    const cells = [left, right].map((row) =>
      row ? { ...row, included: true } : empty,
    );
    return {
      id,
      label,
      kind,
      cells,
      changes: ["inclusion"],
      contentDifference: true,
    } as unknown as ComparisonRow;
  }
  if (left.kind === "order" && right.kind === "order")
    return comparisonRow(id, label, { kind: "order", cells: [left, right] });
  if (left.kind === "order" || right.kind === "order")
    throw new Error("These versions cannot be compared.");
  if (
    left.kind === "fact" &&
    right.kind === "fact" &&
    left.value === right.value
  )
    return comparisonRow(id, label, { kind: "fact", cells: [left, right] });
  // Facts are shared between resumes but can change between versions of one resume.
  const wording = (row: typeof left, other: typeof left): WordingCell => ({
    value: row.value,
    included: row.included,
    source:
      row.kind === "wording"
        ? row.source
        : other.kind === "wording"
          ? other.source
          : "career",
  });
  return comparisonRow(id, label, {
    kind: "wording",
    cells: [wording(left, right), wording(right, left)],
  });
}

/** Compare the frozen rows of two private versions of one resume.
 * @param left Groups stored with the left version.
 * @param right Groups stored with the right version.
 * @returns {ComparisonGroup[]} Matched groups, entries and rows, using the right version's labels.
 * @example buildVersionComparison(older.groups, newer.groups)
 */
export function buildVersionComparison(
  left: FrozenGroup[],
  right: FrozenGroup[],
): ComparisonGroup[] {
  const rows = (pair: { rows: FrozenRow[] }[]) =>
    pairById(pair[0].rows, pair[1].rows).map(([a, b]) => versionRow(a, b));
  return pairById(left, right).map(([a, b]) => {
    const { id, label, owner, icon } = (b ?? a)!;
    const none: FrozenEntry = { id, label, rows: [] };
    return {
      id,
      label,
      owner,
      icon,
      rows: rows([a ?? none, b ?? none]),
      entries: pairById(a?.entries ?? [], b?.entries ?? []).map(
        ([first, second]) => {
          const { id, label } = (second ?? first)!;
          const empty: FrozenEntry = { id, label, rows: [] };
          return { id, label, rows: rows([first ?? empty, second ?? empty]) };
        },
      ),
    };
  });
}

/** Filter cards while keeping the original section and entry structure.
 * @param groups Complete comparison groups for the selected pair.
 * @param filters Current view, section, and change type.
 * @returns Filtered groups with match counts and totals across the complete comparison.
 * @example filterResumeComparison(groups, { show: "content", section: "all", change: "all" })
 */
export function filterResumeComparison(
  groups: ComparisonGroup[],
  filters: ComparisonFilters,
) {
  let total = 0;
  let contentDifferences = 0;
  let matching = 0;
  const visible = groups.flatMap((group) => {
    const inSection = filters.section === "all" || filters.section === group.id;
    const matches = (row: ComparisonRow) => {
      total++;
      if (row.contentDifference) contentDifferences++;
      return (
        inSection &&
        (filters.show === "all" || row.contentDifference) &&
        (filters.change === "all" || row.changes.includes(filters.change))
      );
    };
    const rows = group.rows.filter(matches);
    const entries = group.entries.flatMap((entry) => {
      const rows = entry.rows.filter(matches);
      return rows.length ? [{ ...entry, rows }] : [];
    });
    const count =
      rows.length + entries.reduce((sum, entry) => sum + entry.rows.length, 0);
    matching += count;
    return count ? [{ ...group, rows, entries, count }] : [];
  });
  return { groups: visible, total, contentDifferences, matching };
}

type WordingPart = { text: string; changed: boolean };

/** Mark changed words while keeping each original string intact, including whitespace.
 * @param values Nonempty left and right wording in the same language.
 * @param language Language used for word segmentation.
 * @returns {Pair<WordingPart[]> | undefined} Per-side parts, or undefined when highlighting exceeds its bounds or segmentation is unavailable.
 * @example compareWording(["Led a team", "Built a team"], "en-US")
 */
export function compareWording(
  values: Pair<string>,
  language: string,
): Pair<WordingPart[]> | undefined {
  if (values.some((value) => !value || value.length > 4096) || !Intl.Segmenter)
    return undefined;
  let segmenter: Intl.Segmenter;
  try {
    segmenter = new Intl.Segmenter(language, { granularity: "word" });
  } catch {
    // Private-use and grandfathered tags are not Intl locales.
    segmenter = new Intl.Segmenter(undefined, { granularity: "word" });
  }
  const [left, right] = mapPair(values, (value) =>
    Array.from(segmenter.segment(value), ({ segment }) => segment),
  );
  const parts = diffArrays(left, right, { maxEditLength: 128 });
  if (!parts) return undefined;
  return [
    parts
      .filter(({ added }) => !added)
      .map(({ value, removed }) => ({
        text: value.join(""),
        changed: !!removed,
      })),
    parts
      .filter(({ removed }) => !removed)
      .map(({ value, added }) => ({ text: value.join(""), changed: !!added })),
  ];
}

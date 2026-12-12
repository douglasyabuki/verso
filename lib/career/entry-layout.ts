import { z } from "zod";

import { BUILTIN_FIELDS, SECTION_KINDS } from "@/types-and-constants/career";

const identity = z.string().regex(/^[A-Za-z0-9_-]{1,120}$/);
const key = z.string().min(1).max(80);
export const ENTRY_STYLES = ["title", "subtitle", "secondary"] as const;
export const ENTRY_SEPARATORS = ["dot", "bar", "comma", "space"] as const;
export const ENTRY_BLOCKS = ["details", "evidence", "links"] as const;
const placementSchema = z.strictObject({
  fieldKey: key,
  style: z.enum(ENTRY_STYLES),
});
const lineSchema = z.strictObject({
  id: identity,
  type: z.literal("line"),
  start: z.array(placementSchema).max(30),
  end: z.array(placementSchema).max(30),
  separator: z.enum(ENTRY_SEPARATORS),
  centered: z.literal(true).optional(),
});
const blockSchema = z.strictObject({
  id: identity,
  type: z.literal("block"),
  block: z.enum(ENTRY_BLOCKS),
});
export const entryRuleSchema = z.union([
  z.literal("standard"),
  z.array(z.discriminatedUnion("type", [lineSchema, blockSchema])).max(60),
]);
export const reusableEntryRulesSchema = z
  .strictObject({
    version: z.literal(1),
    rules: z
      .array(
        z.strictObject({
          kind: z.enum(SECTION_KINDS),
          label: z.string().max(500),
          rule: entryRuleSchema,
        }),
      )
      .max(100),
  })
  .superRefine(({ rules }, ctx) => {
    for (const [index, { kind, rule }] of rules.entries()) {
      const error = entryRuleError(kind, rule);
      if (error)
        ctx.addIssue({
          code: "custom",
          path: ["rules", index],
          message: error,
        });
    }
  });

export const entryLayoutsSchema = z.strictObject({
  version: z.literal(1),
  sections: z
    .array(
      z.strictObject({
        sectionId: identity,
        rule: entryRuleSchema,
        defaults: entryRuleSchema,
      }),
    )
    .max(100),
  entries: z
    .array(
      z.strictObject({
        sectionId: identity,
        entryId: identity,
        rule: entryRuleSchema,
      }),
    )
    .max(2000),
});

type Kind = (typeof SECTION_KINDS)[number];
type SectionIdentity = {
  id: string;
  kind: Kind;
  entries: readonly { id: string }[];
};
export type EntryRule = z.infer<typeof entryRuleSchema>;
export type EntryItem = Exclude<EntryRule, "standard">[number];
export type EntryLine = z.infer<typeof lineSchema>;
export type EntryBlock = z.infer<typeof blockSchema>["block"];
export type EntryPlacement = z.infer<typeof placementSchema>;
export type EntryStyle = EntryPlacement["style"];
export type EntrySide = "start" | "end";
export type EntryLayouts = z.infer<typeof entryLayoutsSchema>;
/** Where a moved field goes: a position on a line, a new line, or off every line. */
export type EntryFieldTarget =
  | { type: "line"; lineId: string; side: EntrySide; index?: number }
  | { type: "new-line"; lineId: string; at?: number }
  | { type: "tray" };

/** List semantic keys that can appear on lines.
 * @param kind Career section kind.
 * @returns Field keys in catalog order, with a combined date range where applicable.
 * @example entryFieldKeys("experience").includes("dateRange")
 */
export function entryFieldKeys(kind: Kind): string[] {
  return BUILTIN_FIELDS[kind].flatMap((field) =>
    field === "start" ? ["dateRange"] : field === "end" ? [] : [field],
  );
}

/** List the full-width blocks a section kind supports.
 * @param kind Career section kind.
 * @returns Blocks in their standard print order.
 * @example entryBlocks("languages") // ["evidence", "details", "links"]
 */
export function entryBlocks(kind: Kind): EntryBlock[] {
  return kind === "languages"
    ? ["evidence", "details", "links"]
    : ["details", "links"];
}

/** Style a field receives when it first lands on a line.
 * @param fieldKey Semantic field key.
 * @returns Title for names, subtitle for organizations, plain otherwise.
 * @example defaultEntryStyle("organization") // "subtitle"
 */
export function defaultEntryStyle(fieldKey: string): EntryStyle {
  return fieldKey === "title" || fieldKey === "degree"
    ? "title"
    : fieldKey === "organization" || fieldKey === "institution"
      ? "subtitle"
      : "secondary";
}

/** Validate a rule against its section catalog.
 * @param kind Owning section kind.
 * @param rule Parsed rule including any empty editor lines.
 * @returns The first placement error, or undefined for a valid rule.
 * @example entryRuleError("education", "standard")
 */
export function entryRuleError(
  kind: Kind,
  rule: EntryRule,
): string | undefined {
  if (rule === "standard") return;
  const ids = new Set<string>();
  const placed = new Set<string>();
  const supported = new Set<string>([
    ...entryFieldKeys(kind),
    ...entryBlocks(kind),
  ]);
  for (const item of rule) {
    if (ids.has(item.id)) return "Each line needs a distinct identity.";
    ids.add(item.id);
    if (item.type === "line" && item.centered && item.end.length)
      return "A centered line keeps its fields on one side.";
    for (const key of itemKeys(item)) {
      if (!supported.has(key)) return `This section can't show ${key}.`;
      if (placed.has(key)) return `Each field can be on one line only: ${key}.`;
      placed.add(key);
    }
  }
}

/** Return the semantic placements in a line or block.
 * @param item Line or full-width block.
 * @returns Block key, or field keys in start-then-end order.
 * @example itemKeys({id:"links", type:"block", block:"links"})
 */
export function itemKeys(item: EntryItem): string[] {
  return item.type === "block"
    ? [item.block]
    : [...item.start, ...item.end].map(({ fieldKey }) => fieldKey);
}

/** Derive how a line sits on the page from which sides hold fields.
 * @param line Arranged line.
 * @returns Paired when both sides hold fields; undefined for an empty line.
 * @example lineAlignment({..., start: [a], end: []}) // "start"
 */
export function lineAlignment(line: {
  start: readonly unknown[];
  end: readonly unknown[];
  centered?: boolean;
}): "start" | "center" | "end" | "paired" | undefined {
  if (line.start.length && line.end.length) return "paired";
  if (line.end.length) return "end";
  if (line.start.length) return line.centered ? "center" : "start";
}

/** Check owning section and entry identities before adopting a layout.
 * @param layouts Versioned resume-local layouts.
 * @param sections Career section and entry identities.
 * @param issue Receives invalid ownership and placement errors.
 * @returns No value.
 * @example checkEntryLayouts(resume.layout.entryLayouts, document.sections, report)
 */
export function checkEntryLayouts(
  layouts: EntryLayouts | undefined,
  sections: readonly SectionIdentity[],
  issue: (message: string) => void,
) {
  if (!layouts) return;
  const byId = new Map(sections.map((section) => [section.id, section]));
  const seen = new Set<string>();
  for (const item of [...layouts.sections, ...layouts.entries]) {
    const section = byId.get(item.sectionId);
    const identity =
      "entryId" in item ? `entry/${item.entryId}` : item.sectionId;
    if (
      !section ||
      ("entryId" in item &&
        !section.entries.some(({ id }) => id === item.entryId)) ||
      seen.has(identity)
    ) {
      issue(
        "Entry arrangements must reference distinct sections and entries in their owning section.",
      );
      continue;
    }
    seen.add(identity);
    for (const rule of "defaults" in item
      ? [item.rule, item.defaults]
      : [item.rule]) {
      const error = entryRuleError(section.kind, rule);
      if (error) issue(error);
    }
  }
}

/** Strip lines with no placements before preview or commit.
 * @param layouts Parsed and ownership-checked resume-local layouts.
 * @returns Independent extension with empty lines removed.
 * @example normalizeEntryLayouts(resume.layout.entryLayouts)
 */
export function normalizeEntryLayouts(layouts: EntryLayouts): EntryLayouts {
  const clean = (rule: EntryRule) =>
    rule === "standard" ? rule : rule.filter((item) => itemKeys(item).length);
  return {
    version: 1,
    sections: layouts.sections.map((item) => ({
      ...item,
      rule: clean(item.rule),
      defaults: clean(item.defaults),
    })),
    entries: layouts.entries.map((item) => ({
      ...item,
      rule: clean(item.rule),
    })),
  };
}

/** Resolve the arrangement that applies to a shared entry.
 * @param layouts Resume-local extension, if stored.
 * @param sectionId Owning career section.
 * @param entryId Optional entry arranged separately.
 * @returns The entry's own arrangement, the section's, or Standard.
 * @example effectiveEntryRule(resume.layout.entryLayouts, section.id, entry.id)
 */
export function effectiveEntryRule(
  layouts: EntryLayouts | undefined,
  sectionId: string,
  entryId?: string,
): EntryRule {
  return (
    layouts?.entries.find(
      (item) => item.sectionId === sectionId && item.entryId === entryId,
    )?.rule ??
    layouts?.sections.find((item) => item.sectionId === sectionId)?.rule ??
    "standard"
  );
}

/** Compare arrangements by content, ignoring line identities.
 * @param a First rule.
 * @param b Second rule.
 * @returns True when both print the same lines.
 * @example sameEntryRule("standard", "standard")
 */
export function sameEntryRule(a: EntryRule, b: EntryRule): boolean {
  const contents = (rule: EntryRule) =>
    rule === "standard"
      ? rule
      : rule.map(({ id, ...item }) => {
          void id;
          return item;
        });
  return JSON.stringify(contents(a)) === JSON.stringify(contents(b));
}

/** Locate a placed field.
 * @param items Arranged lines and blocks.
 * @param fieldKey Semantic field key.
 * @returns Line, item index, side, and position, or undefined when not on a line.
 * @example findPlacement(items, "title")?.side
 */
export function findPlacement(items: readonly EntryItem[], fieldKey: string) {
  for (const [itemIndex, line] of items.entries()) {
    if (line.type !== "line") continue;
    for (const side of ["start", "end"] as const) {
      const index = line[side].findIndex((slot) => slot.fieldKey === fieldKey);
      if (index >= 0)
        return { line, itemIndex, side, index, slot: line[side][index] };
    }
  }
}

/** Create an empty line.
 * @param id New line identity.
 * @returns A dot-separated line with no fields.
 * @example emptyLine(crypto.randomUUID())
 */
export function emptyLine(id: string): EntryLine {
  return { id, type: "line", start: [], end: [], separator: "dot" };
}

/** Move a field between lines, sides, and the unplaced tray; drag and buttons share it.
 * A line emptied by the move is removed, and a centered line that gains a second side stops centering.
 * @param items Current arrangement.
 * @param fieldKey Placed or unplaced semantic field.
 * @param target Line position (final index), a new line (inserted at an item index), or the tray.
 * @returns Changed items, or the original array for invalid and no-op moves.
 * @example moveEntryField(items, "dateRange", {type: "line", lineId: "heading", side: "end"})
 */
export function moveEntryField(
  items: EntryItem[],
  fieldKey: string,
  target: EntryFieldTarget,
): EntryItem[] {
  const from = findPlacement(items, fieldKey);
  if (target.type === "tray" && !from) return items;
  if (
    target.type === "new-line" &&
    (items.length >= 60 ||
      items.some(({ id }) => id === target.lineId) ||
      (from && from.line.start.length + from.line.end.length === 1))
  )
    return items;
  if (target.type === "line") {
    const line = items.find(({ id }) => id === target.lineId);
    if (line?.type !== "line") return items;
    if (
      from?.line.id === target.lineId &&
      from.side === target.side &&
      (target.index ?? line[target.side].length - 1) === from.index
    )
      return items;
  }
  const slot = from?.slot ?? { fieldKey, style: defaultEntryStyle(fieldKey) };
  let next = structuredClone(items);
  if (from) {
    const source = next[from.itemIndex] as EntryLine;
    source[from.side].splice(from.index, 1);
  }
  if (target.type === "new-line") {
    const line = emptyLine(target.lineId);
    line.start.push(slot);
    next.splice(target.at ?? next.length, 0, line);
  } else if (target.type === "line") {
    const line = next.find(({ id }) => id === target.lineId) as EntryLine;
    const group = line[target.side];
    group.splice(
      Math.min(Math.max(target.index ?? group.length, 0), group.length),
      0,
      slot,
    );
    if (line.end.length) delete line.centered;
  }
  if (from) {
    const sourceId = from.line.id;
    next = next.filter(
      (item) =>
        item.id !== sourceId ||
        item.type !== "line" ||
        item.start.length + item.end.length > 0 ||
        (target.type === "line" && target.lineId === sourceId),
    );
  }
  return next;
}

/** Move a line or block to a final position.
 * @param items Current arrangement.
 * @param itemId Line or block identity.
 * @param index Final index after the move.
 * @returns Changed items, or the original array for invalid and no-op moves.
 * @example moveEntryItem(items, "heading", 1)
 */
export function moveEntryItem(
  items: EntryItem[],
  itemId: string,
  index: number,
): EntryItem[] {
  const from = items.findIndex(({ id }) => id === itemId);
  if (from < 0 || index < 0 || index >= items.length || index === from)
    return items;
  const next = items.filter(({ id }) => id !== itemId);
  next.splice(index, 0, items[from]);
  return next;
}

/** Supply section-specific arrangements and the editable form of Standard.
 * @param kind Career section kind.
 * @returns Standard as editable lines, plus labeled alternatives with stable IDs.
 * @example entryArrangements("education").choices[0].label
 */
export function entryArrangements(kind: Kind) {
  type Field = [string, EntryStyle?];
  const fields = (list: Field[]) =>
    list.map(([fieldKey, style = "secondary"]) => ({ fieldKey, style }));
  const line = (id: string, start: Field[], end: Field[] = []): EntryLine => ({
    id,
    type: "line",
    start: fields(start),
    end: fields(end),
    separator: "dot",
  });
  const blocks = entryBlocks(kind).map((block): EntryItem => ({
    id: block,
    type: "block",
    block,
  }));
  const title: Field = [kind === "education" ? "degree" : "title", "title"];
  const subtitle: Field = [
    kind === "education" ? "institution" : "organization",
    "subtitle",
  ];
  const catalog = entryFieldKeys(kind);
  const remaining = catalog.filter(
    (field) => field !== title[0] && field !== subtitle[0],
  );
  const standard: EntryItem[] =
    kind === "languages"
      ? [line("heading", [title, ["level"]]), ...blocks]
      : [
          line("heading", [title]),
          ...(catalog.includes(subtitle[0])
            ? [line("subheading", [subtitle])]
            : []),
          ...(remaining.length
            ? [
                line(
                  "secondary",
                  remaining.map((field): Field => [field]),
                ),
              ]
            : []),
          ...blocks,
        ];
  const named = (id: string, label: string, lines: EntryLine[]) => ({
    id,
    label,
    rule: [...lines.filter((item) => itemKeys(item).length), ...blocks],
  });
  const pair = (first: Field, second: Field, compact = false) => [
    line(
      "heading",
      compact ? [first, second] : [first],
      kind === "projects" ? [["dateRange"]] : [["location"]],
    ),
    ...(compact
      ? kind === "projects"
        ? []
        : [line("subheading", [], [["dateRange"]])]
      : [
          line(
            "subheading",
            [second],
            kind === "projects" ? [] : [["dateRange"]],
          ),
        ]),
    ...(kind === "education" ? [line("study", [["fieldOfStudy"]])] : []),
    ...(kind === "projects" ? [line("technologies", [["technologies"]])] : []),
    ...(kind === "custom" || kind === "projects"
      ? [line("website", [["url"]])]
      : []),
  ];
  const certification = (first: Field, second: Field, compact = false) => [
    line("heading", compact ? [first, second] : [first], [["issued"]]),
    line("subheading", compact ? [] : [second], [["expires"]]),
    line("credential", [["score"], ["credential"]]),
    line("website", [["url"]]),
  ];
  const choices = {
    experience: () => [
      named("role-first", "Role first", pair(title, subtitle)),
      named("company-first", "Company first", pair(subtitle, title)),
      named("compact", "Compact", pair(title, subtitle, true)),
    ],
    education: () => [
      named("school-first", "School first", pair(subtitle, title)),
      named("degree-first", "Degree first", pair(title, subtitle)),
      named("compact", "Compact", pair(subtitle, title, true)),
    ],
    custom: () => [
      named("title-first", "Title first", pair(title, subtitle)),
      named("organization-first", "Organization first", pair(subtitle, title)),
      named("compact", "Compact", pair(title, subtitle, true)),
    ],
    projects: () => [
      named("project-first", "Project first", pair(title, subtitle)),
      named("compact", "Compact", pair(title, subtitle, true)),
    ],
    certifications: () => [
      named(
        "certificate-first",
        "Certificate first",
        certification(title, subtitle),
      ),
      named("issuer-first", "Issuer first", certification(subtitle, title)),
      named("compact", "Compact", certification(title, subtitle, true)),
    ],
    skills: () => [
      named("level-beside", "Level beside skill", [
        line("heading", [title], [["level"]]),
      ]),
    ],
    languages: () => [
      named("level-beside", "Proficiency beside language", [
        line("heading", [title], [["level"]]),
      ]),
    ],
  }[kind]();
  return { standard, choices };
}

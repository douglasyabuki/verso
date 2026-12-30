import { z } from "zod";

import { type HexColor, isHexColor } from "@/lib/output/colors";
import { weightSchema } from "@/lib/output/schema";
import { BUILTIN_FIELDS, SECTION_KINDS } from "@/types-and-constants/career";
import { LINK_GAP } from "@/types-and-constants/layout";
import type { FontWeight } from "@/types-and-constants/output";
import type { ReviewLine } from "@/types-and-constants/resume-review";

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
/** Page-break protection for a section; an absent value is Automatic. */
export const ENTRY_KEEP_MODES = ["entries", "section"] as const;
export const entryKeepSchema = z.enum(ENTRY_KEEP_MODES);
export const linkGapSchema = z
  .number({ error: `Enter a number from ${LINK_GAP.min} to ${LINK_GAP.max}.` })
  .min(LINK_GAP.min, {
    error: `Enter at least ${LINK_GAP.min} pt so links stay distinct.`,
  })
  .max(LINK_GAP.max, { error: `Enter at most ${LINK_GAP.max} pt.` });
const linkAppearanceShape = {
  icons: z.literal("on").optional(),
  arrangement: z.literal("side-by-side").optional(),
};
const storedLinkAppearance = ({
  icons,
  arrangement,
  gapPt,
}: {
  icons?: string;
  arrangement?: string;
  gapPt?: unknown;
}) => !!(icons || arrangement || gapPt !== undefined);
/** Links block opt-ins, in any section kind. An absent setting is Off, Stacked, or Auto.
 * A gap is kept while Stacked so switching back restores it. */
export const linkAppearanceSchema = z
  .strictObject({ ...linkAppearanceShape, gapPt: linkGapSchema.optional() })
  .refine(storedLinkAppearance, {
    error: "Store link appearance only when a setting is enabled.",
  });
/** Current link appearance in an editing draft: the gap may be unfinished text. */
const linkAppearanceDraftSchema = z
  .strictObject({
    ...linkAppearanceShape,
    gapPt: z.union([z.number(), z.string().max(40)]).optional(),
  })
  .refine(storedLinkAppearance, {
    error: "Store link appearance only when a setting is enabled.",
  });
/** Dark text presets a field may use; an absent key inherits its style color. */
export const FIELD_COLOR_TOKENS = [
  "black",
  "dark-gray",
  "dark-navy",
  "dark-teal",
  "dark-burgundy",
] as const;
export const fieldColorSchema = z.union(
  [z.enum(FIELD_COLOR_TOKENS), z.custom<HexColor>(isHexColor)],
  { error: "Choose a dark preset or enter # followed by six hex digits." },
);
export const fieldColorsSchema = z
  .record(key, fieldColorSchema)
  .refine(
    (colors) => Object.keys(colors).length <= 30,
    "Color at most 30 fields.",
  );
export const fieldWeightsSchema = z
  .record(key, weightSchema)
  .refine(
    (weights) => Object.keys(weights).length <= 30,
    "Set the weight of at most 30 fields.",
  );
export const reusableEntryRulesSchema = z
  .strictObject({
    version: z.literal(1),
    rules: z
      .array(
        z.strictObject({
          kind: z.enum(SECTION_KINDS),
          label: z.string().max(500),
          rule: entryRuleSchema,
          colors: fieldColorsSchema.optional(),
          weights: fieldWeightsSchema.optional(),
          keep: entryKeepSchema.optional(),
          linkAppearance: linkAppearanceSchema.optional(),
        }),
      )
      .max(100),
  })
  .superRefine(({ rules }, ctx) => {
    for (const [index, { kind, rule, colors, weights }] of rules.entries()) {
      const error = entryRuleError(kind, rule);
      if (error)
        ctx.addIssue({
          code: "custom",
          path: ["rules", index],
          message: error,
        });
      const colorError = fieldColorsError(kind, colors);
      if (colorError)
        ctx.addIssue({
          code: "custom",
          path: ["rules", index, "colors"],
          message: colorError,
        });
      const weightError = fieldWeightsError(kind, weights);
      if (weightError)
        ctx.addIssue({
          code: "custom",
          path: ["rules", index, "weights"],
          message: weightError,
        });
    }
  });

const entryOverridesSchema = z
  .array(
    z.strictObject({
      sectionId: identity,
      entryId: identity,
      rule: entryRuleSchema,
    }),
  )
  .max(2000);
const entryColorsSchema = z
  .array(
    z.strictObject({
      sectionId: identity,
      entryId: identity,
      colors: fieldColorsSchema,
    }),
  )
  .max(2000)
  .optional();
const entryWeightsSchema = z
  .array(
    z.strictObject({
      sectionId: identity,
      entryId: identity,
      weights: fieldWeightsSchema,
    }),
  )
  .max(2000)
  .optional();
const entryLayoutsShape = <T extends z.ZodType>(currentLinks: T) =>
  z.strictObject({
    version: z.literal(1),
    sections: z
      .array(
        z.strictObject({
          sectionId: identity,
          rule: entryRuleSchema,
          defaults: entryRuleSchema,
          colors: fieldColorsSchema.optional(),
          defaultColors: fieldColorsSchema.optional(),
          weights: fieldWeightsSchema.optional(),
          defaultWeights: fieldWeightsSchema.optional(),
          keep: entryKeepSchema.optional(),
          defaultKeep: entryKeepSchema.optional(),
          linkAppearance: currentLinks.optional(),
          defaultLinkAppearance: linkAppearanceSchema.optional(),
        }),
      )
      .max(100),
    entries: entryOverridesSchema,
    entryColors: entryColorsSchema,
    entryWeights: entryWeightsSchema,
  });
export const entryLayoutsSchema = entryLayoutsShape(linkAppearanceSchema);
/** Parse an editing or recovery draft. Only the current link gap may be
 * unfinished, so other arrangements stay editable while it is corrected; Save,
 * preview, and import still require entryLayoutsSchema. */
export const entryLayoutsDraftSchema = entryLayoutsShape(
  linkAppearanceDraftSchema,
);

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
export type FieldColor = z.infer<typeof fieldColorSchema>;
export type FieldColors = z.infer<typeof fieldColorsSchema>;
export type FieldWeights = z.infer<typeof fieldWeightsSchema>;
export type EntryKeep = z.infer<typeof entryKeepSchema>;
export type LinkAppearance = z.infer<typeof linkAppearanceSchema>;
export type EntryLayoutsDraft = z.infer<typeof entryLayoutsDraftSchema>;
/** Current link settings while editing: the gap may be unfinished text. */
export type LinkAppearanceDraft = z.infer<typeof linkAppearanceDraftSchema>;
/** Where field appearance is stored: every entry of a section, or one entry. */
type FieldAppearanceScope = { sectionId: string; entryId?: string };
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
    if ("defaults" in item) {
      for (const colors of [item.colors, item.defaultColors]) {
        const error = fieldColorsError(section.kind, colors);
        if (error) issue(error);
      }
      for (const weights of [item.weights, item.defaultWeights]) {
        const error = fieldWeightsError(section.kind, weights);
        if (error) issue(error);
      }
    }
  }
  const colored = new Set<string>();
  for (const item of layouts.entryColors ?? []) {
    const section = byId.get(item.sectionId);
    if (
      !section ||
      !section.entries.some(({ id }) => id === item.entryId) ||
      colored.has(item.entryId)
    ) {
      issue(
        "Entry colors must reference distinct entries in their owning section.",
      );
      continue;
    }
    colored.add(item.entryId);
    const error = fieldColorsError(section.kind, item.colors);
    if (error) issue(error);
  }
  const weighted = new Set<string>();
  for (const item of layouts.entryWeights ?? []) {
    const section = byId.get(item.sectionId);
    if (
      !section ||
      !section.entries.some(({ id }) => id === item.entryId) ||
      weighted.has(item.entryId)
    ) {
      issue(
        "Entry weights must reference distinct entries in their owning section.",
      );
      continue;
    }
    weighted.add(item.entryId);
    const error = fieldWeightsError(section.kind, item.weights);
    if (error) issue(error);
  }
}

/** Strip lines with no placements before preview or commit.
 * @param layouts Parsed and ownership-checked resume-local layouts.
 * @returns Extension with empty lines removed; field colors are kept as stored.
 * @example normalizeEntryLayouts(resume.layout.entryLayouts)
 */
export function normalizeEntryLayouts(layouts: EntryLayouts): EntryLayouts {
  const clean = (rule: EntryRule) =>
    rule === "standard" ? rule : rule.filter((item) => itemKeys(item).length);
  return {
    ...layouts,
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
  layouts: EntryLayoutsDraft | undefined,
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

/** List semantic keys a field color can apply to.
 * Clickable website text stays under Link color, so `url` is excluded.
 * @param kind Career section kind.
 * @returns Field keys in catalog order, with the date range as one key.
 * @example colorableFieldKeys("projects").includes("url") // false
 */
export function colorableFieldKeys(kind: Kind): string[] {
  return entryFieldKeys(kind).filter((fieldKey) => fieldKey !== "url");
}

/** Validate a field color map against its section catalog.
 * @param kind Owning section kind.
 * @param colors Parsed color map, if stored.
 * @returns The first unsupported key as a message, or undefined when every key can be colored.
 * @example fieldColorsError("experience", { url: "black" }) // "Links use Link color..."
 */
export function fieldColorsError(
  kind: Kind,
  colors: FieldColors | undefined,
): string | undefined {
  if (!colors) return;
  const supported = new Set(colorableFieldKeys(kind));
  for (const fieldKey of Object.keys(colors)) {
    if (fieldKey === "url")
      return "Links use Link color in Layout › Text; a field color can't apply to url.";
    if (!supported.has(fieldKey))
      return `This section can't color ${fieldKey}.`;
  }
}

/** Check that every weighted key is an arrangeable field in this section.
 * @param kind Owning section kind.
 * @param weights Explicit field weights, when present.
 * @returns {string | undefined} A message naming the first invalid field, or undefined for valid weights.
 * @example fieldWeightsError("experience", { details: "black" })
 */
export function fieldWeightsError(
  kind: Kind,
  weights: FieldWeights | undefined,
) {
  const supported = entryFieldKeys(kind);
  const invalid = Object.keys(weights ?? {}).find(
    (fieldKey) => !supported.includes(fieldKey),
  );
  return invalid === undefined
    ? undefined
    : `This section can't set the weight of ${invalid}.`;
}

/** Read the color stored at exactly one scope, without inheriting.
 * @param layouts Resume-local extension, if stored.
 * @param scope Section, or one entry of it.
 * @param fieldKey Semantic field key.
 * @returns {FieldColor | undefined} The stored token or hex, or undefined when the scope has no override.
 * @example scopeFieldColor(layouts, { sectionId: "work" }, "organization") // "dark-navy"
 */
export function scopeFieldColor(
  layouts: EntryLayoutsDraft | undefined,
  scope: FieldAppearanceScope,
  fieldKey: string,
): FieldColor | undefined {
  const colors = scope.entryId
    ? layouts?.entryColors?.find(
        (item) =>
          item.sectionId === scope.sectionId && item.entryId === scope.entryId,
      )?.colors
    : layouts?.sections.find((item) => item.sectionId === scope.sectionId)
        ?.colors;
  return colors && Object.hasOwn(colors, fieldKey)
    ? colors[fieldKey]
    : undefined;
}

/** Resolve the color a field prints with: the entry's own, then its section's.
 * @param layouts Resume-local extension, if stored.
 * @param sectionId Owning career section.
 * @param entryId Entry being printed, if any.
 * @param fieldKey Semantic field key.
 * @returns {{value: FieldColor, source: "entry" | "section"} | undefined} The override and where it is stored, or undefined when the field uses its style color.
 * @example effectiveFieldColor(layouts, "work", "acme", "organization")?.source
 */
export function effectiveFieldColor(
  layouts: EntryLayoutsDraft | undefined,
  sectionId: string,
  entryId: string | undefined,
  fieldKey: string,
): { value: FieldColor; source: "entry" | "section" } | undefined {
  const own = entryId
    ? scopeFieldColor(layouts, { sectionId, entryId }, fieldKey)
    : undefined;
  if (own) return { value: own, source: "entry" };
  const shared = scopeFieldColor(layouts, { sectionId }, fieldKey);
  if (shared) return { value: shared, source: "section" };
}

/** Report whether a section item stores nothing beyond Standard and Automatic.
 * @param item Section item of the resume-local extension.
 * @returns {boolean} True when both rules are Standard and there are no current or frozen field, page-break, or link settings.
 * @example emptySectionItem({ sectionId: "work", rule: "standard", defaults: "standard" }) // true
 */
export function emptySectionItem(item: EntryLayoutsDraft["sections"][number]) {
  return (
    item.rule === "standard" &&
    item.defaults === "standard" &&
    !item.colors &&
    !item.defaultColors &&
    !item.weights &&
    !item.defaultWeights &&
    !item.keep &&
    !item.defaultKeep &&
    !item.linkAppearance &&
    !item.defaultLinkAppearance
  );
}

/** Omit an entry layout extension when there is nothing left to store.
 * @param layouts Draft or validated extension after an edit.
 * @returns {T | undefined} The same extension when any section or entry overrides remain, otherwise undefined.
 * @example nonemptyEntryLayouts({ version: 1, sections: [], entries: [] }) // undefined
 */
export function nonemptyEntryLayouts<T extends EntryLayoutsDraft>(layouts: T) {
  return layouts.sections.length ||
    layouts.entries.length ||
    layouts.entryColors?.length ||
    layouts.entryWeights?.length
    ? layouts
    : undefined;
}

/** Read a section's page-break protection.
 * @param layouts Resume-local extension, if stored.
 * @param sectionId Career section.
 * @param baseline Read the frozen default instead of the current value.
 * @returns {EntryKeep | undefined} `entries` or `section`, or undefined for Automatic.
 * @example sectionKeep(resume.layout.entryLayouts, "work") // "entries"
 */
export function sectionKeep(
  layouts: EntryLayoutsDraft | undefined,
  sectionId: string,
  baseline = false,
): EntryKeep | undefined {
  const item = layouts?.sections.find((value) => value.sectionId === sectionId);
  return baseline ? item?.defaultKeep : item?.keep;
}

/** Set a section's page-break protection, pruning a section item that becomes empty.
 * @param layouts Current resume-local extension, if stored.
 * @param sectionId Career section.
 * @param keep `entries`, `section`, or undefined for Automatic.
 * @returns {EntryLayoutsDraft | undefined} An independent next extension of the same kind (validated or draft), or undefined when nothing remains to store.
 * @example setSectionKeep(undefined, "work", "entries")?.sections[0].keep // "entries"
 */
export function setSectionKeep(
  layouts: EntryLayouts | undefined,
  sectionId: string,
  keep: EntryKeep | undefined,
): EntryLayouts | undefined;
export function setSectionKeep(
  layouts: EntryLayoutsDraft | undefined,
  sectionId: string,
  keep: EntryKeep | undefined,
): EntryLayoutsDraft | undefined;
export function setSectionKeep(
  layouts: EntryLayoutsDraft | undefined,
  sectionId: string,
  keep: EntryKeep | undefined,
): EntryLayoutsDraft | undefined {
  return changeSection(layouts, sectionId, (item) => {
    if (keep) item.keep = keep;
    else delete item.keep;
  });
}

/** Edit one section's stored settings, pruning the item when it becomes empty.
 * @param layouts Current resume-local extension, if stored.
 * @param sectionId Career section.
 * @param change Mutates an independent copy of the section item.
 * @returns {EntryLayoutsDraft | undefined} An independent next extension, or undefined when nothing remains to store.
 * @example changeSection(layouts, "work", (item) => { item.keep = "entries"; })
 */
function changeSection(
  layouts: EntryLayoutsDraft | undefined,
  sectionId: string,
  change: (item: EntryLayoutsDraft["sections"][number]) => void,
): EntryLayoutsDraft | undefined {
  const next: EntryLayoutsDraft = layouts
    ? structuredClone(layouts)
    : { version: 1, sections: [], entries: [] };
  const index = next.sections.findIndex((item) => item.sectionId === sectionId);
  const changed: EntryLayoutsDraft["sections"][number] = {
    ...(next.sections[index] ?? {
      sectionId,
      rule: "standard",
      defaults: "standard",
    }),
  };
  change(changed);
  const empty = emptySectionItem(changed);
  if (index >= 0) {
    if (empty) next.sections.splice(index, 1);
    else next.sections[index] = changed;
  } else if (!empty) next.sections.push(changed);
  return nonemptyEntryLayouts(next);
}

/** Label the arrangements a section kind offers without arranging fields by hand.
 * @param kind Career section kind.
 * @returns {Record<string, string>} Labels by preset ID, starting with Standard.
 * @example arrangementChoices("skills") // { standard: "Standard", "level-beside": "Level beside skill" }
 */
export function arrangementChoices(kind: Kind): Record<string, string> {
  return Object.fromEntries([
    ["standard", "Standard"],
    ...entryArrangements(kind).choices.map(({ id, label }) => [id, label]),
  ]);
}

/** Name the arrangement a section uses, ignoring entries arranged separately.
 * @param layouts Resume-local extension, if stored.
 * @param sectionId Career section.
 * @param kind Career section kind.
 * @returns {string} `standard`, a preset ID, or `custom` for lines arranged by hand.
 * @example sectionArrangement(resume.layout.entryLayouts, "work", "experience") // "compact"
 */
export function sectionArrangement(
  layouts: EntryLayoutsDraft | undefined,
  sectionId: string,
  kind: Kind,
): string {
  const rule = effectiveEntryRule(layouts, sectionId);
  if (rule === "standard") return rule;
  return (
    entryArrangements(kind).choices.find((choice) =>
      sameEntryRule(choice.rule, rule),
    )?.id ?? "custom"
  );
}

/** Apply a preset to a section, keeping its other settings and separately arranged entries.
 * @param layouts Current resume-local extension, if stored.
 * @param sectionId Career section.
 * @param kind Career section kind.
 * @param choice `standard` or a preset ID the kind offers.
 * @returns {EntryLayouts | undefined} An independent next extension, or undefined when nothing remains to store. An unknown preset changes nothing.
 * @example setSectionArrangement(layouts, "work", "experience", "compact")
 */
export function setSectionArrangement(
  layouts: EntryLayouts | undefined,
  sectionId: string,
  kind: Kind,
  choice: string,
): EntryLayouts | undefined {
  const rule =
    choice === "standard"
      ? choice
      : entryArrangements(kind).choices.find(({ id }) => id === choice)?.rule;
  if (!rule) return layouts;
  // Only the rule changes, so validated input stays validated.
  return changeSection(layouts, sectionId, (item) => {
    item.rule = rule;
  }) as EntryLayouts | undefined;
}

/** Read a rule as editable items, writing Standard out as its lines.
 * @param rule Stored arrangement.
 * @param kind Career section kind.
 * @returns {EntryItem[]} Lines and blocks in printed order.
 * @example ruleItems("standard", "projects")[0].id // "heading"
 */
function ruleItems(rule: EntryRule, kind: Kind): EntryItem[] {
  return rule === "standard" ? entryArrangements(kind).standard : rule;
}

/** Describe the lines a rule prints by field key, without styles or separators.
 * @param rule Stored arrangement.
 * @param kind Career section kind.
 * @returns {ReviewLine[]} Lines and blocks in printed order.
 * @example ruleLines("standard", "skills") // [{ start: ["title"] }, { start: ["level"] }, …]
 */
export function ruleLines(rule: EntryRule, kind: Kind): ReviewLine[] {
  const keys = (side: EntryPlacement[]) => side.map(({ fieldKey }) => fieldKey);
  return ruleItems(rule, kind)
    .filter((item) => itemKeys(item).length)
    .map((item) =>
      item.type === "block"
        ? { block: item.block }
        : {
            ...(item.start.length && { start: keys(item.start) }),
            ...(item.end.length && { end: keys(item.end) }),
            ...(item.centered && { centered: true as const }),
          },
    );
}

/** Read the style of every field a rule places.
 * @param rule Stored arrangement.
 * @param kind Career section kind.
 * @returns {Record<string, EntryStyle>} Style by field key.
 * @example ruleFieldStyles("standard", "skills") // { title: "title", level: "secondary" }
 */
export function ruleFieldStyles(
  rule: EntryRule,
  kind: Kind,
): Record<string, EntryStyle> {
  return Object.fromEntries(
    ruleItems(rule, kind).flatMap((item) =>
      item.type === "line"
        ? [...item.start, ...item.end].map(({ fieldKey, style }) => [
            fieldKey,
            style,
          ])
        : [],
    ),
  );
}

/** Describe the lines a section prints, ignoring entries arranged separately.
 * @param layouts Resume-local extension, if stored.
 * @param sectionId Career section.
 * @param kind Career section kind.
 * @returns {ReviewLine[]} Lines and blocks in printed order.
 * @example sectionLines(undefined, "skills", "skills")
 */
export function sectionLines(
  layouts: EntryLayoutsDraft | undefined,
  sectionId: string,
  kind: Kind,
): ReviewLine[] {
  return ruleLines(effectiveEntryRule(layouts, sectionId), kind);
}

/** Read a section's link appearance with every default filled in.
 * @param layouts Resume-local extension, if stored.
 * @param sectionId Career section.
 * @returns Icons, arrangement, and gap; an unfinished gap is returned as typed.
 * @example sectionLinks(undefined, "projects").linkIcons // "off"
 */
export function sectionLinks(
  layouts: EntryLayoutsDraft | undefined,
  sectionId: string,
) {
  const stored = layouts?.sections.find(
    (item) => item.sectionId === sectionId,
  )?.linkAppearance;
  return {
    linkIcons: stored?.icons ?? ("off" as const),
    linkArrangement: stored?.arrangement ?? ("stacked" as const),
    linkGap: stored?.gapPt ?? ("template-default" as const),
  };
}

/** Rearrange a rule's own fields and blocks. Every field keeps its style, and a
 * line keeps the separator of the line its first field came from.
 * @param rule Arrangement whose fields are moved.
 * @param kind Career section kind.
 * @param lines Requested lines, using exactly the fields and blocks of the rule.
 * @returns {Exclude<EntryRule, "standard"> | string} The new arrangement, or why the lines cannot be used.
 * @example arrangeLines("standard", "skills", [{ start: ["title"], end: ["level"] }, { block: "details" }, { block: "links" }])
 */
export function arrangeLines(
  rule: EntryRule,
  kind: Kind,
  lines: readonly ReviewLine[],
): Exclude<EntryRule, "standard"> | string {
  const source = ruleItems(rule, kind);
  const expected = source.flatMap(itemKeys);
  const requested = lines.flatMap((line) =>
    "block" in line
      ? [line.block]
      : [...(line.start ?? []), ...(line.end ?? [])],
  );
  if (new Set(requested).size !== requested.length)
    return "Each field or block can appear only once.";
  const missing = expected.filter((key) => !requested.includes(key));
  if (missing.length)
    return `Keep every field and block. Missing: ${missing.join(", ")}.`;
  const added = requested.filter((key) => !expected.includes(key));
  if (added.length)
    return `Use only the fields and blocks the section already has. Not available: ${added.join(", ")}.`;
  const blocks = new Set(
    source.flatMap((item) => (item.type === "block" ? [item.block] : [])),
  ) as Set<string>;
  const next: EntryItem[] = [];
  for (const line of lines) {
    if ("block" in line) {
      const block = source.find(
        (item) => item.type === "block" && item.block === line.block,
      );
      if (!block) return `${line.block} is a field, not a block.`;
      next.push(block);
      continue;
    }
    const keys = [...(line.start ?? []), ...(line.end ?? [])];
    if (!keys.length) return "Leave empty lines out.";
    const full = keys.find((key) => blocks.has(key));
    if (full) return `${full} is a block and always takes its own lines.`;
    const slots = (side: readonly string[] = []) =>
      side.map((fieldKey) => findPlacement(source, fieldKey)!.slot);
    const from = findPlacement(source, keys[0])!.line;
    next.push({
      id: next.some(({ id }) => id === from.id)
        ? `line-${next.length + 1}-${keys[0]}`
        : from.id,
      type: "line",
      start: slots(line.start),
      end: slots(line.end),
      separator: from.separator,
      ...(line.centered && { centered: true }),
    });
  }
  return entryRuleError(kind, next) ?? next;
}

/** Store rearranged lines for a section, keeping its other settings and separately arranged entries.
 * @param layouts Current resume-local extension, if stored.
 * @param sectionId Career section.
 * @param kind Career section kind.
 * @param lines Requested lines.
 * @returns {EntryLayouts | null | undefined} An independent next extension, undefined when nothing remains to store, or null when the lines cannot be used.
 * @example setSectionLines(layouts, "work", "experience", lines)
 */
export function setSectionLines(
  layouts: EntryLayouts | undefined,
  sectionId: string,
  kind: Kind,
  lines: readonly ReviewLine[],
): EntryLayouts | null | undefined {
  const rule = arrangeLines(
    effectiveEntryRule(layouts, sectionId),
    kind,
    lines,
  );
  if (typeof rule === "string") return null;
  // Only the rule changes, so validated input stays validated.
  return changeSection(layouts, sectionId, (item) => {
    item.rule = rule;
  }) as EntryLayouts | undefined;
}

/** Rearrange an entry that already has its own arrangement.
 * @param layouts Current resume-local extension.
 * @param scope Section and entry.
 * @param kind Career section kind.
 * @param lines Requested lines.
 * @returns {EntryLayouts | null} An independent next extension, or null when the entry follows its section or the lines cannot be used.
 * @example setEntryLines(layouts, { sectionId: "work", entryId: "acme" }, "experience", lines)
 */
export function setEntryLines(
  layouts: EntryLayouts | undefined,
  scope: Required<FieldAppearanceScope>,
  kind: Kind,
  lines: readonly ReviewLine[],
): EntryLayouts | null {
  const rule = arrangeLines(
    effectiveEntryRule(layouts, scope.sectionId, scope.entryId),
    kind,
    lines,
  );
  return typeof rule === "string"
    ? null
    : replaceEntryRule(layouts, scope, rule);
}

/** Store another rule for an entry that already has its own. */
function replaceEntryRule(
  layouts: EntryLayouts | undefined,
  { sectionId, entryId }: Required<FieldAppearanceScope>,
  rule: EntryRule,
): EntryLayouts | null {
  const next = structuredClone(layouts);
  const item = next?.entries.find(
    (item) => item.sectionId === sectionId && item.entryId === entryId,
  );
  if (!next || !item) return null;
  item.rule = rule;
  return next;
}

/** Change the style of one placed field, keeping its line, color, and weight.
 * A Standard section becomes a custom arrangement with the same lines.
 * @param layouts Current resume-local extension, if stored.
 * @param scope Section, or one entry with its own arrangement.
 * @param kind Career section kind.
 * @param fieldKey Placed field.
 * @param style New style.
 * @returns {EntryLayouts | null | undefined} An independent next extension, or null when the field is not on a line or the entry follows its section.
 * @example setFieldStyle(layouts, { sectionId: "work" }, "experience", "dateRange", "subtitle")
 */
export function setFieldStyle(
  layouts: EntryLayouts | undefined,
  { sectionId, entryId }: FieldAppearanceScope,
  kind: Kind,
  fieldKey: string,
  style: EntryStyle,
): EntryLayouts | null | undefined {
  const items = structuredClone(
    ruleItems(effectiveEntryRule(layouts, sectionId, entryId), kind),
  );
  const slot = findPlacement(items, fieldKey)?.slot;
  if (!slot) return null;
  slot.style = style;
  if (entryId !== undefined)
    return replaceEntryRule(layouts, { sectionId, entryId }, items);
  // Only the rule changes, so validated input stays validated.
  return changeSection(layouts, sectionId, (item) => {
    item.rule = items;
  }) as EntryLayouts | undefined;
}

/** Change one link setting of a section and keep the others.
 * @param layouts Current resume-local extension, if stored.
 * @param sectionId Career section.
 * @param change Setting to store; undefined restores its default.
 * @returns {EntryLayouts | undefined} An independent next extension, or undefined when nothing remains to store.
 * @example setLinkAppearance(layouts, "projects", { icons: "on" })
 */
export function setLinkAppearance(
  layouts: EntryLayouts | undefined,
  sectionId: string,
  change: Partial<LinkAppearance>,
): EntryLayouts | undefined {
  return changeSection(layouts, sectionId, (item) => {
    const { icons, arrangement, gapPt } = { ...item.linkAppearance, ...change };
    const next = {
      ...(icons && { icons }),
      ...(arrangement && { arrangement }),
      ...(gapPt !== undefined && { gapPt }),
    };
    if (storedLinkAppearance(next)) item.linkAppearance = next;
    else delete item.linkAppearance;
  }) as EntryLayouts | undefined;
}

/** Set or clear one field color, pruning records that become empty.
 * A section item is removed only when it stores nothing beyond Standard and
 * Automatic (see emptySectionItem).
 * @param layouts Current resume-local extension, if stored.
 * @param scope Section, or one entry of it.
 * @param fieldKey Semantic field key.
 * @param value Token or hex to store, or undefined to inherit again.
 * @returns {EntryLayoutsDraft | undefined} An independent next extension of the same kind (validated or draft), or undefined when nothing remains to store.
 * @example setFieldColor(undefined, { sectionId: "work" }, "location", "dark-teal")
 */
export function setFieldColor(
  layouts: EntryLayouts | undefined,
  scope: FieldAppearanceScope,
  fieldKey: string,
  value: FieldColor | undefined,
): EntryLayouts | undefined;
export function setFieldColor(
  layouts: EntryLayoutsDraft | undefined,
  scope: FieldAppearanceScope,
  fieldKey: string,
  value: FieldColor | undefined,
): EntryLayoutsDraft | undefined;
export function setFieldColor(
  layouts: EntryLayoutsDraft | undefined,
  scope: FieldAppearanceScope,
  fieldKey: string,
  value: FieldColor | undefined,
): EntryLayoutsDraft | undefined {
  const next: EntryLayoutsDraft = layouts
    ? structuredClone(layouts)
    : { version: 1, sections: [], entries: [] };
  const update = (colors: FieldColors | undefined) => {
    const result = { ...colors };
    if (value) result[fieldKey] = value;
    else delete result[fieldKey];
    return Object.keys(result).length ? result : undefined;
  };
  if (scope.entryId) {
    const list = next.entryColors ?? [];
    const index = list.findIndex(
      (item) =>
        item.sectionId === scope.sectionId && item.entryId === scope.entryId,
    );
    const colors = update(list[index]?.colors);
    if (index >= 0) {
      if (colors) list[index] = { ...list[index], colors };
      else list.splice(index, 1);
    } else if (colors)
      list.push({
        sectionId: scope.sectionId,
        entryId: scope.entryId,
        colors,
      });
    if (list.length) next.entryColors = list;
    else delete next.entryColors;
  } else {
    const index = next.sections.findIndex(
      (item) => item.sectionId === scope.sectionId,
    );
    const item = next.sections[index] ?? {
      sectionId: scope.sectionId,
      rule: "standard" as const,
      defaults: "standard" as const,
    };
    const colors = update(item.colors);
    const changed = { ...item };
    if (colors) changed.colors = colors;
    else delete changed.colors;
    const empty = emptySectionItem(changed);
    if (index >= 0) {
      if (empty) next.sections.splice(index, 1);
      else next.sections[index] = changed;
    } else if (!empty) next.sections.push(changed);
  }
  return nonemptyEntryLayouts(next);
}

/** Read the explicit weight stored at the given scope.
 * @param layouts Resume-local extension, if stored.
 * @param scope Owning section, or one of its entries.
 * @param fieldKey Semantic field key.
 * @returns {FontWeight | undefined} The explicit weight, or undefined when this scope inherits.
 * @example scopeFieldWeight(layouts, { sectionId: "work" }, "title")
 */
export function scopeFieldWeight(
  layouts: EntryLayoutsDraft | undefined,
  scope: FieldAppearanceScope,
  fieldKey: string,
): FontWeight | undefined {
  const weights = scope.entryId
    ? layouts?.entryWeights?.find(
        (item) =>
          item.sectionId === scope.sectionId && item.entryId === scope.entryId,
      )?.weights
    : layouts?.sections.find((item) => item.sectionId === scope.sectionId)
        ?.weights;
  return weights && Object.hasOwn(weights, fieldKey)
    ? weights[fieldKey]
    : undefined;
}

/** Resolve an entry field's explicit weight, starting at the narrowest scope.
 * @param layouts Resume-local extension, if stored.
 * @param sectionId Owning section.
 * @param entryId Entry being printed.
 * @param fieldKey Semantic field key.
 * @returns {FontWeight | undefined} The entry or section weight, or undefined to use the printed style.
 * @example effectiveFieldWeight(layouts, "work", "acme", "title")
 */
export function effectiveFieldWeight(
  layouts: EntryLayoutsDraft | undefined,
  sectionId: string,
  entryId: string,
  fieldKey: string,
): FontWeight | undefined {
  return (
    scopeFieldWeight(layouts, { sectionId, entryId }, fieldKey) ??
    scopeFieldWeight(layouts, { sectionId }, fieldKey)
  );
}

/** Set or clear a field weight without changing its placement or color.
 * @param layouts Current resume-local extension, when present.
 * @param scope Owning section, or one of its entries.
 * @param fieldKey Semantic field key.
 * @param value Explicit weight, or undefined to inherit.
 * @returns {EntryLayoutsDraft | undefined} A new extension with empty overrides pruned.
 * @example setFieldWeight(layouts, { sectionId: "work" }, "title", "light")
 */
export function setFieldWeight(
  layouts: EntryLayouts | undefined,
  scope: FieldAppearanceScope,
  fieldKey: string,
  value: FontWeight | undefined,
): EntryLayouts | undefined;
export function setFieldWeight(
  layouts: EntryLayoutsDraft | undefined,
  scope: FieldAppearanceScope,
  fieldKey: string,
  value: FontWeight | undefined,
): EntryLayoutsDraft | undefined;
export function setFieldWeight(
  layouts: EntryLayoutsDraft | undefined,
  { sectionId, entryId }: FieldAppearanceScope,
  fieldKey: string,
  value: FontWeight | undefined,
): EntryLayoutsDraft | undefined {
  const next: EntryLayoutsDraft = layouts
    ? structuredClone(layouts)
    : { version: 1, sections: [], entries: [] };
  const update = (weights: FieldWeights | undefined) => {
    if (value) return { ...weights, [fieldKey]: value };
    const result = { ...weights };
    delete result[fieldKey];
    return Object.keys(result).length ? result : undefined;
  };
  if (entryId) {
    const list = next.entryWeights ?? [];
    const index = list.findIndex(
      (item) => item.sectionId === sectionId && item.entryId === entryId,
    );
    const weights = update(list[index]?.weights);
    if (index >= 0) list.splice(index, 1);
    if (weights)
      list.splice(index < 0 ? list.length : index, 0, {
        sectionId,
        entryId,
        weights,
      });
    if (list.length) next.entryWeights = list;
    else delete next.entryWeights;
  } else {
    const index = next.sections.findIndex(
      (item) => item.sectionId === sectionId,
    );
    const item = next.sections[index] ?? {
      sectionId,
      rule: "standard" as const,
      defaults: "standard" as const,
    };
    const weights = update(item.weights);
    if (weights) item.weights = weights;
    else delete item.weights;
    if (index >= 0) next.sections.splice(index, 1);
    if (!emptySectionItem(item))
      next.sections.splice(index < 0 ? next.sections.length : index, 0, item);
  }
  return nonemptyEntryLayouts(next);
}

/** Report whether any section or entry uses an arrangement other than Standard.
 * Field colors and weights alone do not count, so Standard output keeps its empty sections.
 * @param layouts Resume-local extension, if stored.
 * @returns {boolean} True when a section rule or frozen default is custom, or any entry is arranged separately; otherwise false.
 * @example hasEntryArrangements({ version: 1, sections: [], entries: [] }) // false
 */
export function hasEntryArrangements(
  layouts: EntryLayouts | undefined,
): boolean {
  return (
    !!layouts &&
    (layouts.entries.length > 0 ||
      layouts.sections.some(
        (item) => item.rule !== "standard" || item.defaults !== "standard",
      ))
  );
}

/** Copy an untrusted color map with uppercase hex for comparison.
 * @param colors A parsed or draft color map.
 * @returns {unknown} A copy with valid hex uppercased, or the original value when it is not a record.
 * @example canonicalFieldColors({ title: "#1e3a5f" }) // { title: "#1E3A5F" }
 */
export function canonicalFieldColors(colors: unknown): unknown {
  if (!colors || typeof colors !== "object" || Array.isArray(colors))
    return colors;
  return Object.fromEntries(
    Object.entries(colors).map(([fieldKey, value]) => [
      fieldKey,
      isHexColor(value) ? value.toUpperCase() : value,
    ]),
  );
}

/** Copy entry layouts with uppercase hex in every field color map, for comparison only.
 * @param layouts A parsed extension or an untrusted draft value.
 * @returns {T} A copy whose section, default, and entry colors use uppercase hex; other values, including malformed input, are returned unchanged.
 * @example canonicalEntryLayoutColors(draft.entryLayouts)
 */
export function canonicalEntryLayoutColors<T>(layouts: T): T {
  if (!layouts || typeof layouts !== "object" || Array.isArray(layouts))
    return layouts;
  const record = { ...(layouts as Record<string, unknown>) };
  const mapItems = (list: unknown, keys: readonly string[]) =>
    Array.isArray(list)
      ? list.map((item) => {
          if (!item || typeof item !== "object" || Array.isArray(item))
            return item;
          const copy = { ...(item as Record<string, unknown>) };
          for (const name of keys)
            if (Object.hasOwn(copy, name))
              copy[name] = canonicalFieldColors(copy[name]);
          return copy;
        })
      : list;
  if (Object.hasOwn(record, "sections"))
    record.sections = mapItems(record.sections, ["colors", "defaultColors"]);
  if (Object.hasOwn(record, "entryColors"))
    record.entryColors = mapItems(record.entryColors, ["colors"]);
  return record as T;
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
  // Suggested arrangements style by position: the field that leads the entry
  // is its Title and the next one its Subtitle, whichever fields they are.
  // Each placement keeps its own style afterwards, so users can restyle it.
  const ranked = ([first]: Field, [second]: Field): [Field, Field] => [
    [first, "title"],
    [second, "subtitle"],
  ];
  const pair = (lead: Field, next: Field, compact = false) => {
    const [first, second] = ranked(lead, next);
    return [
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
      ...(kind === "projects"
        ? [line("technologies", [["technologies"]])]
        : []),
      ...(kind === "custom" || kind === "projects"
        ? [line("website", [["url"]])]
        : []),
    ];
  };
  const certification = (lead: Field, next: Field, compact = false) => {
    const [first, second] = ranked(lead, next);
    return [
      line("heading", compact ? [first, second] : [first], [["issued"]]),
      line("subheading", compact ? [] : [second], [["expires"]]),
      line("credential", [["score"], ["credential"]]),
      line("website", [["url"]]),
    ];
  };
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

import { layoutSchema, resumeLayoutSchema } from "@/lib/career/model";
import { canonicalPdfColors } from "@/lib/output/colors";
import { settingsSchema } from "@/lib/output/schema";
import type { CareerResume, CareerSection } from "@/types-and-constants/career";
import type { TemplateSettings } from "@/types-and-constants/output";

const scopeLayoutPaths = new Map<string, readonly string[]>([
  ["defaults", []],
  ["resume-layout", []],
  ["resume", ["layout"]],
  ["preset", ["layout"]],
  ["starter", ["layout"]],
  ["starter-create", ["resume", "layout"]],
]);

/** Resolve active appearance into the template's schema-independent settings.
 * @param layout Validated resume appearance.
 * @returns {TemplateSettings} All template controls with mapped paper/font identifiers and uppercase hex colors.
 * @example templateSettings(resume.layout)
 */
export function templateSettings(
  layout: CareerResume["layout"],
): TemplateSettings {
  return canonicalPdfColors(
    settingsSchema.parse({
      ...Object.fromEntries(
        Object.entries(layout).filter(([key]) => key in settingsSchema.shape),
      ),
      pageSize: layout.paper,
      fontFamily:
        layout.font === "inter"
          ? "inter"
          : layout.font === "source-sans"
            ? "source-sans-3"
            : "source-serif-4",
    }),
  );
}

/** Canonicalize colors at an appearance path without parsing a draft.
 * @param value Scope values or the next object along the path.
 * @param path Properties leading to the appearance record.
 * @returns {unknown} A comparison copy of the appearance and any frozen defaults, or the original value if the path is missing.
 * @example copyLayoutColors(preset, ["layout"])
 */
function copyLayoutColors(value: unknown, path: readonly string[]): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const record = value as Record<string, unknown>;
  const [key, ...rest] = path;
  if (key)
    return Object.hasOwn(record, key)
      ? { ...record, [key]: copyLayoutColors(record[key], rest) }
      : value;
  const copy = canonicalPdfColors(record);
  const defaults = record.defaults;
  if (defaults && typeof defaults === "object" && !Array.isArray(defaults))
    copy.defaults = canonicalPdfColors(defaults as Record<string, unknown>);
  return copy;
}

/** Normalize only appearance colors for a scope comparison, leaving draft bytes intact.
 * @param scope Exact career scope.
 * @param values Untrusted scope baseline or values.
 * @returns {unknown} Comparison values with uppercase hex in appearance and frozen defaults, or the original values for other scopes.
 * @example layoutScopeComparison("preset/office", draft.values)
 */
export function layoutScopeComparison(scope: string, values: unknown): unknown {
  const [kind] = scope.split("/", 1);
  const path = scopeLayoutPaths.get(kind);
  return path ? copyLayoutColors(values, path) : values;
}

/** Group emitted nonempty contacts using portable positional row sizes.
 * @param contacts Already filtered contact items in output order.
 * @param layout Resume appearance.
 * @returns {T[][]} Nonempty rows; custom overflow occupies a final wrapping row.
 * @example contactRows(["email", "phone", "city"], {...layout, contactRows:"2"})
 */
export function contactRows<T>(
  contacts: T[],
  layout: CareerResume["layout"],
): T[][] {
  if (!contacts.length) return [];
  if (layout.contactRows === "auto") return [contacts];
  const sizes =
    layout.contactRows === "custom"
      ? layout.contactRowSizes
      : Array.from(
          { length: Math.ceil(contacts.length / Number(layout.contactRows)) },
          () => Number(layout.contactRows),
        );
  const rows: T[][] = [];
  let index = 0;
  for (const size of sizes) {
    const row = contacts.slice(index, index + size);
    if (row.length) rows.push(row);
    index += size;
  }
  if (index < contacts.length) rows.push(contacts.slice(index));
  return rows;
}

/** Copy only renderable appearance, excluding resume reset metadata.
 * @param layout Valid stored appearance or resume layout.
 * @param sections Career sections to name when capturing reusable rules.
 * @returns Validated reusable appearance without entry overrides or reset metadata.
 * @example layoutAppearance(resume.layout)
 */
export function layoutAppearance(
  layout: CareerResume["layout"] | (typeof layoutSchema)["_output"],
  sections: Pick<CareerSection, "id" | "kind" | "name">[] = [],
) {
  const {
    defaults: _defaults,
    entryLayouts,
    ...appearance
  } = layout as CareerResume["layout"];
  void _defaults;
  const rules = (entryLayouts?.sections ?? []).flatMap(
    ({ sectionId, rule }) => {
      const section = sections.find(({ id }) => id === sectionId);
      return section && rule !== "standard"
        ? [{ kind: section.kind, label: section.name || section.kind, rule }]
        : [];
    },
  );
  return layoutSchema.parse({
    ...appearance,
    ...(rules.length > 0 && { entryRules: { version: 1, rules } }),
  });
}

/** Resolve optional appearance values and canonicalize hex for comparison.
 * @param layout Validated flat appearance.
 * @returns Appearance with explicit optional values and uppercase hex colors without writing either to storage.
 * @example withResolvedOptions(preset.layout).contactLocation
 */
function withResolvedOptions({
  contactAlignment,
  contactItemGap,
  contactLocation,
  phoneWhatsApp,
  credentialDateCaptions,
  ...layout
}: Omit<CareerResume["layout"], "defaults">) {
  // Re-append so key order is stable whether the options were stored or omitted.
  return {
    ...canonicalPdfColors(layout),
    contactAlignment: contactAlignment ?? "match-name",
    contactItemGap: contactItemGap ?? "template-default",
    contactLocation: contactLocation ?? "separate",
    phoneWhatsApp: phoneWhatsApp ?? "off",
    credentialDateCaptions: credentialDateCaptions ?? "off",
  };
}

/** Resolve which alignment to apply to contact lines.
 * @param layout Appearance supplying the name and contact alignment.
 * @returns A physical alignment or distributed spacing.
 * @example resolvedContactAlignment(resume.layout)
 */
export function resolvedContactAlignment({
  contactAlignment,
  headerAlignment,
}: CareerResume["layout"]) {
  return !contactAlignment || contactAlignment === "match-name"
    ? headerAlignment
    : contactAlignment;
}

/** Bind reusable arrangements to sections without guessing.
 * A rule binds to the active section with its kind and name, or else to the only
 * active section of its kind. Custom sections bind by name only.
 * @param layout Reusable layout from a preset or workspace defaults.
 * @param sections Available career section identities.
 * @returns Destination IDs by reusable rule index. An empty value leaves the rule unbound.
 * @example entryRuleMappings(preset.layout, document.sections)
 */
export function entryRuleMappings(
  layout: (typeof layoutSchema)["_output"],
  sections: CareerSection[],
): string[] {
  const rules = layout.entryRules?.rules ?? [];
  const active = sections.filter((section) => !section.archived);
  const used = new Set<string>();
  const result = rules.map(() => "");
  const bind = (index: number, matches: CareerSection[]) => {
    const free = matches.filter(({ id }) => !used.has(id));
    if (result[index] || free.length !== 1 || matches.length !== 1) return;
    result[index] = free[0].id;
    used.add(free[0].id);
  };
  for (const [index, { kind, label }] of rules.entries())
    bind(
      index,
      active.filter(
        (section) =>
          section.kind === kind && (section.name || section.kind) === label,
      ),
    );
  for (const [index, { kind }] of rules.entries())
    if (kind !== "custom")
      bind(
        index,
        active.filter((section) => section.kind === kind),
      );
  return result;
}

/** Name reusable arrangements that no section receives.
 * @param layout Reusable layout from a preset or workspace defaults.
 * @param sections Available career section identities.
 * @returns Rule labels, in rule order, that load would skip.
 * @example unboundEntryRules(preset.layout, document.sections)
 */
export function unboundEntryRules(
  layout: (typeof layoutSchema)["_output"],
  sections: CareerSection[],
): string[] {
  const mapping = entryRuleMappings(layout, sections);
  return (layout.entryRules?.rules ?? []).flatMap(({ label }, index) =>
    mapping[index] ? [] : [label],
  );
}

/** Copy appearance as both the current layout and its frozen reset baseline.
 * @param layout Appearance supplied by a preset, starter, or workspace.
 * @param sections Sections available when binding rules.
 * @param current Resume layout supplying independent entry overrides.
 * @param mapping Reviewed destinations in rule order, defaulting to unique matches.
 * @returns Independent appearance and bound defaults with entry overrides retained.
 * @example layoutFromPreset(preset.layout)
 */
export function layoutFromPreset(
  layout: (typeof layoutSchema)["_output"],
  sections: CareerSection[] = [],
  current?: Pick<CareerResume["layout"], "entryLayouts">,
  mapping = entryRuleMappings(layout, sections),
): CareerResume["layout"] {
  const { entryRules, ...appearance } = layoutAppearance(layout);
  const bound: NonNullable<CareerResume["layout"]["entryLayouts"]>["sections"] =
    [];
  for (const [index, source] of (entryRules?.rules ?? []).entries()) {
    const sectionId = mapping[index];
    if (!sectionId) continue;
    if (
      !sections.some(
        (section) =>
          section.id === sectionId &&
          section.kind === source.kind &&
          !section.archived,
      ) ||
      bound.some((item) => item.sectionId === sectionId)
    )
      throw new Error("Choose distinct active sections of the matching kind.");
    bound.push({
      sectionId,
      rule: source.rule,
      defaults: structuredClone(source.rule),
    });
  }
  const entries = structuredClone(current?.entryLayouts?.entries ?? []);
  return {
    ...appearance,
    defaults: structuredClone(appearance),
    ...(bound.length || entries.length
      ? { entryLayouts: { version: 1, sections: bound, entries } }
      : {}),
  };
}

/** Resolve defaults without writing or inferring them from modified draft values.
 * @param layout Committed layout or the original editing baseline.
 * @returns Frozen defaults, or saved appearance for records without baseline metadata.
 * @example layoutDefaults(draft.baseline)
 */
export function layoutDefaults(layout: unknown) {
  const parsed = resumeLayoutSchema.parse(layout);
  return parsed.defaults ?? layoutAppearance(parsed);
}

/** Compare effective layout values and reset behavior, including baseline-only changes.
 * @param left First validated resume layout.
 * @param right Second validated resume layout.
 * @returns True when appearance and frozen defaults are equal.
 * @example sameLayout(resume.layout, layoutFromPreset(preset.layout))
 */
export function sameLayout(left: unknown, right: unknown): boolean {
  const a = resumeLayoutSchema.safeParse(left);
  const b = resumeLayoutSchema.safeParse(right);
  if (!a.success || !b.success) return false;
  return (
    JSON.stringify({
      ...withResolvedOptions(layoutAppearance(a.data)),
      defaults: withResolvedOptions(layoutDefaults(a.data)),
      entryLayouts: a.data.entryLayouts,
    }) ===
    JSON.stringify({
      ...withResolvedOptions(layoutAppearance(b.data)),
      defaults: withResolvedOptions(layoutDefaults(b.data)),
      entryLayouts: b.data.entryLayouts,
    })
  );
}

/** Compare appearance only, allowing malformed drafts without throwing during rendering.
 * @param left First layout or draft.
 * @param right Second layout or draft.
 * @returns True when both have valid, identical appearance regardless of defaults.
 * @example sameAppearance(preset.layout, draft.values)
 */
export function sameAppearance(left: unknown, right: unknown): boolean {
  const appearance = (value: unknown) => {
    if (!value || typeof value !== "object")
      return layoutSchema.safeParse(value);
    const {
      defaults: _defaults,
      entryLayouts: _entryLayouts,
      ...rest
    } = value as Record<string, unknown>;
    void _defaults;
    void _entryLayouts;
    return layoutSchema.safeParse(rest);
  };
  const a = appearance(left);
  const b = appearance(right);
  return (
    a.success &&
    b.success &&
    JSON.stringify(withResolvedOptions(a.data)) ===
      JSON.stringify(withResolvedOptions(b.data))
  );
}

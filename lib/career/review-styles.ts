import {
  defaultEntryStyle,
  effectiveEntryRule,
  type EntryLayouts,
  type EntryStyle,
  findPlacement,
  lineAlignment,
  scopeFieldColor,
  scopeFieldWeight,
} from "@/lib/career/entry-layout";
import {
  contrastAgainstWhite,
  explicitColorDisplay,
  resolvedLayoutColor,
  templateDimensionDisplay,
  templateDimensionValue,
} from "@/lib/career/layout-display";
import { globalLayoutValue } from "@/lib/career/review-template";
import type { HexColor, LayoutColorRole } from "@/lib/output/colors";
import type {
  CareerDocument,
  CareerResume,
  CareerSection,
} from "@/types-and-constants/career";
import { automaticLayoutKeys } from "@/types-and-constants/layout";
import type {
  ReviewGlobalKey,
  ReviewStyleElement,
  ReviewStyleProperty,
  ReviewStyles,
} from "@/types-and-constants/resume-review";

type Layout = CareerResume["layout"];

/** Which printed part a style belongs to. */
export type ElementIdentity = Pick<
  ReviewStyleElement,
  "id" | "element" | "sectionId" | "entryId" | "fieldKey"
>;

/** Name a printed part by its records.
 * @param element Kind and owning records.
 * @returns {string} Stable ID.
 * @example styleElementId({ element: "links", sectionId: "projects" }) // "links/projects"
 */
export function styleElementId({
  element,
  sectionId,
  entryId,
  fieldKey,
}: Omit<ElementIdentity, "id">): string {
  const name =
    element === "icons"
      ? sectionId
        ? "link-icons"
        : "contact-icons"
      : element;
  return [name, sectionId, entryId, fieldKey]
    .filter((part) => part !== undefined)
    .join("/");
}

/** Fields and blocks that print in one section, without any text. */
export type StyleSection = {
  id: string;
  kind: CareerSection["kind"];
  entries: {
    id: string;
    /** Field keys, with a combined `dateRange`. */
    fields: string[];
    details: boolean;
    links: boolean;
    evidence: boolean;
  }[];
};

/** What a resume prints, as far as styles depend on it. */
export type StyleContent = { summary: boolean; sections: StyleSection[] };

/** List what a resume prints, by field key.
 * @param document Saved workspace.
 * @param resume Resume with its effective selection.
 * @param shown IDs of the sections that print a heading.
 * @returns {StyleContent} Sections and entries in printed order.
 * @example styleContent(document, effectiveResume(document, resume), new Set(["projects"]))
 */
export function styleContent(
  document: Pick<CareerDocument, "sections">,
  resume: Pick<CareerResume, "selection" | "summaryIncluded">,
  shown: { has: (id: string) => boolean },
): StyleContent {
  return {
    summary: Boolean(resume.summaryIncluded),
    sections: resume.selection.flatMap((selection): StyleSection[] => {
      const section = document.sections.find(
        ({ id }) => id === selection.sectionId,
      );
      if (!section || !shown.has(section.id)) return [];
      const includes = (ids: readonly string[] = []) => {
        const set = new Set(ids);
        return ({ id }: { id: string }) => set.has(id);
      };
      return [
        {
          id: section.id,
          kind: section.kind,
          entries: selection.entryIds.flatMap((entryId) => {
            const entry = section.entries.find(({ id }) => id === entryId);
            if (!entry) return [];
            const keys = entry.fields
              .filter(includes(selection.fieldIds))
              .map(({ key }) =>
                key === "start" || key === "end" ? "dateRange" : key,
              );
            return [
              {
                id: entry.id,
                fields: [...new Set(keys)],
                details: entry.achievements.some(
                  includes(selection.achievementIds),
                ),
                links: entry.links.some(includes(selection.linkIds)),
                evidence: (entry.evidence ?? []).some(
                  includes(selection.evidenceIds),
                ),
              },
            ];
          }),
        },
      ];
    }),
  };
}

/** Settings a color follows while each one is on Automatic. */
const colorChain: Record<LayoutColorRole, readonly LayoutColorRole[]> = {
  headingColor: ["headingColor"],
  bodyColor: ["bodyColor"],
  dividerColor: ["dividerColor"],
  contactColor: ["contactColor", "bodyColor"],
  secondaryColor: ["secondaryColor", "bodyColor"],
  iconColor: ["iconColor", "bodyColor"],
  linkColor: ["linkColor", "headingColor"],
};

/** Gray that prints as dark as a color, for judging a grayscale print.
 * @param contrast Contrast of the color against white.
 * @returns {string} Neutral six-digit color.
 * @example grayFor(21) // "#000000"
 */
function grayFor(contrast: number): string {
  const light = Math.max(0, 1.05 / contrast - 0.05);
  const channel =
    light <= 0.0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - 0.055;
  const hex = Math.round(channel * 255)
    .toString(16)
    .padStart(2, "0");
  return `#${hex.repeat(3)}`.toUpperCase();
}

/** One resolved property with every resume-wide setting it could follow. */
type Resolved = ReviewStyleProperty & {
  /** Settings that change this value now. */
  follows: ReviewGlobalKey[];
  /** Settings it would follow without a more specific value. */
  ignores: ReviewGlobalKey[];
};

const measured = (hex: HexColor) => {
  const contrast = contrastAgainstWhite(hex);
  return { contrast: Number(contrast.toFixed(1)), gray: grayFor(contrast) };
};

/** Stop at the first setting with a value of its own. */
function split(layout: Layout, chain: readonly ReviewGlobalKey[]) {
  const own = chain.findIndex(
    (key) =>
      (globalLayoutValue(layout, key) ?? "template-default") !==
      "template-default",
  );
  const end = own < 0 ? chain.length : own + 1;
  return {
    source: own < 0 ? ("template" as const) : ("resume" as const),
    settingKey: chain[Math.max(own, 0)],
    follows: chain.slice(0, end),
    ignores: chain.slice(end),
  };
}

function colorOf(layout: Layout, role: LayoutColorRole): Resolved {
  const hex = resolvedLayoutColor(layout, role).hex!;
  return { value: hex, ...measured(hex), ...split(layout, colorChain[role]) };
}

function sizeOf(
  layout: Layout,
  key: "nameSize" | "sectionSize" | "entryTitleSize" | "entrySubtitleSize",
): Resolved {
  const stored = layout[key];
  const relative = key === "entryTitleSize" || key === "entrySubtitleSize";
  return {
    value:
      stored === "template-default"
        ? templateDimensionValue(key, layout.fontSize)!
        : stored,
    ...split(layout, relative ? [key, "fontSize"] : [key]),
  };
}

const bodySize = (layout: Layout): Resolved => ({
  value: layout.fontSize,
  ...split(layout, ["fontSize"]),
});
const weightOf = (
  layout: Layout,
  key:
    "nameWeight" | "sectionWeight" | "entryTitleWeight" | "entrySubtitleWeight",
): Resolved => ({ value: layout[key], ...split(layout, [key]) });
/** A value the template sets and no setting changes. */
const fixed = (value: string | number): Resolved => ({
  value,
  source: "template",
  follows: [],
  ignores: [],
});

type Element = Omit<ReviewStyleElement, "size" | "weight" | "color"> & {
  size?: Resolved;
  weight?: Resolved;
  color: Resolved;
};

/** Resolve one entry field from its style and overrides.
 * @param layout Saved layout.
 * @param section Section that prints the field.
 * @param fieldKey Field key.
 * @param entryId Entry with values of its own; omitted for the section.
 * @returns {Element} Printed size, weight, color, style, and side.
 * @example fieldElement(layout, section, "dateRange")
 */
function fieldElement(
  layout: Layout,
  { id: sectionId, kind }: Pick<StyleSection, "id" | "kind">,
  fieldKey: string,
  entryId?: string,
): Element {
  const layouts = layout.entryLayouts;
  const rule = effectiveEntryRule(layouts, sectionId, entryId);
  const placed =
    rule === "standard" ? undefined : findPlacement(rule, fieldKey);
  const language = kind === "languages" && rule === "standard";
  const style: EntryStyle = language
    ? "secondary"
    : (placed?.slot.style ?? defaultEntryStyle(fieldKey));
  const url = fieldKey === "url";
  const base = {
    size:
      style === "secondary"
        ? bodySize(layout)
        : sizeOf(
            layout,
            style === "title" ? "entryTitleSize" : "entrySubtitleSize",
          ),
    weight:
      style === "secondary"
        ? // The Standard arrangement prints language names in bold.
          fixed(language && fieldKey === "title" ? "bold" : "regular")
        : weightOf(
            layout,
            style === "title" ? "entryTitleWeight" : "entrySubtitleWeight",
          ),
    color: colorOf(
      layout,
      url ? "linkColor" : style === "subtitle" ? "secondaryColor" : "bodyColor",
    ),
  };
  /** Put an override in front of what it replaces. */
  const override = (
    inherited: Resolved,
    settingKey: "fieldColor" | "fieldWeight",
    source: "section" | "entry",
    value: string | undefined,
  ): Resolved => {
    if (value === undefined) return inherited;
    const hex =
      settingKey === "fieldColor" ? explicitColorDisplay(value).hex : undefined;
    return {
      value: hex ?? value,
      ...(hex && measured(hex)),
      source,
      settingKey,
      inherited: inherited.value,
      follows: [],
      ignores: [...inherited.follows, ...inherited.ignores],
    };
  };
  const scoped = (
    settingKey: "fieldColor" | "fieldWeight",
    inherited: Resolved,
  ) => {
    const read =
      settingKey === "fieldColor" ? scopeFieldColor : scopeFieldWeight;
    const section = override(
      inherited,
      settingKey,
      "section",
      read(layouts, { sectionId }, fieldKey),
    );
    return entryId
      ? override(
          section,
          settingKey,
          "entry",
          read(layouts, { sectionId, entryId }, fieldKey),
        )
      : section;
  };
  return {
    id: styleElementId({ element: "field", sectionId, entryId, fieldKey }),
    element: "field",
    sectionId,
    ...(entryId && { entryId }),
    fieldKey,
    style: language && fieldKey === "title" ? "title" : style,
    align: placed
      ? placed.side === "end"
        ? "end"
        : lineAlignment(placed.line) === "center"
          ? "center"
          : "start"
      : "start",
    size: base.size,
    weight: scoped("fieldWeight", base.weight),
    color: url ? base.color : scoped("fieldColor", base.color),
  };
}

/** Whether an entry stores anything of its own that its fields could use. */
function separate(layouts: EntryLayouts | undefined, entryId: string): boolean {
  return [layouts?.entries, layouts?.entryColors, layouts?.entryWeights].some(
    (list) => list?.some((item) => item.entryId === entryId),
  );
}

/** Resolve every styled element a resume prints.
 * @param layout Layout to resolve.
 * @param content Printed sections and fields.
 * @returns {Element[]} Elements in printed order; an entry's field is listed only where it differs from its section.
 * @example styleElements(resume.layout, content)
 */
function styleElements(
  layout: Layout,
  { summary, sections }: StyleContent,
): Element[] {
  const elements: Element[] = [
    {
      id: "name",
      element: "name",
      size: sizeOf(layout, "nameSize"),
      weight: weightOf(layout, "nameWeight"),
      color: colorOf(layout, "bodyColor"),
    },
    {
      id: "contacts",
      element: "contacts",
      size: bodySize(layout),
      weight: fixed("regular"),
      color: colorOf(layout, "contactColor"),
    },
  ];
  const plain = (id: string, element: Element["element"], sectionId?: string) =>
    elements.push({
      id,
      element,
      ...(sectionId && { sectionId }),
      size: element === "evidence" ? fixed(10) : bodySize(layout),
      weight: fixed("regular"),
      color: colorOf(layout, element === "links" ? "linkColor" : "bodyColor"),
    });
  const icons = (id: string, sectionId?: string) =>
    elements.push({
      id,
      element: "icons",
      ...(sectionId && { sectionId }),
      color: colorOf(layout, "iconColor"),
    });
  if (layout.contactIcons === "on") icons("contact-icons");
  if (summary || sections.length)
    elements.push({
      id: "headings",
      element: "headings",
      size: sizeOf(layout, "sectionSize"),
      weight: weightOf(layout, "sectionWeight"),
      color: colorOf(layout, "headingColor"),
    });
  if (layout.sectionDivider === "on" && (summary || sections.length))
    elements.push({
      id: "dividers",
      element: "dividers",
      color: colorOf(layout, "dividerColor"),
    });
  if (summary) plain("summary", "summary");
  for (const section of sections) {
    const { id, entries } = section;
    for (const fieldKey of new Set(entries.flatMap(({ fields }) => fields))) {
      const shared = fieldElement(layout, section, fieldKey);
      elements.push(shared);
      for (const entry of entries) {
        if (
          !entry.fields.includes(fieldKey) ||
          !separate(layout.entryLayouts, entry.id)
        )
          continue;
        const own = fieldElement(layout, section, fieldKey, entry.id);
        const look = ({ id, entryId, ...rest }: Element) => {
          void id;
          void entryId;
          return JSON.stringify(rest);
        };
        if (look(own) !== look(shared)) elements.push(own);
      }
    }
    if (entries.some(({ details }) => details))
      plain(`details/${id}`, "details", id);
    if (entries.some(({ evidence }) => evidence))
      plain(`evidence/${id}`, "evidence", id);
    if (entries.some(({ links }) => links)) {
      plain(`links/${id}`, "links", id);
      if (
        layout.entryLayouts?.sections.find(({ sectionId }) => sectionId === id)
          ?.linkAppearance?.icons === "on"
      )
        icons(`link-icons/${id}`, id);
    }
  }
  if (layout.pageNumbering === "shown")
    elements.push({
      id: "page-numbers",
      element: "page-numbers",
      size: fixed(9),
      weight: fixed("regular"),
      color: colorOf(layout, "secondaryColor"),
    });
  return elements;
}

const properties = ["size", "weight", "color"] as const;

/** Resolve the styles a resume prints and which settings each of them follows.
 * @param layout Saved layout.
 * @param content Printed sections and fields.
 * @returns {ReviewStyles} Elements with sourced values, the reach of each resume-wide setting, and what automatic dimensions amount to.
 * @example reviewStyles(resume.layout, styleContent(document, resume, headings))
 */
export function reviewStyles(
  layout: Layout,
  content: StyleContent,
): ReviewStyles {
  const reach = new Map<
    ReviewGlobalKey,
    { affects: Set<string>; keeps: Set<string> }
  >();
  const add = (key: ReviewGlobalKey, list: "affects" | "keeps", id: string) => {
    if (!reach.has(key))
      reach.set(key, { affects: new Set(), keeps: new Set() });
    reach.get(key)![list].add(id);
  };
  const elements = styleElements(layout, content).map(
    (element): ReviewStyleElement => {
      const shown: Partial<
        Record<(typeof properties)[number], ReviewStyleProperty>
      > = {};
      for (const name of properties) {
        const property = element[name];
        if (!property) continue;
        const { follows, ignores, ...value } = property;
        for (const key of follows) add(key, "affects", element.id);
        for (const key of ignores) add(key, "keeps", element.id);
        shown[name] = value;
      }
      const { size, weight, color, ...identity } = element;
      void [size, weight, color];
      return { ...identity, ...shown };
    },
  );
  return {
    elements,
    reach: [...reach].map(([settingKey, { affects, keeps }]) => ({
      settingKey,
      affects: [...affects],
      keeps: [...keeps],
    })),
    automatic: Object.fromEntries(
      [...automaticLayoutKeys].flatMap((key) =>
        (globalLayoutValue(layout, key as ReviewGlobalKey) ??
          "template-default") === "template-default"
          ? [
              [
                key,
                templateDimensionValue(key, layout.fontSize) ??
                  templateDimensionDisplay(key),
              ],
            ]
          : [],
      ),
    ),
  };
}

/** List the colors a resume prints.
 * @param styles Resolved styles.
 * @returns {string[]} Distinct six-digit colors.
 * @example styleColors(base.styles) // ["#000000", "#4D0000"]
 */
export function styleColors({ elements }: ReviewStyles): string[] {
  return [
    ...new Set(
      elements.flatMap(({ color }) => (color ? [String(color.value)] : [])),
    ),
  ];
}

/** Read the values one field prints with.
 * @param layout Layout to resolve.
 * @param section Section that owns the field.
 * @param fieldKey Field key.
 * @param entryId Entry to resolve; omit it for the section.
 * @returns Size in points, weight, and hex color.
 * @example fieldLook(resume.layout, section, "dateRange").color // "#000000"
 */
export function fieldLook(
  layout: Layout,
  section: Pick<StyleSection, "id" | "kind">,
  fieldKey: string,
  entryId?: string,
) {
  const { size, weight, color } = fieldElement(
    layout,
    section,
    fieldKey,
    entryId,
  );
  return {
    size: size!.value,
    weight: weight!.value,
    color: color.value,
  };
}

/** One printed property that a layout change alters. */
export type StyleChange = {
  element: ElementIdentity;
  property: (typeof properties)[number] | "align";
  before: string | number;
  after: string | number;
};

/** Compare what a resume prints before and after a layout change.
 * @param before Current layout.
 * @param after Changed layout.
 * @param content Printed sections and fields.
 * @returns {StyleChange[]} Changed properties in printed order. An entry that follows its section is covered by the section.
 * @example styleChanges(resume.layout, next, content)
 */
export function styleChanges(
  before: Layout,
  after: Layout,
  content: StyleContent,
): StyleChange[] {
  const index = (layout: Layout) =>
    new Map(styleElements(layout, content).map((item) => [item.id, item]));
  const [old, next] = [index(before), index(after)];
  const sections = new Map(content.sections.map((item) => [item.id, item]));
  return [...new Set([...old.keys(), ...next.keys()])].flatMap((id) => {
    const known = old.get(id) ?? next.get(id)!;
    // An entry listed on one side only follows its section on the other.
    const read = (map: Map<string, Element>, layout: Layout) =>
      map.get(id) ??
      (known.entryId
        ? fieldElement(
            layout,
            sections.get(known.sectionId!)!,
            known.fieldKey!,
            known.entryId,
          )
        : undefined);
    const [from, to] = [read(old, before), read(next, after)];
    if (!from || !to) return [];
    return [
      ...properties.flatMap((property): StyleChange[] => {
        const [a, b] = [from[property]?.value, to[property]?.value];
        return a === undefined || b === undefined || a === b
          ? []
          : [{ element: known, property, before: a, after: b }];
      }),
      ...(from.align && to.align && from.align !== to.align
        ? [
            {
              element: known,
              property: "align" as const,
              before: from.align,
              after: to.align,
            },
          ]
        : []),
    ];
  });
}

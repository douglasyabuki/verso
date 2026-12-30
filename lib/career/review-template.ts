import { FIELD_COLOR_TOKENS, sectionLinks } from "@/lib/career/entry-layout";
import {
  templateDimensionDisplay,
  templateDimensionExplanation,
} from "@/lib/career/layout-display";
import {
  CAREER_TEMPLATE,
  type CareerResume,
} from "@/types-and-constants/career";
import {
  appLayoutDefaults,
  ARRANGEMENT_GROUP,
  automaticLayoutKeys,
  dependentLayoutFields,
  layoutChoices,
  layoutExtraLabels,
  layoutSettingGroups,
  layoutSwitches,
  layoutValueLabels,
  LINK_GAP,
  LINK_GAP_LABEL,
  optionalLayoutDefaults,
  PAGE_BREAK_LABELS,
  PAGE_BREAKS_LABEL,
} from "@/types-and-constants/layout";
import {
  fontWeightDetails,
  numericLayoutControls,
  pdfColorPresets,
  templateSettingLabels,
} from "@/types-and-constants/output";
import type {
  ReviewGlobalKey,
  ReviewLayoutControl,
  ReviewLayoutKey,
  ReviewTemplate,
} from "@/types-and-constants/resume-review";

/** What each resume-wide setting changes, and when it has no effect. A new
 * layout setting fails the type check until it is described or excluded. */
const globalControls: Record<
  ReviewGlobalKey,
  { affects: string; when?: string }
> = {
  paper: { affects: "Every page" },
  marginTop: { affects: "Every page" },
  marginBottom: { affects: "Every page" },
  marginLeft: { affects: "Every page" },
  marginRight: { affects: "Every page" },
  pageNumbering: { affects: "Page numbers" },
  pageNumberAlignment: {
    affects: "Page numbers",
    when: "pageNumbering is shown",
  },
  pageNumberFormat: { affects: "Page numbers", when: "pageNumbering is shown" },
  targetPages: { affects: "Warnings only. The PDF stays the same" },
  font: { affects: "All text" },
  fontSize: {
    affects:
      "Body text, contacts, details, dates, links, and every Auto size. Attached certificates stay at 10 pt",
  },
  lineHeight: { affects: "All body text" },
  bodyColor: {
    affects:
      "Name, summary, titles, plain fields such as dates and locations, and details. Colors on Auto that follow it also change",
  },
  secondaryColor: {
    affects:
      "Fields with the Subtitle style, and page numbers. Dates and locations use it only when their style is Subtitle",
  },
  linkColor: {
    affects:
      "Links in entries, website fields, and links inside text. Contacts use contactColor",
  },
  nameSize: { affects: "Name" },
  nameWeight: { affects: "Name" },
  headerAlignment: {
    affects: "Name, and contacts while contactAlignment is match-name",
  },
  nameContactGap: { affects: "Space between the name and contacts" },
  headerGap: { affects: "Space below the header" },
  contactColor: { affects: "Contact text and contact links" },
  contactIcons: { affects: "Contact icons" },
  iconColor: { affects: "Contact icons and link icons" },
  contactSeparator: { affects: "Contacts" },
  contactItemGap: { affects: "Contacts" },
  contactLocation: { affects: "City and country contacts" },
  contactRows: { affects: "Contacts" },
  contactAlignment: { affects: "Contacts" },
  contactRowGap: { affects: "Contacts printed on several rows" },
  sectionSize: { affects: "All section headings" },
  sectionWeight: { affects: "All section headings" },
  sectionCasing: { affects: "All section headings" },
  headingColor: {
    affects: "All section headings, and links while linkColor is on Auto",
  },
  sectionDivider: { affects: "All section headings" },
  dividerThickness: {
    affects: "Section dividers",
    when: "sectionDivider is on",
  },
  dividerColor: { affects: "Section dividers", when: "sectionDivider is on" },
  sectionGap: { affects: "Space above section headings" },
  sectionBelow: { affects: "Space below section headings" },
  entryTitleSize: { affects: "Fields with the Title style" },
  entryTitleWeight: {
    affects:
      "Fields with the Title style that have no weight of their own. Language names in the Standard arrangement stay bold",
  },
  entrySubtitleSize: { affects: "Fields with the Subtitle style" },
  entrySubtitleWeight: {
    affects: "Fields with the Subtitle style that have no weight of their own",
  },
  entryGap: { affects: "Space between entries" },
  headingSubtitleGap: {
    affects: "Space between a title and its subtitle",
    when: "the section uses the Standard arrangement",
  },
  beforeDetailsGap: {
    affects: "Space above details and links",
    when: "the section uses the Standard arrangement",
  },
  paragraphGap: { affects: "Space between paragraphs and entry lines" },
  dateFormat: { affects: "All dates" },
  showDateDay: { affects: "Dates saved with a day" },
  credentialDateCaptions: { affects: "Certification dates" },
  bulletMarker: { affects: "All bullet lists" },
  bulletIndent: { affects: "All bullet lists" },
  bulletTextGap: { affects: "All bullet lists" },
  bulletGap: { affects: "All bullet lists" },
  listAbove: { affects: "Space above bullet lists" },
  listBelow: { affects: "Space below bullet lists" },
};

export const reviewGlobalKeys = Object.keys(
  globalControls,
) as ReviewGlobalKey[];

/** Read a resume-wide setting as reviews quote it.
 * @param layout Saved layout or raw draft values.
 * @param key Resume-wide setting.
 * @returns {unknown} The stored value, or the value an absent optional setting stands for.
 * @example globalLayoutValue(resume.layout, "dateFormat") // "year-first"
 */
export function globalLayoutValue(
  layout: Partial<Record<ReviewGlobalKey, unknown>>,
  key: ReviewGlobalKey,
): unknown {
  return layout[key] ?? optionalLayoutDefaults[key];
}

/** Whether a setting applies to the whole resume.
 * @param key Setting key.
 * @returns {boolean} False for section, entry, and field settings.
 * @example isGlobalKey("fieldColor") // false
 */
export const isGlobalKey = (key: ReviewLayoutKey): key is ReviewGlobalKey =>
  Object.hasOwn(globalControls, key);

/** Whether a conditional setting changes anything now.
 * @param key Setting whose reference names a condition.
 * @param layout Saved layout.
 * @param sectionId Section of a section setting.
 * @returns {boolean} False while the setting it depends on is off.
 * @example controlActive("dividerColor", resume.layout)
 */
export function controlActive(
  key: ReviewLayoutKey,
  layout: CareerResume["layout"],
  sectionId?: string,
): boolean {
  if (key === "pageNumberAlignment" || key === "pageNumberFormat")
    return layout.pageNumbering === "shown";
  if (key === "dividerThickness" || key === "dividerColor")
    return layout.sectionDivider === "on";
  if (key === "linkGap" && sectionId)
    return (
      sectionLinks(layout.entryLayouts, sectionId).linkArrangement ===
      "side-by-side"
    );
  return true;
}

const colorChoices = (tokens: readonly string[]) =>
  Object.fromEntries(
    tokens
      .filter((token) => token !== "template-default")
      .map((token) => {
        const { label, hex } =
          pdfColorPresets[token as keyof typeof pdfColorPresets];
        return [token, `${label} ${hex}`];
      }),
  );
const colorAuto: Partial<Record<ReviewGlobalKey, string>> = {
  headingColor: "The template uses its dark red, #4D0000.",
  bodyColor: "The template uses black.",
  secondaryColor:
    "Dark gray, #404040, or bodyColor when that has a color of its own.",
  linkColor: "Follows headingColor.",
  contactColor: "Follows bodyColor.",
  iconColor:
    "Medium gray, #808080, or bodyColor when that has a color of its own.",
  dividerColor: "Medium gray, #808080.",
};
const weightChoices = Object.fromEntries(
  Object.entries(fontWeightDetails).map(([key, { label }]) => [key, label]),
);

/** Describe one resume-wide setting with its editor label and accepted values.
 * @param key Resume-wide setting.
 * @param group Layout group that shows it.
 * @returns {ReviewLayoutControl} Location, scope, effect, and values.
 * @example globalControl("fontSize", "Text")
 */
function globalControl(
  key: ReviewGlobalKey,
  group: string,
): ReviewLayoutControl {
  const numeric = numericLayoutControls.find((control) => control.key === key);
  const labels = templateSettingLabels as Partial<Record<string, string>>;
  const unitless = (label: string) => label.replace(/ \((?:pt|mm)\)$/, "");
  const label =
    layoutSwitches[key]?.label ??
    layoutExtraLabels[key] ??
    (key === "targetPages" ? undefined : numeric?.label) ??
    labels[key] ??
    key;
  const { affects, when } = globalControls[key];
  const shared = {
    key,
    group,
    label: unitless(label),
    scopes: ["resume"] as const,
    affects,
    ...(when && { when }),
  };
  if (key.endsWith("Color"))
    return {
      ...shared,
      colors: colorChoices(Object.keys(pdfColorPresets)),
      auto: {
        value: "template-default",
        label: "Automatic",
        description: colorAuto[key]!,
      },
    };
  if (key === "contactItemGap" || key === "contactRowGap" || numeric) {
    const range = numeric ?? { min: 0, max: 24, increment: 0.5, unit: "pt" };
    const display = templateDimensionDisplay(key);
    const explanation = templateDimensionExplanation(key);
    return {
      ...shared,
      ...(numeric &&
        "description" in numeric && { description: numeric.description }),
      min: range.min,
      max: range.max,
      increment: range.increment,
      unit: range.unit,
      ...(automaticLayoutKeys.has(key) && {
        auto: {
          value: "template-default",
          label: "Auto",
          description: [
            typeof display === "number"
              ? `The template uses ${display} ${range.unit}.`
              : `Template: ${display}.`,
            explanation,
          ]
            .filter(Boolean)
            .join(" "),
        },
      }),
    };
  }
  const toggle = layoutSwitches[key];
  return {
    ...shared,
    choices: toggle
      ? { [toggle.on]: "On", [toggle.off]: "Off" }
      : Object.fromEntries(
          layoutChoices[key]
            // Custom rows need sizes that only the editor sets.
            .filter((value) => key !== "contactRows" || value !== "custom")
            .map((value) => [
              value,
              weightChoices[value] ?? layoutValueLabels[value] ?? value,
            ]),
        ),
  };
}

const arrangementGroup = { group: ARRANGEMENT_GROUP };
const scopedControls: readonly ReviewLayoutControl[] = [
  {
    ...arrangementGroup,
    key: "pageBreaks",
    label: PAGE_BREAKS_LABEL,
    scopes: ["section"],
    affects: "Where a section can continue on the next page",
    description:
      "automatic breaks wherever the text reaches the bottom margin. entries moves an entry that would split to the next page, and the heading moves with the first entry. section moves the whole section to the next page if it fits on one. entries and section can leave blank space and add pages.",
    choices: PAGE_BREAK_LABELS,
  },
  {
    ...arrangementGroup,
    key: "arrangements",
    label: "Arrangement",
    scopes: ["section", "entry"],
    affects: "Which entry fields share a line, and where they align",
    description:
      "A named choice such as compact also sets text styles and suits a section that is not custom. In lines, each item is one printed line: start fields come first, and end fields sit on the opposite side of the same line. A block (details, evidence, or links) always takes its own full-width lines. Propose a named choice, or a complete new list of lines that uses each current field and block exactly once. Fields keep their styles, weights, and colors. An empty field prints nothing, and a line with only empty fields takes no space. Entries in separateEntryIds keep their own arrangement, which takes lines only.",
    choicesBySection: true,
  },
  {
    ...arrangementGroup,
    key: "fieldStyle",
    label: "Field style",
    scopes: ["section", "entry"],
    perField: true,
    affects: "Size, weight, and color a field inherits",
    description:
      "title uses the Title size and weight in bodyColor. subtitle uses the Subtitle size and weight in secondaryColor. secondary is plain body text in bodyColor. A field color or weight of its own still wins. Entry scope works only for entries in separateEntryIds.",
    choices: { title: "Title", subtitle: "Subtitle", secondary: "Plain" },
  },
  {
    ...arrangementGroup,
    key: "fieldColor",
    label: "Field color",
    scopes: ["section", "entry"],
    perField: true,
    override: true,
    affects: "One field in a section or entry",
    description:
      "An override. Without one, the field uses the color of its style. Website fields always use linkColor.",
    colors: colorChoices(FIELD_COLOR_TOKENS),
  },
  {
    ...arrangementGroup,
    key: "fieldWeight",
    label: "Field weight",
    scopes: ["section", "entry"],
    perField: true,
    override: true,
    affects: "One field in a section or entry",
    description:
      "An override. Without one, the field uses the weight of its style.",
    choices: weightChoices,
  },
  {
    ...arrangementGroup,
    key: "linkIcons",
    label: "Link icons",
    scopes: ["section"],
    affects: "Links under the entries of a section",
    choices: { on: "On", off: "Off" },
  },
  {
    ...arrangementGroup,
    key: "linkArrangement",
    label: "Link arrangement",
    scopes: ["section"],
    affects: "Links under the entries of a section",
    choices: { stacked: "Stacked", "side-by-side": "Side by side" },
  },
  {
    ...arrangementGroup,
    key: "linkGap",
    label: LINK_GAP_LABEL.replace(" (pt)", ""),
    scopes: ["section"],
    affects: "Links under the entries of a section",
    when: "linkArrangement is side-by-side",
    min: LINK_GAP.min,
    max: LINK_GAP.max,
    increment: LINK_GAP.increment,
    unit: "pt",
    auto: {
      value: "template-default",
      label: "Auto",
      description: "One space.",
    },
  },
];

/** Every setting a review can change, in the order the Layout editor shows them. */
export const reviewLayoutReference: readonly ReviewLayoutControl[] = [
  ...layoutSettingGroups.flatMap(({ name, sections }) =>
    sections
      .flatMap(({ rows }) => rows.flat())
      .flatMap((key) => [key, ...(dependentLayoutFields[key] ?? [])])
      .filter((key): key is ReviewGlobalKey =>
        Object.hasOwn(globalControls, key),
      )
      .map((key) => globalControl(key, name)),
  ),
  ...scopedControls,
];

const templates: Record<string, Omit<ReviewTemplate, "customized">> = {
  [CAREER_TEMPLATE]: {
    id: CAREER_TEMPLATE,
    builtIn: true,
    identity:
      "Single column. Dark red section headings with a thin gray divider, black body text, restrained gray secondary text, and one accent color shared by headings and links.",
    inheritance: [
      "Colors and weights of a field: entry override, then section override, then the field's style (title, subtitle, or plain), then the resume-wide setting, then the template's automatic value.",
      "Arrangement and field styles: the entry's own arrangement, then the section's, then Standard.",
      "Everything else is resume-wide.",
    ],
    restrictions: [
      "In the Standard arrangement, the title and subtitle take their own lines. Every other field, including dates and locations, shares one plain line at the start.",
      "Website fields and links always use linkColor and regular weight, unless a website field has a weight of its own.",
      "Attached certificates print at 10 pt.",
      "Section headings share one style.",
    ],
    notAdjustable: [
      "italics",
      "letter spacing",
      "underlines",
      "link size and weight",
      "icon size",
      "date range separator",
      "a different heading style per section",
      "a different text size per field, except through its style",
      "columns, backgrounds, and images",
    ],
  },
};

/** Describe the template of a resume and which settings the user customized.
 * @param resume Template and saved layout.
 * @returns {ReviewTemplate} Identity, inheritance, limits, and the resume-wide settings that differ from the layout's own reset values.
 * @example reviewTemplate(resume).customized // ["marginTop"]
 */
export function reviewTemplate({
  template,
  layout,
}: Pick<CareerResume, "template" | "layout">): ReviewTemplate {
  const defaults = layout.defaults ?? appLayoutDefaults;
  return {
    ...templates[template],
    customized: reviewGlobalKeys.filter(
      (key) =>
        globalLayoutValue(layout, key) !== globalLayoutValue(defaults, key),
    ),
  };
}

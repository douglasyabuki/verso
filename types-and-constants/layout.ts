import type { CareerResume } from "@/types-and-constants/career";
import { defaultSettings, fontWeights } from "@/types-and-constants/output";

const { pageSize, fontFamily: _fontFamily, ...appearance } = defaultSettings;
void _fontFamily;

export const PHONE_WHATSAPP_LABEL = "Link phone to WhatsApp";
export const CREDENTIAL_CAPTIONS_LABEL = "Label credential dates";
export const DATE_FORMAT_LABEL = "Date format";
export const SHOW_DATE_DAY_LABEL = "Show day when available";
export const NAME_ALIGNMENT_LABEL = "Name alignment";
export const CONTACT_ALIGNMENT_LABEL = "Contact alignment";
export const CONTACT_COLOR_LABEL = "Contact color";
export const CONTACT_ITEM_GAP_LABEL = "Between contact items (pt)";
export const LINK_GAP_LABEL = "Between links (pt)";
/** Side-by-side link gap. The minimum is the lowest gap whose labels stay
 * distinct and whose hit areas stay separate in every font at 10 and 12 pt
 * (see docs/reference/compilation-proof.md). Auto, stored as absence, uses one space. */
export const LINK_GAP = {
  min: 1.5,
  max: 24,
  increment: 0.5,
  starting: 6,
} as const;
export const PAGE_BREAKS_LABEL = "Page breaks";
/** Page-break choices for a section in Layout › Entries; Automatic is stored as absence. */
export const PAGE_BREAK_LABELS = {
  automatic: "Automatic",
  entries: "Keep each entry together",
  section: "Keep section together",
} as const;

export const DATE_FORMATS = ["year-first", "day-first", "month-first"] as const;
export const dateAppearanceDefaults = {
  dateFormat: "year-first",
  showDateDay: "on",
} as const;

export const appLayoutDefaults = {
  ...appearance,
  ...dateAppearanceDefaults,
  contactRows: "auto",
  contactRowSizes: [],
  contactRowGap: 0,
  contactSeparator: "space",
  contactLocation: "separate",
  paper: pageSize,
  font: "inter",
  fontSize: 10,
} satisfies Omit<CareerResume["layout"], "defaults">;

/** One grid cell, or two related settings (size and weight) that share a row. */
export type LayoutRow = string | readonly [string, string];

export const ENTRY_OPTIONS = [
  "dateFormat",
  "showDateDay",
  "credentialDateCaptions",
];
export const ARRANGEMENT_GROUP = "Arrangement & page breaks";
export const ENTRIES_GROUP = "Entries";

/** Settings grouped by the part of the resume they change, not by property type. */
export const layoutSettingGroups: readonly {
  name: string;
  sections: readonly { title?: string; rows: readonly LayoutRow[] }[];
}[] = [
  {
    name: "Page & margins",
    sections: [
      {
        rows: [
          "paper",
          "marginTop",
          "marginBottom",
          "marginLeft",
          "marginRight",
          "pageNumbering",
          "targetPages",
        ],
      },
    ],
  },
  {
    name: "Text",
    sections: [
      { title: "Font", rows: ["font", "fontSize", "lineHeight"] },
      { title: "Colors", rows: ["bodyColor", "secondaryColor", "linkColor"] },
    ],
  },
  {
    name: "Header & contacts",
    sections: [
      {
        title: "Name",
        rows: [
          ["nameSize", "nameWeight"],
          "headerAlignment",
          "nameContactGap",
          "headerGap",
        ],
      },
      {
        title: "Contacts",
        rows: [
          "contactColor",
          "contactIcons",
          "phoneWhatsApp",
          "contactSeparator",
          "contactLocation",
        ],
      },
      {
        title: "Contact rows",
        rows: ["contactRows", "contactAlignment", "contactRowGap"],
      },
    ],
  },
  {
    name: "Section headings",
    sections: [
      {
        title: "Style",
        rows: [
          ["sectionSize", "sectionWeight"],
          "sectionCasing",
          "headingColor",
        ],
      },
      { title: "Divider", rows: ["sectionDivider"] },
      { title: "Spacing", rows: ["sectionGap", "sectionBelow"] },
    ],
  },
  {
    name: ENTRIES_GROUP,
    sections: [
      {
        title: "Titles",
        rows: [
          ["entryTitleSize", "entryTitleWeight"],
          ["entrySubtitleSize", "entrySubtitleWeight"],
        ],
      },
      {
        title: "Spacing",
        rows: [
          "entryGap",
          "headingSubtitleGap",
          "beforeDetailsGap",
          "paragraphGap",
        ],
      },
      { title: "Dates", rows: ENTRY_OPTIONS },
    ],
  },
  {
    name: "Bullet lists",
    sections: [
      {
        title: "Marker",
        rows: ["bulletMarker", "bulletIndent", "bulletTextGap"],
      },
      { title: "Spacing", rows: ["bulletGap", "listAbove", "listBelow"] },
    ],
  },
  {
    name: ARRANGEMENT_GROUP,
    sections: [{ rows: ["entryLayouts", "entryRules"] }],
  },
];

/** Settings shown nested under the setting that enables or configures them. */
export const dependentLayoutFields: Record<string, readonly string[]> = {
  pageNumbering: ["pageNumberAlignment", "pageNumberFormat"],
  contactIcons: ["iconColor"],
  contactSeparator: ["contactItemGap"],
  contactRows: ["contactRowSizes"],
  sectionDivider: ["dividerThickness", "dividerColor"],
};

export const layoutChoices: Record<string, readonly string[]> = {
  paper: ["a4", "letter"],
  font: ["inter", "source-sans", "source-serif"],
  headerAlignment: ["left", "center", "right"],
  nameWeight: fontWeights,
  contactRows: ["auto", "1", "2", "3", "4", "custom"],
  contactAlignment: ["match-name", "left", "center", "right", "space-between"],
  contactSeparator: ["space", "dot", "bar"],
  contactLocation: ["separate", "combined"],
  sectionWeight: fontWeights,
  sectionCasing: ["original", "uppercase"],
  entryTitleWeight: fontWeights,
  entrySubtitleWeight: fontWeights,
  dateFormat: DATE_FORMATS,
  bulletMarker: ["disc", "dash", "hollow-circle"],
  pageNumberAlignment: ["left", "center", "right"],
  pageNumberFormat: ["page-x", "page-x-of-y"],
};

/** On/off settings and their stored values. */
export const layoutSwitches: Record<
  string,
  { label: string; on: string; off: string }
> = {
  sectionDivider: { label: "Section divider", on: "on", off: "off" },
  pageNumbering: { label: "Show page numbers", on: "shown", off: "hidden" },
  contactIcons: { label: "Contact icons", on: "on", off: "off" },
  phoneWhatsApp: { label: PHONE_WHATSAPP_LABEL, on: "on", off: "off" },
  showDateDay: { label: SHOW_DATE_DAY_LABEL, on: "on", off: "off" },
  credentialDateCaptions: {
    label: CREDENTIAL_CAPTIONS_LABEL,
    on: "on",
    off: "off",
  },
};

export const layoutExtraLabels: Record<string, string> = {
  paper: "Paper",
  font: "Font family",
  headerAlignment: NAME_ALIGNMENT_LABEL,
  contactAlignment: CONTACT_ALIGNMENT_LABEL,
  contactColor: CONTACT_COLOR_LABEL,
  contactItemGap: CONTACT_ITEM_GAP_LABEL,
  contactRows: "Contacts per row",
  contactRowSizes: "Custom row sizes",
  contactRowGap: "Between contact rows (pt)",
  contactSeparator: "Contact separator",
  contactLocation: "City & country",
  dateFormat: DATE_FORMAT_LABEL,
};

export const layoutValueLabels: Record<string, string> = {
  a4: "A4",
  letter: "US Letter",
  inter: "Inter",
  "source-sans": "Source Sans 3",
  "source-serif": "Source Serif 4",
  auto: "Automatic wrapping",
  custom: "Custom rows",
  "match-name": "Match name",
  "space-between": "Space between",
  regular: "Regular",
  bold: "Bold",
  black: "Black",
  original: "Original casing",
  uppercase: "Uppercase",
  "page-x": "Page X",
  "page-x-of-y": "Page X of Y",
  disc: "Disc",
  dash: "Dash",
  "hollow-circle": "Hollow circle",
  space: "Space",
  dot: "Dot",
  bar: "Bar",
  separate: "Separate",
  combined: "Combined",
  "year-first": "Year first",
  "day-first": "Day first",
  "month-first": "Month first",
};

/** Values an absent optional setting is compared and displayed as. */
export const optionalLayoutDefaults: Record<string, string> = {
  contactAlignment: "match-name",
  contactColor: "template-default",
  contactItemGap: "template-default",
  phoneWhatsApp: "off",
  credentialDateCaptions: "off",
  ...dateAppearanceDefaults,
};

/** Settings whose automatic value is the template's own, stored as "template-default". */
export const automaticLayoutKeys = new Set([
  "nameSize",
  "nameContactGap",
  "headerGap",
  "contactItemGap",
  "sectionSize",
  "sectionBelow",
  "dividerThickness",
  "entryTitleSize",
  "entrySubtitleSize",
  "headingSubtitleGap",
  "beforeDetailsGap",
  "entryGap",
  "paragraphGap",
  "bulletIndent",
  "bulletTextGap",
  "bulletGap",
  "listAbove",
  "listBelow",
]);

import {
  ContactRound,
  File,
  Heading1,
  List,
  type LucideIcon,
  Rows3,
  TableProperties,
  Type,
} from "lucide-react";

import {
  CONTACT_ALIGNMENT_LABEL,
  CONTACT_COLOR_LABEL,
  CONTACT_ITEM_GAP_LABEL,
  CREDENTIAL_CAPTIONS_LABEL,
  DATE_FORMAT_LABEL,
  DATE_FORMATS,
  dateAppearanceDefaults,
  NAME_ALIGNMENT_LABEL,
  PHONE_WHATSAPP_LABEL,
  SHOW_DATE_DAY_LABEL,
} from "@/types-and-constants/layout";
import { fontWeights } from "@/types-and-constants/output";

/** One grid cell, or two related settings (size and weight) that share a row. */
export type LayoutRow = string | readonly [string, string];

export type LayoutGroup = {
  name: string;
  icon: LucideIcon;
  sections: readonly { title?: string; rows: readonly LayoutRow[] }[];
};

export const ENTRY_OPTIONS = [
  "dateFormat",
  "showDateDay",
  "credentialDateCaptions",
];
export const ARRANGEMENT_GROUP = "Arrangement & page breaks";
export const ENTRIES_GROUP = "Entries";

/** Settings grouped by the part of the resume they change, not by property type. */
export const layoutGroups: readonly LayoutGroup[] = [
  {
    name: "Page & margins",
    icon: File,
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
    icon: Type,
    sections: [
      { title: "Font", rows: ["font", "fontSize", "lineHeight"] },
      { title: "Colors", rows: ["bodyColor", "secondaryColor", "linkColor"] },
    ],
  },
  {
    name: "Header & contacts",
    icon: ContactRound,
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
    icon: Heading1,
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
    icon: Rows3,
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
    icon: List,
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
    icon: TableProperties,
    sections: [{ rows: ["entryLayouts", "entryRules"] }],
  },
];

/** Settings shown nested under the setting that enables or configures them. */
export const dependentFields: Record<string, readonly string[]> = {
  pageNumbering: ["pageNumberAlignment", "pageNumberFormat"],
  contactIcons: ["iconColor"],
  contactSeparator: ["contactItemGap"],
  contactRows: ["contactRowSizes"],
  sectionDivider: ["dividerThickness", "dividerColor"],
};

/** Every setting a group owns, including nested ones, for resets, counts, and issue routing. */
export function groupKeys(group: LayoutGroup): string[] {
  return group.sections.flatMap(({ rows }) =>
    rows.flat().flatMap((key) => [key, ...(dependentFields[key] ?? [])]),
  );
}

export const choices: Record<string, readonly string[]> = {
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
export const switches: Record<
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

export const extraLabels: Record<string, string> = {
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

export const friendly: Record<string, string> = {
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
export const optionalDefaults: Record<string, string> = {
  contactAlignment: "match-name",
  contactColor: "template-default",
  contactItemGap: "template-default",
  phoneWhatsApp: "off",
  credentialDateCaptions: "off",
  ...dateAppearanceDefaults,
};

/** Settings whose automatic value is the template's own, stored as "template-default". */
export const automaticKeys = new Set([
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

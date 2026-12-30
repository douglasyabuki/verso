import {
  arrangementChoices,
  sectionArrangement,
  sectionKeep,
  sectionLines,
} from "@/lib/career/entry-layout";
import type { CareerResume } from "@/types-and-constants/career";
import {
  DATE_FORMAT_LABEL,
  dateAppearanceDefaults,
  PAGE_BREAK_LABELS,
  PAGE_BREAKS_LABEL,
} from "@/types-and-constants/layout";
import {
  layoutPaperSizes,
  numericLayoutControls,
  templateSettingLabels,
} from "@/types-and-constants/output";
import type {
  ReviewLayout,
  ReviewLayoutControl,
  ReviewSection,
} from "@/types-and-constants/resume-review";

const pageGroup = "Page & margins";
const textGroup = "Text";
const entriesGroup = "Entries";
const numericGroups = {
  marginTop: pageGroup,
  marginBottom: pageGroup,
  marginLeft: pageGroup,
  marginRight: pageGroup,
  targetPages: pageGroup,
  fontSize: textGroup,
  lineHeight: textGroup,
  sectionGap: "Section headings",
  entryGap: entriesGroup,
} as const;

/** Describe one number control with the active Layout label and stepper constraints.
 * @param key A supported numeric setting in the review reference.
 * @returns {ReviewLayoutControl} Units, bounds, increment and applicable help.
 * @example numberControl("fontSize")
 */
function numberControl(key: keyof typeof numericGroups): ReviewLayoutControl {
  const control = numericLayoutControls.find((item) => item.key === key)!;
  return {
    key,
    group: numericGroups[key],
    label:
      key === "targetPages" ? templateSettingLabels.targetPages : control.label,
    min: control.min,
    max: control.max,
    increment: control.increment,
    unit: control.unit,
    ...("description" in control && { description: control.description }),
    ...(key === "entryGap" && {
      auto: {
        value: "template-default",
        label: "Auto",
        description: "The template uses 0.7 times the body text size.",
      },
    }),
  };
}

export const reviewLayoutReference: readonly ReviewLayoutControl[] = [
  {
    key: "paper",
    group: pageGroup,
    label: "Paper",
    choices: {
      a4: layoutPaperSizes.a4.label,
      letter: layoutPaperSizes.letter.label,
    },
  },
  numberControl("marginTop"),
  numberControl("marginBottom"),
  numberControl("marginLeft"),
  numberControl("marginRight"),
  numberControl("targetPages"),
  {
    key: "font",
    group: textGroup,
    label: templateSettingLabels.fontFamily,
    choices: {
      inter: "Inter",
      "source-sans": "Source Sans 3",
      "source-serif": "Source Serif 4",
    },
  },
  numberControl("fontSize"),
  numberControl("lineHeight"),
  numberControl("sectionGap"),
  numberControl("entryGap"),
  {
    key: "dateFormat",
    group: entriesGroup,
    label: DATE_FORMAT_LABEL,
    choices: {
      "year-first": "Year first",
      "day-first": "Day first",
      "month-first": "Month first",
    },
  },
  {
    key: "pageBreaks",
    group: "Arrangement & page breaks",
    label: PAGE_BREAKS_LABEL,
    description:
      "automatic breaks wherever the text reaches the bottom margin. entries moves an entry that would split to the next page, and the heading moves with the first entry. section moves the whole section to the next page if it fits on one. entries and section can leave blank space and add pages.",
    scope: "section",
    choices: PAGE_BREAK_LABELS,
  },
  {
    key: "arrangements",
    group: "Arrangement & page breaks",
    label: "Arrangement",
    description:
      "Sets which entry fields share a line. A named choice such as compact also sets text styles and suits a section that is not custom. In lines, each item is one printed line: start fields come first, and end fields sit on the opposite side of the same line. A block (details, evidence, or links) always takes its own full-width lines. Propose a named choice, or a complete new list of lines that uses each current field and block exactly once. Fields keep their styles. An empty field prints nothing, and a line with only empty fields takes no space. Entries in separateEntryIds keep their own arrangement.",
    scope: "section",
    choicesBySection: true,
  },
];

/** Project current values for the focused review controls.
 * @param layout Saved resume layout.
 * @param sections Reviewed sections in resume order.
 * @returns {ReviewLayout} Allowlisted settings, with page breaks and arrangements for reviewed sections.
 * @example reviewLayout(resume.layout, review.content)
 */
export function reviewLayout(
  layout: CareerResume["layout"],
  sections: readonly ReviewSection[],
): ReviewLayout {
  const {
    paper,
    font,
    marginTop,
    marginBottom,
    marginLeft,
    marginRight,
    targetPages,
    fontSize,
    lineHeight,
    sectionGap,
    entryGap,
    dateFormat = dateAppearanceDefaults.dateFormat,
  } = layout;
  return {
    paper,
    font,
    marginTop,
    marginBottom,
    marginLeft,
    marginRight,
    targetPages,
    fontSize,
    lineHeight,
    sectionGap,
    entryGap,
    dateFormat,
    pageBreaks: sections.map(({ sectionId, label }) => ({
      sectionId,
      label,
      value: sectionKeep(layout.entryLayouts, sectionId) ?? "automatic",
    })),
    arrangements: sections.map(({ sectionId, kind, label, entries }) => ({
      sectionId,
      label,
      value: sectionArrangement(layout.entryLayouts, sectionId, kind),
      choices: arrangementChoices(kind),
      lines: sectionLines(layout.entryLayouts, sectionId, kind),
      separateEntryIds: entries.flatMap(({ entryId }) =>
        layout.entryLayouts?.entries.some((item) => item.entryId === entryId)
          ? [entryId]
          : [],
      ),
    })),
  };
}

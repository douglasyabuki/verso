import type { RichText } from "@/lib/career/wording";
import type {
  CareerResume,
  CareerSection,
  EvidenceDetailKey,
  ResumeOutputIssue,
} from "@/types-and-constants/career";

/** Areas one resume review can cover, in the order Verso lists them. */
export const REVIEW_AREAS = ["Wording", "Content & order", "Layout"] as const;
export type ReviewArea = (typeof REVIEW_AREAS)[number];

/** Starts the ID of every review that records its areas. Earlier IDs are eight
 * hexadecimal characters, so the prefix also identifies a mislabeled proposal. */
export const FOCUSED_REVIEW_PREFIX = "v2-";

/** Parts of the design a Layout review assesses one by one, with what to check in each. */
export const DESIGN_DIMENSIONS = [
  {
    id: "header",
    label: "Header",
    checks:
      "name prominence, contact information, alignment, icons, typography, colors, and spacing",
  },
  {
    id: "typography",
    label: "Typography",
    checks:
      "font family, size, weight, style, line height, letter spacing, and consistency",
  },
  {
    id: "visual-hierarchy",
    label: "Visual hierarchy",
    checks:
      "distinction between section headings, entry titles, subtitles, dates, locations, descriptions, links, and secondary information",
  },
  {
    id: "colors",
    label: "Colors",
    checks:
      "accent colors, contrast, restrained use of color, and grayscale readability",
  },
  {
    id: "entry-dates",
    label: "Entry dates",
    checks:
      "font size, weight, style, color, alignment, formatting consistency, and visual prominence relative to entry titles",
  },
  {
    id: "links",
    label: "Links",
    checks:
      "font size, weight, style, color, underlining, icons, alignment, spacing, and distinction from regular text",
  },
  {
    id: "spacing",
    label: "Spacing",
    checks:
      "consistency, information density, whitespace, and separation between elements",
  },
  {
    id: "alignment",
    label: "Alignment",
    checks:
      "margins, indentation, bullet points, dates, locations, links, and technology labels",
  },
  {
    id: "arrangements",
    label: "Arrangements",
    checks:
      "grouping of related information and effective use of horizontal space",
  },
  {
    id: "pagination",
    label: "Pagination",
    checks:
      "page balance, section continuity, unnecessary blank space, and isolated entries",
  },
  {
    id: "template-coherence",
    label: "Template coherence",
    checks:
      "consistency with the active template's design language, visual identity, and intended hierarchy",
  },
  {
    id: "custom-styles",
    label: "Custom styles",
    checks:
      "effectiveness and consistency of existing global, section-specific, entry-specific, and field-specific styling",
  },
  {
    id: "professional-appearance",
    label: "Professional appearance",
    checks:
      "readability, ease of scanning, visual consistency, and suitability for recruitment",
  },
] as const;
export type DesignDimension = (typeof DESIGN_DIMENSIONS)[number]["id"];

/** Conclusion for one dimension, and how certain a finding is. */
export const DESIGN_VERDICTS = ["keep", "improve", "unsure"] as const;
export const DESIGN_FINDINGS = [
  "problem",
  "preference",
  "needs-check",
] as const;

/** What a Layout review aims for; it never changes saved settings. */
export type ReviewPageGoal =
  { kind: "none" } | { kind: "keep" } | { kind: "max"; pages: number };

export type ReviewWording = {
  id: string;
  label: string;
  shared: RichText;
  override?: RichText;
  effective?: RichText;
  /** Content & order has a separate field identity for the current-role date slot. */
  selectionId?: string;
};

export type ReviewField =
  | ReviewWording
  | {
      id: string;
      label: string;
      fact: string;
    };

export type ReviewLink = ReviewWording & { url: string };

export type ReviewEvidence = {
  attachmentId: string;
  sectionId: string;
  sectionLabel: string;
  entryId: string;
  label: string;
  fields: ReviewField[];
  links: ReviewLink[];
};

export type ReviewEntry = {
  entryId: string;
  label: string;
  ongoing?: true;
  fields: ReviewField[];
  achievements: ReviewWording[];
  links: ReviewLink[];
  evidence?: ReviewEvidence[];
};

export type ReviewAdditionalEntry = ReviewEntry & {
  sectionId: string;
  sectionLabel: string;
  includedInResume: false;
};

export type ReviewSection = {
  sectionId: string;
  kind: CareerSection["kind"];
  label: string;
  heading: ReviewWording & { printed: string };
  entries: ReviewEntry[];
};

/** Names of the independently sortable Content & order lists. */
export const REVIEW_SELECTION_LISTS = [
  "contacts",
  "sections",
  "entries",
  "fields",
  "achievements",
  "links",
  "attachments",
] as const;

export type ReviewSelectionList = {
  list: (typeof REVIEW_SELECTION_LISTS)[number];
  sectionId?: string;
  entryId?: string;
};

export type ReviewSelectionState = {
  /** IDs a proposal copies into `target`. */
  target: {
    sectionId?: string;
    entryId?: string;
    fieldId?: string;
    property?: EvidenceDetailKey;
  };
  /** Sortable list owning the record; omitted for Summary and attachment details. */
  list?: ReviewSelectionList["list"];
  /** Whether the resume currently includes the record and all its owners. */
  selected: boolean;
  /** For an excluded record, whether its own choice is kept for re-inclusion. */
  retained?: boolean;
};

export type ReviewSelection = {
  states: ReviewSelectionState[];
  /** Complete selected orders; a list with any undisclosed ID is omitted. */
  orders: (ReviewSelectionList & { ids: string[] })[];
};

/** One printed line or full-width block of a section's entries, by field key. */
export type ReviewLine =
  | {
      /** Fields at the start of the line, in order. */
      start?: string[];
      /** Fields on the opposite side of the same line. */
      end?: string[];
      centered?: true;
    }
  | { block: string };

type Layout = CareerResume["layout"];

/** Resume-wide settings a review can change. WhatsApp links are not a design
 * choice, and custom row sizes need the editor. */
export type ReviewGlobalKey = Exclude<
  keyof Layout,
  "defaults" | "entryLayouts" | "phoneWhatsApp" | "contactRowSizes"
>;

/** Settings of one section, one entry, or one field in them. */
export type ReviewScopedKey =
  | "pageBreaks"
  | "arrangements"
  | "fieldStyle"
  | "fieldColor"
  | "fieldWeight"
  | "linkIcons"
  | "linkArrangement"
  | "linkGap";
export type ReviewLayoutKey = ReviewGlobalKey | ReviewScopedKey;

/** Text style a field takes on its line. */
export type ReviewFieldStyle = "title" | "subtitle" | "secondary";

export type ReviewLayout = {
  [Key in ReviewGlobalKey]-?: NonNullable<Layout[Key]>;
} & {
  pageBreaks: {
    sectionId: string;
    label: string;
    value: "automatic" | "entries" | "section";
  }[];
  arrangements: {
    sectionId: string;
    label: string;
    /** `standard`, a preset ID, or `custom` for lines arranged by hand. */
    value: string;
    /** Values a proposal may use in this section, with their labels. */
    choices: Record<string, string>;
    /** Lines the section prints now, including those of a named arrangement. */
    lines: ReviewLine[];
    /** Style of each field on those lines. */
    fieldStyles: Record<string, ReviewFieldStyle>;
    /** Included entries with their own arrangement, which a section change skips. */
    separateEntryIds: string[];
  }[];
  /** Included entries arranged separately from their section. */
  entryArrangements: {
    sectionId: string;
    entryId: string;
    lines: ReviewLine[];
    fieldStyles: Record<string, ReviewFieldStyle>;
  }[];
  /** Colors and weights stored for a field of a section, or of one included entry. */
  fieldOverrides: {
    settingKey: "fieldColor" | "fieldWeight";
    sectionId: string;
    entryId?: string;
    fieldKey: string;
    value: string;
  }[];
  /** Appearance of the links under each section's entries. */
  links: {
    sectionId: string;
    linkIcons: "on" | "off";
    linkArrangement: "stacked" | "side-by-side";
    linkGap: number | "template-default";
  }[];
};

/** Where a setting can apply, from broad to narrow. */
export const REVIEW_SCOPES = ["resume", "section", "entry"] as const;
export type ReviewScope = (typeof REVIEW_SCOPES)[number];

/** What a printed value comes from, from broad to narrow. */
export const STYLE_SOURCES = ["template", ...REVIEW_SCOPES] as const;

/** One printed value and the setting that decides it. */
export type ReviewStyleProperty = {
  /** Points, a weight, or a six-digit color. */
  value: string | number;
  source: (typeof STYLE_SOURCES)[number];
  /** Omitted when no setting changes the value. */
  settingKey?: ReviewLayoutKey;
  /** For an override, the value that removing it would restore. */
  inherited?: string | number;
  /** For a color, its contrast against white paper. */
  contrast?: number;
  /** For a color, the gray that prints as dark. */
  gray?: string;
};

export const STYLE_ELEMENTS = [
  "name",
  "contacts",
  "icons",
  "headings",
  "dividers",
  "summary",
  "field",
  "details",
  "evidence",
  "links",
  "page-numbers",
] as const;

/** One styled part of the resume. An entry's field is listed only where it
 * differs from its section. */
export type ReviewStyleElement = {
  /** Stable name, such as `field/experience/dateRange`. */
  id: string;
  element: (typeof STYLE_ELEMENTS)[number];
  sectionId?: string;
  entryId?: string;
  fieldKey?: string;
  style?: ReviewFieldStyle;
  align?: "start" | "center" | "end";
  size?: ReviewStyleProperty;
  weight?: ReviewStyleProperty;
  color?: ReviewStyleProperty;
};

export type ReviewStyles = {
  elements: ReviewStyleElement[];
  /** Elements each resume-wide setting changes, and those that keep a more specific value. */
  reach: {
    settingKey: ReviewGlobalKey;
    affects: string[];
    keeps: string[];
  }[];
  /** What each dimension on Auto amounts to; text where it has no single value. */
  automatic: Record<string, string | number>;
};

/** Fixed description of a template, and what the user customized in it. */
export type ReviewTemplate = {
  id: string;
  builtIn: boolean;
  /** Visual identity to preserve. */
  identity: string;
  /** How values are inherited, most specific first. */
  inheritance: readonly string[];
  restrictions: readonly string[];
  /** Styling the template cannot change. */
  notAdjustable: readonly string[];
  /** Resume-wide settings that differ from this layout's reset values. */
  customized: ReviewGlobalKey[];
};

/** One setting a layout test changed, addressed like a proposal target. */
export type LayoutTestChange = {
  settingKey: Exclude<ReviewLayoutKey, "targetPages">;
  sectionId?: string;
  entryId?: string;
  fieldKey?: string;
  value: string | number | ReviewLine[];
};

/** Where one section prints; heights are millimeters from the top of the page. */
export type SectionPlace = {
  sectionId: string;
  startPage: number;
  startMm: number;
  endPage: number;
  endMm: number;
  /** Printed lines, including the heading. Missing in earlier reviews. */
  lines?: number;
};

/** Measured layout of one rendered PDF. */
export type PageMap = {
  /** Unused millimeters above the bottom margin of each page, in page order. */
  spaceLeftMm: number[];
  /** Sections in printed order; empty when they could not be located. */
  sections: SectionPlace[];
  /** Printed lines that reach past the left or right margin. */
  linesOutsideMargins?: number;
};

/** Parts of the design that layout tests cover, in testing order. */
export const LAYOUT_TEST_CATEGORIES = [
  "typography",
  "spacing",
  "pages",
  "dates",
  "links",
  "hierarchy",
  "arrangements",
  "headings",
  "header",
  "sections",
  "combined",
] as const;
export type LayoutTestCategory = (typeof LAYOUT_TEST_CATEGORIES)[number];

/** Measured result of changes that were rendered together. */
export type LayoutTestResult = {
  /** Category and number, the same for every review of this saved resume. */
  id: string;
  category: LayoutTestCategory;
  changes: LayoutTestChange[];
  pages: number;
  /** Unused millimeters on the last page. */
  lastPageSpaceMm: number;
  /** Unused millimeters at the bottom of each page. */
  spaceLeftMm: number[];
  /** Printed lines added or saved in total. */
  lineChange: number;
  linesOutsideMargins: number;
  /** Lowest contrast against white among the colors the test changed. */
  lowestContrast?: number;
  /** Sections that continue on another page. */
  splitSectionIds: string[];
};

/** Results of layout changes the browser rendered before the handoff. */
export type ReviewLayoutTests = {
  current: PageMap;
  tests: LayoutTestResult[];
  /** Planned tests that did not finish. */
  untested: number;
};

/** Bounds of the layout tests in one review. */
export const LAYOUT_TEST_LIMITS = {
  tests: 30,
  changes: 8,
  /** Time for all tests; the review continues with the finished ones. */
  timeoutMs: 15_000,
} as const;

export type ReviewLayoutControl = {
  key: ReviewLayoutKey;
  group: string;
  label: string;
  description?: string;
  /** Where the setting can apply. */
  scopes: readonly ReviewScope[];
  /** The target also names a field. */
  perField?: true;
  /** Absent until it is added, and then it wins over what the field inherits. */
  override?: true;
  /** What the setting changes. */
  affects: string;
  /** Condition without which the setting changes nothing. */
  when?: string;
} & (
  | {
      unit: string;
      min: number;
      max: number;
      increment: number;
      auto?: { value: string; label: string; description: string };
    }
  | { choices: Readonly<Record<string, string>> }
  /** Named colors; any six-digit color such as `#1E3A5F` also works. */
  | {
      colors: Readonly<Record<string, string>>;
      auto?: { value: string; label: string; description: string };
    }
  /** Choices depend on the section kind and are listed with its value. */
  | { choicesBySection: true }
);

export type ResumeReviewIssue = {
  code: ResumeOutputIssue["code"];
  label: string;
  fieldId?: string;
  area?: "Wording" | "Career details";
};

export type ResumeReviewExport = {
  format: "verso.resume-review";
  schemaVersion: 1;
  resume: Pick<CareerResume, "id" | "name" | "language" | "template"> & {
    revision: number;
  };
  review: {
    id: string;
    /** Identifies the exact shared records and profile choice in this export. */
    selectionContextId: string;
    pdfAvailable: boolean;
    profileIncluded: boolean;
    /** What the customer asked to have reviewed. */
    areas: ReviewArea[];
  };
  profile?: { fields: ReviewField[]; links: ReviewLink[] };
  summary?: {
    heading: ReviewWording & { printed: string };
    wording: ReviewWording;
  };
  content: ReviewSection[];
  selection: ReviewSelection;
  additionalCareerDetails: ReviewAdditionalEntry[];
  /** Present only when the review covers Layout. */
  layout?: ReviewLayout;
  /** Missing in reviews from before design reviews covered every setting. */
  template?: ReviewTemplate;
  styles?: ReviewStyles;
  layoutReference?: readonly ReviewLayoutControl[];
  /** Rendered layout changes; absent when none could be tested. */
  layoutTests?: ReviewLayoutTests;
  readinessIssues: ResumeReviewIssue[];
};

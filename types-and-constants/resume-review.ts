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

export type ReviewLayout = Pick<
  CareerResume["layout"],
  | "paper"
  | "font"
  | "marginTop"
  | "marginBottom"
  | "marginLeft"
  | "marginRight"
  | "targetPages"
  | "fontSize"
  | "lineHeight"
  | "sectionGap"
  | "entryGap"
> & {
  dateFormat: NonNullable<CareerResume["layout"]["dateFormat"]>;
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
    /** Included entries with their own arrangement, which a section change skips. */
    separateEntryIds: string[];
  }[];
};

export type ReviewLayoutControl = {
  key: keyof ReviewLayout;
  group: string;
  label: string;
  description?: string;
} & (
  | {
      unit: string;
      min: number;
      max: number;
      increment: number;
      auto?: { value: string; label: string; description: string };
    }
  | { choices: Readonly<Record<string, string>>; scope?: "section" }
  /** Choices depend on the section kind and are listed with its value. */
  | { choicesBySection: true; scope: "section" }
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
  layoutReference?: readonly ReviewLayoutControl[];
  readinessIssues: ResumeReviewIssue[];
};

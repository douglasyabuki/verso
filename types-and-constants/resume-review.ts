import type { RichText } from "@/lib/career/wording";
import type {
  CareerResume,
  CareerSection,
  ResumeOutputIssue,
} from "@/types-and-constants/career";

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
  review: { id: string; pdfAvailable: boolean; profileIncluded: boolean };
  profile?: { fields: ReviewField[]; links: ReviewLink[] };
  summary?: {
    heading: ReviewWording & { printed: string };
    wording: ReviewWording;
  };
  content: ReviewSection[];
  additionalCareerDetails: ReviewAdditionalEntry[];
  layout: ReviewLayout;
  layoutReference: readonly ReviewLayoutControl[];
  readinessIssues: ResumeReviewIssue[];
};

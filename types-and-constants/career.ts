import type { z } from "zod";

import type {
  careerDocumentSchema,
  draftSchema,
  entrySchema,
  fieldSchema,
  sectionSchema,
} from "@/lib/career/model";

/** Validated workspace; the retired `starters` list is accepted only on input. */
export type CareerDocument = Omit<
  z.infer<typeof careerDocumentSchema>,
  "starters"
>;
export type CareerEntry = z.infer<typeof entrySchema>;
export type CareerField = z.infer<typeof fieldSchema>;
export type CareerLink = CareerEntry["links"][number];
export type CareerAchievement = CareerEntry["achievements"][number];
export type CareerEvidence = NonNullable<CareerEntry["evidence"]>[number];
export type CareerSection = z.infer<typeof sectionSchema>;
export type CareerDraft = z.infer<typeof draftSchema>;
/** One record of a combined Career update: an existing editing scope and its values. */
export type CareerUpdatePart = { scope: string; values: unknown };
export type CareerResume = CareerDocument["resumes"][number];

/** The one supported template and workspace content format. */
export const CAREER_TEMPLATE = "yabuki-reference@2.0.0";
export const EVIDENCE_DETAIL_KEYS = [
  "organization",
  "score",
  "issued",
  "links",
] as const;
export type EvidenceDetailKey = (typeof EVIDENCE_DETAIL_KEYS)[number];
export const EVIDENCE_DETAIL_LABELS: Record<EvidenceDetailKey, string> = {
  organization: "Issuer",
  score: "Score or result",
  issued: "Issue date",
  links: "Verification links",
};
export const SUMMARY_HEADING = "@summary-heading";
export const CURRENT_ROLE_WORDING = "@current-role-label";
export const CURRENT_ROLE_LABEL = "Current role label";
export const CURRENTLY_WORKING_LABEL = "Currently working here";
export const CREDENTIAL_CAPTIONS = [
  "@credential-issued",
  "@credential-expires",
] as const;

/** A resume's Han glyph forms: automatic from its tag, or one shipped form. */
export const HAN_FORM_SETTINGS = ["automatic", "sc", "tc", "jp", "kr"] as const;

export type ResumeOutputTarget = { destination: string; fieldId: string };

export type ResumeOutputIssue = {
  id: string;
  code:
    | "missing-resume"
    | "unverified-language"
    | "missing-wording"
    | "missing-heading"
    | "unsupported-text"
    | "invalid-link"
    | "invalid-draft";
  message: string;
  recordId: string;
  target?: ResumeOutputTarget;
  wordingTarget?: ResumeOutputTarget;
};

export type ResumeOutputAssessment = {
  ready: boolean;
  issues: ResumeOutputIssue[];
};
export const CAREER_FIELD_LABELS: Readonly<Record<string, string>> = {
  fullName: "Full name",
  email: "Email",
  phone: "Phone",
  city: "City",
  country: "Country",
  title: "Title",
  organization: "Organization",
  location: "Location",
  start: "Start date",
  end: "End date",
  degree: "Degree / qualification",
  institution: "Institution",
  url: "Website",
  level: "Proficiency",
  credential: "Credential ID",
  issued: "Issue date",
  expires: "Expiration date",
  score: "Score or result",
  fieldOfStudy: "Field of study",
  technologies: "Technologies",
};

export const RESUME_COLORS = [
  "indigo",
  "emerald",
  "amber",
  "rose",
  "sky",
  "violet",
] as const;

/** Workspace document and backup-file ceiling (UTF-8 bytes), sized to fit one
 * hosted request; real workspaces are typically around 100 KB. */
export const WORKSPACE_BYTES = 4 * 1024 * 1024;
/** Individual recovery draft ceiling, including baseline and metadata. */
export const DRAFT_BYTES = 8 * 1024 * 1024;
/** Recovery export/import file ceiling. */
export const RECOVERY_BYTES = 32 * 1024 * 1024;
/** File inputs for Verso's portable files, by extension or MIME type. */
export const JSON_FILES = ".json,application/json";
/** Total career entries across all sections. */
export const CAREER_ENTRY_LIMIT = 2_000;
/** Capacity of career records and values, shared by validation and AI instructions. */
export const CAREER_LIMITS = {
  sections: 100,
  entriesPerSection: 300,
  fieldsPerEntry: 30,
  detailsPerEntry: 100,
  linksPerOwner: 30,
  entryName: 500,
  detailName: 200,
  fact: 4_000,
  url: 4_000,
  wording: 20_000,
} as const;

/** Format a byte ceiling for messages, e.g. "4 MiB".
 * @param bytes Whole-MiB byte ceiling.
 * @returns {string} Human-readable MiB label.
 * @example mib(WORKSPACE_BYTES) // "4 MiB"
 */
export function mib(bytes: number): string {
  return `${bytes / (1024 * 1024)} MiB`;
}
export const SECTION_KINDS = [
  "experience",
  "education",
  "projects",
  "skills",
  "certifications",
  "languages",
  "custom",
] as const;
export const FIELD_TYPES = [
  "text",
  "date",
  "url",
  "email",
  "phone",
  "credential",
] as const;
export const BUILTIN_FIELDS = {
  experience: ["title", "organization", "location", "start", "end"],
  education: [
    "degree",
    "institution",
    "location",
    "start",
    "end",
    "fieldOfStudy",
  ],
  projects: ["title", "organization", "url", "start", "end", "technologies"],
  skills: ["title", "level"],
  certifications: [
    "title",
    "organization",
    "credential",
    "issued",
    "expires",
    "url",
    "score",
  ],
  languages: ["title", "level"],
  custom: ["title", "organization", "location", "start", "end", "url"],
} as const;

/** Built-in fields added after a kind first shipped. Entries saved earlier may omit
 * them; editors append the field identity when a value is first entered. */
export const LATER_FIELDS: Partial<
  Record<(typeof SECTION_KINDS)[number], readonly string[]>
> = {
  certifications: ["score"],
  education: ["fieldOfStudy"],
  projects: ["technologies"],
};

/** Maximum attached tests or certificates per language entry. */
export const EVIDENCE_LIMIT = 30;

export const VERIFIED_OUTPUT_LANGUAGES = ["en-US", "pt-BR"] as const;

export const CAREER_OUTPUT_CAPABILITIES: Record<
  string,
  {
    languageNumber: number;
    pageLabel: string;
    ofLabel: string;
    summaryLabel: string;
    labels: Record<string, string>;
  }
> = {
  "en-US": {
    languageNumber: 0,
    pageLabel: "Page",
    ofLabel: "of",
    summaryLabel: "About me",
    labels: {
      experience: "Experience",
      education: "Education",
      projects: "Projects",
      skills: "Skills",
      certifications: "Certifications",
      languages: "Languages",
    },
  },
  "pt-BR": {
    languageNumber: 1,
    pageLabel: "Página",
    ofLabel: "de",
    summaryLabel: "Sobre mim",
    labels: {
      experience: "Experiência",
      education: "Formação",
      projects: "Projetos",
      skills: "Competências",
      certifications: "Certificações",
      languages: "Idiomas",
    },
  },
};

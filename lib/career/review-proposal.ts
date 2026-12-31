import { z } from "zod";

import {
  type CareerChange,
  careerProposalRows,
} from "@/lib/career/career-proposal";
import { sameScope } from "@/lib/career/commit";
import {
  type ContentChange,
  contentProposalRows,
} from "@/lib/career/content-proposal";
import {
  isFocusedProposal,
  type OriginalReview,
  reviewLineSchema,
} from "@/lib/career/content-review";
import {
  LAYOUT_OPERATIONS,
  type LayoutChange,
  layoutProposalRows,
} from "@/lib/career/layout-proposal";
import {
  careerIdSchema,
  careerLanguageSchema,
  careerTextSchema,
  checkWordingReferences,
  wordingOverrideKeySchema,
} from "@/lib/career/model";
import {
  type ResumeContent,
  resumeSelectedIds,
  resumeWordingGroups,
  type ResumeWordingRow,
} from "@/lib/career/resumes";
import {
  type RichText,
  richTextSchema,
  sameWording,
  wordingText,
} from "@/lib/career/wording";
import {
  type CareerDocument,
  type CareerDraft,
  type CareerResume,
  CURRENT_ROLE_WORDING,
} from "@/types-and-constants/career";
import {
  DESIGN_DIMENSIONS,
  DESIGN_FINDINGS,
  DESIGN_VERDICTS,
} from "@/types-and-constants/resume-review";

export const REVIEW_PROPOSAL_BYTES = 4 * 1024 * 1024;
const EDIT_LIMIT = 200;
const sourceSchema = z.enum(["inherited", "custom"]);
const operations = [
  "replace",
  "customize",
  "useCareerWording",
  "include",
  "exclude",
  "move",
  ...LAYOUT_OPERATIONS,
] as const;
const areas = [
  "Wording",
  "Career details",
  "Content & order",
  "Layout",
] as const;

const envelope = z
  .strictObject({
    format: z.literal("verso.review-proposal"),
    schemaVersion: z.literal([1, 2]),
    resumeId: careerIdSchema,
    language: careerLanguageSchema.optional(),
    baseRevision: z.int().nonnegative(),
    reviewId: careerIdSchema,
    selectionContextId: careerIdSchema.optional(),
    edits: z.array(z.unknown()).max(EDIT_LIMIT),
    questions: z.array(careerTextSchema).optional(),
    // Read separately, so a mistake in them never blocks the edits.
    assessment: z.unknown().optional(),
    recommendations: z.unknown().optional(),
    checklist: z.unknown().optional(),
  })
  .refine(
    ({ schemaVersion, language, selectionContextId }) =>
      schemaVersion === 1 ||
      (language !== undefined && selectionContextId !== undefined),
  );
const dimension = z.enum(DESIGN_DIMENSIONS.map(({ id }) => id));
const findingSchema = z.object({
  type: z.enum(DESIGN_FINDINGS),
  text: careerTextSchema,
});
const dimensionSchema = z.object({
  dimension,
  verdict: z.enum(DESIGN_VERDICTS),
  /** What the pages show, and what should stay. */
  observation: careerTextSchema.min(1),
});
const recommendationSchema = z.object({
  dimension: dimension.optional().catch(undefined),
  location: careerTextSchema.optional(),
  problem: careerTextSchema.optional(),
  suggestion: careerTextSchema.min(1),
  reason: careerTextSchema.optional(),
});
const scalar = z.union([careerTextSchema, z.number(), z.boolean(), z.null()]);
const manualValue = z.union([
  richTextSchema,
  scalar,
  z.array(careerIdSchema).max(EDIT_LIMIT),
  z.array(reviewLineSchema).max(60),
  z
    .record(careerIdSchema, scalar)
    .refine((value) => Object.keys(value).length <= EDIT_LIMIT),
]);
const editSchema = z.strictObject({
  priority: careerTextSchema.optional(),
  area: careerTextSchema,
  operation: careerTextSchema,
  location: careerTextSchema.optional(),
  target: z.strictObject({
    sectionId: careerIdSchema.optional(),
    entryId: careerIdSchema.optional(),
    fieldId: wordingOverrideKeySchema.optional(),
    settingKey: careerIdSchema.optional(),
    /** Entry field of a field setting. */
    fieldKey: careerIdSchema.optional(),
    unit: careerTextSchema.optional(),
    property: careerIdSchema.optional(),
  }),
  before: manualValue,
  after: manualValue,
  beforeSource: sourceSchema.optional(),
  reason: careerTextSchema,
  /** What a Layout edit fixes and what it leaves alone, in the agent’s words. */
  problem: careerTextSchema.optional(),
  improvement: careerTextSchema.optional(),
  effective: careerTextSchema.optional(),
  overrides: careerTextSchema.optional(),
  /** Layout test that rendered exactly this change. */
  testId: careerIdSchema.optional(),
  manual: z.boolean().optional(),
});

export type ProposalEdit = z.infer<typeof editSchema>;
type Source = z.infer<typeof sourceSchema>;
type Wording = { source: Source; value: RichText };
type Target = {
  row: ResumeWordingRow;
  location: string;
  sectionId?: string;
  entryId?: string;
};

type DesignFinding = z.infer<typeof findingSchema>;
/** The agent's design review, which informs the user and changes nothing. */
export type DesignReview = {
  summary?: string;
  /** Assessed dimensions, at most one of each. */
  dimensions: (z.infer<typeof dimensionSchema> & {
    findings: DesignFinding[];
  })[];
  /** Ideas Verso has no control for. */
  recommendations: z.infer<typeof recommendationSchema>[];
  /** What to check in the final PDF. */
  checklist: string[];
  /** Parts left out because they were incomplete or unknown. */
  unreadable: number;
};

export type ReviewProposal = Omit<
  z.infer<typeof envelope>,
  "edits" | "assessment" | "recommendations" | "checklist"
> & {
  edits: ({ edit: ProposalEdit } | { error: string; location?: string })[];
  /** Missing when the agent sent no assessment, recommendations, or checklist. */
  design?: DesignReview;
};

/** What one Layout change does, computed by Verso. */
export type LayoutConsequences = {
  /** Where it applies, such as "Whole resume". */
  scope: string;
  changes: {
    property: "size" | "weight" | "color" | "align";
    before: string | number;
    after: string | number;
    elements: string[];
  }[];
  /** Elements that would follow the setting but keep a style of their own. */
  keeps: string[];
  /** The custom style it changes, removes, or replaces. */
  replaces?: string;
};

/** Change to a custom style, exactly as shown when the user accepts it. */
export type LayoutConfirmation = { layout: LayoutConsequences };

type WordingConfirmation = {
  saved: Wording;
  proposed: Wording;
  inherited?: RichText;
};

export type ProposalRow = {
  index: number;
  location: string;
  status:
    | "eligible"
    | "manual"
    | "malformed"
    | "mismatch"
    | "stale"
    | "applied"
    | "local"
    /** The area was not part of the review. */
    | "outside";
  message?: string;
  edit?: ProposalEdit;
  target?: Target;
  saved?: Wording;
  draft?: Wording;
  proposed?: Wording;
  /** Verified Content & order change. */
  change?: ContentChange;
  /** Verified Layout change. */
  layout?: LayoutChange;
  /** Verified shared Career details change. */
  career?: CareerChange;
  /** Readable Content & order or Layout values. Content & order gives the saved
   * value only when it changed; Layout gives a draft value only when it differs. */
  selection?: {
    original: string;
    saved?: string;
    draft?: string;
    proposed: string;
  };
  /** What an eligible Layout change does. */
  consequences?: LayoutConsequences;
  /** Layout test that rendered this change, with how many others it made. */
  tested?: { id: string; pages: number; others: number };
  /** Replaces something the user customized, so it needs its own approval. */
  confirmation?: WordingConfirmation | LayoutConfirmation;
};

export type ProposalConfirmations = Record<
  number,
  NonNullable<ProposalRow["confirmation"]>
>;

/** Read the parts of a proposal that only inform, keeping every usable one.
 * @param value Parsed envelope with unchecked parts.
 * @returns {DesignReview | undefined} Readable parts with a count of the others, or undefined when the proposal has none.
 * @example readDesign({ checklist: ["Check the dates."] })?.checklist
 */
function readDesign({
  assessment,
  recommendations,
  checklist,
}: Pick<
  z.infer<typeof envelope>,
  "assessment" | "recommendations" | "checklist"
>): DesignReview | undefined {
  if ([assessment, recommendations, checklist].every((part) => part == null))
    return undefined;
  let unreadable = 0;
  const list = <T>(value: unknown, schema: z.ZodType<T>): T[] => {
    if (value == null) return [];
    if (!Array.isArray(value)) {
      unreadable++;
      return [];
    }
    if (value.length > EDIT_LIMIT) unreadable += value.length - EDIT_LIMIT;
    return value.slice(0, EDIT_LIMIT).flatMap((item) => {
      const parsed = schema.safeParse(item);
      if (!parsed.success) unreadable++;
      return parsed.success ? [parsed.data] : [];
    });
  };
  const parts = z
    .object({
      summary: careerTextSchema.optional().catch(undefined),
      dimensions: z.unknown().optional(),
    })
    .safeParse(assessment ?? {});
  if (!parts.success) unreadable++;
  const seen = new Set<string>();
  return {
    ...(parts.data?.summary && { summary: parts.data.summary }),
    dimensions: list(
      parts.data?.dimensions,
      dimensionSchema.extend({ findings: z.unknown().optional() }),
    ).flatMap(({ findings, ...item }) => {
      if (seen.has(item.dimension)) {
        unreadable++;
        return [];
      }
      seen.add(item.dimension);
      return [{ ...item, findings: list(findings, findingSchema) }];
    }),
    recommendations: list(recommendations, recommendationSchema),
    checklist: list(checklist, careerTextSchema.min(1)),
    unreadable,
  };
}

/** Read one local proposal after enforcing its byte limit.
 * @param file File chosen by the user.
 * @param resumeId Resume chosen in the editor.
 * @returns The parsed proposal or a user-facing error.
 * @example await readReviewProposal(file, "software_engineer")
 */
export async function readReviewProposal(
  file: Pick<File, "size" | "text">,
  resumeId: string,
): Promise<ReviewProposal | string> {
  if (file.size > REVIEW_PROPOSAL_BYTES)
    return "Choose a review proposal of 4 MiB or less.";
  try {
    return parseReviewProposal(await file.text(), resumeId);
  } catch {
    return "The file could not be read.";
  }
}

/** Read one pasted proposal, accepting a single Markdown code fence around it.
 * @param text Text pasted from the agent's reply.
 * @param resumeId Resume chosen in the editor.
 * @returns {ReviewProposal | string} The parsed proposal or a user-facing error.
 * @example readPastedProposal("```json\n{…}\n```", "software_engineer")
 */
export function readPastedProposal(
  text: string,
  resumeId: string,
): ReviewProposal | string {
  if (new TextEncoder().encode(text).length > REVIEW_PROPOSAL_BYTES)
    return "Paste a review proposal of 4 MiB or less.";
  const fenced = /^(`{3,})[^\n`]*\n([\s\S]*)\n\1$/.exec(text.trim());
  return parseReviewProposal(fenced ? fenced[2] : text, resumeId);
}

/** Parse a standalone proposal, keeping bounded row errors beside valid edits.
 * @param json Local file text.
 * @param resumeId Resume chosen in the editor.
 * @returns The parsed proposal or an envelope error that blocks the entire file.
 * @example parseReviewProposal(fileText, "software_engineer")
 */
export function parseReviewProposal(
  json: string,
  resumeId: string,
): ReviewProposal | string {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return "This is not valid JSON. Add only the proposal, without other text.";
  }
  if (
    value &&
    typeof value === "object" &&
    "edits" in value &&
    Array.isArray(value.edits) &&
    value.edits.length > EDIT_LIMIT
  )
    return "A review proposal may contain at most 200 edits.";
  if (
    value &&
    typeof value === "object" &&
    "format" in value &&
    value.format === "verso.review-proposal" &&
    "schemaVersion" in value &&
    value.schemaVersion !== 1 &&
    value.schemaVersion !== 2
  )
    return "This review proposal version is unsupported.";
  const result = envelope.safeParse(value);
  if (!result.success)
    return "Choose a standalone Verso review proposal with a valid identity, language, and edits.";
  if (result.data.resumeId !== resumeId)
    return "This proposal is for a different resume.";
  const { assessment, recommendations, checklist, ...identity } = result.data;
  const design = readDesign({ assessment, recommendations, checklist });
  return {
    ...identity,
    ...(design && { design }),
    edits: result.data.edits.map((raw) => {
      const parsed = editSchema.safeParse(raw);
      if (parsed.success) return { edit: parsed.data };
      const location = careerTextSchema.safeParse(
        raw && typeof raw === "object" && "location" in raw
          ? raw.location
          : undefined,
      );
      return {
        error: "This edit has a missing, invalid, or oversized value.",
        ...(location.success && { location: location.data }),
      };
    }),
  };
}

/** Read the value and source shown by the Wording editor.
 * @param row Resolved editor row and its inherited value.
 * @param overrides Overrides from the saved resume or draft.
 * @returns The custom value for an owned key, including blanks, or inherited wording.
 * @example currentWording(row, resume.overrides)
 */
function currentWording(
  row: ResumeWordingRow,
  overrides: CareerResume["overrides"],
): Wording {
  return Object.hasOwn(overrides, row.id)
    ? { source: "custom", value: overrides[row.id] }
    : { source: "inherited", value: row.shared };
}

/** Evidence and the optional live drafts used to verify edits outside Wording. */
export type ContentReview = {
  original: OriginalReview | null;
  /** Active Content & order draft with its starting selection. */
  draft?: ResumeContent;
  baseline?: ResumeContent;
  /** Active edited draft, used when it saves this resume's Layout or Career details. */
  open?: Pick<CareerDraft, "scope" | "values" | "baseline">;
};

/** Resolve proposal rows against the saved resume and the optional live drafts.
 * @param proposal Validated envelope with independent row results.
 * @param document Current saved workspace.
 * @param resume Current saved resume identified by the proposal.
 * @param draft Overrides in the active Wording draft, if open.
 * @param baseline Saved overrides that the active draft started from.
 * @param content Matching original review and the other active drafts, if available.
 * @returns Rows in file order, with trusted locations, source-aware status, and required confirmations.
 * @example reviewProposalRows(proposal, document, resume)
 */
export function reviewProposalRows(
  proposal: ReviewProposal,
  document: CareerDocument,
  resume: CareerResume,
  draft?: CareerResume["overrides"],
  baseline?: CareerResume["overrides"],
  content?: ContentReview,
): ProposalRow[] {
  const original = content?.original ?? null;
  const open = content?.open;
  const focused = isFocusedProposal(proposal);
  const covers = (area: string) =>
    !focused || original?.review.areas?.some((item) => item === area);
  const editsFor = (
    area: (typeof areas)[number],
    accepted?: readonly string[],
  ) =>
    proposal.edits.flatMap((item, index) =>
      "edit" in item &&
      item.edit.area === area &&
      covers(area) &&
      (!accepted || accepted.includes(item.edit.operation))
        ? [{ index, edit: item.edit }]
        : [],
    );
  const verifiedRows = new Map(
    [
      ...contentProposalRows(
        editsFor("Content & order"),
        original,
        document,
        resume,
        content?.draft,
        content?.baseline,
      ),
      ...layoutProposalRows(
        editsFor("Layout", LAYOUT_OPERATIONS),
        original,
        document,
        resume,
        open?.scope === `resume-layout/${resume.id}` ? open : undefined,
      ),
      ...careerProposalRows(
        editsFor("Career details", ["replace"]),
        original,
        document,
        resume.language,
        open,
      ),
    ].map((row) => [row.index, row]),
  );
  const targets = new Map<string, Target>();
  const groups = resumeWordingGroups(document, resume);
  const currentRole = groups.some((group) => group.id === "experience-dates");
  const selected = currentRole
    ? resumeSelectedIds(document, resume)
    : undefined;
  const roleIncluded = document.sections.some(
    ({ kind, entries }) =>
      kind === "experience" &&
      entries.some(
        (entry) =>
          entry.ongoing &&
          entry.fields.some(
            ({ key, id }) => key === "end" && selected?.has(id),
          ),
      ),
  );
  for (const group of groups) {
    const entryLabels = new Map(
      group.entries.map(({ id, label }) => [id, label]),
    );
    for (const row of [
      ...group.rows,
      ...group.entries.flatMap(({ rows }) => rows),
    ]) {
      targets.set(row.id, {
        row:
          row.id === CURRENT_ROLE_WORDING
            ? { ...row, included: roleIncluded }
            : row,
        location: [
          "Wording",
          group.label,
          group.id === "headings"
            ? row.label
            : entryLabels.get(row.entryId ?? ""),
          group.id !== "headings" && row.shortLabel,
        ]
          .filter(Boolean)
          .join(" › "),
        sectionId:
          row.owner === "profile" ||
          row.owner === "summary" ||
          row.owner === "resume"
            ? undefined
            : row.groupId,
        entryId: row.entryId,
      });
    }
  }
  const sharedFacts = new Set<string>();
  const links = new Map<string, string>();
  for (const owner of [
    document.profile,
    ...document.sections.flatMap(({ entries }) => entries),
  ]) {
    for (const field of owner.fields) {
      if (field.type === "url") links.set(field.id, field.fact);
      if (field.type !== "text") sharedFacts.add(field.id);
    }
    for (const link of owner.links) links.set(link.id, link.url);
  }
  return proposal.edits.map((item, index): ProposalRow => {
    if ("error" in item)
      return {
        index,
        location: item.location || `Suggestion ${index + 1}`,
        status: "malformed",
        message: item.error,
      };
    const { edit } = item;
    const { area, operation, target: ids } = edit;
    const hint = edit.location || area;
    if (
      !areas.some((value) => value === area) ||
      !operations.some((value) => value === operation)
    )
      return {
        index,
        edit,
        location: hint,
        status: "manual",
        message: "Unsupported area or operation.",
      };
    if (focused && !covers(area)) {
      const [status, message] =
        area === "Career details"
          ? ([
              "manual",
              "This review covers one resume. If the correction is right, make it in Career details.",
            ] as const)
          : original
            ? ([
                "outside",
                `This review did not include ${area}. Start a new review to get suggestions for it.`,
              ] as const)
            : ([
                "manual",
                "Add the matching Original review JSON to stage this suggestion.",
              ] as const);
      return { index, edit, location: hint, status, message };
    }
    const verifiedRow = verifiedRows.get(index);
    if (verifiedRow) return verifiedRow;
    if (
      area !== "Wording" ||
      !["replace", "customize", "useCareerWording"].includes(operation)
    )
      return {
        index,
        edit,
        location: hint,
        status: "manual",
        message: `Review this recommendation in ${area}.`,
      };
    const id = ids.fieldId ?? "";
    const target = targets.get(id);
    const saved = target && currentWording(target.row, resume.overrides);
    const inDraft = target && draft && currentWording(target.row, draft);
    const row = {
      index,
      edit,
      target,
      location: target?.location ?? hint,
      saved,
      draft: sameScope(saved, inDraft) ? undefined : inDraft,
    };
    if (
      links.has(id) &&
      (sharedFacts.has(id) ||
        ["url", "href", "destination"].includes(ids.property ?? "") ||
        (links.get(id) &&
          edit.before === links.get(id) &&
          edit.before !== saved?.value))
    )
      return {
        ...row,
        location: hint,
        status: "manual",
        message:
          "Link destinations are shared facts. Edit them in Career details.",
      };
    if (!target || !saved) {
      const message = sharedFacts.has(id)
        ? "This field is a shared fact. Edit it in Career details."
        : id
          ? "This Wording field is unavailable or was deleted."
          : "A Wording field ID is required.";
      return { ...row, status: id ? "manual" : "malformed", message };
    }
    const roleContext =
      id === CURRENT_ROLE_WORDING &&
      document.sections.some(
        (section) =>
          section.kind === "experience" &&
          (!ids.sectionId || section.id === ids.sectionId) &&
          section.entries.some(
            (entry) =>
              entry.ongoing && (!ids.entryId || entry.id === ids.entryId),
          ),
      );
    if (
      !roleContext &&
      ((ids.sectionId !== undefined && ids.sectionId !== target.sectionId) ||
        (ids.entryId !== undefined && ids.entryId !== target.entryId))
    )
      return {
        ...row,
        location: hint,
        status: "manual",
        message:
          "The supplied section or entry ID does not own this Wording field.",
      };

    const before = richTextSchema.safeParse(edit.before);
    const after = richTextSchema.safeParse(edit.after);
    if (!before.success || !after.success)
      return {
        ...row,
        status: "malformed",
        message: "Use valid plain or rich wording for both values.",
      };
    let formatIssue: string | undefined;
    checkWordingReferences(
      { [id]: before.data },
      () => (target.row.rich ? "rich" : "plain"),
      (message) => {
        formatIssue = message;
      },
    );
    checkWordingReferences(
      { [id]: after.data },
      () => (target.row.rich ? "rich" : "plain"),
      (message) => {
        formatIssue = message;
      },
    );
    if (formatIssue) return { ...row, status: "manual", message: formatIssue };
    const inherited =
      operation === "useCareerWording" ||
      (id === CURRENT_ROLE_WORDING && after.data === "");
    const proposed: Wording = {
      source: inherited ? "inherited" : "custom",
      value: after.data,
    };
    const values = { ...row, proposed };
    const applied =
      saved.source === proposed.source &&
      sameWording(saved.value, proposed.value);
    if (edit.manual)
      return {
        ...values,
        status: "manual",
        message:
          "The review file marked this recommendation for manual application.",
      };
    if (edit.beforeSource && edit.beforeSource !== saved.source)
      return {
        ...values,
        status: "stale",
        message: applied
          ? "The saved wording source changed. The requested result is already present."
          : "The saved wording source changed.",
      };
    if (inherited && !sameWording(after.data, target.row.shared))
      return {
        ...values,
        status: "stale",
        message:
          "The proposed inherited wording differs from the current inherited value.",
      };
    if (applied)
      return {
        ...values,
        status: "applied",
        message: "The saved source and wording already match.",
      };
    if (
      typeof before.data === "string" &&
      Array.isArray(saved.value) &&
      before.data === wordingText(saved.value) &&
      !sameWording(before.data, saved.value)
    )
      return {
        ...values,
        status: "manual",
        message:
          "The original formatting or inline links could not be verified from the plain quote.",
      };
    if (!sameWording(before.data, saved.value))
      return {
        ...values,
        status: "stale",
        message: "The saved wording changed.",
      };
    if (
      draft &&
      baseline &&
      !sameScope(currentWording(target.row, baseline), inDraft)
    )
      return {
        ...values,
        status: "local",
        message:
          "This field has a local Wording edit. Review it in the editor.",
      };
    return {
      ...values,
      status: "eligible",
      ...(!edit.beforeSource &&
        saved.source === "custom" && {
          confirmation: {
            saved,
            proposed,
            ...(inherited && { inherited: target.row.shared }),
          },
        }),
    };
  });
}

/** Merge an unchanged, confirmed batch into the most recent Wording override map.
 * @param overrides Live draft values to preserve.
 * @param reviewed Selected rows as displayed when staging started.
 * @param current Revalidated rows from the current workspace and draft.
 * @param confirmations Explicitly accepted legacy override changes, indexed by suggestion.
 * @returns The complete updated override map, or null when any row changed or repeats a target.
 * @example buildProposalPatch(draft, selectedRows, currentRows)
 */
export function buildProposalPatch(
  overrides: CareerResume["overrides"],
  reviewed: ProposalRow[],
  current: ProposalRow[],
  confirmations: ProposalConfirmations = {},
): CareerResume["overrides"] | null {
  const next = new Map(Object.entries(overrides));
  const edited = new Set<string>();
  if (!reviewed.length) return null;
  for (const expected of reviewed) {
    const row = current[expected.index];
    const id = row?.target?.row.id;
    if (
      !id ||
      !row.proposed ||
      row.status !== "eligible" ||
      edited.has(id) ||
      !sameScope(expected, row) ||
      (row.confirmation &&
        !sameScope(row.confirmation, confirmations[row.index]))
    )
      return null;
    edited.add(id);
    if (row.proposed.source === "custom") next.set(id, row.proposed.value);
    else next.delete(id);
  }
  return Object.fromEntries(next);
}

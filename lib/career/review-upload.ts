import { z } from "zod";

import { reviewSelectionSchema } from "@/lib/career/content-review";
import {
  arrangementChoices,
  ENTRY_BLOCKS,
  ENTRY_KEEP_MODES,
  entryFieldKeys,
} from "@/lib/career/entry-layout";
import {
  careerIdSchema,
  careerLanguageSchema,
  layoutSchema,
  wordingOverrideKeySchema,
} from "@/lib/career/model";
import { canonicalJson } from "@/lib/career/output";
import {
  exportResumeReview,
  prepareResumeReview,
  reviewsText,
} from "@/lib/career/resume-review";
import { reviewLayoutReference } from "@/lib/career/review-layout";
import { richTextSchema } from "@/lib/career/wording";
import {
  CAREER_TEMPLATE,
  type CareerDocument,
  SECTION_KINDS,
} from "@/types-and-constants/career";
import { DATE_FORMATS } from "@/types-and-constants/layout";
import {
  LAYOUT_TEST_LIMITS,
  type LayoutTestChange,
  type ResumeReviewExport,
  REVIEW_AREAS,
} from "@/types-and-constants/resume-review";

const text = z.string().max(20_000);
const url = z.string().max(4000);
const count = z.int().nonnegative();
const wordingShape = {
  id: wordingOverrideKeySchema,
  label: text,
  shared: richTextSchema,
  override: richTextSchema.optional(),
  effective: richTextSchema.optional(),
  selectionId: careerIdSchema.optional(),
};
const wording = z.strictObject(wordingShape);
const heading = z.strictObject({ ...wordingShape, printed: text });
const fields = z.array(
  z.union([
    wording,
    z.strictObject({ id: careerIdSchema, label: text, fact: text }),
  ]),
);
const links = z.array(z.strictObject({ ...wordingShape, url }));
const entryShape = {
  entryId: careerIdSchema,
  label: text,
  ongoing: z.literal(true).optional(),
  fields,
  achievements: z.array(wording),
  links,
  evidence: z
    .array(
      z.strictObject({
        attachmentId: careerIdSchema,
        sectionId: careerIdSchema,
        sectionLabel: text,
        entryId: careerIdSchema,
        label: text,
        fields,
        links,
      }),
    )
    .optional(),
};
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
} = layoutSchema.shape;

const lineKeys = z
  .array(z.enum([...new Set(SECTION_KINDS.flatMap(entryFieldKeys))]))
  .min(1);
/** Only known field keys, so test results cannot carry free text. */
const lines = z
  .array(
    z.union([
      z.strictObject({ block: z.enum(ENTRY_BLOCKS) }),
      z.strictObject({
        start: lineKeys.optional(),
        end: lineKeys.optional(),
        centered: z.literal(true).optional(),
      }),
    ]),
  )
  .max(60);
const settings = {
  marginTop,
  marginBottom,
  marginLeft,
  marginRight,
  fontSize,
  lineHeight,
  sectionGap,
  entryGap,
  paper,
  font,
  dateFormat: z.enum(DATE_FORMATS),
} as const;
const testChange: z.ZodType<LayoutTestChange> = z.union([
  ...Object.entries(settings).map(([settingKey, value]) =>
    z.strictObject({
      settingKey: z.literal(settingKey as keyof typeof settings),
      value,
    }),
  ),
  z.strictObject({
    settingKey: z.literal("pageBreaks"),
    sectionId: careerIdSchema,
    value: z.enum(["automatic", ...ENTRY_KEEP_MODES]),
  }),
  z.strictObject({
    settingKey: z.literal("arrangements"),
    sectionId: careerIdSchema,
    value: z.union([careerIdSchema, lines]),
  }),
]);
const pageNumber = z.int().min(1).max(500);
const millimeters = z.int().min(0).max(1_000);
const layoutTests = z.strictObject({
  current: z.strictObject({
    spaceLeftMm: z.array(millimeters).min(1).max(500),
    sections: z.array(
      z.strictObject({
        sectionId: careerIdSchema,
        startPage: pageNumber,
        startMm: millimeters,
        endPage: pageNumber,
        endMm: millimeters,
      }),
    ),
  }),
  tests: z
    .array(
      z.strictObject({
        changes: z.array(testChange).min(1).max(LAYOUT_TEST_LIMITS.changes),
        pages: pageNumber,
        lastPageSpaceMm: millimeters,
        splitSectionIds: z.array(careerIdSchema),
      }),
    )
    .max(LAYOUT_TEST_LIMITS.tests),
  untested: z.int().min(0).max(LAYOUT_TEST_LIMITS.tests),
});

/** Complete export a review link may publish. Unlike the importer, which reads
 * older files leniently, this rejects missing parts and any unknown property. */
const reviewUploadSchema: z.ZodType<ResumeReviewExport> = z.strictObject({
  format: z.literal("verso.resume-review"),
  schemaVersion: z.literal(1),
  resume: z.strictObject({
    id: careerIdSchema,
    name: text,
    language: careerLanguageSchema,
    template: z.literal(CAREER_TEMPLATE),
    revision: count,
  }),
  review: z.strictObject({
    id: careerIdSchema,
    selectionContextId: careerIdSchema,
    pdfAvailable: z.boolean(),
    profileIncluded: z.boolean(),
    areas: z.array(z.enum(REVIEW_AREAS)).min(1),
  }),
  profile: z.strictObject({ fields, links }).optional(),
  summary: z.strictObject({ heading, wording }).optional(),
  content: z.array(
    z.strictObject({
      sectionId: careerIdSchema,
      kind: z.enum(SECTION_KINDS),
      label: text,
      heading,
      entries: z.array(z.strictObject(entryShape)),
    }),
  ),
  selection: reviewSelectionSchema.strict(),
  additionalCareerDetails: z.array(
    z.strictObject({
      ...entryShape,
      sectionId: careerIdSchema,
      sectionLabel: text,
      includedInResume: z.literal(false),
    }),
  ),
  layout: z
    .strictObject({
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
      dateFormat: z.enum(DATE_FORMATS),
      pageBreaks: z.array(
        z.strictObject({
          sectionId: careerIdSchema,
          label: text,
          value: z.enum(["automatic", "entries", "section"]),
        }),
      ),
      arrangements: z.array(
        z.strictObject({
          sectionId: careerIdSchema,
          label: text,
          value: careerIdSchema,
          choices: z.record(careerIdSchema, text),
          lines,
          separateEntryIds: z.array(careerIdSchema),
        }),
      ),
    })
    .optional(),
  // The reference is fixed text, so only this release's own copy is accepted.
  layoutReference: z
    .custom<ResumeReviewExport["layoutReference"]>(
      (value) =>
        Array.isArray(value) &&
        canonicalJson(value) === canonicalJson(reviewLayoutReference),
    )
    .optional(),
  layoutTests: layoutTests.optional(),
  readinessIssues: z.array(
    z.strictObject({
      code: z.enum([
        "missing-resume",
        "unverified-language",
        "missing-wording",
        "missing-heading",
        "unsupported-text",
        "invalid-link",
        "invalid-draft",
      ]),
      label: text,
      fieldId: wordingOverrideKeySchema.optional(),
      area: z.enum(["Wording", "Career details"]).optional(),
    }),
  ),
});

/** Check that test results name each reviewed section at most once and nothing else.
 * @param tests Structurally valid results.
 * @param content Reviewed sections.
 * @returns {boolean} False when a section is unknown or repeated, or an arrangement is not one its kind offers.
 * @example testedSections(review.layoutTests, review.content)
 */
function testedSections(
  { current, tests }: NonNullable<ResumeReviewExport["layoutTests"]>,
  content: ResumeReviewExport["content"],
): boolean {
  const kinds = new Map(
    content.map(({ sectionId, kind }) => [sectionId, kind]),
  );
  const listed = (ids: string[]) =>
    new Set(ids).size === ids.length && ids.every((id) => kinds.has(id));
  return (
    listed(current.sections.map(({ sectionId }) => sectionId)) &&
    tests.every(
      ({ changes, splitSectionIds }) =>
        listed(splitSectionIds) &&
        changes.every(({ settingKey, sectionId, value }) => {
          if (sectionId === undefined) return true;
          const kind = kinds.get(sectionId);
          return (
            kind !== undefined &&
            (settingKey !== "arrangements" ||
              typeof value !== "string" ||
              Object.hasOwn(arrangementChoices(kind), value))
          );
        }),
    )
  );
}

/** Check that a review shares what its areas need and nothing else. This holds at
 * every revision, including older ones the server can no longer export again.
 * @param review Structurally valid upload.
 * @returns {boolean} False when areas repeat or are out of order, or when a part is missing or does not belong.
 * @example scopedReview(parsed.data)
 */
function scopedReview({
  review: { areas, pdfAvailable, profileIncluded },
  profile,
  summary,
  content,
  selection,
  additionalCareerDetails,
  layout,
  layoutReference,
  layoutTests,
}: ResumeReviewExport): boolean {
  const listed = REVIEW_AREAS.filter((area) => areas.includes(area));
  const visual = areas.includes("Layout");
  const empty = (owner: { fields: unknown[]; links: unknown[] }) =>
    !owner.fields.length && !owner.links.length;
  return (
    canonicalJson(listed) === canonicalJson(areas) &&
    profileIncluded === !!profile &&
    visual === !!layout &&
    visual === !!layoutReference &&
    (!layoutTests || (visual && testedSections(layoutTests, content))) &&
    (!visual || pdfAvailable) &&
    (areas.includes("Content & order") ||
      (!selection.states.length && !selection.orders.length)) &&
    (reviewsText(areas) ||
      (!profile &&
        !summary &&
        !additionalCareerDetails.length &&
        content.every(({ entries }) =>
          entries.every(
            (entry) =>
              empty(entry) &&
              !entry.achievements.length &&
              (entry.evidence ?? []).every(empty),
          ),
        )))
  );
}

/** Validate the complete review JSON of a link upload.
 * @param json Uploaded text.
 * @returns {ResumeReviewExport | null} The export, or null when any part is missing, unknown or malformed.
 * @example const review = parseReviewUpload(text)
 */
export function parseReviewUpload(json: string): ResumeReviewExport | null {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return null;
  }
  const parsed = reviewUploadSchema.safeParse(value);
  return parsed.success && scopedReview(parsed.data) ? parsed.data : null;
}

/** Check a review against the saved document it names by exporting it again.
 * Readiness issues and layout tests are ignored because only the browser renders.
 * @param document Saved content at the reviewed revision.
 * @param review Validated upload.
 * @returns {boolean} True when everything else equals Verso's own export with the same choices.
 * @example sameReviewExport(head.document, review)
 */
export function sameReviewExport(
  document: CareerDocument,
  review: ResumeReviewExport,
): boolean {
  const { resume, additionalCareerDetails } = review;
  const base = prepareResumeReview(document, resume.id, resume.revision);
  if (!base) return false;
  const { id, profileIncluded, pdfAvailable, selectionContextId, areas } =
    review.review;
  const expected = exportResumeReview(
    base,
    resume.revision,
    id,
    new Set(additionalCareerDetails.map(({ entryId }) => entryId)),
    profileIncluded,
    pdfAvailable,
    selectionContextId,
    areas,
  );
  const comparable = (value: ResumeReviewExport) =>
    canonicalJson(
      JSON.parse(
        JSON.stringify({
          ...value,
          readinessIssues: null,
          layoutTests: undefined,
        }),
      ),
    );
  return comparable(expected) === comparable(review);
}

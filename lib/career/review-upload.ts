import { z } from "zod";

import { reviewSelectionSchema } from "@/lib/career/content-review";
import {
  ENTRY_BLOCKS,
  ENTRY_KEEP_MODES,
  ENTRY_STYLES,
  entryFieldKeys,
  fieldColorSchema,
  linkGapSchema,
} from "@/lib/career/entry-layout";
import { templateDimensionDisplay } from "@/lib/career/layout-display";
import { acceptedLayoutValue } from "@/lib/career/layout-proposal";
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
import { styleElementId } from "@/lib/career/review-styles";
import {
  reviewGlobalKeys,
  reviewLayoutReference,
  reviewTemplate,
} from "@/lib/career/review-template";
import { richTextSchema } from "@/lib/career/wording";
import { type HexColor, isHexColor } from "@/lib/output/colors";
import {
  CAREER_TEMPLATE,
  type CareerDocument,
  SECTION_KINDS,
} from "@/types-and-constants/career";
import {
  appLayoutDefaults,
  automaticLayoutKeys,
} from "@/types-and-constants/layout";
import { fontWeights } from "@/types-and-constants/output";
import {
  LAYOUT_TEST_CATEGORIES,
  LAYOUT_TEST_LIMITS,
  type LayoutTestChange,
  type ResumeReviewExport,
  REVIEW_AREAS,
  type ReviewGlobalKey,
  type ReviewLayout,
  type ReviewLayoutKey,
  type ReviewTemplate,
  STYLE_ELEMENTS,
  STYLE_SOURCES,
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
const sectionLineKeys = [...new Set(SECTION_KINDS.flatMap(entryFieldKeys))];
const fieldKey = z.enum(sectionLineKeys);
const lineKeys = z.array(fieldKey).min(1);
/** Only known field keys, so layout data cannot carry free text. */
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
const fieldStyles = z.partialRecord(fieldKey, z.enum(ENTRY_STYLES));
const hexColor = z.custom<HexColor>(isHexColor);
const weight = z.enum(fontWeights);
const settingKey = z.enum(
  reviewLayoutReference.map(({ key }) => key) as [ReviewLayoutKey],
);
const globalKey = z.enum(reviewGlobalKeys as [ReviewGlobalKey]);
const globalShape = Object.fromEntries(
  reviewGlobalKeys.map((key) => {
    const schema = layoutSchema.shape[key] as z.ZodType;
    return [key, schema instanceof z.ZodOptional ? schema.unwrap() : schema];
  }),
);
const layout = z.strictObject({
  ...globalShape,
  pageBreaks: z.array(
    z.strictObject({
      sectionId: careerIdSchema,
      label: text,
      value: z.enum(["automatic", ...ENTRY_KEEP_MODES]),
    }),
  ),
  arrangements: z.array(
    z.strictObject({
      sectionId: careerIdSchema,
      label: text,
      value: careerIdSchema,
      choices: z.record(careerIdSchema, text),
      lines,
      fieldStyles,
      separateEntryIds: z.array(careerIdSchema),
    }),
  ),
  entryArrangements: z.array(
    z.strictObject({
      sectionId: careerIdSchema,
      entryId: careerIdSchema,
      lines,
      fieldStyles,
    }),
  ),
  fieldOverrides: z.array(
    z.strictObject({
      settingKey: z.enum(["fieldColor", "fieldWeight"]),
      sectionId: careerIdSchema,
      entryId: careerIdSchema.optional(),
      fieldKey,
      value: z.union([fieldColorSchema, weight]),
    }),
  ),
  links: z.array(
    z.strictObject({
      sectionId: careerIdSchema,
      linkIcons: z.enum(["on", "off"]),
      linkArrangement: z.enum(["stacked", "side-by-side"]),
      linkGap: z.union([z.literal("template-default"), linkGapSchema]),
    }),
  ),
  // Settings come from a list, so their types are known only here.
}) as unknown as z.ZodType<ReviewLayout>;

const styleProperty = z.strictObject({
  value: z.union([z.number(), weight, hexColor]),
  source: z.enum(STYLE_SOURCES),
  settingKey: settingKey.optional(),
  inherited: z.union([z.number(), weight, hexColor]).optional(),
  contrast: z.number().min(1).max(21).optional(),
  gray: hexColor.optional(),
});
const elementId = z.string().max(400);
const styles = z
  .strictObject({
    elements: z.array(
      z.strictObject({
        id: elementId,
        element: z.enum(STYLE_ELEMENTS),
        sectionId: careerIdSchema.optional(),
        entryId: careerIdSchema.optional(),
        fieldKey: fieldKey.optional(),
        style: z.enum(ENTRY_STYLES).optional(),
        align: z.enum(["start", "center", "end"]).optional(),
        size: styleProperty.optional(),
        weight: styleProperty.optional(),
        color: styleProperty.optional(),
      }),
    ),
    reach: z.array(
      z.strictObject({
        settingKey: globalKey,
        affects: z.array(elementId),
        keeps: z.array(elementId),
      }),
    ),
    automatic: z.record(z.string(), z.union([z.number(), z.string()])),
  })
  .refine(({ elements, reach, automatic }) => {
    const ids = new Set(elements.map(({ id }) => id));
    return (
      ids.size === elements.length &&
      elements.every((element) => element.id === styleElementId(element)) &&
      reach.every(({ affects, keeps }) =>
        [...affects, ...keeps].every((id) => ids.has(id)),
      ) &&
      Object.entries(automatic).every(
        ([key, value]) =>
          automaticLayoutKeys.has(key) &&
          (typeof value === "number" ||
            value === templateDimensionDisplay(key)),
      )
    );
  });
/** The description is fixed text, so only this release's own copy is accepted. */
const template = z.custom<ReviewTemplate>((value) => {
  const parsed = z
    .looseObject({ customized: z.array(globalKey) })
    .safeParse(value);
  return (
    parsed.success &&
    canonicalJson({ ...parsed.data, customized: [] }) ===
      canonicalJson({
        ...reviewTemplate({
          template: CAREER_TEMPLATE,
          layout: appLayoutDefaults,
        }),
        customized: [],
      })
  );
});

const testChange = z.strictObject({
  settingKey: z.enum(
    reviewLayoutReference.flatMap(({ key }) =>
      key === "targetPages" ? [] : [key],
    ) as [LayoutTestChange["settingKey"]],
  ),
  sectionId: careerIdSchema.optional(),
  entryId: careerIdSchema.optional(),
  fieldKey: fieldKey.optional(),
  value: z.union([z.string().max(120), z.number(), lines]),
});
const pageNumber = z.int().min(1).max(500);
const millimeters = z.int().min(0).max(1_000);
const lineCount = z.int().min(0).max(50_000);
const spaceLeftMm = z.array(millimeters).min(1).max(500);
const layoutTests = z.strictObject({
  current: z.strictObject({
    spaceLeftMm,
    sections: z.array(
      z.strictObject({
        sectionId: careerIdSchema,
        startPage: pageNumber,
        startMm: millimeters,
        endPage: pageNumber,
        endMm: millimeters,
        lines: lineCount.optional(),
      }),
    ),
    linesOutsideMargins: lineCount.optional(),
  }),
  tests: z
    .array(
      z
        .strictObject({
          id: z.string().max(40),
          category: z.enum(LAYOUT_TEST_CATEGORIES),
          changes: z.array(testChange).min(1).max(LAYOUT_TEST_LIMITS.changes),
          pages: pageNumber,
          lastPageSpaceMm: millimeters,
          spaceLeftMm,
          lineChange: z.int().min(-50_000).max(50_000),
          linesOutsideMargins: lineCount,
          lowestContrast: z.number().min(1).max(21).optional(),
          splitSectionIds: z.array(careerIdSchema),
        })
        .refine(({ id, category }) =>
          new RegExp(`^${category}-[1-9][0-9]?$`).test(id),
        ),
    )
    .max(LAYOUT_TEST_LIMITS.tests)
    .refine(
      (tests) => new Set(tests.map(({ id }) => id)).size === tests.length,
    ),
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
  layout: layout.optional(),
  template: template.optional(),
  styles: styles.optional(),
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

/** Check that test results name only reviewed sections and entries, and values Verso offers.
 * @param tests Structurally valid results.
 * @param content Reviewed sections.
 * @returns {boolean} False when a section is unknown or repeated, or a changed value is not one its control accepts.
 * @example testedSections(review.layoutTests, review.content)
 */
function testedSections(
  { current, tests }: NonNullable<ResumeReviewExport["layoutTests"]>,
  content: ResumeReviewExport["content"],
): boolean {
  const kinds = new Map(content.map((section) => [section.sectionId, section]));
  const listed = (ids: string[]) =>
    new Set(ids).size === ids.length && ids.every((id) => kinds.has(id));
  return (
    listed(current.sections.map(({ sectionId }) => sectionId)) &&
    tests.every(
      ({ changes, splitSectionIds }) =>
        listed(splitSectionIds) &&
        changes.every(({ settingKey, sectionId, entryId, value }) => {
          const section = sectionId && kinds.get(sectionId);
          return (
            (sectionId === undefined || Boolean(section)) &&
            (entryId === undefined ||
              Boolean(
                section && section.entries.some((e) => e.entryId === entryId),
              )) &&
            acceptedLayoutValue(
              settingKey,
              value,
              section ? section.kind : undefined,
            )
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
  template,
  styles,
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
    visual === !!template &&
    visual === !!styles &&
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

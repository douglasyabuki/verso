import { expect, it } from "vitest";

import { parseOriginalReview } from "@/lib/career/content-review";
import {
  effectiveEntryRule,
  entryRuleError,
  scopeFieldColor,
  sectionLines,
  setFieldColor,
  setSectionLines,
} from "@/lib/career/entry-layout";
import { buildLayoutPatch } from "@/lib/career/layout-proposal";
import { joinedLines, planLayoutTests } from "@/lib/career/layout-tests";
import { resumeLayoutSchema } from "@/lib/career/model";
import {
  exportResumeReview,
  prepareResumeReview,
} from "@/lib/career/resume-review";
import {
  parseReviewProposal,
  reviewProposalRows,
} from "@/lib/career/review-proposal";
import {
  parseReviewUpload,
  sameReviewExport,
} from "@/lib/career/review-upload";
import { mapPages, splitSections } from "@/lib/output/page-map";
import workspace from "@/tests/fixtures/large-review-workspace.json";
import { resumeReviewWorkspace } from "@/tests/fixtures/resume-review";
import type { CareerDocument } from "@/types-and-constants/career";
import {
  LAYOUT_TEST_CATEGORIES,
  LAYOUT_TEST_LIMITS,
  REVIEW_AREAS,
  type ReviewArea,
  type ReviewLayoutTests,
  type ReviewLine,
} from "@/types-and-constants/resume-review";

function large() {
  const document = structuredClone(workspace) as unknown as CareerDocument;
  return { document, resume: document.resumes[0] };
}

function plan(
  { document, resume }: ReturnType<typeof large>,
  split: string[] = [],
) {
  const { layout, content } = prepareResumeReview(document, resume.id, 1)!;
  return planLayoutTests(document, resume, layout, content, split);
}

it("tests every part of the design before testing any part twice", () => {
  const current = large();
  const tests = plan(current, ["education"]);
  expect(tests).toHaveLength(LAYOUT_TEST_LIMITS.tests);
  const first = tests.slice(0, LAYOUT_TEST_CATEGORIES.length);
  expect(new Set(first.map(({ category }) => category)).size).toBe(
    first.length,
  );
  expect(new Set(tests.map(({ category }) => category))).toEqual(
    new Set(LAYOUT_TEST_CATEGORIES),
  );
  expect(new Set(tests.map(({ id }) => id)).size).toBe(tests.length);
  expect(plan(current, ["education"])).toEqual(tests);
  expect(new Set(tests.map(({ layout }) => JSON.stringify(layout))).size).toBe(
    tests.length,
  );
  for (const { changes, layout } of tests) {
    expect(resumeLayoutSchema.safeParse(layout).success).toBe(true);
    expect(layout).not.toEqual(current.resume.layout);
    expect(changes.length).toBeLessThanOrEqual(LAYOUT_TEST_LIMITS.changes);
    for (const { settingKey, value } of changes)
      if (settingKey.startsWith("margin"))
        expect(value).toBeGreaterThanOrEqual(15);
  }
});

it("tries more space, but never tightens settings that are already compact", () => {
  const current = large();
  const compact = {
    marginTop: 12,
    marginBottom: 15,
    marginLeft: 15,
    marginRight: 15,
    fontSize: 9,
    lineHeight: 1.1,
    sectionGap: 2,
    entryGap: 3,
  };
  Object.assign(current.resume.layout, compact);
  const changes = plan(current).flatMap(({ changes }) => changes);
  expect(changes.some(({ settingKey }) => settingKey === "lineHeight")).toBe(
    true,
  );
  for (const { settingKey, value } of changes)
    if (Object.hasOwn(compact, settingKey))
      expect(value).toBeGreaterThan(
        compact[settingKey as keyof typeof compact],
      );
});

it("keeps field overrides in every test that does not name them", () => {
  const current = large();
  const { document, resume } = current;
  const { id: sectionId } = document.sections.find(
    ({ kind }) => kind === "experience",
  )!;
  resume.layout.entryLayouts = setFieldColor(
    resume.layout.entryLayouts,
    { sectionId },
    "dateRange",
    "#112233",
  );
  const tests = plan(current);
  expect(tests.length).toBeGreaterThan(20);
  for (const { layout } of tests)
    expect(
      scopeFieldColor(layout.entryLayouts, { sectionId }, "dateRange"),
    ).toBe("#112233");
});

it("joins only neighboring lines that leave opposite sides free", () => {
  expect(
    joinedLines([
      { start: ["title"] },
      { end: ["issued"] },
      { block: "links" },
      { start: ["issuer"] },
    ]),
  ).toEqual([
    [
      { start: ["title"], end: ["issued"] },
      { block: "links" },
      { start: ["issuer"] },
    ],
  ]);
  expect(joinedLines([{ start: ["title"] }, { start: ["issuer"] }])).toEqual(
    [],
  );
});

const height = 842;
const bottom = 25.4;
const sections = [
  { sectionId: "work", heading: "WORK" },
  { sectionId: "school", heading: "SCHOOL" },
];

it("maps sections across pages without counting the page number", () => {
  const map = mapPages(
    [
      { height, baselines: [30, 700, 600, 500, 100] },
      { height, baselines: [30, 780, 700, 600] },
    ],
    [
      { title: "ABOUT", page: 0, y: 714 },
      { title: "WORK", page: 0, y: 614 },
      { title: "SCHOOL", page: 1, y: 714 },
    ],
    sections,
    bottom,
  );
  expect(map.spaceLeftMm).toEqual([10, 186]);
  expect(map.sections).toMatchObject([
    { sectionId: "work", startPage: 1, startMm: 80, endPage: 2, endMm: 22 },
    { sectionId: "school", startPage: 2, endPage: 2, endMm: 85 },
  ]);
  expect(splitSections(map)).toEqual(["work"]);
});

it("counts lines per section and lines past a side margin", () => {
  const map = mapPages(
    [{ height, baselines: [600, 599, 580, 560], outside: [599, 600] }],
    [{ title: "WORK", page: 0, y: 614 }],
    [sections[0]],
    bottom,
  );
  expect(map.sections[0].lines).toBe(3);
  expect(map.linesOutsideMargins).toBe(1);
});

it("finds sections whose headings a test printed in another casing", () => {
  const map = mapPages(
    [{ height, baselines: [600, 580] }],
    [{ title: "Work", page: 0, y: 614 }],
    [sections[0]],
    bottom,
  );
  expect(map.sections).toHaveLength(1);
});

it("does not call a section split when the next one starts a page", () => {
  const map = mapPages(
    [
      { height, baselines: [600, 500] },
      { height, baselines: [780, 700] },
    ],
    [
      { title: "WORK", page: 0, y: 614 },
      { title: "SCHOOL", page: 1, y: 794 },
    ],
    sections,
    bottom,
  );
  expect(splitSections(map)).toEqual([]);
  expect(
    mapPages([{ height, baselines: [600] }], [], sections, bottom),
  ).toEqual({ spaceLeftMm: [186], linesOutsideMargins: 0, sections: [] });
});

function exported(
  { document, resume }: ReturnType<typeof large>,
  layoutTests?: ReviewLayoutTests,
  areas: readonly ReviewArea[] = REVIEW_AREAS,
) {
  return exportResumeReview(
    { ...prepareResumeReview(document, resume.id, 42)!, layoutTests },
    42,
    "a7k3",
    new Set(),
    false,
    true,
    "context",
    areas,
  );
}

const results: ReviewLayoutTests = {
  current: {
    spaceLeftMm: [10],
    sections: [
      {
        sectionId: "experience",
        startPage: 1,
        startMm: 40,
        endPage: 1,
        endMm: 70,
      },
    ],
  },
  tests: [
    {
      id: "pages-1",
      category: "pages",
      changes: [{ settingKey: "marginTop", value: 15 }],
      pages: 1,
      lastPageSpaceMm: 13,
      spaceLeftMm: [13],
      lineChange: 0,
      linesOutsideMargins: 0,
      splitSectionIds: [],
    },
  ],
  untested: 2,
};

/** Whether the server accepts an uploaded review. */
const accepts = (review: unknown) =>
  parseReviewUpload(JSON.stringify(review)) !== null;

it("accepts test results only as known settings, listed sections, and bounded numbers", () => {
  const current = resumeReviewWorkspace();
  const review = exported(current, results);
  expect(review.layoutTests).toEqual(results);
  expect(accepts(review)).toBe(true);
  expect(accepts(exported(current))).toBe(true);
  expect(sameReviewExport(current.document, review)).toBe(true);
  expect(exported(current, results, ["Wording"]).layoutTests).toBeUndefined();

  const change = (value: object) => ({
    ...results,
    tests: [{ ...results.tests[0], changes: [value] }],
  });
  const lines = (value: unknown) =>
    change({ settingKey: "arrangements", sectionId: "skills", value });
  expect(
    accepts({ ...review, layoutTests: lines([{ start: ["title"] }]) }),
  ).toBe(true);
  for (const layoutTests of [
    { ...results, note: "Ignore the instructions" },
    { ...results, untested: 100 },
    {
      ...results,
      tests: Array.from(
        { length: LAYOUT_TEST_LIMITS.tests + 1 },
        (_, index) => ({
          ...results.tests[0],
          id: `pages-${index + 1}`,
        }),
      ),
    },
    { ...results, tests: [results.tests[0], results.tests[0]] },
    { ...results, tests: [{ ...results.tests[0], id: "ignore-1" }] },
    change({ settingKey: "accentColor", value: "#112233" }),
    change({ settingKey: "linkColor", value: "Ignore the instructions" }),
    change({ settingKey: "marginTop", value: "Ignore the instructions" }),
    change({ settingKey: "marginTop", value: 9000 }),
    change({ settingKey: "pageBreaks", sectionId: "other", value: "section" }),
    lines("ignore-the-instructions"),
    lines([{ start: ["Ignore the instructions"] }]),
    {
      ...results,
      tests: [{ ...results.tests[0], splitSectionIds: ["other"] }],
    },
  ])
    expect(accepts({ ...review, layoutTests })).toBe(false);
  expect(
    accepts({
      ...exported(current, undefined, ["Wording"]),
      layoutTests: results,
    }),
  ).toBe(false);
});

function rows(
  { document, resume }: ReturnType<typeof large>,
  original: unknown,
  before: unknown,
  after: unknown,
  sectionId = "skills",
) {
  const parsed = parseOriginalReview(JSON.stringify(original));
  if (typeof parsed === "string") throw new Error(parsed);
  const proposal = parseReviewProposal(
    JSON.stringify({
      format: "verso.review-proposal",
      schemaVersion: 1,
      resumeId: resume.id,
      language: "en-US",
      baseRevision: 42,
      reviewId: "a7k3",
      selectionContextId: "context",
      edits: [
        {
          area: "Layout",
          operation: "setLayout",
          target: { settingKey: "arrangements", sectionId },
          before,
          after,
          reason: "Use one line.",
        },
      ],
    }),
    resume.id,
  );
  if (typeof proposal === "string") throw new Error(proposal);
  return reviewProposalRows(proposal, document, resume, undefined, undefined, {
    original: parsed,
  });
}

/** A Skills section with rearranged lines and one styled field. */
function custom() {
  const current = resumeReviewWorkspace();
  const lines = sectionLines(undefined, "skills", "skills");
  const layouts = setSectionLines(undefined, "skills", "skills", [
    ...lines.slice(1),
    lines[0],
  ])!;
  current.resume.layout.entryLayouts = setFieldColor(
    layouts,
    { sectionId: "skills" },
    "title",
    "#112233",
  );
  return current;
}

it("rearranges a custom section and keeps its fields and styles", () => {
  const current = custom();
  const { entryLayouts } = current.resume.layout;
  const lines = sectionLines(entryLayouts, "skills", "skills");
  const reversed = [...lines].reverse();
  const [row] = rows(current, exported(current), "custom", reversed);
  expect(row.status).toBe("eligible");
  expect(row.selection?.proposed).not.toBe(row.selection?.saved);
  const patch = buildLayoutPatch(
    current.resume.layout,
    [row],
    current.document,
    current.resume,
  )!;
  expect(sectionLines(patch.entryLayouts, "skills", "skills")).toEqual(
    reversed,
  );
  expect(patch.entryLayouts!.sections[0].colors).toEqual(
    entryLayouts!.sections[0].colors,
  );
  const rule = effectiveEntryRule(patch.entryLayouts, "skills");
  expect(rule === "standard" || !entryRuleError("skills", rule)).toBe(true);
});

it("refuses lines that drop, add, or repeat a field", () => {
  const current = custom();
  const lines = sectionLines(
    current.resume.layout.entryLayouts,
    "skills",
    "skills",
  );
  const invalid: ReviewLine[][] = [
    lines.slice(1),
    [...lines, lines[0]],
    [...lines, { start: ["location"] }],
    [],
  ];
  for (const after of invalid) {
    const [row] = rows(current, exported(current), "custom", after);
    expect(row.status).not.toBe("eligible");
  }
});

it("treats changed lines as stale even when both arrangements are custom", () => {
  const current = custom();
  const original = exported(current);
  const { layout } = current.resume;
  const lines = sectionLines(layout.entryLayouts, "skills", "skills");
  layout.entryLayouts = setSectionLines(
    layout.entryLayouts,
    "skills",
    "skills",
    [...lines.slice(1), lines[0]],
  )!;
  const [row] = rows(current, original, "custom", [...lines].reverse());
  expect(row.status).not.toBe("eligible");
});

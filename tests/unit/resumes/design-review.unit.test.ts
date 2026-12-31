import { expect, it } from "vitest";

import { changeTest } from "@/lib/career/layout-proposal";
import { previewTests } from "@/lib/career/layout-tests";
import { reviewInstructions } from "@/lib/career/review-instructions";
import { parseReviewProposal } from "@/lib/career/review-proposal";
import {
  DESIGN_DIMENSIONS,
  type LayoutTestResult,
  type ReviewArea,
} from "@/types-and-constants/resume-review";

const envelope = {
  format: "verso.review-proposal",
  schemaVersion: 2,
  resumeId: "resume",
  language: "en-US",
  baseRevision: 1,
  reviewId: "v2-1a2b3c4d",
  selectionContextId: "context",
  edits: [],
};
const parse = (parts: object) => {
  const proposal = parseReviewProposal(
    JSON.stringify({ ...envelope, ...parts }),
    "resume",
  );
  if (typeof proposal === "string") throw new Error(proposal);
  return proposal;
};
const prompt = (areas: ReviewArea[], connector = false) =>
  reviewInstructions(
    {
      id: "resume",
      name: "Resume",
      language: "en-US",
      template: "yabuki-reference@2.0.0",
      revision: 1,
    },
    {
      id: "v2-1a2b3c4d",
      selectionContextId: "context",
      pdfAvailable: true,
      profileIncluded: false,
      areas,
    },
    { goal: { kind: "max", pages: 1 }, pages: 2, connector },
  );

it("asks for every dimension before it mentions the page count, only for Layout", () => {
  const text = prompt(["Layout"]);
  const at = [
    "**Design review**",
    ...DESIGN_DIMENSIONS.map(({ id }) => `(${id}): `),
    "**Existing custom styles**",
    "**Layout proposals**",
    "**Layout tests**",
    "**Page count**",
  ].map((part) => text.indexOf(part));
  expect(at).not.toContain(-1);
  expect(at).toEqual([...at].sort((left, right) => left - right));
  expect(text).toContain(
    "Meeting the page-count goal does not complete the layout review.",
  );
  expect(text).toContain("Never silently overwrite customization.");
  expect(text).not.toContain("Prefer tested changes");
  expect(prompt(["Wording"])).not.toContain("Design review");
  // One tool result has to hold the whole prompt.
  expect(
    prompt(["Wording", "Content & order", "Layout"], true).length,
  ).toBeLessThan(30_000);
});

it("reads its own example, including the assessment", () => {
  const text = prompt(["Layout"]);
  const example = text.slice(text.lastIndexOf("```json") + 7, -3);
  const proposal = parseReviewProposal(example, "resume");
  expect(proposal).toMatchObject({
    edits: [{ edit: { operation: "setLayout" } }],
    design: {
      dimensions: [{ dimension: "entry-dates", verdict: "improve" }],
      recommendations: [{ dimension: "links" }],
      unreadable: 0,
    },
  });
});

it("keeps readable parts of an assessment and never blocks the edits", () => {
  expect(parse({}).design).toBeUndefined();
  const item = { dimension: "links", verdict: "keep", observation: "Clear." };
  const { design } = parse({
    assessment: {
      summary: "Good.",
      dimensions: [
        { ...item, findings: [{ type: "problem", text: "Thin." }, "loose"] },
        item,
        { ...item, dimension: "mood" },
        { dimension: "colors", verdict: "keep" },
      ],
    },
    recommendations: [{ dimension: "mood", suggestion: "Underline links." }],
    checklist: ["Check the dates.", 4],
  });
  expect(design).toMatchObject({
    summary: "Good.",
    dimensions: [{ ...item, findings: [{ type: "problem", text: "Thin." }] }],
    recommendations: [{ suggestion: "Underline links." }],
    checklist: ["Check the dates."],
    unreadable: 5,
  });
  expect(parse({ assessment: "Looks fine", checklist: {} }).design).toEqual({
    dimensions: [],
    recommendations: [],
    checklist: [],
    unreadable: 2,
  });
});

it("calls a change tested only when a test rendered that exact value", () => {
  const change = { settingKey: "linkColor", value: "#1E3A5F" };
  const tests = [
    {
      id: "combined-1",
      pages: 1,
      changes: [change, { settingKey: "marginTop", value: 15 }],
    },
    { id: "links-1", pages: 2, changes: [change] },
  ];
  const find = (value: string | number, testId?: string) =>
    changeTest({ key: "linkColor", value }, tests, testId);
  expect(find("#1e3a5f")).toEqual({ id: "links-1", pages: 2, others: 0 });
  expect(find("#1E3A5F", "combined-1")).toEqual({
    id: "combined-1",
    pages: 1,
    others: 1,
  });
  expect(find("black", "links-1")).toBeUndefined();
});

it("previews different kinds of change, with one that meets the page goal", () => {
  const result = (
    id: string,
    category: LayoutTestResult["category"],
    pages: number,
    rest: Partial<LayoutTestResult> = {},
  ): LayoutTestResult => ({
    id,
    category,
    changes: [{ settingKey: "marginTop", value: 15 }],
    pages,
    lastPageSpaceMm: 0,
    spaceLeftMm: Array(pages).fill(0),
    lineChange: 0,
    linesOutsideMargins: 0,
    splitSectionIds: [],
    ...rest,
  });
  const tests = [
    result("typography-1", "typography", 3),
    result("dates-1", "dates", 2, { lowestContrast: 2 }),
    result("arrangements-1", "arrangements", 2, { linesOutsideMargins: 1 }),
    result("arrangements-2", "arrangements", 2),
    result("hierarchy-1", "hierarchy", 2),
    result("links-1", "links", 2),
    result("pages-1", "pages", 1),
  ];
  const chosen = (goal: Parameters<typeof previewTests>[1]) =>
    previewTests(
      { current: { spaceLeftMm: [0, 0], sections: [] }, tests, untested: 0 },
      goal,
      3,
    );
  expect(chosen({ kind: "max", pages: 1 })).toEqual([
    "pages-1",
    "arrangements-2",
    "hierarchy-1",
  ]);
  expect(chosen({ kind: "none" })).toEqual([
    "arrangements-2",
    "hierarchy-1",
    "links-1",
  ]);
});

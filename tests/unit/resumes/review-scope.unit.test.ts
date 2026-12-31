import { expect, it } from "vitest";

import {
  originalReviewMismatch,
  parseOriginalReview,
} from "@/lib/career/content-review";
import {
  arrangementChoices,
  entryArrangements,
  entryBlocks,
  entryFieldKeys,
  itemKeys,
  sectionArrangement,
  setSectionArrangement,
} from "@/lib/career/entry-layout";
import { buildLayoutPatch } from "@/lib/career/layout-proposal";
import {
  exportedReferences,
  exportResumeReview,
  prepareResumeReview,
  reviewReferences,
} from "@/lib/career/resume-review";
import { reviewInstructions } from "@/lib/career/review-instructions";
import {
  parseReviewProposal,
  reviewProposalRows,
} from "@/lib/career/review-proposal";
import { parseReviewUpload } from "@/lib/career/review-upload";
import { resumeReviewWorkspace } from "@/tests/fixtures/resume-review";
import { SECTION_KINDS } from "@/types-and-constants/career";
import {
  REVIEW_AREAS,
  type ReviewArea,
  type ReviewPageGoal,
} from "@/types-and-constants/resume-review";

type Workspace = ReturnType<typeof resumeReviewWorkspace>;

const combinations: ReviewArea[][] = [
  ["Wording"],
  ["Content & order"],
  ["Layout"],
  ["Wording", "Content & order"],
  ["Wording", "Layout"],
  ["Content & order", "Layout"],
  [...REVIEW_AREAS],
];

const links = {
  page: "https://verso.test/review/token",
  json: "https://verso.test/review/token/review.json",
  pdf: "https://verso.test/review/token/resume.pdf",
};

function exported(
  { document, resume }: Workspace,
  areas: readonly ReviewArea[],
) {
  const base = prepareResumeReview(document, resume.id, 42)!;
  return exportResumeReview(
    base,
    42,
    "v2-1f0c9a77",
    new Set(
      areas.length === 1 && areas[0] === "Layout" ? [] : ["release_dashboard"],
    ),
    true,
    true,
    "context",
    areas,
  );
}

function original(json: unknown) {
  const parsed = parseOriginalReview(JSON.stringify(json));
  if (typeof parsed === "string") throw new Error(parsed);
  return parsed;
}

function proposal(edits: unknown[], metadata = {}) {
  const parsed = parseReviewProposal(
    JSON.stringify({
      format: "verso.review-proposal",
      schemaVersion: 2,
      resumeId: "software_engineer",
      language: "en-US",
      baseRevision: 42,
      reviewId: "v2-1f0c9a77",
      selectionContextId: "context",
      edits,
      ...metadata,
    }),
    "software_engineer",
  );
  if (typeof parsed === "string") throw new Error(parsed);
  return parsed;
}

const wordingEdit = {
  area: "Wording",
  operation: "customize",
  target: { fieldId: "deployment_checks" },
  before: "Automated deployment checks with GitHub Actions.",
  beforeSource: "custom",
  after: "Used GitHub Actions to automate deployment checks.",
  reason: "Clearer.",
};
const moveEdit = {
  area: "Content & order",
  operation: "move",
  target: { sectionId: "skills", entryId: "postgresql" },
  before: { afterId: "typescript", beforeId: null },
  after: { afterId: null },
  reason: "Relevant.",
};
const marginEdit = {
  area: "Layout",
  operation: "setLayout",
  target: { settingKey: "marginLeft", unit: "mm" },
  before: 35,
  after: 20,
  reason: "Use the page better.",
};
const arrange = (sectionId: string, before: string, after: string) => ({
  ...marginEdit,
  target: { settingKey: "arrangements", sectionId },
  before,
  after,
});
const careerEdit = {
  area: "Career details",
  operation: "replace",
  target: {
    sectionId: "experience",
    entryId: "northwind",
    fieldId: "deployment_checks",
    property: "shared",
  },
  before: "Built automated deployment checks.",
  after: "Built deployment checks.",
  reason: "Shorter.",
};

const example = (prompt: string) =>
  prompt.split("```json\n").at(-1)!.split("\n```")[0];

it.each(combinations.map((areas) => ({ areas })))(
  "shares and asks for only what $areas needs",
  ({ areas }) => {
    const workspace = resumeReviewWorkspace();
    const json = exported(workspace, areas);
    const text = areas.some((area) => area !== "Layout");
    const layout = areas.includes("Layout");
    expect(json.review.areas).toEqual(areas);
    expect([!!json.layout, !!json.layoutReference]).toEqual([layout, layout]);
    expect(json.selection.orders.length > 0).toBe(
      areas.includes("Content & order"),
    );
    expect(json.additionalCareerDetails).toHaveLength(text ? 1 : 0);
    expect(json.review.profileIncluded).toBe(text);
    expect(parseReviewUpload(JSON.stringify(json))).not.toBeNull();

    const options = { goal: { kind: "none" }, pages: 2 } as const;
    const files = reviewInstructions(json.resume, json.review, options);
    const link = reviewInstructions(json.resume, json.review, {
      ...options,
      links,
    });
    const body = (prompt: string) =>
      prompt.slice(prompt.indexOf("**What to review**"));
    expect(body(link)).toBe(body(files));
    const operations = {
      Wording: "customize, useCareerWording",
      "Content & order": "include, exclude, move",
      Layout:
        "setLayout, addOverride, changeOverride, removeOverride, replaceArrangement",
    };
    expect(files).toContain(
      `Use only these proposal operations: ${areas.map((area) => operations[area]).join(", ")}.`,
    );
    for (const area of REVIEW_AREAS)
      expect(files.includes(`**${area} proposals**`), area).toBe(
        areas.includes(area),
      );
    expect(files).not.toContain("**Career details proposals**");
    expect(files).toContain('starting with "Career details:"');
    expect(files.includes("[Optional: paste the job posting here]")).toBe(text);
    expect(/target role|job description/i.test(files)).toBe(text);
    expect(files.includes("**Page count**")).toBe(layout);
    expect(files.includes("Do not give feedback about its layout")).toBe(
      !layout,
    );

    const parsed = parseReviewProposal(
      example(files),
      json.resume.id,
    ) as ReturnType<typeof proposal>;
    expect(parsed).toMatchObject({
      schemaVersion: 2,
      reviewId: json.review.id,
      selectionContextId: "context",
    });
    expect(
      parsed.edits.map((item) => ("edit" in item ? item.edit.area : item)),
    ).toEqual(areas);
  },
);

it("states the page goal with a known or unknown page count", () => {
  const { resume, review } = exported(resumeReviewWorkspace(), ["Layout"]);
  const prompt = (goal: ReviewPageGoal, pages: number | null) =>
    reviewInstructions(resume, review, { goal, pages });
  expect(prompt({ kind: "none" }, 2)).toMatch(
    /The saved PDF has 2 pages\. I have no page limit\. Prioritize readability/,
  );
  expect(prompt({ kind: "keep" }, 1)).toMatch(/without going over 1 page\./);
  expect(prompt({ kind: "keep" }, null)).toMatch(
    /Count the pages of the saved PDF.*its current number of pages/,
  );
  const limited = prompt({ kind: "max", pages: 14 }, 16);
  expect(limited).toContain("Aim for at most 14 pages.");
  expect(limited).toContain("Use layout adjustments only");
  expect(limited).toContain("If the goal is unlikely");
  expect(limited).toContain("do not claim a resulting page count");
  const mixed = exported(resumeReviewWorkspace(), REVIEW_AREAS);
  expect(
    reviewInstructions(mixed.resume, mixed.review, {
      goal: { kind: "max", pages: 1 },
      pages: 2,
    }),
  ).toContain("must improve the resume on their own merit");
});

it("keeps every record identity but no text in a layout-only export", () => {
  const { document, resume } = resumeReviewWorkspace();
  const json = exported({ document, resume }, ["Layout"]);
  expect(JSON.stringify(json)).not.toMatch(
    /Alex Morgan|alex\.morgan|GitHub Actions|Release dashboard|2023-04|B\.S\./,
  );
  expect(json.content.map(({ label }) => label)).toEqual([
    "Experience",
    "Education",
    "Skills",
  ]);
  const base = prepareResumeReview(document, resume.id, 42)!;
  expect(exportedReferences(json)).toEqual(reviewReferences(base, new Set()));
  const leaked = structuredClone(json);
  leaked.content[0].entries[0].fields.push({
    id: "x",
    label: "Title",
    fact: "Engineer",
  });
  expect(parseReviewUpload(JSON.stringify(leaked))).toBeNull();
});

it("stages only edits inside the reviewed areas and leaves Career details to the customer", () => {
  const { document, resume } = resumeReviewWorkspace();
  const edits = [wordingEdit, moveEdit, marginEdit, careerEdit];
  const areaStatuses = (areas: ReviewArea[]) =>
    reviewProposalRows(
      proposal(edits),
      document,
      resume,
      undefined,
      undefined,
      { original: original(exported({ document, resume }, areas)) },
    ).map(({ status }) => status);
  expect(areaStatuses(["Wording"])).toEqual([
    "eligible",
    "outside",
    "outside",
    "manual",
  ]);
  expect(areaStatuses(["Layout"])).toEqual([
    "outside",
    "outside",
    "eligible",
    "manual",
  ]);
  expect(areaStatuses([...REVIEW_AREAS])).toEqual([
    "eligible",
    "eligible",
    "eligible",
    "manual",
  ]);
});

it("requires the original review for focused proposals but not for earlier Wording proposals", () => {
  const { document, resume } = resumeReviewWorkspace();
  const status = (metadata: object) =>
    reviewProposalRows(proposal([wordingEdit], metadata), document, resume)[0]
      .status;
  expect(status({})).toBe("manual");
  // An agent can write version 1 out of habit; the review ID still tells.
  expect(status({ schemaVersion: 1 })).toBe("manual");
  expect(status({ schemaVersion: 2, reviewId: "a7k3" })).toBe("manual");
  expect(status({ schemaVersion: 1, reviewId: "1f0c9a77" })).toBe("eligible");

  const json = exported({ document, resume }, ["Wording"]);
  expect(originalReviewMismatch(proposal([]), original(json))).toBeFalsy();
  delete (json.review as Partial<typeof json.review>).areas;
  expect(originalReviewMismatch(proposal([]), original(json))).toMatch(
    /does not say which areas/,
  );
  for (const missing of ["language", "selectionContextId"])
    expect(() => proposal([], { [missing]: undefined })).toThrow();
});

it.each(SECTION_KINDS)("offers %s presets that keep every field", (kind) => {
  const expected = [...entryFieldKeys(kind), ...entryBlocks(kind)].sort();
  for (const { id, rule } of entryArrangements(kind).choices)
    expect(
      (rule as Exclude<typeof rule, "standard">).flatMap(itemKeys).sort(),
      id,
    ).toEqual(expected);
  for (const choice of Object.keys(arrangementChoices(kind)))
    expect(
      sectionArrangement(
        setSectionArrangement(undefined, "section", kind, choice),
        "section",
        kind,
      ),
    ).toBe(choice);
});

it("stages a section preset without touching its neighbors or hand-built work", () => {
  const { document, resume } = resumeReviewWorkspace();
  const [preset, other] = entryArrangements("experience").choices;
  resume.layout.entryLayouts = {
    version: 1,
    sections: [
      {
        ...setSectionArrangement(
          undefined,
          "experience",
          "experience",
          other.id,
        )!.sections[0],
        keep: "entries",
      },
      setSectionArrangement(
        undefined,
        "education",
        "education",
        entryArrangements("education").choices[0].id,
      )!.sections[0],
    ],
    entries: [
      { sectionId: "experience", entryId: "northwind", rule: other.rule },
    ],
  };
  const json = original(exported({ document, resume }, ["Layout"]));
  const rows = (edits: unknown[], values?: unknown) =>
    reviewProposalRows(
      proposal(edits),
      document,
      resume,
      undefined,
      undefined,
      {
        original: json,
        ...(values !== undefined && {
          open: {
            scope: `resume-layout/${resume.id}`,
            values,
            baseline: resume.layout,
          },
        }),
      },
    );
  const edit = arrange("experience", other.id, preset.id);
  const [row] = rows([edit]);
  expect(row).toMatchObject({ status: "eligible" });
  expect(row.message).toMatch(/arranged separately/);
  const patch = buildLayoutPatch(resume.layout, [row], document, resume) as
    typeof resume.layout | null;
  const before = resume.layout.entryLayouts;
  expect(
    sectionArrangement(patch!.entryLayouts, "experience", "experience"),
  ).toBe(preset.id);
  expect(patch!.entryLayouts!.sections[0].keep).toBe("entries");
  expect(patch!.entryLayouts!.sections[1]).toEqual(before.sections[1]);
  expect(patch!.entryLayouts!.entries).toEqual(before.entries);

  expect(
    rows([arrange("experience", other.id, "level-beside")])[0].status,
  ).toBe("malformed");
  expect(rows([edit], patch)[0].status).toMatch(/local|applied/);
  resume.layout.entryLayouts = structuredClone(patch!.entryLayouts);
  expect(rows([edit])[0].status).toBe("applied");

  const heading = structuredClone(preset.rule) as Exclude<
    typeof preset.rule,
    "standard"
  >;
  heading.reverse();
  resume.layout.entryLayouts!.sections[0].rule = heading;
  expect(rows([edit])[0].status).toBe("stale");
  const custom = original(exported({ document, resume }, ["Layout"]));
  expect(
    reviewProposalRows(
      proposal([arrange("experience", "custom", preset.id)]),
      document,
      resume,
      undefined,
      undefined,
      { original: custom },
    )[0].status,
  ).toBe("manual");
});

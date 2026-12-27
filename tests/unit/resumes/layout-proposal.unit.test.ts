import { expect, it } from "vitest";

import { parseOriginalReview } from "@/lib/career/content-review";
import { setFieldColor } from "@/lib/career/entry-layout";
import { buildLayoutPatch } from "@/lib/career/layout-proposal";
import {
  exportResumeReview,
  prepareResumeReview,
} from "@/lib/career/resume-review";
import {
  parseReviewProposal,
  reviewProposalRows,
} from "@/lib/career/review-proposal";
import { resumeReviewWorkspace } from "@/tests/fixtures/resume-review";
import type { CareerResume } from "@/types-and-constants/career";
import { REVIEW_AREAS } from "@/types-and-constants/resume-review";

type Workspace = ReturnType<typeof resumeReviewWorkspace>;

const set = (target: object, before: unknown, after: unknown) => ({
  area: "Layout",
  operation: "setLayout",
  target,
  before,
  after,
  reason: "Use the page better.",
});
const breaks = (sectionId: string, before: unknown, after: unknown) =>
  set({ settingKey: "pageBreaks", sectionId }, before, after);

function exported({ document, resume }: Workspace) {
  const original = parseOriginalReview(
    JSON.stringify(
      exportResumeReview(
        prepareResumeReview(document, resume.id, 42)!,
        42,
        "a7k3",
        new Set(),
        false,
        true,
        "context",
        REVIEW_AREAS,
      ),
    ),
  );
  if (typeof original === "string") throw new Error(original);
  return original;
}

function review(
  { document, resume }: Workspace,
  original: ReturnType<typeof exported> | null,
  edits: unknown[],
  values?: unknown,
  baseline: unknown = resume.layout,
) {
  const proposal = parseReviewProposal(
    JSON.stringify({
      format: "verso.review-proposal",
      schemaVersion: 1,
      resumeId: resume.id,
      language: "en-US",
      baseRevision: 42,
      reviewId: "a7k3",
      selectionContextId: "context",
      edits,
    }),
    resume.id,
  );
  if (typeof proposal === "string") throw new Error(proposal);
  return reviewProposalRows(proposal, document, resume, undefined, undefined, {
    original,
    ...(values !== undefined && {
      open: { scope: `resume-layout/${resume.id}`, values, baseline },
    }),
  });
}

const statuses = (rows: ReturnType<typeof review>) =>
  rows.map(({ status }) => status);

it("requires the exported evidence for each control and section", () => {
  const current = resumeReviewWorkspace();
  const original = exported(current);
  const edits = [
    set({ settingKey: "marginLeft", unit: "mm" }, 35, 20),
    breaks("experience", "automatic", "section"),
    breaks("projects", "automatic", "section"),
    set({ settingKey: "accentColor" }, "#000000", "#112233"),
    { ...set({ settingKey: "marginLeft" }, 35, 20), manual: true },
    set({ settingKey: "marginLeft" }, null, 20),
    set({ settingKey: "marginLeft" }, 30, 20),
  ];
  const rows = review(current, original, edits);
  expect(statuses(rows)).toEqual([
    "eligible",
    "eligible",
    "manual",
    "manual",
    "manual",
    "manual",
    "mismatch",
  ]);
  expect(rows[0].location).toBe("Layout › Page & margins › Left margin");
  expect(rows[0].selection).toEqual({
    original: "35 mm",
    saved: "35 mm",
    proposed: "20 mm",
  });
  expect(rows[1].location).toContain("Experience");
  expect(rows[2].message).toContain("does not include this section");
  expect(new Set(statuses(review(current, null, edits)))).toEqual(
    new Set(["manual"]),
  );
});

it("compares Auto and Automatic through the exported values", () => {
  const current = resumeReviewWorkspace();
  current.resume.layout.entryGap = "template-default";
  const original = exported(current);
  const rows = review(current, original, [
    set({ settingKey: "entryGap", unit: "pt" }, "template-default", 6),
    set({ settingKey: "entryGap" }, "Auto", 6),
    breaks("experience", "automatic", "entries"),
  ]);
  expect(statuses(rows)).toEqual(["eligible", "mismatch", "eligible"]);
  expect(rows[0].selection).toMatchObject({ saved: "Auto", proposed: "6 pt" });
  expect(rows[2].selection).toMatchObject({
    saved: "Automatic",
    proposed: "Keep each entry together",
  });

  current.resume.layout.entryGap = 18;
  const back = review(current, exported(current), [
    set({ settingKey: "entryGap" }, 18, "template-default"),
  ]);
  expect(
    buildLayoutPatch(
      current.resume.layout,
      back,
      current.document,
      current.resume,
    )?.entryGap,
  ).toBe("template-default");
});

it("rejects values, units, and targets the Layout editor would not accept", () => {
  const current = resumeReviewWorkspace();
  const rows = review(current, exported(current), [
    set({ settingKey: "marginLeft" }, 35, 60),
    set({ settingKey: "marginLeft", unit: "pt" }, 35, 20),
    set({ settingKey: "marginLeft" }, 35, "20"),
    set({ settingKey: "paper" }, "a4", "a5"),
    set({ settingKey: "marginLeft", sectionId: "experience" }, 35, 20),
    set({ settingKey: "pageBreaks" }, "automatic", "section"),
    breaks("experience", "automatic", "Automatic"),
  ]);
  expect(statuses(rows)).toEqual(Array(7).fill("malformed"));
  expect(rows[0].message).toBe("Use a number from 10 to 35 mm.");
  expect(rows[1].message).toBe("Left margin uses mm.");
});

it("flags changes to the same control in the saved layout or open draft only", () => {
  const current = resumeReviewWorkspace();
  const original = exported(current);
  const edits = [
    set({ settingKey: "marginLeft" }, 35, 20),
    set({ settingKey: "marginRight" }, 35, 20),
    set({ settingKey: "targetPages" }, 2, 1),
  ];
  const { layout } = current.resume;
  const drafted = review(current, original, edits, {
    ...layout,
    marginLeft: 25,
  });
  expect(statuses(drafted)).toEqual(["local", "eligible", "eligible"]);
  expect(drafted[0].selection?.draft).toBe("25 mm");
  expect(drafted[2].message).toContain("changes warnings only");

  current.resume.layout = { ...layout, marginLeft: 25, marginRight: 20 };
  expect(statuses(review(current, original, edits))).toEqual([
    "stale",
    "applied",
    "eligible",
  ]);
  current.document.sections = current.document.sections.filter(
    ({ id }) => id !== "skills",
  );
  current.resume.selection = current.resume.selection.filter(
    ({ sectionId }) => sectionId !== "skills",
  );
  expect(
    review(current, original, [breaks("skills", "automatic", "section")])[0]
      .message,
  ).toBe("This section was deleted.");
});

it("patches only the selected controls and keeps the section's local arrangement", () => {
  const current = resumeReviewWorkspace();
  const { document, resume } = current;
  const values: CareerResume["layout"] = {
    ...resume.layout,
    marginTop: 30,
    entryLayouts: setFieldColor(
      undefined,
      { sectionId: "experience" },
      "title",
      "dark-navy",
    ),
  };
  const rows = review(
    current,
    exported(current),
    [
      breaks("experience", "automatic", "section"),
      set({ settingKey: "marginLeft" }, 35, 20),
      set({ settingKey: "marginLeft" }, 35, 25),
    ],
    values,
  );
  expect(statuses(rows)).toEqual(["eligible", "eligible", "eligible"]);
  const patch = buildLayoutPatch(values, rows.slice(0, 2), document, resume);
  expect(patch).toMatchObject({ marginTop: 30, marginLeft: 20 });
  expect(patch).toMatchObject({ marginRight: 35, entryGap: 18 });
  expect(patch?.entryLayouts?.sections).toMatchObject([
    {
      sectionId: "experience",
      colors: { title: "dark-navy" },
      keep: "section",
    },
  ]);
  expect(buildLayoutPatch(values, rows, document, resume)).toBeNull();
});

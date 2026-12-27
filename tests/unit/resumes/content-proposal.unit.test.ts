import { expect, it } from "vitest";

import {
  buildContentPatch,
  resolveMoves,
  reviewContentBatch,
} from "@/lib/career/content-proposal";
import {
  originalReviewMismatch,
  parseOriginalReview,
} from "@/lib/career/content-review";
import { createEntry } from "@/lib/career/model";
import {
  exportResumeReview,
  prepareResumeReview,
} from "@/lib/career/resume-review";
import type { ResumeContent } from "@/lib/career/resumes";
import { reviewInstructions } from "@/lib/career/review-instructions";
import {
  parseReviewProposal,
  reviewProposalRows,
} from "@/lib/career/review-proposal";
import { resumeReviewWorkspace } from "@/tests/fixtures/resume-review";
import { REVIEW_AREAS } from "@/types-and-constants/resume-review";

type Workspace = ReturnType<typeof resumeReviewWorkspace>;

const names = ["atlas", "beacon", "comet", "drift", "ember"];
const include = {
  area: "Content & order",
  operation: "include",
  before: false,
  after: true,
  reason: "Relevant.",
};
const exclude = {
  ...include,
  operation: "exclude",
  before: true,
  after: false,
};
const move = (
  entryId: string,
  before: object | boolean | null,
  after: object,
  sectionId = "projects",
) => ({
  area: "Content & order",
  operation: "move",
  target: { sectionId, entryId },
  before,
  after,
  reason: "Order.",
});
const projects = { target: { sectionId: "projects" } };
const project = (entryId: string) => ({
  target: { sectionId: "projects", entryId },
});

function exported(
  { document, resume }: Workspace,
  shared: string[] = [],
  profile = false,
) {
  return exportResumeReview(
    prepareResumeReview(document, resume.id, 42)!,
    42,
    "a7k3",
    new Set(shared),
    profile,
    true,
    "context",
    REVIEW_AREAS,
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
      schemaVersion: 1,
      resumeId: "software_engineer",
      language: "en-US",
      baseRevision: 42,
      reviewId: "a7k3",
      selectionContextId: "context",
      edits,
      ...metadata,
    }),
    "software_engineer",
  );
  if (typeof parsed === "string") throw new Error(parsed);
  return parsed;
}

function review(
  current: Workspace,
  source: ReturnType<typeof exported>,
  edits: unknown[],
  draft?: ResumeContent,
) {
  const content = (selected: number[]) =>
    reviewContentBatch(rows, selected, current.document, current.resume, draft);
  const rows = reviewProposalRows(
    proposal(edits),
    current.document,
    current.resume,
    undefined,
    undefined,
    {
      original: original(source),
      ...(draft && { draft, baseline: current.resume }),
    },
  );
  return { rows, batch: content };
}

/** A visible Projects section whose five entries are all selected in order. */
function orderedProjects() {
  const workspace = resumeReviewWorkspace();
  const section = workspace.document.sections.find(
    ({ id }) => id === "projects",
  )!;
  section.entries = names.map((id) => {
    const entry = createEntry("projects");
    entry.id = id;
    entry.name = id;
    entry.fields[0].wording["en-US"] = id;
    return entry;
  });
  workspace.resume.selection.push({
    sectionId: "projects",
    entryIds: [...names],
    fieldIds: section.entries.map(({ fields }) => fields[0].id),
    achievementIds: [],
    linkIds: [],
  });
  return workspace;
}

/** An excluded Projects section that keeps `private_project` but not its link. */
function excludedProjects() {
  const workspace = resumeReviewWorkspace();
  workspace.resume.selection.push({
    sectionId: "projects",
    hidden: true,
    entryIds: ["private_project"],
    fieldIds: ["private_project_title"],
    achievementIds: ["private_project_detail"],
    linkIds: [],
  });
  return workspace;
}

const order = (content: ResumeContent, sectionId = "projects") =>
  content.selection.find((item) => item.sectionId === sectionId)!.entryIds;

it("shares states and complete orders only for disclosed records, with contacts behind the profile opt-in", () => {
  const workspace = excludedProjects();
  const { document, resume } = workspace;
  document.profile.links.push({
    id: "portfolio",
    archived: false,
    url: "https://example.org",
    label: { "en-US": "Portfolio" },
  });
  const email = document.profile.fields[1].id;
  resume.profileSelection = ["portfolio", email];

  const withheld = exported(workspace, ["release_dashboard"]);
  expect(withheld.review.selectionContextId).toBe("context");
  expect(withheld.selection.states).toContainEqual({
    target: { sectionId: "projects" },
    list: "sections",
    selected: false,
  });
  expect(withheld.selection.states).toContainEqual({
    target: { sectionId: "projects", entryId: "release_dashboard" },
    list: "entries",
    selected: false,
    retained: false,
  });
  expect(
    withheld.selection.orders.some(
      ({ list, sectionId }) => list === "entries" && sectionId === "projects",
    ),
  ).toBe(false);
  expect(JSON.stringify(withheld)).not.toMatch(/private_project|portfolio/);
  expect(JSON.stringify(withheld)).not.toContain(email);
  expect(withheld.selection.orders).toContainEqual({
    list: "entries",
    sectionId: "skills",
    ids: ["typescript", "postgresql"],
  });

  const shared = exported(workspace, ["private_project"], true);
  expect(shared.selection.states).toContainEqual(
    expect.objectContaining({
      target: { sectionId: "projects", entryId: "private_project" },
      retained: true,
    }),
  );
  expect(shared.selection.orders).toContainEqual({
    list: "entries",
    sectionId: "projects",
    ids: ["private_project"],
  });
  expect(shared.selection.orders).toContainEqual({
    list: "contacts",
    ids: ["portfolio", email],
  });
});

it("exports the current-role field under its selection ID", () => {
  const workspace = resumeReviewWorkspace();
  workspace.document.sections[0].entries[0].ongoing = true;
  workspace.resume.selection[0].fieldIds.push("northwind_end");
  const source = exported(workspace);
  const target = {
    sectionId: "experience",
    entryId: "northwind",
    fieldId: "northwind_end",
  };
  expect(source.selection.states).toContainEqual({
    target,
    list: "fields",
    selected: true,
  });
  const { batch, rows } = review(workspace, source, [{ ...exclude, target }]);
  expect(rows[0].status).toBe("eligible");
  expect(batch([0]).content.selection[0].fieldIds).not.toContain(
    "northwind_end",
  );
});

it("requires every identity in the proposal to match the original review", () => {
  const source = original(exported(resumeReviewWorkspace()));
  expect(originalReviewMismatch(proposal([]), source)).toBeNull();
  for (const [metadata, message] of [
    [{ language: "en" }, /language/],
    [{ language: undefined }, /language/],
    [{ baseRevision: 41 }, /revision/],
    [{ reviewId: "other" }, /review ID/],
    [{ selectionContextId: "other" }, /context/],
    [{ selectionContextId: undefined }, /context/],
  ] as const)
    expect(originalReviewMismatch(proposal([], metadata), source)).toMatch(
      message,
    );
  expect(parseOriginalReview("{")).toMatch(/valid JSON/);
  expect(
    parseOriginalReview(
      JSON.stringify({ ...exported(resumeReviewWorkspace()), selection: {} }),
    ),
  ).toMatch(/Older exports/);
});

it("reports misquotes against the export even when they match the current workspace", () => {
  const exportedWorkspace = orderedProjects();
  const source = exported(exportedWorkspace);
  const current = orderedProjects();
  const config = current.resume.selection.at(-1)!;
  config.entryIds = ["comet", "atlas", "beacon", "drift", "ember"];
  config.hiddenEntryIds = ["ember"];
  const { rows } = review(current, source, [
    move("atlas", { afterId: "comet", beforeId: "beacon" }, { beforeId: null }),
    { ...include, ...project("ember"), before: false },
    move("atlas", { afterId: null, beforeId: "comet" }, { beforeId: null }),
    move("atlas", false, { beforeId: null }),
    {
      ...exclude,
      target: { sectionId: "experience", entryId: "atlas" },
    },
  ]);
  expect(rows.map(({ status }) => status)).toEqual(Array(5).fill("mismatch"));
});

it("keeps suggestions manual when the export withholds the evidence", () => {
  const workspace = excludedProjects();
  const { rows } = review(
    workspace,
    exported(workspace, ["release_dashboard"]),
    [
      { ...include, ...project("private_project") },
      move("release_dashboard", false, { afterId: "private_project" }),
      { ...include, ...projects, before: null },
      { ...include, target: {}, before: null, manual: true },
      move("release_dashboard", null, { beforeId: null }),
    ],
  );
  expect(rows.map(({ status }) => status)).toEqual(Array(5).fill("manual"));
  const [missing] = reviewProposalRows(
    proposal([{ ...include, ...projects }]),
    workspace.document,
    workspace.resume,
  );
  expect(missing).toMatchObject({
    status: "manual",
    message: expect.stringMatching(/Original review JSON/),
  });
});

it("marks changed positions, deletions, and lost anchors stale and saved results applied", () => {
  const source = exported(orderedProjects(), []);
  const edits = [
    move("drift", { afterId: "comet", beforeId: "ember" }, { afterId: null }),
    { ...exclude, ...project("beacon") },
    move("atlas", { afterId: null, beforeId: "beacon" }, { afterId: "ember" }),
  ];
  const statuses = (change: (workspace: Workspace) => void) => {
    const workspace = orderedProjects();
    change(workspace);
    return review(workspace, source, edits).rows.map(({ status }) => status);
  };
  expect(
    statuses(({ resume }) => {
      resume.layout.marginTop = 30;
    }),
  ).toEqual(["eligible", "eligible", "eligible"]);
  expect(
    statuses(({ resume }) => {
      resume.selection.at(-1)!.entryIds = [
        "drift",
        "atlas",
        "beacon",
        "comet",
        "ember",
      ];
    }),
  ).toEqual(["applied", "eligible", "stale"]);
  expect(
    statuses(({ resume }) => {
      resume.selection.at(-1)!.hiddenEntryIds = ["beacon", "ember"];
    }),
  ).toEqual(["stale", "applied", "stale"]);
  expect(
    statuses(({ document, resume }) => {
      const section = document.sections.find(({ id }) => id === "projects")!;
      section.entries = section.entries.filter(({ id }) => id !== "drift");
      const config = resume.selection.at(-1)!;
      config.entryIds = config.entryIds.filter((id) => id !== "drift");
      config.fieldIds = config.fieldIds.filter((id) =>
        section.entries.some(({ fields }) => fields[0].id === id),
      );
    })[0],
  ).toBe("stale");
});

it("shows restored choices and first-inclusion defaults and changes them with other rows", () => {
  const workspace = excludedProjects();
  const { rows, batch } = review(
    workspace,
    exported(workspace, ["release_dashboard", "private_project"]),
    [
      { ...include, ...projects },
      { ...include, ...project("release_dashboard") },
      { ...include, ...project("private_project") },
      {
        ...exclude,
        before: false,
        target: {
          ...project("private_project").target,
          fieldId: "private_project_detail",
        },
      },
      {
        ...exclude,
        before: false,
        target: {
          ...project("release_dashboard").target,
          fieldId: "release_dashboard_link",
        },
      },
    ],
  );
  expect(rows.map(({ status }) => status)).toEqual(Array(5).fill("eligible"));

  const alone = batch([]);
  expect(alone.effects.get(0)).toMatchObject([
    {
      id: "private_project",
      removed: false,
      groups: [
        { items: [{ id: "private_project_title" }] },
        { items: [{ id: "private_project_detail", removed: false }] },
      ],
    },
  ]);
  const defaults = alone.effects
    .get(1)![0]
    .groups.flatMap(({ items }) => items.map(({ id }) => id));
  expect(defaults).toEqual(
    expect.arrayContaining([
      "release_dashboard_title",
      "release_dashboard_detail",
      "release_dashboard_link",
    ]),
  );
  expect(batch([1]).issues.get(1)).toMatch(/inclusion of “Projects”/);
  // Another entry's inclusion is not part of what the section restores.
  expect(batch([0, 1]).effects.get(0)).toEqual(alone.effects.get(0));
  expect(batch([0]).satisfied.get(2)).toEqual({
    label: "Projects",
    owner: "section",
  });
  expect(batch([0]).satisfied.has(1)).toBe(false);

  const all = batch([4, 3, 1, 0]);
  expect(all.issues.size).toBe(0);
  expect(all.effects.get(0)![0].groups[1].items).toMatchObject([
    { id: "private_project_detail", removed: true },
  ]);
  expect(JSON.stringify(all.effects.get(1))).toMatch(
    /release_dashboard_link[^}]*"removed":true/,
  );
  const config = all.content.selection.at(-1)!;
  expect(config).toMatchObject({
    hidden: false,
    entryIds: ["private_project", "release_dashboard"],
    linkIds: [],
  });
  expect(config.achievementIds).toEqual(["release_dashboard_detail"]);
  expect(batch([0, 1, 3, 4]).content).toEqual(all.content);

  const approvals = Object.fromEntries(all.effects);
  const chosen = [0, 1, 3, 4].map((index) => rows[index]);
  const { document, resume } = workspace;
  expect(buildContentPatch(chosen, approvals, rows, document, resume)).toEqual(
    all.content,
  );
  expect(
    buildContentPatch([rows[0]], approvals, rows, document, resume),
  ).toBeNull();
});

it("reports an exclusion that conflicts with an inclusion inside it", () => {
  const workspace = orderedProjects();
  workspace.resume.selection.at(-1)!.hiddenEntryIds = ["ember"];
  const { batch } = review(workspace, exported(workspace, ["ember"]), [
    { ...exclude, ...projects },
    { ...include, ...project("ember") },
  ]);
  const { issues } = batch([0, 1]);
  expect(issues.get(0)).toMatch(/conflicts/);
  expect(issues.get(1)).toMatch(/exclusion of “Projects”/);
});

it("restores retained attachment details and applies a selected detail change", () => {
  const workspace = resumeReviewWorkspace();
  const { document, resume } = workspace;
  const certificate = createEntry("certifications");
  certificate.id = "toefl";
  certificate.name = "TOEFL";
  for (const [key, value] of [
    ["title", "TOEFL iBT"],
    ["organization", "ETS"],
  ])
    certificate.fields.find((field) => field.key === key)!.wording["en-US"] =
      value;
  certificate.fields.find(({ key }) => key === "score")!.fact = "110";
  document.sections
    .find(({ kind }) => kind === "certifications")!
    .entries.push(certificate);
  const english = createEntry("languages");
  english.id = "english";
  english.name = "English";
  english.evidence = [
    { id: "toefl_attachment", entryId: "toefl", archived: false },
  ];
  document.sections.push({
    id: "languages",
    kind: "languages",
    name: "Languages",
    icon: "languages",
    heading: { "en-US": "Languages" },
    archived: false,
    entries: [english],
  });
  resume.selection.push({
    sectionId: "languages",
    hidden: true,
    entryIds: ["english"],
    fieldIds: [english.fields[0].id],
    achievementIds: [],
    linkIds: [],
    evidenceIds: ["toefl_attachment"],
    hiddenEvidenceDetails: { toefl_attachment: { organization: true } },
  });
  const { rows, batch } = review(workspace, exported(workspace, ["english"]), [
    { ...include, target: { sectionId: "languages" } },
    {
      ...exclude,
      before: false,
      target: {
        sectionId: "languages",
        entryId: "english",
        fieldId: "toefl_attachment",
        property: "score",
      },
    },
  ]);
  expect(rows.map(({ status }) => status)).toEqual(["eligible", "eligible"]);
  const details = (selected: number[]) =>
    batch(selected)
      .effects.get(0)![0]
      .groups.flatMap(({ items }) => items)
      .find(({ id }) => id === "toefl_attachment")!.details!;
  expect(JSON.stringify(details([0]))).not.toContain("ETS");
  expect(details([0])).toContainEqual(
    expect.objectContaining({ value: "110", removed: false }),
  );
  expect(details([0, 1])).toContainEqual(
    expect.objectContaining({ value: "110", removed: true }),
  );
  expect(batch([0, 1]).content.selection.at(-1)!.hiddenEvidenceDetails).toEqual(
    { toefl_attachment: { organization: true, score: true } },
  );
});

it.each([true, false])(
  "gives both prompts the evidence rules and an example with its stated result (PDF available: %s)",
  (pdfAvailable) => {
    const workspace = orderedProjects();
    const source = exported(workspace);
    const prompt = reviewInstructions(
      source.resume,
      { ...source.review, pdfAvailable },
      { goal: { kind: "none" }, pages: null },
    );
    const [opening, rest] = prompt.split("**Content & order proposals**");
    expect(opening).toMatch(
      pdfAvailable ? /what a recruiter sees/ : /could not be generated/,
    );
    expect(rest).toContain("top-level selectionContextId");
    expect(rest).toMatch(/before value from the original export/);
    expect(rest).toMatch(/manual: true.*before: null/);
    const edits: unknown[] = JSON.parse(
      rest.split("```json\n")[1].split("\n```")[0],
    );
    const { rows, batch } = review(workspace, source, edits);
    expect(rows.map(({ status }) => status)).toEqual(["eligible", "eligible"]);
    for (const selected of [
      [0, 1],
      [1, 0],
    ])
      expect(order(batch(selected).content)).toEqual([
        "atlas",
        "drift",
        "comet",
        "beacon",
        "ember",
      ]);
    expect(
      order(
        review(workspace, source, [...edits].reverse()).batch([0, 1]).content,
      ),
    ).toEqual(["atlas", "drift", "comet", "beacon", "ember"]);
    expect(batch([0]).issues.get(0)).toMatch(/different places/);
  },
);

it("explains competing, cyclic, and unanchored moves independently of their order", () => {
  const ids = ["a", "b", "c", "d"];
  const conflicts = (
    ...moves: {
      id: string;
      after: Parameters<typeof resolveMoves>[1][0]["after"];
    }[]
  ) =>
    [moves, [...moves].reverse()].map((items) => {
      const result = resolveMoves(
        ids,
        items.map((item) => ({ ...item, index: ids.indexOf(item.id) })),
      );
      return "conflicts" in result
        ? [...result.conflicts.keys()].sort()
        : result.ids;
    });
  const same = (value: unknown) => [value, value];
  expect(
    conflicts(
      { id: "c", after: { afterId: "a" } },
      { id: "d", after: { afterId: "a" } },
    ),
  ).toEqual(same([2, 3]));
  expect(
    conflicts(
      { id: "c", after: { afterId: "d" } },
      { id: "d", after: { afterId: "c" } },
    ),
  ).toEqual(same([2, 3]));
  expect(
    conflicts(
      { id: "c", after: { afterId: "d" } },
      { id: "d", after: { beforeId: "c" } },
    ),
  ).toEqual(same([2, 3]));
  expect(conflicts({ id: "d", after: { afterId: null } })).toEqual(
    same(["d", "a", "b", "c"]),
  );
  expect(
    conflicts(
      { id: "c", after: { afterId: "a" } },
      { id: "d", after: { beforeId: "b" } },
    ),
  ).toEqual(same(["a", "c", "d", "b"]));
});

it("combines an inclusion, an exclusion, and a move of the included item", () => {
  const workspace = orderedProjects();
  workspace.resume.selection.at(-1)!.hiddenEntryIds = ["ember"];
  const { rows, batch } = review(workspace, exported(workspace, ["ember"]), [
    move("ember", false, { afterId: null, beforeId: "beacon" }),
    { ...exclude, ...project("atlas") },
    { ...include, ...project("ember") },
  ]);
  expect(rows.map(({ status }) => status)).toEqual(Array(3).fill("eligible"));
  expect(batch([0]).issues.get(0)).toMatch(/inclusion of “ember”/);
  expect(batch([0, 2]).issues.get(0)).toMatch(/different places/);
  const { content, issues } = batch([0, 1, 2]);
  expect(issues.size).toBe(0);
  expect(content.selection.at(-1)).toMatchObject({
    entryIds: ["ember", "beacon", "comet", "drift", "atlas"],
    hiddenEntryIds: ["atlas"],
  });
});

it("protects overlapping draft edits and keeps unrelated ones", () => {
  const workspace = orderedProjects();
  const source = exported(workspace);
  const draft: ResumeContent = structuredClone({
    selection: workspace.resume.selection,
    profileSelection: [],
    summaryIncluded: false,
  });
  draft.selection.at(-1)!.entryIds.reverse();
  draft.selection.find(({ sectionId }) => sectionId === "skills")!.entryIds = [
    "typescript",
    "postgresql",
  ];
  const { rows, batch } = review(
    workspace,
    source,
    [
      move("drift", { afterId: "comet", beforeId: "ember" }, { afterId: null }),
      move(
        "typescript",
        { afterId: null, beforeId: "postgresql" },
        { beforeId: null },
        "skills",
      ),
    ],
    draft,
  );
  expect(rows.map(({ status }) => status)).toEqual(["local", "eligible"]);
  const { content } = batch([1]);
  expect(order(content, "skills")).toEqual(["postgresql", "typescript"]);
  expect(order(content)).toEqual([...names].reverse());
  expect(content.profileSelection).toEqual([]);
});

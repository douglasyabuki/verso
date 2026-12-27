import { expect, it, vi } from "vitest";

import { createEntry } from "@/lib/career/model";
import { reviewInstructions } from "@/lib/career/review-instructions";
import {
  buildProposalPatch,
  parseReviewProposal,
  readPastedProposal,
  readReviewProposal,
  REVIEW_PROPOSAL_BYTES,
  reviewProposalRows,
} from "@/lib/career/review-proposal";
import { resumeReviewWorkspace } from "@/tests/fixtures/resume-review";
import { CURRENT_ROLE_WORDING } from "@/types-and-constants/career";

const original = "Automated deployment checks with GitHub Actions.";
const inherited = "Built automated deployment checks.";
const edit = {
  area: "Wording",
  operation: "customize",
  location: "Untrusted path",
  target: {
    sectionId: "experience",
    entryId: "northwind",
    fieldId: "deployment_checks",
  },
  before: original,
  beforeSource: "custom",
  after: "Used GitHub Actions to automate deployment checks.",
  reason: "Emphasize workflow automation.",
};
const file = (edits: unknown[], metadata = {}) =>
  JSON.stringify({
    format: "verso.review-proposal",
    schemaVersion: 1,
    resumeId: "software_engineer",
    baseRevision: 42,
    reviewId: "a7k3",
    edits,
    ...metadata,
  });

function parse(edits: unknown[], metadata?: object) {
  const proposal = parseReviewProposal(
    file(edits, metadata),
    "software_engineer",
  );
  if (typeof proposal === "string") throw new Error(proposal);
  return proposal;
}

function fixture() {
  const { document, resume } = resumeReviewWorkspace();
  const review = (edits: unknown[], draft?: typeof resume.overrides) =>
    reviewProposalRows(parse(edits), document, resume, draft, resume.overrides);
  return { document, resume, review };
}

it("bounds local file reads and counts all edits before validating individual rows", async () => {
  const text = vi.fn(async () => file([edit]));
  expect(
    await readReviewProposal(
      { size: REVIEW_PROPOSAL_BYTES + 1, text },
      "software_engineer",
    ),
  ).toMatch(/4 MiB/);
  expect(text).not.toHaveBeenCalled();
  expect(
    await readReviewProposal(
      { size: REVIEW_PROPOSAL_BYTES, text },
      "software_engineer",
    ),
  ).toMatchObject({ reviewId: "a7k3" });

  const edits = Array.from({ length: 200 }, () => null);
  expect(parse(edits).edits).toHaveLength(200);
  const oversized = file([...edits, edit]);
  expect(Buffer.byteLength(oversized)).toBeLessThan(REVIEW_PROPOSAL_BYTES);
  expect(parseReviewProposal(oversized, "software_engineer")).toMatch(
    /200 edits/,
  );
});

it("validates v1 envelopes, full language tags, and bounded display metadata", () => {
  expect(parse([edit], { language: "zh-Hant-TW" }).language).toBe("zh-Hant-TW");
  expect(parse([edit]).language).toBeUndefined();
  expect(
    parseReviewProposal(
      file([edit], { language: "en_US" }),
      "software_engineer",
    ),
  ).toMatch(/valid identity/);
  expect(
    parseReviewProposal(
      file([edit], { schemaVersion: 3 }),
      "software_engineer",
    ),
  ).toMatch(/unsupported/);
  expect(parseReviewProposal(file([edit]), "another_resume")).toMatch(
    /different resume/,
  );
  expect(
    parseReviewProposal(
      file([edit], { reviewId: "x".repeat(121) }),
      "software_engineer",
    ),
  ).toMatch(/valid identity/);
  const rows = fixture().review([
    { ...edit, after: "x".repeat(20_001) },
    { ...edit, location: "x".repeat(20_001) },
    { ...edit, reason: "x".repeat(20_001) },
    { ...edit, target: { fieldId: "x".repeat(121) } },
    { ...edit, operation: "invent" },
    edit,
  ]);
  expect(rows.map(({ status }) => status)).toEqual([
    "malformed",
    "malformed",
    "malformed",
    "malformed",
    "manual",
    "eligible",
  ]);
  expect(rows[1].location).toBe("Suggestion 2");
});

it("keeps supported manual shapes visible beside Wording and reports unresolved owners and facts", () => {
  const { review } = fixture();
  const rows = review([
    edit,
    { ...edit, target: { ...edit.target, entryId: "college" } },
    { ...edit, target: { fieldId: "deleted" } },
    { ...edit, target: { fieldId: "northwind_start" } },
    { ...edit, target: { fieldId: "release_dashboard_link", property: "url" } },
    { ...edit, manual: true },
    {
      ...edit,
      area: "Content & order",
      operation: "include",
      target: { sectionId: "projects", entryId: "release_dashboard" },
      before: false,
      after: true,
    },
    {
      ...edit,
      area: "Content & order",
      operation: "move",
      before: { afterId: "experience" },
      after: { beforeId: "experience" },
    },
    {
      ...edit,
      area: "Layout",
      operation: "setLayout",
      target: { settingKey: "fontSize", unit: "pt" },
      before: 10,
      after: 11,
    },
    { ...edit, area: "Career details", target: { fieldId: "northwind_start" } },
  ]);
  expect(rows.map(({ status }) => status)).toEqual([
    "eligible",
    ...Array(9).fill("manual"),
  ]);
  expect(rows[0].location).toBe(
    "Wording › Experience › Northwind Labs › Achievement 1",
  );
  expect(rows[1]).toMatchObject({
    location: "Untrusted path",
    message: expect.stringMatching(/does not own/),
  });
  expect(rows[2].message).toMatch(/deleted/);
  expect(rows[3].message).toMatch(/shared fact/);
  expect(rows[4].message).toMatch(/Link destinations/);
});

it("resolves a certification to its owner and identifies a resume-wide label that clears to omit", () => {
  const { document, resume, review } = fixture();
  const certifications = document.sections.find(
    ({ kind }) => kind === "certifications",
  )!;
  const certificate = createEntry("certifications");
  certificate.name = "TOEFL";
  certificate.fields[0].wording["en-US"] = "TOEFL";
  certifications.entries.push(certificate);
  const language = createEntry("languages");
  language.evidence = [
    { id: "toefl_attachment", entryId: certificate.id, archived: false },
  ];
  document.sections.push({
    id: "languages",
    kind: "languages",
    name: "Languages",
    icon: "languages",
    heading: { "en-US": "Languages" },
    archived: false,
    entries: [language],
  });
  document.sections[0].entries[0].ongoing = true;
  resume.overrides[CURRENT_ROLE_WORDING] = "Present";
  const rows = review([
    {
      ...edit,
      before: "TOEFL",
      beforeSource: "inherited",
      after: "TOEFL iBT",
      target: {
        sectionId: certifications.id,
        entryId: certificate.id,
        fieldId: certificate.fields[0].id,
      },
    },
    {
      ...edit,
      before: "Present",
      after: "",
      target: { fieldId: CURRENT_ROLE_WORDING },
    },
  ]);
  expect(rows[0]).toMatchObject({
    status: "eligible",
    location: expect.stringMatching(/Certifications › TOEFL/),
    target: { row: { included: false } },
  });
  expect(rows[1]).toMatchObject({
    status: "eligible",
    target: { row: { owner: "resume" } },
    proposed: { source: "inherited", value: "" },
  });
  expect(buildProposalPatch(resume.overrides, rows, rows)).not.toHaveProperty(
    CURRENT_ROLE_WORDING,
  );
  resume.selection.push({
    sectionId: "languages",
    entryIds: [language.id],
    fieldIds: [language.fields[0].id],
    achievementIds: [],
    linkIds: [],
    evidenceIds: ["toefl_attachment"],
  });
  const [attached] = review([rows[0].edit]);
  expect(attached).toMatchObject({
    target: { sectionId: certifications.id, row: { included: true } },
  });
});

it("matches rich wording structurally and keeps unverifiable plain quotes manual", () => {
  const { resume, review } = fixture();
  const rich = [
    {
      text: original,
      bold: true as const,
      emphasis: false,
      href: "https://example.org",
    },
  ];
  resume.overrides.deployment_checks = rich;
  const rows = review([
    { ...edit, before: rich, after: [{ ...rich[0], text: edit.after }] },
    edit,
    { ...edit, before: [{ ...rich[0], href: "https://example.net" }] },
    { ...edit, before: [{ ...rich[0], emphasis: true }] },
    {
      ...edit,
      before: "Experience",
      beforeSource: "inherited",
      target: { fieldId: "experience" },
      after: rich,
    },
  ]);
  expect(rows.map(({ status }) => status)).toEqual([
    "eligible",
    "manual",
    "stale",
    "stale",
    "manual",
  ]);
  expect(rows[1].message).toMatch(/formatting or inline links/);
});

it("distinguishes stale same-text source changes, intentional blanks, and applied source/value pairs", () => {
  const { resume, review } = fixture();
  resume.overrides.experience = "Experience";
  const blank = {
    ...edit,
    target: { fieldId: "experience" },
    before: "Experience",
    beforeSource: "inherited",
    after: "",
  };
  const rows = review([
    blank,
    { ...blank, beforeSource: "custom" },
    { ...blank, after: "Experience" },
    { ...blank, beforeSource: "custom", after: "Experience" },
    {
      ...blank,
      beforeSource: "custom",
      operation: "useCareerWording",
      after: "Experience",
    },
  ]);
  expect(rows.map(({ status }) => status)).toEqual([
    "stale",
    "eligible",
    "stale",
    "applied",
    "eligible",
  ]);
  expect(rows[0].message).toMatch(/source changed/);
  expect(rows[2].message).toMatch(/already present/);
  expect(buildProposalPatch(resume.overrides, [rows[1]], rows)).toHaveProperty(
    "experience",
    "",
  );
  expect(
    buildProposalPatch(resume.overrides, [rows[4]], rows),
  ).not.toHaveProperty("experience");
});

it("rechecks inherited wording, protects locally edited fields, and rejects duplicate or changed batches", () => {
  const { document, resume, review } = fixture();
  const removal = {
    ...edit,
    beforeSource: undefined,
    operation: "useCareerWording",
    after: inherited,
  };
  const draft = { ...resume.overrides, experience: "Career experience" };
  const rows = review(
    [
      removal,
      edit,
      {
        ...edit,
        target: { fieldId: "experience" },
        before: "Experience",
        beforeSource: "inherited",
      },
    ],
    draft,
  );
  expect(rows[0].confirmation).toMatchObject({
    saved: { value: original },
    proposed: { source: "inherited" },
    inherited,
  });
  expect(rows[2].status).toBe("local");
  const confirmations = { 0: rows[0].confirmation! };
  expect(buildProposalPatch(draft, [rows[0]], rows)).toBeNull();
  expect(
    buildProposalPatch(draft, [rows[0]], rows, confirmations),
  ).not.toHaveProperty("deployment_checks");
  expect(
    buildProposalPatch(draft, [rows[0], rows[1]], rows, confirmations),
  ).toBeNull();
  expect(buildProposalPatch(draft, [rows[1]], rows)).toEqual({
    ...draft,
    deployment_checks: edit.after,
  });
  document.sections[0].entries[0].achievements[0].wording["en-US"] =
    "Updated shared wording";
  const current = review([removal, edit], draft);
  expect(current[0].status).toBe("stale");
  expect(
    buildProposalPatch(draft, [rows[0]], current, confirmations),
  ).toBeNull();
});

it.each([true, false])(
  "copies an importable proposal example with the exact language (PDF available: %s)",
  (pdfAvailable) => {
    const { resume } = fixture();
    const prompt = reviewInstructions(
      { ...resume, language: "pt-BR", revision: 42 },
      {
        id: "a7k3",
        selectionContextId: "context",
        pdfAvailable,
        profileIncluded: false,
        areas: ["Wording", "Content & order"],
      },
      { goal: { kind: "none" }, pages: 1 },
    );
    const example = prompt.split("```json\n").at(-1)!.split("\n```")[0];
    const proposal = parseReviewProposal(example, resume.id);
    expect(proposal).toMatchObject({
      language: "pt-BR",
      selectionContextId: "context",
      edits: [
        { edit: { beforeSource: "custom" } },
        { edit: { operation: "include" } },
      ],
    });
    expect(prompt).toContain("even when its value is empty");
    expect(prompt).toContain("shared-only evidence");
  },
);

it("reads pasted proposals with one code fence and rejects other text or oversized input", () => {
  const json = JSON.stringify({
    format: "verso.review-proposal",
    schemaVersion: 1,
    resumeId: "software_engineer",
    language: "en-US",
    baseRevision: 1,
    reviewId: "test",
    edits: [],
    questions: ["Keep the ``` fence?\nYes."],
  });
  const read = (text: string) => readPastedProposal(text, "software_engineer");
  for (const text of [
    json,
    `\n ${json} \n`,
    `\`\`\`json\n${json}\n\`\`\``,
    `\`\`\`\r\n${json}\r\n\`\`\`\n`,
  ])
    expect(read(text)).toMatchObject({ reviewId: "test" });
  for (const text of [`Here it is:\n${json}`, `\`\`\`json\n${json}`, "{", ""])
    expect(read(text)).toMatch(/not valid JSON/);
  expect(read(" ".repeat(4 * 1024 * 1024 + 1))).toMatch(/4 MiB or less/);
});

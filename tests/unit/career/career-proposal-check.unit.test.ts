import { describe, expect, it } from "vitest";

import { careerDetailsParts } from "@/lib/agent-review/parts";
import { checkCareerProposal } from "@/lib/career/career-proposal-check";
import {
  type CareerDetailsExport,
  defaultShareSelection,
  exportCareerDetails,
  sectionShareSelection,
} from "@/lib/career/career-share";
import { createCareerDocument, createEntry } from "@/lib/career/model";

const WORKSPACE = "workspace";

/** Workspace with one filled role. */
function workspace(entries = 1) {
  const document = createCareerDocument();
  const section = document.sections.find(({ kind }) => kind === "experience")!;
  section.entries = Array.from({ length: entries }, (_, index) => {
    const entry = createEntry("experience");
    entry.name = `Role ${index + 1}`;
    entry.fields[0].wording = { "en-US": `Engineer ${index + 1}` };
    return entry;
  });
  return { document, section };
}

const share = (contact = false) => {
  const { document, section } = workspace();
  document.profile.fields[0].wording = { "en-US": "Ana Example" };
  const details = exportCareerDetails(
    document,
    { handoffId: "h", workspaceId: WORKSPACE, revision: 3 },
    { ...defaultShareSelection(document), contact },
  );
  return { details, entry: section.entries[0], section };
};

const check = (
  details: CareerDetailsExport | null,
  changes: object[],
  extra: object = {},
) =>
  checkCareerProposal(
    JSON.stringify({
      format: "verso.career-proposal",
      schemaVersion: 1,
      handoffId: "h",
      proposalId: "one",
      ...(details && { workspaceId: WORKSPACE, revision: 3 }),
      changes: changes.map((change, index) => ({
        id: `c${index + 1}`,
        reason: "Asked",
        source: "user",
        ...change,
      })),
      ...extra,
    }),
    WORKSPACE,
    details,
  );

const name = (before: string | null) => ({
  op: "set",
  target: { profile: "fullName" },
  property: "wording",
  language: "en-US",
  before,
  after: "Ana Maria Example",
});

describe("checkCareerProposal", () => {
  it("accepts additions in any language when nothing was shared", async () => {
    const result = await check(null, [
      {
        op: "addSection",
        key: "work",
        kind: "experience",
        name: "Experience",
        heading: { "pt-BR": "Experiência" },
      },
      {
        op: "addEntry",
        key: "role",
        section: { key: "work" },
        name: "Role",
        fields: { title: { wording: { "pt-BR": "Analista" } } },
      },
      name(null),
    ]);
    expect(result).toMatchObject({ changes: 3, additions: 3, issues: [] });
  });

  it("refuses saved records and quoted values without a share", async () => {
    const { entry } = share();
    expect(
      await check(null, [
        {
          op: "addItem",
          owner: { id: entry.id },
          key: "k",
          item: { type: "detail", wording: { "en-US": "Text" } },
        },
        name("Ana Example"),
      ]),
    ).toMatchObject({
      issues: [
        { changeId: "c1", code: "not_shared" },
        { changeId: "c2", code: "not_shared" },
      ],
    });
    expect(
      await check(null, [name(null)], { workspaceId: WORKSPACE, revision: 3 }),
    ).toHaveProperty("refused");
  });

  it("checks quoted values against the share, not the saved workspace", async () => {
    const { details, entry } = share(true);
    const title = (before: string) => ({
      op: "set",
      target: { id: entry.fields[0].id },
      property: "wording",
      language: "en-US",
      before,
      after: "Lead",
    });
    expect(
      await check(details, [title("Engineer 1"), name("Ana Example")]),
    ).toMatchObject({ changes: 2, additions: 0, issues: [] });
    expect(await check(details, [title("Wrong")])).toMatchObject({
      issues: [{ code: "before_mismatch" }],
    });
  });

  it("protects a withheld value that is filled in", async () => {
    expect(await check(share().details, [name(null)])).toHaveProperty(
      "refused",
    );
  });

  it("reports mistakes and keys from outside the proposal", async () => {
    const { details, section } = share();
    expect(
      await check(details, [
        {
          op: "addEntry",
          key: "role",
          section: { id: section.id },
          name: "Role",
          ongoing: true,
          fields: { end: { fact: "2024" } },
        },
        {
          op: "addItem",
          owner: { key: "earlier" },
          key: "k",
          item: { type: "detail", wording: { "en-US": "Text" } },
        },
      ]),
    ).toMatchObject({
      issues: [
        { changeId: "c1", code: "invalid" },
        { changeId: "c2", code: "unknown_key" },
      ],
    });
  });
});

it("keeps every part of long details valid and complete", () => {
  const { document, section } = workspace(200);
  const details = exportCareerDetails(
    document,
    { handoffId: "h", workspaceId: WORKSPACE, revision: 3 },
    defaultShareSelection(document),
  );
  const parts = careerDetailsParts(details);
  expect(parts.length).toBeGreaterThan(2);
  const read = parts.map(
    (part) => JSON.parse(part) as Partial<CareerDetailsExport>,
  );
  expect(parts.every((part) => part.length <= 30_000)).toBe(true);
  expect(
    read.flatMap(({ sections = [] }) =>
      sections.flatMap(({ entries }) => entries.map(({ id }) => id)),
    ),
  ).toEqual(section.entries.map(({ id }) => id));
});

it("starts a section share without anything else", () => {
  const { document, section } = workspace(2);
  section.entries[1].archived = true;
  expect(sectionShareSelection(document, section.id)).toMatchObject({
    contact: false,
    summary: false,
    sectionIds: [section.id],
    entryIds: [section.entries[0].id],
  });
});

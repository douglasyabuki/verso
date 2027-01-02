import { expect, it } from "vitest";

import {
  bulkSelectable,
  countCareerReview,
  needsAttention,
  reviewCareerProposal,
} from "@/lib/career/career-proposal-review";
import {
  careerProposalIds,
  readCareerProposal,
} from "@/lib/career/career-update-proposal";
import {
  applyScope,
  createCareerDocument,
  createEntry,
} from "@/lib/career/model";

const common = { reason: "Requested", source: "user" };

async function setup() {
  const blank = createCareerDocument();
  const role = {
    ...createEntry("experience"),
    id: "role",
    name: "Northwind",
  };
  role.fields[0].wording = { "en-US": "Analyst" };
  role.fields[1].wording = { "en-US": "Northwind" };
  role.fields[3].fact = "2021";
  const experience = blank.sections[0].id;
  const document = applyScope(blank, `new-entry/${experience}/role`, role);
  const parsed = readCareerProposal(
    JSON.stringify({
      format: "verso.career-proposal",
      schemaVersion: 1,
      handoffId: "handoff",
      proposalId: "one",
      changes: [
        {
          ...common,
          id: "section",
          op: "addSection",
          key: "awards",
          kind: "custom",
          name: "Awards",
          heading: { "en-US": "Awards" },
        },
        {
          ...common,
          id: "award",
          op: "addEntry",
          key: "award",
          section: { key: "awards" },
          name: "Best report",
          fields: {},
        },
        {
          ...common,
          id: "detail",
          op: "addItem",
          key: "detail",
          owner: { key: "award" },
          item: { type: "detail", wording: { "en-US": "Won in 2023." } },
        },
        {
          ...common,
          id: "start",
          op: "set",
          target: { id: role.fields[3].id },
          property: "fact",
          before: "2021",
          after: "2021-06",
        },
        {
          ...common,
          id: "title",
          op: "set",
          target: { id: role.fields[0].id },
          property: "wording",
          language: "en-US",
          before: "Data clerk",
          after: "Data Analyst",
        },
        {
          ...common,
          id: "again",
          op: "addEntry",
          key: "again",
          section: { id: experience },
          name: "Northwind",
          fields: {
            title: { wording: { "en-US": "Analyst" } },
            organization: { wording: { "en-US": "Northwind" } },
            start: { fact: "2021" },
          },
        },
      ],
    }),
  );
  if (typeof parsed === "string") throw new Error(parsed);
  const ids = await careerProposalIds("workspace", parsed);
  return (choices: Partial<Parameters<typeof reviewCareerProposal>[1]> = {}) =>
    reviewCareerProposal(parsed, {
      workspaceId: "workspace",
      document,
      ids,
      selected: [],
      skipped: [],
      saved: [],
      inUpdate: [],
      ...choices,
    });
}

const picked = (
  rows: ReturnType<typeof reviewCareerProposal>,
  key: "selected" | "usable",
) => rows.filter((row) => row[key]).map(({ id }) => id);

it("leaves decisions about duplicates, stale values, and shared facts to the user", async () => {
  const review = await setup();
  const rows = review();
  expect(rows.filter(needsAttention).map(({ id }) => id)).toEqual([
    "title",
    "again",
  ]);
  expect(bulkSelectable(rows)).toEqual(["section", "award", "detail"]);
  expect(rows[5].similar).toEqual({ id: "role", name: "Northwind" });
  expect(countCareerReview(rows)).toEqual({
    additions: 4,
    changes: 2,
    attention: 2,
    selected: 0,
    skipped: 0,
    remaining: 6,
  });
});

it("selects a new record only together with its parents", async () => {
  const review = await setup();
  expect(picked(review({ selected: ["detail"] }), "selected")).toEqual([]);
  const selected = ["section", "award", "detail"];
  expect(picked(review({ selected }), "selected")).toEqual(selected);
  expect(picked(review({ selected, skipped: ["award"] }), "selected")).toEqual([
    "section",
  ]);
});

it("tracks what is in the update and what was saved", async () => {
  const review = await setup();
  const rows = review({
    inUpdate: ["section", "award"],
    saved: ["title"],
    skipped: ["again"],
  });
  expect(rows.map(({ progress }) => progress)).toEqual([
    "update",
    "update",
    "new",
    "new",
    "saved",
    "skipped",
  ]);
  expect(rows[2]).toMatchObject({
    usable: false,
    waitsFor: "Best report · New entry",
  });
  expect(countCareerReview(rows)).toMatchObject({ remaining: 2, skipped: 1 });
});

it("applies the user's text to the suggestion", async () => {
  const review = await setup();
  const [, , detail] = review({ edits: { detail: "Won twice." } });
  expect(detail).toMatchObject({ text: "Won twice.", edited: true });
  expect(detail.usable).toBe(true);
  expect(detail.rich).toBe(true);
});

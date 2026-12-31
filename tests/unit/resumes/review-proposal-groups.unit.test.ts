import { expect, it } from "vitest";

import type { ProposalRow } from "@/lib/career/review-proposal";
import {
  groupProposalRows,
  proposalTabs,
  splitLocation,
} from "@/lib/career/review-proposal-groups";

const row = (
  index: number,
  status: ProposalRow["status"],
  area?: string,
): ProposalRow => ({
  index,
  status,
  location: "",
  ...(area && {
    edit: {
      area,
      operation: "replace",
      target: {},
      before: "",
      after: "",
      reason: "",
    },
  }),
});

it("lists only the tabs a proposal needs, with unreadable and unknown edits together", () => {
  const rows = [
    row(0, "manual", "Career details"),
    row(1, "eligible", "Wording"),
    row(2, "stale", "Wording"),
    row(3, "malformed"),
    row(4, "manual", "toString"),
  ];
  expect(proposalTabs(rows, 2, 13)).toEqual([
    { id: "wording", count: 2, ready: 1 },
    { id: "career", count: 1, ready: 0 },
    { id: "other", count: 2, ready: 0 },
    { id: "assessment", count: 13, ready: 0 },
    { id: "questions", count: 2, ready: 0 },
  ]);
  expect(proposalTabs([], 0, null)).toEqual([]);
});

it("keeps a selected suggestion with the ready ones after it becomes stale", () => {
  const rows = [
    row(0, "stale", "Wording"),
    row(1, "eligible", "Wording"),
    row(2, "manual", "Wording"),
    row(3, "applied", "Wording"),
  ];
  const indexes = (selected: number[]) =>
    Object.values(groupProposalRows(rows, selected)).map((group) =>
      group.map(({ index }) => index),
    );
  expect(indexes([])).toEqual([[1], [2], [0, 3]]);
  expect(indexes([0])).toEqual([[0, 1], [2], [3]]);
});

it("splits verified and agent-written locations without the editor name", () => {
  expect(splitLocation("Content & order › Projects")).toEqual({
    path: "",
    name: "Projects",
  });
  expect(splitLocation("Experience → Northwind → Achievement 1")).toEqual({
    path: "Experience › Northwind",
    name: "Achievement 1",
  });
  expect(splitLocation("Wording")).toEqual({ path: "", name: "Wording" });
});

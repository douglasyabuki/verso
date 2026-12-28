import { expect, it } from "vitest";

import { REVIEW_PART_CHARACTERS, reviewParts } from "@/lib/agent-review/parts";
import {
  exportResumeReview,
  prepareResumeReview,
} from "@/lib/career/resume-review";
import { reviewInstructions } from "@/lib/career/review-instructions";
import workspace from "@/tests/fixtures/large-review-workspace.json";
import type { CareerDocument } from "@/types-and-constants/career";
import { REVIEW_AREAS } from "@/types-and-constants/resume-review";

/** Join parts the way an agent is told to: lists continue across parts. */
function join(parts: string[]) {
  const merge = (current: unknown, next: unknown): unknown => {
    if (current === undefined) return next;
    if (Array.isArray(current) && Array.isArray(next))
      return [...current, ...next];
    const result = { ...(current as Record<string, unknown>) };
    for (const [key, value] of Object.entries(next as object))
      result[key] = merge(result[key], value);
    return result;
  };
  return parts.map((part) => JSON.parse(part) as unknown).reduce(merge);
}

it("keeps every part valid and within the limit, and restores the review", () => {
  const review = {
    format: "verso.resume-review",
    omitted: undefined,
    empty: [],
    content: Array.from({ length: 40 }, (_, id) => ({
      id,
      text: `Achievement "${id}" — ação`.repeat(5),
    })),
    selection: {
      states: Array.from({ length: 40 }, (_, id) => ({ id, selected: true })),
      orders: [{ ids: ["a", "b"] }],
    },
    layout: { paper: "a4" },
  };
  const parts = reviewParts(review, 1_000);
  expect(parts.length).toBeGreaterThan(3);
  expect(Math.max(...parts.map((part) => part.length))).toBeLessThanOrEqual(
    1_000,
  );
  expect(join(parts)).toEqual(JSON.parse(JSON.stringify(review)));
});

it("splits one oversized item as text without losing characters", () => {
  const review = { a: 1, notes: ["x".repeat(2_500)], z: 2 };
  const parts = reviewParts(review, 1_000);
  expect(Math.max(...parts.map((part) => part.length))).toBeLessThanOrEqual(
    1_000,
  );
  expect(parts.join("")).toContain("x".repeat(2_500));
  expect(parts.at(-1)).toBe('{"z":2}');
});

it("restores a long review from its parts and keeps each result within agent limits", () => {
  const document = workspace as unknown as CareerDocument;
  const [resume] = document.resumes;
  const base = prepareResumeReview(document, resume.id, 42)!;
  for (const areas of [REVIEW_AREAS, ["Layout"] as const]) {
    const review = exportResumeReview(
      base,
      42,
      "v2-1a2b3c4d",
      new Set(),
      true,
      true,
      "context",
      [...areas],
    );
    const json = reviewParts(review);
    expect(join(json)).toEqual(JSON.parse(JSON.stringify(review)));
    const instructions = reviewInstructions(review.resume, review.review, {
      goal: { kind: "keep" },
      pages: 4,
      connector: true,
    });
    for (const part of [...json, instructions])
      expect(part.length).toBeLessThanOrEqual(REVIEW_PART_CHARACTERS);
  }
});

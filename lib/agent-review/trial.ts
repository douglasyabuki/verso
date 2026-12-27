import { reviewParts } from "@/lib/agent-review/parts";
import pages from "@/lib/agent-review/trial-pages.json";
import workspace from "@/lib/agent-review/trial-workspace.json";
import {
  exportResumeReview,
  prepareResumeReview,
} from "@/lib/career/resume-review";
import { reviewInstructions } from "@/lib/career/review-instructions";
import type { CareerDocument } from "@/types-and-constants/career";
import {
  REVIEW_AREAS,
  type ReviewArea,
  type ReviewPageGoal,
} from "@/types-and-constants/resume-review";

/** Fictional saved workspace. Its IDs are fixed so every server instance serves the same review. */
export const trialDocument = workspace as unknown as CareerDocument;
const REVISION = 1;

function trialReview(
  id: string,
  selectionContextId: string,
  areas: readonly ReviewArea[],
  goal: ReviewPageGoal,
) {
  const [resume] = trialDocument.resumes;
  const base = prepareResumeReview(trialDocument, resume.id, REVISION)!;
  const text = areas.some((area) => area !== "Layout");
  const review = exportResumeReview(
    base,
    REVISION,
    id,
    new Set(text ? base.choices.map(({ entryId }) => entryId) : []),
    text,
    true,
    selectionContextId,
    areas,
  );
  return {
    id,
    resume,
    review,
    instructions: reviewInstructions(review.resume, review.review, {
      goal,
      pages: pages.length,
      connector: true,
    }),
    json: reviewParts(review),
    pages,
  };
}

export type TrialReview = ReturnType<typeof trialReview>;

let reviews: TrialReview[] | undefined;

/** List the fictional reviews used to check hosted agents. Remove with the trial.
 * The Layout review leaves the resume's text out of its JSON, so an agent that
 * quotes a bullet from it must have read the page images.
 * @returns {TrialReview[]} The same two reviews on every call.
 * @example trialReviews().find(({ id }) => id === reviewId)
 */
export function trialReviews(): TrialReview[] {
  return (reviews ??= [
    trialReview(
      "v2-7ac1d001",
      "0b9c2f0e-6f0e-4c39-9d5e-2f6a4b1d7c01",
      REVIEW_AREAS,
      { kind: "none" },
    ),
    trialReview(
      "v2-7ac1d002",
      "4e1d7a35-93c8-4f0b-8a7e-5c2b9e6f3d02",
      ["Layout"],
      { kind: "max", pages: 3 },
    ),
  ]);
}

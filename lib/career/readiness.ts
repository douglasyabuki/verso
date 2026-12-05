import { resolveResumeOutput } from "@/lib/career/render-input";
import type {
  CareerDocument,
  ResumeOutputAssessment,
} from "@/types-and-constants/career";

/** Assess only one resume's effective output, independently of Save validation.
 * Readiness and every PDF path share `resolveResumeOutput`, so a ready resume always
 * has renderer input and a blocked one names each field to fix.
 * @param document Committed workspace, or a preview projection with draft values applied.
 * @param resumeId Resume identity to assess.
 * @returns {ResumeOutputAssessment} All blocking issues in output order and readiness; missing resumes return one issue.
 * @example assessResumeOutput(document, document.resumes[0].id).ready
 */
export function assessResumeOutput(
  document: Pick<
    CareerDocument,
    "profile" | "summary" | "sections" | "resumes"
  >,
  resumeId: string,
): ResumeOutputAssessment {
  const { ready, issues } = resolveResumeOutput(document, resumeId, null);
  return { ready, issues };
}

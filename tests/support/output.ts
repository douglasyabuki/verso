import { resolveResumeOutput } from "@/lib/career/render-input";
import type { CareerDocument } from "@/types-and-constants/career";
import type { RendererResume } from "@/types-and-constants/renderer";

/** The renderer input a ready resume produces; throws with the blocking issues.
 * @param document Workspace or preview projection.
 * @param resumeId Resume to resolve.
 * @param revision Committed revision, or null for a draft.
 * @returns {RendererResume} Resolved input.
 */
export function renderedInput(
  document: Pick<
    CareerDocument,
    "profile" | "summary" | "sections" | "resumes"
  >,
  resumeId: string,
  revision: number | null = 1,
): RendererResume {
  const resolved = resolveResumeOutput(document, resumeId, revision);
  if (!resolved.input)
    throw new Error(resolved.issues.map((issue) => issue.message).join("\n"));
  return resolved.input;
}

/** The resolved input as JSON, for asserting what the PDF shows.
 * @param document Workspace or preview projection.
 * @param resumeId Resume to resolve.
 * @param revision Committed revision, or null for a draft.
 * @returns {string} JSON of the renderer input; throws when the resume is blocked.
 */
export function renderedText(
  document: Pick<
    CareerDocument,
    "profile" | "summary" | "sections" | "resumes"
  >,
  resumeId: string,
  revision: number | null = 1,
): string {
  return JSON.stringify(renderedInput(document, resumeId, revision));
}

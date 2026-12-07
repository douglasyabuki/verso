import type { AutomaticReleaseAuthorization } from "@/types-and-constants/account";
import type { PublicLinkSummary } from "@/types-and-constants/releases";

type AutomaticReleaseInput = {
  link: PublicLinkSummary | undefined;
  authorization: AutomaticReleaseAuthorization | undefined;
  output:
    { resumeId: string; generation: number; fingerprint: string } | undefined;
  workspaceId: string;
  attempted: ReadonlySet<string>;
};

/** Identify the tab's upload attempt for one Save and its authorized output.
 * @param authorization Original account Save authorization.
 * @returns {string} Stable attempt key for the Save and output digest.
 * @example automaticReleaseKey(authorization)
 */
export function automaticReleaseKey(
  authorization: AutomaticReleaseAuthorization,
): string {
  return JSON.stringify([
    authorization.saveOperationId,
    authorization.fingerprint,
  ]);
}

/** Check that the current preview and opted-in link match an unattempted Save authorization.
 * @param input Current account preview, its link, authorization, and attempted keys.
 * @returns {boolean} Whether this tab can send an upload. The server decides whether latest changes.
 * @example if (shouldReleaseAutomatically(input)) void release()
 */
export function shouldReleaseAutomatically(
  input: AutomaticReleaseInput,
): boolean {
  const { authorization, link, output } = input;
  return Boolean(
    authorization &&
    output &&
    link?.autoRelease &&
    link.resumeId === authorization.resumeId &&
    output.resumeId === authorization.resumeId &&
    output.generation === authorization.generation &&
    output.fingerprint === authorization.fingerprint &&
    input.workspaceId === authorization.workspaceId &&
    !input.attempted.has(automaticReleaseKey(authorization)),
  );
}

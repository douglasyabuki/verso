import type { CareerDocument } from "@/types-and-constants/career";
import {
  type SettingsPanel,
  settingsPanels,
} from "@/types-and-constants/settings";

const opaqueId = "[A-Za-z0-9_-]{1,120}";
const resourceRoute = new RegExp(
  `^(list|entry|section|entries|selection|new-section|resume|resume-overview|resume-versions|resume-details|resume-content|resume-wording|resume-layout|preset|starter|starter-create|language-evidence)/${opaqueId}$|^new-entry/${opaqueId}/${opaqueId}$`,
);
const comparisonRoute = new RegExp(`^resume-compare(?:/${opaqueId})?$`);
const versionRoute = new RegExp(
  `^version-compare/(${opaqueId})/(${opaqueId})(/current)?$`,
);
const views = new Set([
  "overview",
  "profile",
  "summary",
  "sections",
  "resumes",
  "library",
  "presets",
  "starters",
]);

/** Normalize supported URL aliases and reject malformed destinations.
 * @param input Untrusted scope query value.
 * @returns Canonical destination or `unavailable`; never returns private input on rejection.
 * @example parseDestination("backups") // "settings/data"
 */
export function parseDestination(input: unknown): string {
  if (typeof input !== "string" || /[^A-Za-z0-9_/-]/.test(input))
    return "unavailable";
  // The retired Editing & preview panel moved into the PDF preview header.
  if (input === "settings" || input === "settings/editing-preview")
    return "settings/account";
  if (input === "languages") return "settings/languages";
  if (input === "defaults") return "settings/defaults";
  if (input === "backups") return "settings/data";
  if (
    settingsPanel(input) ||
    views.has(input) ||
    resourceRoute.test(input) ||
    isResumeComparison(input) ||
    versionComparison(input)
  )
    return input.replace(/^selection\//, "resume-content/");
  return "unavailable";
}

/** Identify comparison routes with an optional starting resume.
 * @param destination Workspace destination.
 * @returns {boolean} True for the default comparison or one with a valid resume ID segment.
 * @example isResumeComparison("resume-compare/application") // true
 */
export function isResumeComparison(destination: string): boolean {
  return comparisonRoute.test(destination);
}

/** Read the resume and starting version from a version comparison route.
 * A trailing `/current` compares the version with the current saved resume.
 * @param destination Workspace destination.
 * @returns Both IDs and whether the other side is the current saved resume, or null for any other destination.
 * @example versionComparison("version-compare/application/v1/current")?.current // true
 */
export function versionComparison(
  destination: string,
): { resumeId: string; versionId: string; current: boolean } | null {
  const match = versionRoute.exec(destination);
  return (
    match && {
      resumeId: match[1],
      versionId: match[2],
      current: Boolean(match[3]),
    }
  );
}

/** Identify a validated Settings destination.
 * @param destination Canonical URL scope.
 * @returns Selected panel, or null outside Settings.
 * @example settingsPanel("settings/data") // "data"
 */
export function settingsPanel(destination: string): SettingsPanel | null {
  return (
    settingsPanels.find((panel) => destination === `settings/${panel.id}`)
      ?.id ?? null
  );
}

/** Map view destinations to exact workspace editing scopes.
 * @param destination Canonical destination.
 * @returns Scope to open, or null for a non-editing view.
 * @example destinationScope("settings/defaults") // "defaults"
 */
export function destinationScope(destination: string): string | null {
  if (destination === "settings/languages") return "languages";
  if (destination === "settings/defaults") return "defaults";
  if (["profile", "summary", "sections"].includes(destination))
    return destination;
  return resourceRoute.test(destination) &&
    !/^(list|resume-overview|resume-versions)\//.test(destination)
    ? destination
    : null;
}

/** Check resource existence without creating nullable lifecycle records.
 * @param document Current committed workspace.
 * @param destination Canonical destination.
 * @param draftScope Existing creation draft, if any.
 * @returns Whether the destination has a usable resource or creation draft.
 * @example destinationExists(document, "library")
 */
export function destinationExists(
  document: CareerDocument,
  destination: string,
  draftScope?: string,
): boolean {
  if (destination === "unavailable") return false;
  if (
    views.has(destination) ||
    settingsPanel(destination) ||
    isResumeComparison(destination)
  )
    return true;
  if (
    (draftScope === destination &&
      !/^(entry|section|entries)\//.test(destination)) ||
    (destination.startsWith("resume-content/") &&
      draftScope === destination.replace(/^resume-content\//, "selection/"))
  )
    return true;
  const [kind, id] = destination.split("/");
  if (
    [
      "new-entry",
      "new-section",
      "starter-create",
      "language-evidence",
    ].includes(kind)
  )
    return false;
  if (kind === "preset") return document.presets.some((item) => item.id === id);
  if (kind === "starter")
    return document.starters.some((item) => item.id === id);
  if (
    kind.startsWith("resume") ||
    kind === "selection" ||
    kind === "version-compare"
  )
    return document.resumes.some((item) => item.id === id);
  if (kind === "entry")
    return document.sections.some((section) =>
      section.entries.some((entry) => entry.id === id),
    );
  return document.sections.some((section) => section.id === id);
}

/** Base path that serves the workspace for guests and account owners. */
export const workspaceBasePath = "/app";

/** Read the raw workspace destination from a workspace URL.
 * @param url Current workspace URL, such as `window.location`.
 * @returns {string} Untrusted destination text: the path after `/app/`, else the legacy `scope` query value, else `overview`. Callers validate it with `parseDestination`.
 * @example destinationFromUrl(new URL("https://verso.test/app/settings/data")) // "settings/data"
 */
export function destinationFromUrl(url: {
  pathname: string;
  search: string;
}): string {
  const prefix = `${workspaceBasePath}/`;
  const path = url.pathname.startsWith(prefix)
    ? url.pathname.slice(prefix.length).replace(/\/+$/, "")
    : "";
  if (path) return path;
  return new URLSearchParams(url.search).get("scope") ?? "overview";
}

/** Build the canonical workspace URL for a validated destination.
 * @param current URL whose origin, other query parameters, and hash are kept.
 * @param destination Canonical destination from `parseDestination`.
 * @returns {URL} New URL at `/app` for `overview`, otherwise `/app/<destination>`, without the legacy `scope` parameter.
 * @example destinationUrl(new URL("https://verso.test/app?scope=resumes"), "resumes").pathname // "/app/resumes"
 */
export function destinationUrl(current: URL, destination: string): URL {
  const url = new URL(current);
  url.pathname =
    destination === "overview"
      ? workspaceBasePath
      : `${workspaceBasePath}/${destination}`;
  url.searchParams.delete("scope");
  return url;
}

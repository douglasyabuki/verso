import { effectiveResume, resolveResumeWording } from "@/lib/career/resumes";
import { wordingText } from "@/lib/career/wording";
import { canonicalPdfColors } from "@/lib/output/colors";
import {
  CAREER_TEMPLATE,
  type CareerDocument,
} from "@/types-and-constants/career";
import type {
  KeepOverflow,
  RendererResume,
} from "@/types-and-constants/renderer";

/** The renderer assets an output was, or will be, produced with: the served
 * manifest in the browser worker, `assets.lock.json` on the server. */
export type RendererIdentity = {
  version: string;
  core: Record<string, { sha256: string; bytes: number }>;
  packs: Record<string, { sha256: string; fontSha256: string }>;
};

/** Serialize JSON with sorted object keys, so equal values hash equally everywhere.
 * @param value JSON-compatible value without undefined array members.
 * @returns {string} Compact JSON whose object keys are in code-unit order at every depth; undefined properties are omitted.
 * @example canonicalJson({ b: 1, a: [true] }) // '{"a":[true],"b":1}'
 */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.keys(value)
      .filter((key) => (value as Record<string, unknown>)[key] !== undefined)
      .sort()
      .map(
        (key) =>
          `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`,
      )
      .join(",")}}`;
  return JSON.stringify(value);
}

/** Hash text with SHA-256 through Web Crypto, available in browsers, workers, and Node.
 * @param text Text encoded as UTF-8.
 * @returns {Promise<string>} Lowercase hexadecimal digest.
 * @example await sha256Hex("") // "e3b0c442…"
 */
export async function sha256Hex(text: string | Uint8Array): Promise<string> {
  const bytes =
    typeof text === "string" ? new TextEncoder().encode(text) : text;
  const digest = await crypto.subtle.digest(
    "SHA-256",
    bytes as Uint8Array<ArrayBuffer>,
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

/** Describe what a resume's rendered output depends on, independently of its revision:
 * the resolved input, template, renderer assets, and the selected fonts' hashes.
 * @param input Resolved renderer input; its revision is ignored.
 * @param packs Font packs the input needs.
 * @param identity Renderer assets the output uses.
 * @returns {string} Canonical JSON; equal descriptions mean equal output. Throws for an unknown pack.
 * @example fingerprintDescription(resolved.input!, resolved.packs, lock)
 */
export function fingerprintDescription(
  input: RendererResume,
  packs: readonly string[],
  identity: RendererIdentity,
): string {
  const { revision: _revision, settings, ...content } = input;
  void _revision;
  return canonicalJson({
    format: "verso-output-fingerprint@1",
    template: CAREER_TEMPLATE,
    renderer: {
      version: identity.version,
      core: Object.fromEntries(
        Object.entries(identity.core).map(([name, { sha256 }]) => [
          name,
          sha256,
        ]),
      ),
    },
    fonts: [...new Set(packs)].sort().map((pack) => {
      const entry = identity.packs[pack];
      if (!entry) throw new Error(`Unknown font pack ${pack}`);
      return { pack, font: entry.fontSha256 };
    }),
    input: { ...content, settings: canonicalPdfColors(settings) },
  });
}

/** Identify a resume's rendered output independently of its committed revision.
 * The same input, template, renderer assets, and selected fonts always give the same
 * fingerprint in the browser worker and on the server; anything visible that changes
 * gives a different one.
 * @param input Resolved renderer input; its revision is ignored.
 * @param packs Font packs the input needs.
 * @param identity Renderer assets the output uses.
 * @returns {Promise<string>} "sha256:" and the hexadecimal SHA-256 of `fingerprintDescription`.
 * @example await outputFingerprint(resolved.input!, resolved.packs, lock)
 */
export async function outputFingerprint(
  input: RendererResume,
  packs: readonly string[],
  identity: RendererIdentity,
): Promise<string> {
  return `sha256:${await sha256Hex(fingerprintDescription(input, packs, identity))}`;
}

/** Resolve the effective full-name wording a resume renders, for release file names.
 * @param document Committed validated workspace.
 * @param resumeId Independent resume identity.
 * @returns {string} Plain full name, or an empty string when the resume or wording is missing.
 * @example releaseFileName(resumeFullName(document, resume.id), resume.language, 3)
 */
export function resumeFullName(
  document: CareerDocument,
  resumeId: string,
): string {
  const stored = document.resumes.find((item) => item.id === resumeId);
  const field = document.profile.fields.find((item) => item.key === "fullName");
  if (!stored || !field) return "";
  return wordingText(
    resolveResumeWording(
      effectiveResume(document, stored),
      field.id,
      field.wording,
    ),
  );
}

/** Name kept blocks that broke because they are taller than one page.
 * @param overflow The renderer's list for the displayed PDF.
 * @returns {string} One sentence for the viewer, or "" when nothing broke; names at most three.
 * @example keepOverflowMessage([{ section: "Projects" }]) // "Projects is taller than one page, so it breaks between entries."
 */
export function keepOverflowMessage(
  overflow: readonly KeepOverflow[] | undefined,
): string {
  if (!overflow?.length) return "";
  const name = ({ section, position, entry }: KeepOverflow) =>
    position === undefined
      ? section
      : entry
        ? `“${entry}” in ${section}`
        : `Entry ${position} in ${section}`;
  if (overflow.length === 1) {
    const [only] = overflow;
    return only.position === undefined
      ? `${name(only)} is taller than one page, so it breaks between entries.`
      : `${name(only)} is taller than one page, so it continues on the next page.`;
  }
  const shown = overflow.slice(0, 3).map(name);
  const rest = overflow.length - shown.length;
  return `These are taller than one page, so they break across pages: ${new Intl.ListFormat(
    "en-US",
  ).format(rest ? [...shown, `${rest} more`] : shown)}.`;
}

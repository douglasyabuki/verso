import { z } from "zod";

import type {
  CareerDocument,
  CareerResume,
} from "@/types-and-constants/career";

/** Longest filename base in UTF-8 bytes. Common filesystems allow 255 for the
 * whole name, so a capture date and `.pdf` always fit. */
export const PDF_BASE_BYTES = 180;

const FALLBACK = "Resume";

const encoder = new TextEncoder();

/** Zero-width non-joiner and joiner, which Persian words and emoji need. */
const JOINERS = new Set([0x200c, 0x200d]);

/** Find a character that is invisible or can reorder the displayed name.
 * @param value Filename base.
 * @returns {boolean} True for control, bidi and other formatting characters, line separators and lone surrogates.
 * @example hasHiddenCharacter("Resume") // false
 */
function hasHiddenCharacter(value: string): boolean {
  return Array.from(value).some(
    (char) =>
      /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(char) &&
      !JOINERS.has(char.codePointAt(0)!),
  );
}

/** Recognize names that Windows reserves for devices, with or without an extension.
 * @param base Filename base.
 * @returns {boolean} True when `<base>.pdf` would name a device.
 * @example isDeviceName("con.final") // true
 */
function isDeviceName(base: string): boolean {
  return /^(con|prn|aux|nul|conin\$|conout\$|clock\$|(com|lpt)[0-9¹²³])$/i.test(
    base.split(".")[0].trimEnd(),
  );
}

/** Explain why a normalized base cannot name a PDF.
 * @param base Base from {@link customPdfBase}, without `.pdf`.
 * @returns {string | undefined} One sentence for the editor, or undefined for a safe name.
 * @example pdfBaseProblem("CON") // "This name is reserved by Windows. Choose another filename."
 */
export function pdfBaseProblem(base: string): string | undefined {
  if (/^\.*$/.test(base)) return "Enter a filename.";
  if (/[<>:"/\\|?*]/.test(base))
    return 'Remove these characters from the filename: < > : " / \\ | ? *';
  if (hasHiddenCharacter(base))
    return "Remove hidden control or text-direction characters from the filename.";
  if (/\.pdf$/i.test(base))
    return "Remove the extra .pdf; it is added automatically.";
  if (base.endsWith(".")) return "Remove the dot at the end of the filename.";
  if (isDeviceName(base))
    return "This name is reserved by Windows. Choose another filename.";
  if (encoder.encode(base).byteLength > PDF_BASE_BYTES)
    return `Shorten the filename. It can use up to ${PDF_BASE_BYTES} bytes; accented and non-Latin letters use more than one.`;
}

/** Normalize an entered custom filename, accepting one typed or pasted `.pdf`.
 * @param entered Text from the filename field.
 * @returns {string} Trimmed NFC base without that extension; it can still be unsafe.
 * @example customPdfBase("Resume.PDF") // "Resume"
 */
export function customPdfBase(entered: string): string {
  return entered
    .normalize("NFC")
    .trim()
    .replace(/\.pdf$/i, "")
    .trim();
}

/** A stored filename base: already normalized and safe. */
export const pdfBaseSchema = z.string().superRefine((value, ctx) => {
  const message =
    pdfBaseProblem(value) ??
    (customPdfBase(value) === value
      ? undefined
      : "The PDF filename is not normalized.");
  if (message) ctx.addIssue({ code: "custom", message });
});

/** Saved filename choice of a resume. */
export const pdfFilenameSchema = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("automatic") }),
  z.strictObject({ mode: z.literal("custom"), base: pdfBaseSchema }),
]);

/** Filename choice as an open form holds it; the custom base may be unfinished. */
export const pdfFilenameDraftSchema = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("automatic") }),
  z.strictObject({ mode: z.literal("custom"), base: z.string() }),
]);

/** Filename choice as Save receives it, normalized before it is checked. */
export const pdfFilenameInputSchema = pdfFilenameDraftSchema
  .transform((value) =>
    value.mode === "custom"
      ? { ...value, base: customPdfBase(value.base) }
      : value,
  )
  .pipe(pdfFilenameSchema);

/** Join the words of a name with hyphens, keeping case and every script.
 * @param value Profile or resume name.
 * @returns {string} Letters, numbers and their marks; empty when there are none.
 * @example hyphenated("Dr. Ana Souza") // "Dr-Ana-Souza"
 */
function hyphenated(value: string): string {
  // A word starts with a letter or number, so no combining mark is left alone.
  return (
    value.normalize("NFC").match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu) ?? []
  ).join("-");
}

/** Shorten a hyphenated base to the byte limit without splitting a character.
 * @param base Hyphenated NFC text.
 * @returns {string} Longest prefix of whole characters, without a trailing hyphen.
 * @example truncated("Ana-Souza") // "Ana-Souza"
 */
function truncated(base: string): string {
  let bytes = 0;
  let end = 0;
  for (const char of base) {
    bytes += encoder.encode(char).byteLength;
    if (bytes > PDF_BASE_BYTES) {
      let kept = base.slice(0, end);
      // The next mark belongs to the last letter, which must not lose it.
      if (/\p{M}/u.test(char)) kept = kept.replace(/\P{M}\p{M}*$/u, "");
      return kept.replace(/-+$/, "");
    }
    end += char.length;
  }
  return base;
}

/** Build the automatic filename base from a person's and a resume's names.
 * @param fullName Career Profile full name; empty when unavailable.
 * @param resumeName Resume name.
 * @returns {string} Safe base without `.pdf`; "Resume" when nothing usable remains.
 * @example automaticPdfBase("Douglas Yabuki", "Resume") // "Douglas-Yabuki-Resume"
 */
export function automaticPdfBase(fullName: string, resumeName: string): string {
  const base = truncated(
    [hyphenated(fullName), hyphenated(resumeName) || FALLBACK]
      .filter(Boolean)
      .join("-"),
  );
  return pdfBaseProblem(base) ? FALLBACK : base;
}

/** Resolve a resume's filename base for the editor, Overview, downloads and captures.
 * @param document Workspace whose Profile supplies the full name in the resume's language.
 * @param resume Saved resume, or its form values while editing.
 * @returns {string} Custom base as stored, or the automatic base.
 * @example resumePdfBase(head.document, resume) // "Douglas-Yabuki-Resume"
 */
export function resumePdfBase(
  document: Pick<CareerDocument, "profile">,
  resume: Pick<CareerResume, "language" | "name" | "pdfFilename">,
): string {
  if (resume.pdfFilename?.mode === "custom") return resume.pdfFilename.base;
  const wording = document.profile.fields.find(
    ({ key }) => key === "fullName",
  )?.wording;
  return automaticPdfBase(
    wording && Object.hasOwn(wording, resume.language)
      ? wording[resume.language]
      : "",
    resume.name,
  );
}

/** Name a private version's download identically on every device.
 * @param base Base captured with the version.
 * @param capturedAt ISO capture instant.
 * @param appendDate The resume's current saved setting.
 * @returns {string} Filename, with the capture's UTC date when requested.
 * @example versionPdfFilename("Ana-Resume", "2026-12-24T23:30:00.000Z", true) // "Ana-Resume-2026-12-24.pdf"
 */
export function versionPdfFilename(
  base: string,
  capturedAt: string,
  appendDate = false,
): string {
  const date = appendDate
    ? `-${new Date(capturedAt).toISOString().slice(0, 10)}`
    : "";
  return `${base}${date}.pdf`;
}

/** Describe a filename choice when comparing a draft with saved content.
 * @param value Stored or drafted choice; absent means Automatic.
 * @returns {string} "Automatic" or the custom filename as entered.
 * @example pdfFilenameText({ mode: "custom", base: "Ana" }) // "Custom: Ana.pdf"
 */
export function pdfFilenameText(value: unknown): string {
  const { success, data } = pdfFilenameDraftSchema.safeParse(value);
  return success && data.mode === "custom"
    ? `Custom: ${customPdfBase(data.base)}.pdf`
    : "Automatic";
}

/** Reduce resume properties to what Save would store, so equivalent choices match.
 * @param value `resume-details` baseline or values.
 * @returns {unknown} Copy without default filename settings and with a normalized custom base; other input unchanged.
 * @example comparableDetails({ name: "A", appendVersionCaptureDate: false }) // { name: "A" }
 */
export function comparableDetails(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const { pdfFilename, appendVersionCaptureDate, ...details } = value as Record<
    string,
    unknown
  >;
  const { success, data } = pdfFilenameDraftSchema.safeParse(pdfFilename);
  return {
    ...details,
    pdfFilename: !success
      ? pdfFilename
      : data.mode === "custom"
        ? { ...data, base: customPdfBase(data.base) }
        : undefined,
    appendVersionCaptureDate: appendVersionCaptureDate || undefined,
  };
}

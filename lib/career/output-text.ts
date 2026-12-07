import { parseLanguageTag } from "@/lib/career/language-tag";
import {
  OUTPUT_LIKELY_SCRIPTS,
  OUTPUT_UPPERCASE,
  RTL_OUTPUT_SCRIPTS,
} from "@/types-and-constants/output-locales";

export const HAN_FORMS = ["sc", "tc", "jp", "kr"] as const;

export type HanForm = (typeof HAN_FORMS)[number];

export const HAN_FORM_LABELS: Record<HanForm, string> = {
  sc: "Simplified Chinese",
  tc: "Traditional Chinese",
  jp: "Japanese",
  kr: "Korean",
};

const rtlScripts = new Set<string>(RTL_OUTPUT_SCRIPTS);

/** Look up the explicit script, then pinned regional and language defaults.
 * @param tag Stored RFC 5646 tag.
 * @returns {string} Script subtag or an empty string if no output script is known.
 * @example outputScript("pa-PK") // "Arab"
 */
function outputScript(tag: string): string {
  const parsed = parseLanguageTag(tag);
  if (!parsed?.language) return "";
  return (
    parsed.script ||
    OUTPUT_LIKELY_SCRIPTS[`${parsed.language}-${parsed.region}`] ||
    OUTPUT_LIKELY_SCRIPTS[parsed.language] ||
    ""
  );
}

/** Determine a page's default reading direction from its stored language tag.
 * @param tag Stored RFC 5646 tag.
 * @returns {"ltr" | "rtl"} RTL for CLDR's right-to-left scripts, otherwise LTR.
 * @example pageDirection("ar-SA") // "rtl"
 */
export function pageDirection(tag: string): "ltr" | "rtl" {
  return rtlScripts.has(outputScript(tag)) ? "rtl" : "ltr";
}

const scriptForms: Readonly<Record<string, HanForm>> = {
  Hans: "sc",
  Hant: "tc",
  Hani: "sc",
  Jpan: "jp",
  Hira: "jp",
  Kana: "jp",
  Hrkt: "jp",
  Kore: "kr",
  Hang: "kr",
};

/** Resolve the fallback form for a Han run without kana or Hangul in its paragraph.
 * @param tag Stored RFC 5646 tag.
 * @param setting Explicit resume preference or automatic selection.
 * @returns {HanForm | null} Explicit preference or the tag's form. Null uses Simplified Chinese in the renderer.
 * @example hanForm("zh-TW", "automatic") // "tc"
 */
export function hanForm(
  tag: string,
  setting: HanForm | "automatic" = "automatic",
): HanForm | null {
  return setting === "automatic"
    ? (scriptForms[outputScript(tag)] ?? null)
    : setting;
}

/** Uppercase output using Unicode 17 default mappings and conditional language rules.
 * @param text Heading text.
 * @param tag Stored RFC 5646 tag selecting Turkish, Azerbaijani, or Lithuanian casing when applicable.
 * @returns {string} Uppercased NFC text, preserving characters with no uppercase mapping.
 * @example uppercaseOutput("straße", "de-DE") // "STRASSE"
 */
export function uppercaseOutput(text: string, tag: string): string {
  const language = parseLanguageTag(tag)?.language ?? "";
  let value = text.normalize("NFD");
  if (language === "lt") value = value.replace(/([ij])\u0307/gu, "$1");
  if (language === "tr" || language === "az")
    value = value.replace(/i/g, "İ").replace(/ı/g, "I");
  return Array.from(value, (char) => OUTPUT_UPPERCASE[char] ?? char)
    .join("")
    .normalize("NFC");
}

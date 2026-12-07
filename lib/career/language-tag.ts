/** BCP 47 (RFC 5646) language tags. Settings, validation, wording lookup, and
 * output share this parser. Tags are stored exactly as entered; comparison for
 * duplicates ignores case, as RFC 5646 section 2.1.1 requires. */

export type ParsedLanguageTag = {
  /** The stored tag, unchanged. */
  tag: string;
  kind: "langtag" | "privateuse" | "grandfathered";
  /** Lowercase primary language subtag, or "" for private-use and irregular tags. */
  language: string;
  /** Title-case script subtag, or "". */
  script: string;
  /** Uppercase region subtag, or "". */
  region: string;
  /** Lowercase variant subtags in order. */
  variants: string[];
};

/** Longest tag the workspace accepts. */
export const LANGUAGE_TAG_MAX = 100;

const grandfathered = new Set(
  [
    "en-GB-oed",
    "i-ami",
    "i-bnn",
    "i-default",
    "i-enochian",
    "i-hak",
    "i-klingon",
    "i-lux",
    "i-mingo",
    "i-navajo",
    "i-pwn",
    "i-tao",
    "i-tay",
    "i-tsu",
    "sgn-BE-FR",
    "sgn-BE-NL",
    "sgn-CH-DE",
    "art-lojban",
    "cel-gaulish",
    "no-bok",
    "no-nyn",
    "zh-guoyu",
    "zh-hakka",
    "zh-min",
    "zh-min-nan",
    "zh-xiang",
  ].map((tag) => tag.toLowerCase()),
);

const preferredGrandfathered: Readonly<Record<string, string>> = {
  "en-gb-oed": "en-GB-oxendict",
  "i-ami": "ami",
  "i-bnn": "bnn",
  "i-hak": "hak",
  "i-klingon": "tlh",
  "i-lux": "lb",
  "i-navajo": "nv",
  "i-pwn": "pwn",
  "i-tao": "tao",
  "i-tay": "tay",
  "i-tsu": "tsu",
  "sgn-be-fr": "sfb",
  "sgn-be-nl": "vgt",
  "sgn-ch-de": "sgg",
  "art-lojban": "jbo",
  "no-bok": "nb",
  "no-nyn": "nn",
  "zh-guoyu": "cmn",
  "zh-hakka": "hak",
  "zh-min-nan": "nan",
  "zh-xiang": "hsn",
};

const alpha = (value: string, min: number, max: number) =>
  value.length >= min && value.length <= max && /^[a-z]+$/i.test(value);
const alphanumeric = (value: string, min: number, max: number) =>
  value.length >= min && value.length <= max && /^[a-z0-9]+$/i.test(value);

/** Parse a well-formed BCP 47 tag without consulting the browser's locale data.
 * @param value Tag exactly as stored or typed.
 * @returns {ParsedLanguageTag | null} Its subtags with the stored spelling in `tag`, or null when the value is not a well-formed tag of at most 100 characters (duplicate variants or extension singletons are malformed).
 * @example parseLanguageTag("zh-Hant-TW")?.script // "Hant"
 */
export function parseLanguageTag(value: string): ParsedLanguageTag | null {
  if (!value || value.length > LANGUAGE_TAG_MAX || !/^[a-z0-9-]+$/i.test(value))
    return null;
  const empty = {
    tag: value,
    language: "",
    script: "",
    region: "",
    variants: [],
  };
  if (grandfathered.has(value.toLowerCase())) {
    const preferred = preferredGrandfathered[value.toLowerCase()];
    return {
      ...(preferred ? parseLanguageTag(preferred)! : empty),
      tag: value,
      kind: "grandfathered",
    };
  }
  const parts = value.split("-");
  if (parts.some((part) => !part)) return null;
  const privateUse = (from: number) =>
    parts.length > from + 1 &&
    parts.slice(from + 1).every((part) => alphanumeric(part, 1, 8));
  if (parts[0].toLowerCase() === "x")
    return privateUse(0) ? { ...empty, kind: "privateuse" } : null;
  let at = 0;
  const language = parts[at++];
  if (!alpha(language, 2, 8)) return null;
  if (language.length <= 3)
    for (let count = 0; count < 3 && alpha(parts[at] ?? "", 3, 3); count++)
      at++;
  let script = "";
  if (alpha(parts[at] ?? "", 4, 4)) script = parts[at++];
  let region = "";
  if (alpha(parts[at] ?? "", 2, 2) || /^[0-9]{3}$/.test(parts[at] ?? ""))
    region = parts[at++];
  const variants: string[] = [];
  while (
    at < parts.length &&
    (alphanumeric(parts[at], 5, 8) || /^[0-9][a-z0-9]{3}$/i.test(parts[at]))
  ) {
    const variant = parts[at++].toLowerCase();
    if (variants.includes(variant)) return null;
    variants.push(variant);
  }
  const singletons = new Set<string>();
  while (at < parts.length && /^[0-9a-wyz]$/i.test(parts[at])) {
    const singleton = parts[at++].toLowerCase();
    if (singletons.has(singleton)) return null;
    singletons.add(singleton);
    const start = at;
    while (at < parts.length && alphanumeric(parts[at], 2, 8)) at++;
    if (at === start) return null;
  }
  if (at < parts.length) {
    if (parts[at].toLowerCase() !== "x" || !privateUse(at)) return null;
    at = parts.length;
  }
  return {
    tag: value,
    kind: "langtag",
    language: language.toLowerCase(),
    script: script && script[0].toUpperCase() + script.slice(1).toLowerCase(),
    region: region.toUpperCase(),
    variants,
  };
}

/** Explain why a value cannot be stored as a language tag.
 * @param value Tag as typed.
 * @param existing Tags already in the workspace, compared without case.
 * @returns {string | null} A message for the field, or null when the value is a new well-formed tag.
 * @example languageTagError("EN-us", ["en-US"]) // "en-US is already added."
 */
export function languageTagError(
  value: string,
  existing: readonly string[] = [],
): string | null {
  if (!value.trim()) return "Enter a language tag, such as en-US or ar-SA.";
  if (value !== value.trim()) return "Remove spaces around the language tag.";
  if (value.length > LANGUAGE_TAG_MAX)
    return `Use at most ${LANGUAGE_TAG_MAX} characters.`;
  if (!parseLanguageTag(value))
    return "Use a BCP 47 language tag, such as en-US, zh-Hant-TW, or x-internal.";
  const duplicate = existing.find((tag) => sameLanguageTag(tag, value));
  return duplicate ? `${duplicate} is already added.` : null;
}

/** Compare tags as BCP 47 does: without regard to case.
 * @param left First stored tag.
 * @param right Second stored tag.
 * @returns {boolean} True when the tags differ only in letter case.
 * @example sameLanguageTag("zh-hant", "zh-Hant") // true
 */
export function sameLanguageTag(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase();
}

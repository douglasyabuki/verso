import { parseLanguageTag } from "@/lib/career/language-tag";
import { CREDENTIAL_CAPTIONS } from "@/types-and-constants/career";

const catalog: Readonly<Record<string, readonly [string, string]>> = {
  ar: ["صدر في", "ينتهي في"],
  de: ["Ausgestellt", "Gültig bis"],
  en: ["Issued", "Expires"],
  es: ["Emitido", "Vence"],
  fr: ["Délivré", "Expire"],
  ja: ["発行", "有効期限"],
  ko: ["발급일", "만료일"],
  pt: ["Emitido em", "Expira em"],
  ru: ["Выдано", "Истекает"],
  zh: ["签发日期", "到期日期"],
  "zh-hant": ["簽發日期", "到期日期"],
};

/** Supply built-in credential captions for the resume’s locale.
 * @param tag Stored BCP 47 tag.
 * @returns Plain caption defaults keyed by Wording identity, or empty values if the locale is unavailable.
 * @example credentialCaptions("pt-BR")["@credential-issued"]
 */
export function credentialCaptions(
  tag: string,
): Record<(typeof CREDENTIAL_CAPTIONS)[number], string> {
  const parsed = parseLanguageTag(tag);
  const language = parsed?.language ?? "";
  const script =
    parsed?.script ||
    (language === "zh" && ["TW", "HK", "MO"].includes(parsed?.region ?? "")
      ? "Hant"
      : "");
  const captions =
    catalog[tag.toLowerCase()] ??
    catalog[`${language}-${script.toLowerCase()}`] ??
    catalog[language];
  return {
    [CREDENTIAL_CAPTIONS[0]]: captions?.[0] ?? "",
    [CREDENTIAL_CAPTIONS[1]]: captions?.[1] ?? "",
  };
}

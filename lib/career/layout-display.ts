import type { EntryStyle } from "@/lib/career/entry-layout";
import {
  type HexColor,
  isHexColor,
  type LayoutColorRole,
  pdfColorHex,
  type PdfColorRole,
} from "@/lib/output/colors";
import type { CareerResume } from "@/types-and-constants/career";
import { pdfColorPresets } from "@/types-and-constants/output";

type ColorSettings = Pick<CareerResume["layout"], LayoutColorRole>;

export const printSwatchColors = {
  linkBlue: "#225EA8",
  mediumGray: "#808080",
} as const;

const templateDimensions: Record<string, string | number> = {
  nameSize: 20,
  nameContactGap: 8,
  contactItemGap: "Template spacing",
  headerGap: "Automatic spacing",
  sectionSize: 12,
  sectionBelow: "Automatic section spacing",
  dividerThickness: 1,
  entryTitleSize: "Body text size",
  entrySubtitleSize: "Body text size",
  headingSubtitleGap: 0,
  beforeDetailsGap: "Automatic spacing",
  entryGap: "0.7 × body text size",
  paragraphGap: "Flexible spacing",
  bulletIndent: "2 × body text size",
  bulletTextGap: "0.5 × body text size",
  bulletGap: 0,
  listAbove: "Automatic list spacing",
  listBelow: "Automatic list spacing",
};

const explanations: Record<string, string> = {
  headerGap: "Spacing adjusts with the header alignment and surrounding text.",
  sectionBelow:
    "2 mm after the heading, with the template's font-relative entry adjustment.",
  beforeDetailsGap:
    "Uses the spacing between the preceding paragraph and list.",
  paragraphGap: "Starts at 0 pt and can stretch by 1 pt to lay out the page.",
  bulletIndent:
    "Uses the template's font-relative list positioning, rather than a fixed margin.",
  listAbove:
    "Uses the document's flexible list spacing; the first list also follows its paragraph boundary.",
  listBelow: "Uses the document's flexible list spacing.",
};

/** Describe a template dimension without converting automatic behavior to a fixed override.
 * @param key Appearance dimension key.
 * @returns A concrete number or readable relative/automatic value.
 * @example templateDimensionDisplay("entryTitleSize") // "Body text size"
 */
export function templateDimensionDisplay(key: string): string | number {
  return templateDimensions[key] ?? "Automatic spacing";
}

/** Font-relative template dimensions: em factor and the control's unit. */
const fontRelative: Record<string, { em: number; unit: "pt" | "mm" }> = {
  entryTitleSize: { em: 1, unit: "pt" },
  entrySubtitleSize: { em: 1, unit: "pt" },
  entryGap: { em: 0.7, unit: "pt" },
  bulletIndent: { em: 2, unit: "mm" },
  bulletTextGap: { em: 0.5, unit: "mm" },
};

/** Resolve the number an automatic dimension currently produces, for display only.
 * Content-dependent spacing has no single value and stays undefined.
 * @param key Appearance dimension key.
 * @param fontSize Current body text size in points, when it is a valid number.
 * @returns The value in the control's unit, rounded to two decimals, or undefined.
 * @example templateDimensionValue("entryGap", 10) // 7
 */
export function templateDimensionValue(
  key: string,
  fontSize: unknown,
): number | undefined {
  const fixed = templateDimensions[key];
  if (typeof fixed === "number") return fixed;
  const relative = fontRelative[key];
  if (!relative || typeof fontSize !== "number" || !Number.isFinite(fontSize))
    return undefined;
  const points = fontSize * relative.em;
  return Number(
    (relative.unit === "mm" ? (points * 25.4) / 72.27 : points).toFixed(2),
  );
}

/** Explain relative template behavior in user-facing language.
 * @param key Appearance dimension key.
 * @returns An explanation when the value needs context, otherwise undefined.
 * @example templateDimensionExplanation("paragraphGap")
 */
export function templateDimensionExplanation(key: string): string | undefined {
  return explanations[key];
}

/** Name and swatch an explicit color without resolving any inheritance.
 * @param value An untrusted preset token or hex literal.
 * @returns {{label: string, hex?: HexColor}} The preset name, Link blue or Medium gray for those print swatches, otherwise uppercase hex; "Automatic" with no swatch for template-default, or "Invalid color" with no swatch.
 * @example explicitColorDisplay("dark-teal") // { label: "Dark teal", hex: "#115E59" }
 */
export function explicitColorDisplay(value: unknown): {
  label: string;
  hex?: HexColor;
} {
  const hex = pdfColorHex(value);
  if (hex === undefined) return { label: "Invalid color" };
  if (hex === null) return { label: "Automatic" };
  const label = !isHexColor(value)
    ? pdfColorPresets[value as keyof typeof pdfColorPresets].label
    : hex === printSwatchColors.linkBlue
      ? "Link blue"
      : hex === printSwatchColors.mediumGray
        ? "Medium gray"
        : hex;
  return { label, hex };
}

/** Resolve the color an entry field takes from its style when it has no override.
 * @param layout Appearance supplying the body and secondary colors.
 * @param style The field's line style; Subtitle uses Secondary text color.
 * @returns {{role: PdfColorRole, label: string, hex?: HexColor}} The PDF color role the style follows and that role's resolved label and swatch.
 * @example entryStyleColor(resume.layout, "subtitle").role // "secondaryColor"
 */
export function entryStyleColor(
  layout: ColorSettings,
  style: EntryStyle,
): { role: PdfColorRole; label: string; hex?: HexColor } {
  const role = style === "subtitle" ? "secondaryColor" : "bodyColor";
  return { role, ...resolvedLayoutColor(layout, role) };
}

/** Resolve a PDF color role using the pinned template's aliases and explicit colors.
 * @param layout Appearance supplying role and dependent colors.
 * @param key Color role to display.
 * @param value Override to display as a choice, defaulting to the role's selected value or Automatic when it is omitted.
 * @returns {{label: string, hex?: HexColor}} A readable label and effective swatch; invalid selections have no swatch.
 * @example resolvedLayoutColor(resume.layout, "linkColor")
 */
export function resolvedLayoutColor(
  layout: ColorSettings,
  key: LayoutColorRole,
  value = layout[key] ?? "template-default",
): { label: string; hex?: HexColor } {
  const hex = pdfColorHex(value);
  if (hex !== null) return explicitColorDisplay(value);
  if (key === "headingColor")
    // Pinned dvipsnam.def: Sepia CMYK 0, .83, 1, .70; xcolor RGB conversion.
    return { label: "Sepia", hex: "#4D0000" };
  if (key === "bodyColor") return pdfColorPresets.black;
  if (key === "contactColor") return resolvedLayoutColor(layout, "bodyColor");
  if (key === "linkColor") return resolvedLayoutColor(layout, "headingColor");
  if (
    (key === "secondaryColor" || key === "iconColor") &&
    layout.bodyColor !== "template-default"
  )
    return resolvedLayoutColor(layout, "bodyColor");
  return key === "secondaryColor"
    ? pdfColorPresets["dark-gray"]
    : { label: "Medium gray", hex: printSwatchColors.mediumGray };
}

/** Compute WCAG sRGB contrast against the white PDF page.
 * @param hex A validated six-digit sRGB color.
 * @returns {number} The unrounded white-to-color contrast ratio from 1 to 21.
 * @example contrastAgainstWhite("#000000") // 21
 */
export function contrastAgainstWhite(hex: HexColor): number {
  const [red, green, blue] = [1, 3, 5].map((start) => {
    const channel = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  return 1.05 / (luminance + 0.05);
}

import { pdfColorPresets } from "@/types-and-constants/output";

const pdfColorRoles = [
  "headingColor",
  "bodyColor",
  "secondaryColor",
  "linkColor",
  "iconColor",
  "dividerColor",
] as const;

export type PdfColorRole = (typeof pdfColorRoles)[number];
/** Every color a layout stores: the template roles and the header contacts. */
export type LayoutColorRole = PdfColorRole | "contactColor";
export type HexColor = `#${string}`;

/** Validate an opaque, six-digit sRGB literal.
 * @param value An untrusted color value.
 * @returns {boolean} True for a hash followed by exactly six hexadecimal digits in either case.
 * @example isHexColor("#225ea8") // true
 */
export function isHexColor(value: unknown): value is HexColor {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
}

/** Canonicalize a valid hex literal while preserving all other values.
 * @param value A color or an unvalidated draft field.
 * @returns {T | HexColor} Uppercase hex or the original value, including named colors and invalid input.
 * @example canonicalPdfColor("#225ea8") // "#225EA8"
 */
export function canonicalPdfColor<T>(value: T): T | HexColor {
  return isHexColor(value) ? (value.toUpperCase() as HexColor) : value;
}

/** Copy appearance or renderer settings with canonical hex in every layout color role.
 * @param settings Flat settings, including partially entered appearance fields.
 * @returns {T} A shallow copy with valid hex colors uppercased and other fields preserved.
 * @example canonicalPdfColors({ linkColor: "#225ea8" }).linkColor // "#225EA8"
 */
export function canonicalPdfColors<
  T extends Partial<Record<LayoutColorRole, unknown>>,
>(settings: T): T {
  const copy = { ...settings };
  const colors: Partial<Record<LayoutColorRole, unknown>> = copy;
  for (const role of [...pdfColorRoles, "contactColor"] as const)
    if (Object.hasOwn(copy, role))
      colors[role] = canonicalPdfColor(colors[role]);
  return copy;
}

/** Resolve an explicit PDF color without resolving Automatic inheritance.
 * @param value An untrusted token or hex literal.
 * @returns {HexColor | null | undefined} Uppercase hex for explicit colors, null for Automatic, or undefined for invalid values.
 * @example pdfColorHex("dark-navy") // "#1E3A5F"
 */
export function pdfColorHex(value: unknown): HexColor | null | undefined {
  if (isHexColor(value)) return canonicalPdfColor(value);
  if (typeof value === "string" && Object.hasOwn(pdfColorPresets, value))
    return pdfColorPresets[value as keyof typeof pdfColorPresets].hex;
  return undefined;
}

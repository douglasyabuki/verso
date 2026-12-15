const command = String.raw;

/** Build the xcolor command for one field color.
 * @param hex Uppercase six-digit hex from the renderer input.
 * @returns {string} `\color[HTML]{XXXXXX}` for the color; throws for lowercase, short, named, or otherwise malformed values.
 * @example fieldColorCommand("#1E3A5F") // "\\color[HTML]{1E3A5F}"
 */
export function fieldColorCommand(hex: string): string {
  if (!/^#[0-9A-F]{6}$/.test(hex))
    throw new Error(`Invalid field color ${JSON.stringify(hex)}.`);
  return command`\color[HTML]{${hex.slice(1)}}`;
}

/** Color exactly one field's encoded text. The group closes around that text,
 * so the color never reaches separators, spaces, or neighboring fields.
 * @param hex Uppercase field color, or undefined when the field has no override.
 * @param body Encoded LaTeX for the field's own text.
 * @returns {string} The body unchanged without a color; otherwise `{\color[HTML]{XXXXXX}body}`. Throws for malformed hex.
 * @example coloredField("#115E59", "Recife") // "{\\color[HTML]{115E59}Recife}"
 */
export function coloredField(hex: string | undefined, body: string): string {
  return hex === undefined ? body : `{${fieldColorCommand(hex)}${body}}`;
}

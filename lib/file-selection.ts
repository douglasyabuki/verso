import { fileSize } from "@/lib/file-size";

export type FileRestrictions = {
  /** Native `accept` list, such as ".json,application/json". Empty allows every type. */
  accept?: string;
  /** Largest allowed size of each file. */
  maxBytes?: number;
  /** Most files in one selection. Omit for no limit. */
  maxFiles?: number;
};

/** Check a file against a native accept list; a matching extension or MIME type is enough.
 * @param file Name and MIME type, which browsers may leave empty.
 * @param accept Comma-separated extensions, MIME types, or MIME wildcards such as "image/*".
 * @returns {boolean} True when any entry matches or the list is empty; otherwise false.
 * @example acceptsFile({ name: "backup.json", type: "" }, ".json,application/json") // true
 */
export function acceptsFile(
  file: Pick<File, "name" | "type">,
  accept = "",
): boolean {
  const rules = accept
    .split(",")
    .map((rule) => rule.trim().toLowerCase())
    .filter(Boolean);
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  return (
    !rules.length ||
    rules.some((rule) =>
      rule.startsWith(".")
        ? name.endsWith(rule)
        : rule.endsWith("/*")
          ? type.startsWith(rule.slice(0, -1))
          : type === rule,
    )
  );
}

/** Split a selection into usable files and messages about the rest.
 * @param files Chosen or dropped files.
 * @param restrictions Type, size, and count limits. Exceeding the count rejects the whole selection.
 * @returns {{ accepted: File[]; errors: string[] }} Files that meet every limit, in order, and one message per rejected file or for the count.
 * @example checkFiles([file], { accept: ".json", maxBytes: 4 * 1024 * 1024, maxFiles: 1 })
 */
export function checkFiles<T extends Pick<File, "name" | "type" | "size">>(
  files: T[],
  { accept, maxBytes, maxFiles }: FileRestrictions,
): { accepted: T[]; errors: string[] } {
  if (maxFiles !== undefined && files.length > maxFiles)
    return {
      accepted: [],
      errors: [
        maxFiles === 1
          ? "Choose one file at a time."
          : `Choose up to ${maxFiles} files at a time.`,
      ],
    };
  const accepted: T[] = [];
  const errors: string[] = [];
  for (const file of files)
    if (!acceptsFile(file, accept))
      errors.push(`“${file.name}” is not a supported file type.`);
    else if (maxBytes !== undefined && file.size > maxBytes)
      errors.push(`“${file.name}” is larger than ${fileSize(maxBytes)}.`);
    else accepted.push(file);
  return { accepted, errors };
}

/** Decide whether dragged items are certain to be rejected, before their names are readable.
 * @param items MIME types of the dragged files; browsers may leave them empty.
 * @param restrictions The limits applied on drop. Extension-only rules cannot reject here.
 * @returns {boolean} True only when the count or every rule's MIME type rules the drag out; false when unknown.
 * @example rejectsDrag([{ type: "image/png" }], { accept: ".json,application/json" }) // true
 */
export function rejectsDrag(
  items: { type: string }[],
  { accept = "", maxFiles }: FileRestrictions,
): boolean {
  if (maxFiles !== undefined && items.length > maxFiles) return true;
  // Extensions alone say nothing about the MIME type a browser will report.
  if (!accept.includes("/")) return false;
  return items.some(
    ({ type }) => type !== "" && !acceptsFile({ name: "", type }, accept),
  );
}

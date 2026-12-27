/** Most characters of review JSON in one tool result, below every tested agent's limit. */
export const REVIEW_PART_CHARACTERS = 30_000;

/** Split a review into JSON objects small enough for one tool result each.
 * Lists continue across parts, including lists inside a nested object, so
 * joining each list's items in order restores the review.
 * @param review JSON-safe review export.
 * @param limit Maximum characters per part.
 * @returns {string[]} Serialized objects in order. A single item over the limit is split as plain text, and those parts are not valid JSON alone.
 * @example reviewParts(exported)[0] // '{"format":"verso.resume-review",…}'
 */
export function reviewParts(
  review: object,
  limit = REVIEW_PART_CHARACTERS,
): string[] {
  const parts: string[] = [];
  let members: string[] = [];
  let size = 2;
  const flush = () => {
    if (members.length) parts.push(`{${members.join(",")}}`);
    members = [];
    size = 2;
  };
  const add = (member: string) => {
    if (size + member.length + 1 > limit) flush();
    if (member.length + 2 > limit) {
      for (let start = 0; start < member.length; start += limit)
        parts.push(member.slice(start, start + limit));
      return;
    }
    members.push(member);
    size += member.length + 1;
  };
  for (const [key, value] of Object.entries(review)) {
    const name = JSON.stringify(key);
    const text = JSON.stringify(value);
    if (text === undefined) continue;
    if (
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      name.length + text.length + 3 > limit
    ) {
      flush();
      for (const part of reviewParts(value, limit - name.length - 3))
        parts.push(`{${name}:${part}}`);
      continue;
    }
    if (
      !Array.isArray(value) ||
      size + name.length + text.length + 2 <= limit
    ) {
      add(`${name}:${text}`);
      continue;
    }
    let items: string[] = [];
    let length = name.length + 3;
    for (const item of value) {
      const next = JSON.stringify(item);
      if (items.length && size + length + next.length + 2 > limit) {
        add(`${name}:[${items.join(",")}]`);
        flush();
        items = [];
        length = name.length + 3;
      }
      items.push(next);
      length += next.length + 1;
    }
    if (items.length) add(`${name}:[${items.join(",")}]`);
  }
  flush();
  return parts;
}

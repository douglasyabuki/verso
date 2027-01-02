import { wordingText } from "@/lib/career/wording";
import type { CareerEntry, CareerSection } from "@/types-and-constants/career";

/** Reduce text to the letters and digits that identify a name.
 * @param value Name, title, or detail text.
 * @returns {string} Lowercase words separated by one space, without punctuation; empty when nothing remains.
 * @example comparableText("Northwind, Ltd.") // "northwind ltd"
 */
export function comparableText(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}+#]+/gu, " ")
    .trim();
}

/** Reduce a web address to the page it identifies.
 * @param value Link destination.
 * @returns {string} Host and path without protocol, `www.`, fragment, or trailing slash; the trimmed input when it is not a URL.
 * @example comparableUrl("https://www.example.com/a/#top") // "example.com/a"
 */
export function comparableUrl(value: string): string {
  try {
    const url = new URL(value);
    return `${url.host.toLowerCase().replace(/^www\./, "")}${url.pathname.replace(/\/+$/, "")}${url.search}`;
  } catch {
    return value.trim();
  }
}

const TITLES = ["title", "degree"];
const OWNERS = ["organization", "institution"];

/** Collect the comparable names stored in some fields, in every language.
 * @param entry Entry to read.
 * @param keys Built-in field keys.
 * @returns {Set<string>} Distinct comparable names.
 * @example names(entry, ["title"])
 */
function names({ fields }: CareerEntry, keys: readonly string[]): Set<string> {
  return new Set(
    fields
      .filter(({ key }) => keys.includes(key))
      .flatMap(({ wording }) => Object.values(wording).map(comparableText))
      .filter(Boolean),
  );
}

const overlap = (left: ReadonlySet<string>, right: ReadonlySet<string>) =>
  [...left].some((value) => right.has(value));

type EntryIdentity = {
  name: string;
  titles: ReadonlySet<string>;
  owners: ReadonlySet<string>;
  credential: string;
  url: string;
  start: string;
  end: string;
  /** Tests and certificates have one date instead of a period. */
  issued: boolean;
};

const identities = new WeakMap<CareerEntry, EntryIdentity>();

/** Read what identifies an entry, once per entry object.
 * Every suggestion is compared with every saved entry, so the text is normalized only once.
 * @param entry Entry that is never changed in place.
 * @returns {EntryIdentity} Comparable names, credential, page, and dates.
 * @example identify(entry).titles
 */
function identify(entry: CareerEntry): EntryIdentity {
  let identity = identities.get(entry);
  if (!identity) {
    const fact = (...keys: string[]) =>
      entry.fields.find(({ key }) => keys.includes(key))?.fact ?? "";
    const url = fact("url");
    identity = {
      name: comparableText(entry.name),
      titles: names(entry, TITLES),
      owners: names(entry, OWNERS),
      credential: comparableText(fact("credential")),
      url: url && comparableUrl(url),
      start: fact("start", "issued"),
      end: entry.ongoing ? "" : fact("end"),
      issued: entry.fields.some(({ key }) => key === "issued"),
    };
    identities.set(entry, identity);
  }
  return identity;
}

/** Compare known dates, which can differ in precision, by their shared part. */
const after = (start: string, end: string) => {
  const length = Math.min(start.length, end.length);
  return !!length && start.slice(0, length) > end.slice(0, length);
};

/** Decide whether two entries can describe the same period.
 * @param left First entry.
 * @param right Second entry.
 * @returns {boolean} False only when known dates show separate periods.
 * @example compatibleDates(identify(first), identify(second))
 */
function compatibleDates(left: EntryIdentity, right: EntryIdentity): boolean {
  // Two different dates of a test or certificate are two results.
  if (left.issued)
    return !after(left.start, right.start) && !after(right.start, left.start);
  return !after(left.start, right.end) && !after(right.start, left.end);
}

/** Decide whether two entries of the same section kind probably describe the same thing.
 * The match only asks the user; nothing is merged.
 * @param kind Section kind of both entries.
 * @param left Saved entry.
 * @param right Suggested entry.
 * @returns {boolean} True for the same credential ID or page, or the same name and organization in compatible periods.
 * @example sameCareerEntry("experience", saved, suggested)
 */
export function sameCareerEntry(
  kind: CareerSection["kind"],
  left: CareerEntry,
  right: CareerEntry,
): boolean {
  const [saved, suggested] = [identify(left), identify(right)];
  if (saved.credential && saved.credential === suggested.credential)
    return true;
  if (saved.url && saved.url === suggested.url) return true;
  const named = saved.name !== "" && saved.name === suggested.name;
  const titled = overlap(saved.titles, suggested.titles);
  if (kind === "skills" || kind === "languages") return named || titled;
  if (!compatibleDates(saved, suggested)) return false;
  if (named) return true;
  const sameOwner = overlap(saved.owners, suggested.owners);
  if (titled) return sameOwner || !saved.owners.size || !suggested.owners.size;
  // One employer or school with the same start usually differs only in wording.
  return (
    sameOwner &&
    !saved.issued &&
    saved.start !== "" &&
    saved.start === suggested.start
  );
}

/** Find a saved detail with the same text.
 * @param entry Entry that would receive the detail.
 * @param wording Suggested text by language.
 * @returns The matching detail, or undefined.
 * @example sameDetail(entry, { "en-US": "Built the report." })?.id
 */
export function sameDetail(
  { achievements }: Pick<CareerEntry, "achievements">,
  wording: CareerEntry["achievements"][number]["wording"],
) {
  const texts = new Set(
    Object.values(wording)
      .map((value) => comparableText(wordingText(value)))
      .filter(Boolean),
  );
  return achievements.find((item) =>
    Object.values(item.wording).some((value) =>
      texts.has(comparableText(wordingText(value))),
    ),
  );
}

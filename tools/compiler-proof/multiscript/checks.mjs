/** Text, selection, link, and size checks shared by the proof runners. */
import { breakOffsets, expectedText, fixtureLinks } from "./fixtures.mjs";

const publicationLimit = 4 * 1024 * 1024;

/** NFC characters, each with the whitespace that precedes it. */
function characters(text) {
  return [
    ...text
      .normalize("NFC")
      .trim()
      .matchAll(/(\s*)(\S)/gu),
  ];
}

/** Character positions (NFC, whitespace removed) where a wrap may appear. */
function wrapPositions(fixture) {
  const positions = new Set();
  let total = 0;
  for (const { text } of fixture.blocks) {
    for (const offset of breakOffsets(text))
      positions.add(total + characters(text.slice(0, offset)).length);
    total += characters(text).length;
  }
  return positions;
}

/** Explain the first difference, or return null when the logical text matches.
 * A source separator must survive as whitespace. Whitespace absent from the
 * source is accepted only as a line feed at an allowed UAX #14 wrap point. */
export function textDifference(fixture, actual) {
  const expected = expectedText(fixture);
  const wanted = characters(expected);
  const found = characters(actual);
  const wraps = wrapPositions(fixture);
  for (let index = 0; index < Math.max(wanted.length, found.length); index++) {
    const [, gap = "", character] = wanted[index] ?? [];
    const [, foundGap = "", foundCharacter] = found[index] ?? [];
    const separator =
      Boolean(gap) === Boolean(foundGap) ||
      (foundGap.includes("\n") && wraps.has(index));
    if (character !== foundCharacter || (index && !separator))
      return {
        index,
        expected: wanted
          .slice(Math.max(0, index - 8), index + 12)
          .map(([match]) => match)
          .join(""),
        actual: found
          .slice(Math.max(0, index - 8), index + 12)
          .map(([match]) => match)
          .join(""),
      };
  }
  return null;
}

/** Check a dragged selection against the source without trusting reader geometry.
 * Word drags start and end inside the painted word. Longer drags must be a
 * contiguous source range that starts and ends in the aimed-for words. Wrap
 * whitespace may be absent from the source; source separators must survive. */
export function selectionFailures(block, copied) {
  const { word, partial, cross } = block.targets;
  const source = characters(block.text);
  const plain = source.map(([, , character]) => character).join("");
  const at = (value) => {
    const wanted = characters(value)
      .map(([, , character]) => character)
      .join("");
    return [plain.indexOf(wanted), plain.indexOf(wanted) + wanted.length];
  };
  const spans = (text, start, end) => {
    const found = characters(text ?? "");
    const value = found.map(([, , character]) => character).join("");
    const first = at(start);
    const last = at(end);
    if (!value) return false;
    const offset = plain.indexOf(value, Math.max(0, first[0]));
    if (offset < first[0] || offset >= first[1]) return false;
    const until = offset + value.length;
    if (until <= last[0] || until > last[1]) return false;
    // Array positions equal string positions because every unit is in the BMP.
    return found.every(
      ([, gap], index) => !index || !source[offset + index][1] || gap,
    );
  };
  return Object.entries({
    word:
      characters(copied.word ?? "")
        .map(([, , c]) => c)
        .join("") ===
      characters(word)
        .map(([, , c]) => c)
        .join(""),
    partial: spans(copied.partial, ...partial),
    cross: spans(copied.cross, ...cross),
  }).flatMap(([name, passed]) => (passed ? [] : [`${name} copy`]));
}

/** Evaluate one PDF against every reader and structural gate. */
export function failedChecks(fixture, record, independent, bytes, readers) {
  const wantedLinks = fixtureLinks(fixture);
  const checks = {};
  for (const [name, reader] of Object.entries(readers)) {
    checks[`${name} text`] = !textDifference(
      fixture,
      reader.pages.map(({ text }) => text).join("\n"),
    );
    checks[`${name} copy`] =
      reader.pages.every(({ copyError }) => !copyError) &&
      !textDifference(fixture, reader.pages.map(({ copy }) => copy).join("\n"));
    for (const failure of reader.selectionFailures ?? [])
      checks[`${name} ${failure}`] = false;
    const links = [
      ...new Set(reader.pages.flatMap((page) => page.links)),
    ].sort();
    checks[`${name} links`] =
      JSON.stringify(links) === JSON.stringify(wantedLinks);
    checks[`${name} metadata`] =
      reader.info.Language === fixture.tag &&
      reader.info.Title === fixture.title &&
      reader.info.Author === fixture.author;
  }
  checks["PyMuPDF text"] = !textDifference(
    fixture,
    independent.pages.join("\n"),
  );
  checks["/Lang"] = independent.language === fixture.tag;
  const millimeters = 72 / 25.4;
  checks["physical margins"] = independent.extents.every(
    ({ left, right, width }) =>
      left === null ||
      (left >= 24 * millimeters - 2 && right <= width - 21 * millimeters + 2),
  );
  checks["4 MiB publication limit"] = bytes.length <= publicationLimit;
  return Object.keys(checks).filter((check) => !checks[check]);
}

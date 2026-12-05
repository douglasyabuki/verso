/** Readiness over the versioned repertoire manifest. Pure and worker-safe. */

const graphemes = new Intl.Segmenter("und", { granularity: "grapheme" });
const han = /\p{Script=Han}/u;
const kana = /[\p{Script=Hiragana}\p{Script=Katakana}ー]/u;
const hangul = /\p{Script=Hangul}/u;
const arabic = /\p{scx=Arab}/u;
const cjkCommon = /[　-〿・＀-￯]/u;

function contains(ranges, code) {
  return ranges.some((range) => {
    const [low, high = low] = range
      .split("-")
      .map((value) => parseInt(value, 16));
    return code >= low && code <= high;
  });
}

const memory = new WeakMap();

/** Expand the manifest once; lookups are constant time afterwards. */
function expanded(manifest) {
  if (!memory.has(manifest)) {
    const sets = {};
    for (const [name, { codePoints }] of Object.entries(manifest.scripts)) {
      sets[name] = new Set();
      for (const range of codePoints) {
        const [low, high = low] = range
          .split("-")
          .map((value) => parseInt(value, 16));
        for (let code = low; code <= high; code++) sets[name].add(code);
      }
    }
    memory.set(manifest, sets);
  }
  return memory.get(manifest);
}

/** Assign a face to each grapheme. The closest kana or Hangul supplies the
 * form for the whole Han run, with ties going to the preceding script. */
export function scriptGraphemes(text, form, supports) {
  const items = [];
  let offset = 0;
  for (const paragraph of text.split("\n")) {
    const row = Array.from(
      graphemes.segment(paragraph + "\n"),
      ({ segment, index }) => ({
        segment,
        index: index + offset,
        script: kana.test(segment)
          ? "jp"
          : hangul.test(segment)
            ? "kr"
            : han.test(segment)
              ? "han"
              : arabic.test(segment)
                ? "arabic"
                : cjkCommon.test(segment)
                  ? (form ?? "sc")
                  : /[\p{L}\p{N}]/u.test(segment)
                    ? "latin"
                    : null,
      }),
    );
    const anchors = row.flatMap(({ segment }, index) =>
      kana.test(segment) || hangul.test(segment) ? [index] : [],
    );
    let next = 0;
    for (let start = 0; start < row.length;) {
      if (row[start].script === "han") {
        let end = start + 1;
        while (row[end]?.script === "han") end++;
        while (anchors[next] < start) next++;
        const before = anchors[next - 1];
        const after = anchors[next];
        const anchor =
          start - (before ?? -Infinity) <= (after ?? Infinity) - end + 1
            ? before
            : after;
        for (let at = start; at < end; at++)
          row[at].script = row[anchor]?.script ?? form ?? "sc";
        start = end;
      } else start++;
    }
    let previous = row.find(({ script }) => script)?.script ?? "latin";
    for (const item of row) {
      previous = item.script ?? previous;
      item.script = previous;
      const codes = Array.from(item.segment, (char) => char.codePointAt(0));
      if (
        previous !== "latin" &&
        !/^[ \t\n\r ]+$/u.test(item.segment) &&
        codes.some((code) => !supports(previous, code)) &&
        codes.every((code) => supports("latin", code))
      )
        item.script = "latin";
    }
    offset += paragraph.length + 1;
    for (const item of row) items.push(item);
  }
  items.pop();
  return items;
}

/** Font packs needed by separate rendered paragraphs, in canonical order. */
export function packsFor(texts, form) {
  const needed = new Set(
    texts.flatMap((text) =>
      scriptGraphemes(text, form, () => true).map(({ script }) => script),
    ),
  );
  return ["arabic", "jp", "kr", "sc", "tc"].filter((script) =>
    needed.has(script),
  );
}

/** List the graphemes a text may not use, with the boundary each crosses.
 * An empty result means every sequence is inside the verified repertoire. */
export function unsupportedSequences(manifest, text, form) {
  const sets = expanded(manifest);
  const problems = [];
  for (const { segment, index, script } of scriptGraphemes(
    text,
    form,
    (name, code) => sets[name].has(code),
  )) {
    if (/^[ \t\n\r]+$/.test(segment)) continue;
    const codes = Array.from(segment, (char) => char.codePointAt(0));
    const excluded = Object.entries(manifest.excluded).find(([, ranges]) =>
      codes.some((code) => contains(ranges, code)),
    );
    if (excluded) {
      problems.push({ segment, index, reason: excluded[0] });
      continue;
    }
    if (!codes.every((code) => sets[script].has(code))) {
      problems.push({ segment, index, reason: "unverified-character" });
      continue;
    }
    const marks = codes.filter((code) =>
      contains(manifest.scripts[script].combining, code),
    );
    const bases = codes.length - marks.length;
    if (
      marks.length > manifest.scripts[script].marksPerBase ||
      (marks.length && bases !== 1 && script !== "arabic")
    )
      problems.push({ segment, index, reason: "unverified-sequence" });
  }
  return problems;
}

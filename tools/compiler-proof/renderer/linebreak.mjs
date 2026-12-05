/** Default UAX #14 (Unicode 17) line break opportunities as UTF-16 offsets. */
import { classes, data } from "./linebreak-data.mjs";

/** Class indexes in the generated data, by Line_Break property value. */
const indexes = (names) =>
  names.split(" ").map((name) => {
    const value = classes.indexOf(name);
    if (value < 0) throw new Error(`Missing line break class ${name}`);
    return value;
  });

const [AK, AL, AP, AS, B2, BA, BB, BK] = indexes("AK AL AP AS B2 BA BB BK");
const [CB, CL, CM, CP, CR, EB, EM, EX] = indexes("CB CL CM CP CR EB EM EX");
const [GL, H2, H3, HH, HL, HY, ID, IN] = indexes("GL H2 H3 HH HL HY ID IN");
const [IS, JL, JT, JV, LF, NL, NS, NU] = indexes("IS JL JT JV LF NL NS NU");
const [OP, PO, PR, QU, RI, SP, SY, VF] = indexes("OP PO PR QU RI SP SY VF");
const [VI, WJ, ZW, ZWJ] = indexes("VI WJ ZW ZWJ");
const SOT = 64;
const EOT = 65;

// Flags from the data, then flags the units add.
const EAST_ASIAN = 1;
const INITIAL_QUOTE = 2;
const FINAL_QUOTE = 4;
const UNASSIGNED_PICTOGRAPHIC = 8;
const DOTTED_CIRCLE = 16;

/** A class-indexed membership table, with room for SOT and EOT. */
const member = (...values) => {
  const table = new Uint8Array(66);
  for (const value of values) table[value] = 1;
  return table;
};

// LB9 bases exclude these; LB15a, LB15b, and LB20a contexts.
const notBase = member(BK, CR, LF, NL, SP, ZW);
const beforeInitialQuote = member(SOT, BK, CR, LF, NL, OP, QU, GL, SP, ZW);
const afterFinalQuote = member(
  ...[SP, GL, WJ, CL, QU, CP, EX, IS, SY, BK, CR, LF, NL, ZW, EOT],
);
const beforeWordHyphen = member(SOT, BK, CR, LF, NL, SP, ZW, CB, GL);

// Decode the runs into a direct BMP table and searchable supplementary runs.
const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
const starts = [];
const values = [];
for (let offset = 0, start = 0; offset < bytes.length;) {
  const read = () => {
    let value = 0;
    for (let shift = 0; ; shift += 7) {
      const byte = bytes[offset++];
      value += (byte & 0x7f) * 2 ** shift;
      if (byte < 0x80) return value;
    }
  };
  start += read();
  starts.push(start);
  values.push(read());
}
const bmp = new Uint16Array(0x10000);
let first = 0;
for (; first < starts.length && starts[first] < 0x10000; first++)
  bmp.fill(values[first], starts[first], starts[first + 1] ?? 0x10000);
// The run in effect at U+10000 opens the supplementary list.
const carried = starts[first] === 0x10000 ? first : first - 1;
const supplementaryStarts = Uint32Array.from(starts.slice(carried));
supplementaryStarts[0] = 0x10000;
const supplementaryValues = Uint16Array.from(values.slice(carried));

// Units of the text being broken, reused across calls: class, flags, UTF-16 end
// offset, and whether the unit's last code point is ZWJ.
let kind = new Uint8Array(256);
let flag = new Uint8Array(256);
let end = new Uint32Array(256);
let joined = new Uint8Array(256);
let units = 0;

/** Class and flags of one code point. */
function lookup(code) {
  if (code < 0x10000) return bmp[code];
  let low = 0;
  let high = supplementaryStarts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >>> 1;
    if (supplementaryStarts[middle] <= code) low = middle;
    else high = middle - 1;
  }
  return supplementaryValues[low];
}

/** Offsets (UTF-16 code units) after which UAX #14 allows or requires a break,
 * ascending. Non-empty text always ends with its length (LB3); empty text has
 * none. Classes resolve by the LB1 defaults; nothing is tailored. */
export function lineBreakOffsets(text) {
  const length = text.length;
  if (!length) return [];
  if (kind.length < length) {
    const capacity = Math.max(length, kind.length * 2);
    kind = new Uint8Array(capacity);
    flag = new Uint8Array(capacity);
    end = new Uint32Array(capacity);
    joined = new Uint8Array(capacity);
  }

  // LB9 and LB10: a base absorbs following CM and ZWJ into one unit with its
  // class and flags; any other CM or ZWJ is a unit of its own, treated as AL.
  units = 0;
  for (let offset = 0; offset < length;) {
    const code = text.codePointAt(offset);
    offset += code > 0xffff ? 2 : 1;
    const value = lookup(code);
    const type = value & 63;
    const combining = type === CM || type === ZWJ;
    if (combining && units && !notBase[kind[units - 1]]) {
      end[units - 1] = offset;
      joined[units - 1] = type === ZWJ ? 1 : 0;
      continue;
    }
    kind[units] = combining ? AL : type;
    flag[units] = combining
      ? 0
      : (value >> 6) | (code === 0x25cc ? DOTTED_CIRCLE : 0);
    joined[units] = type === ZWJ ? 1 : 0;
    end[units++] = offset;
  }

  const offsets = [];
  let lastSolid = -1; // The last unit before the boundary that is not SP.
  let regional = 0; // Regional indicators ending at the unit before.
  for (let after = 1; after < units; after++) {
    const before = after - 1;
    const A = kind[before];
    const B = kind[after];
    if (A !== SP) lastSolid = before;
    regional = A === RI ? regional + 1 : 0;
    if (breaks(A, B, before, after, lastSolid, regional))
      offsets.push(end[before]);
  }
  offsets.push(length);
  return offsets;
}

/** Whether the rules allow a break between two adjacent units of the current
 * text. `solid` is the last unit up to `before` that is not SP (or -1), and
 * `regional` counts the regional indicators ending at `before`. */
function breaks(A, B, before, after, solid, regional) {
  const P = solid < 0 ? SOT : kind[solid];
  const next = after + 1 < units ? kind[after + 1] : EOT;
  const previous = before > 0 ? kind[before - 1] : SOT;
  // LB4, LB5: hard line breaks.
  if (A === BK || A === LF || A === NL) return true;
  if (A === CR) return B !== LF;
  // LB6, LB7.
  if (B === BK || B === CR || B === LF || B === NL) return false;
  if (B === SP || B === ZW) return false;
  // LB8: ZW SP* ÷
  if (P === ZW) return true;
  // LB8a: ZWJ ×
  if (joined[before]) return false;
  // LB11, LB12, LB12a.
  if (A === WJ || B === WJ || A === GL) return false;
  if (B === GL && A !== SP && A !== BA && A !== HY && A !== HH) return false;
  // LB13.
  if (B === CL || B === CP || B === EX || B === SY) return false;
  // LB14: OP SP* ×
  if (P === OP) return false;
  // LB15a: (sot | BK | ... | ZW) [\p{Pi}&QU] SP* ×
  if (
    P === QU &&
    flag[solid] & INITIAL_QUOTE &&
    beforeInitialQuote[solid > 0 ? kind[solid - 1] : SOT]
  )
    return false;
  // LB15b: × [\p{Pf}&QU] (SP | GL | ... | eot)
  if (B === QU && flag[after] & FINAL_QUOTE && afterFinalQuote[next])
    return false;
  // LB15c, LB15d.
  if (A === SP && B === IS && next === NU) return true;
  if (B === IS) return false;
  // LB16, LB17.
  if ((P === CL || P === CP) && B === NS) return false;
  if (P === B2 && B === B2) return false;
  // LB18.
  if (A === SP) return true;
  // LB19.
  if (B === QU && !(flag[after] & INITIAL_QUOTE)) return false;
  if (A === QU && !(flag[before] & FINAL_QUOTE)) return false;
  // LB19a: unresolved quotation marks not surrounded by East Asian text.
  if (B === QU) {
    if (!(flag[before] & EAST_ASIAN)) return false;
    if (next === EOT || !(flag[after + 1] & EAST_ASIAN)) return false;
  }
  if (A === QU) {
    if (!(flag[after] & EAST_ASIAN)) return false;
    if (before === 0 || !(flag[before - 1] & EAST_ASIAN)) return false;
  }
  // LB20.
  if (A === CB || B === CB) return true;
  // LB20a: word-initial hyphen.
  if (
    (A === HY || A === HH) &&
    (B === AL || B === HL) &&
    beforeWordHyphen[previous]
  )
    return false;
  // LB21, LB21a, LB21b, LB22.
  if (B === BA || B === HH || B === HY || B === NS || A === BB) return false;
  if ((A === HY || A === HH) && B !== HL && previous === HL) return false;
  if (A === SY && B === HL) return false;
  if (B === IN) return false;
  // LB23, LB23a, LB24.
  const letterA = A === AL || A === HL;
  const letterB = B === AL || B === HL;
  if ((letterA && B === NU) || (A === NU && letterB)) return false;
  if (A === PR && (B === ID || B === EB || B === EM)) return false;
  if ((A === ID || A === EB || A === EM) && B === PO) return false;
  if ((A === PR || A === PO) && letterB) return false;
  if (letterA && (B === PR || B === PO)) return false;
  // LB25: numbers.
  if (B === PO || B === PR || B === NU) {
    let unit = before;
    if (B !== NU && (A === CL || A === CP)) unit--;
    while (unit >= 0 && (kind[unit] === SY || kind[unit] === IS)) unit--;
    if (unit >= 0 && kind[unit] === NU) return false;
  }
  if (A === PO || A === PR) {
    if (B === NU) return false;
    if (
      B === OP &&
      (next === NU ||
        (next === IS && after + 2 < units && kind[after + 2] === NU))
    )
      return false;
  }
  if ((A === HY || A === IS) && B === NU) return false;
  // LB26, LB27: Korean syllable blocks.
  if (A === JL && (B === JL || B === JV || B === H2 || B === H3)) return false;
  if ((A === JV || A === H2) && (B === JV || B === JT)) return false;
  if ((A === JT || A === H3) && B === JT) return false;
  const jamoA = A === JL || A === JV || A === JT || A === H2 || A === H3;
  const jamoB = B === JL || B === JV || B === JT || B === H2 || B === H3;
  if ((jamoA && B === PO) || (A === PR && jamoB)) return false;
  // LB28.
  if (letterA && letterB) return false;
  // LB28a: Brahmic orthographic syllables.
  const akA = A === AK || A === AS || flag[before] & DOTTED_CIRCLE;
  const akB = B === AK || B === AS || flag[after] & DOTTED_CIRCLE;
  if (A === AP && akB) return false;
  if (akA && (B === VF || B === VI)) return false;
  if (
    A === VI &&
    (B === AK || flag[after] & DOTTED_CIRCLE) &&
    before > 0 &&
    (previous === AK || previous === AS || flag[before - 1] & DOTTED_CIRCLE)
  )
    return false;
  if (akA && akB && next === VF) return false;
  // LB29, LB30.
  if (A === IS && letterB) return false;
  if ((letterA || A === NU) && B === OP && !(flag[after] & EAST_ASIAN))
    return false;
  if (A === CP && !(flag[before] & EAST_ASIAN) && (letterB || B === NU))
    return false;
  // LB30a: regional indicator pairs.
  if (A === RI && B === RI && regional % 2 === 1) return false;
  // LB30b.
  if (B === EM && (A === EB || flag[before] & UNASSIGNED_PICTOGRAPHIC))
    return false;
  // LB31.
  return true;
}

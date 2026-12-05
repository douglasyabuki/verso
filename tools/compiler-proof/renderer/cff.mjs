/** Build a CID-keyed CFF font whose glyphs are complete painted clusters. */

function integer(value) {
  if (value >= -107 && value <= 107) return [value + 139];
  if (value >= 108 && value <= 1131) {
    const rest = value - 108;
    return [(rest >> 8) + 247, rest & 255];
  }
  if (value <= -108 && value >= -1131) {
    const rest = -value - 108;
    return [(rest >> 8) + 251, rest & 255];
  }
  if (value >= -32768 && value <= 32767)
    return [28, (value >> 8) & 255, value & 255];
  throw new Error("CFF number out of range");
}

const dictInteger = (value) => [
  29,
  (value >> 24) & 255,
  (value >> 16) & 255,
  (value >> 8) & 255,
  value & 255,
];

function index(items) {
  const total = items.reduce((sum, item) => sum + item.length, 0);
  if (!items.length) return [0, 0];
  const size =
    total + 1 < 0x100
      ? 1
      : total + 1 < 0x10000
        ? 2
        : total + 1 < 0x1000000
          ? 3
          : 4;
  const result = [items.length >> 8, items.length & 255, size];
  let offset = 1;
  const pushOffset = () => {
    for (let shift = size - 1; shift >= 0; shift--)
      result.push((offset >> (8 * shift)) & 255);
  };
  pushOffset();
  for (const item of items) {
    offset += item.length;
    pushOffset();
  }
  for (const item of items) for (const byte of item) result.push(byte);
  return result;
}

/** Encode absolute outline commands as a Type 2 charstring. */
export function charstring(commands, width) {
  const out = [...integer(Math.round(width))];
  let x = 0;
  let y = 0;
  const relative = (px, py) => {
    const nx = Math.round(px);
    const ny = Math.round(py);
    const result = [nx - x, ny - y];
    x = nx;
    y = ny;
    return result;
  };
  for (const [type, ...values] of commands) {
    if (type === "Z") continue;
    const numbers = [];
    for (let at = 0; at < values.length; at += 2)
      numbers.push(...relative(values[at], values[at + 1]));
    for (const value of numbers) out.push(...integer(value));
    out.push({ M: 21, L: 5, C: 8 }[type]);
  }
  out.push(14);
  return out;
}

const ascii = (text) => Array.from(text, (char) => char.charCodeAt(0));

/** Glyph zero is .notdef; every later glyph's CID equals its index. */
export function buildCff(name, glyphs, bounds) {
  const header = [1, 0, 4, 4];
  const nameIndex = index([ascii(name)]);
  const strings = index([ascii("Adobe"), ascii("Identity"), ascii(name)]);
  const globalSubrs = index([]);
  const count = glyphs.length + 1;
  const charstrings = index([[...integer(0), 14], ...glyphs]);
  const charset = [2, 0, 1, ((count - 2) >> 8) & 255, (count - 2) & 255];
  const fdSelect = [3, 0, 1, 0, 0, 0, count >> 8, count & 255];
  const privateDict = [...integer(0), 20, ...integer(0), 21];
  const fontDict = (offset) =>
    index([[...dictInteger(privateDict.length), ...dictInteger(offset), 18]]);
  const top = (offsets) =>
    index([
      [
        ...integer(391),
        ...integer(392),
        ...integer(0),
        12,
        30,
        ...integer(393),
        2,
        ...bounds.flatMap(integer),
        5,
        ...dictInteger(offsets.charset),
        15,
        ...dictInteger(offsets.charstrings),
        17,
        ...dictInteger(count),
        12,
        34,
        ...dictInteger(offsets.fdArray),
        12,
        36,
        ...dictInteger(offsets.fdSelect),
        12,
        37,
      ],
    ]);
  const empty = { charset: 0, charstrings: 0, fdArray: 0, fdSelect: 0 };
  const offsets = {};
  let at =
    header.length +
    nameIndex.length +
    top(empty).length +
    strings.length +
    globalSubrs.length;
  offsets.charset = at;
  at += charset.length;
  offsets.fdSelect = at;
  at += fdSelect.length;
  offsets.charstrings = at;
  at += charstrings.length;
  const privateAt = at;
  at += privateDict.length;
  offsets.fdArray = at;
  const parts = [
    header,
    nameIndex,
    top(offsets),
    strings,
    globalSubrs,
    charset,
    fdSelect,
    charstrings,
    privateDict,
    fontDict(privateAt),
  ];
  const result = new Uint8Array(
    parts.reduce((sum, part) => sum + part.length, 0),
  );
  let position = 0;
  for (const part of parts) {
    result.set(part, position);
    position += part.length;
  }
  return result;
}

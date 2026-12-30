import { zlibSync } from "fflate";

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++)
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});

function crc32(bytes: Uint8Array) {
  let value = 0xffffffff;
  for (const byte of bytes)
    value = crcTable[(value ^ byte) & 0xff] ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array) {
  const bytes = new Uint8Array(data.length + 12);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, data.length);
  for (let index = 0; index < 4; index++)
    bytes[4 + index] = type.charCodeAt(index);
  bytes.set(data, 8);
  view.setUint32(data.length + 8, crc32(bytes.subarray(4, data.length + 8)));
  return bytes;
}

/** Most colors one image stores; 16 fit in 4 bits per pixel. */
export type PaletteSize = 16 | 8 | 4;

const WHITE = 0xffffff;
/** The template defines its default heading color in CMYK, which PDF.js draws as
 * another red than the RGB value Verso shows. Images use Verso's value. */
const DRAWN_AS = new Map([[0x4d0000, 0x5d1601]]);
const parseHex = (hex: string) => Number.parseInt(hex.slice(1), 16);
const channels = (color: number) => [
  (color >> 16) & 0xff,
  (color >> 8) & 0xff,
  color & 0xff,
];

/** Choose the colors of one page: white, the colors its styles use, and lighter steps of them for text edges.
 * @param pixels Colors found on the page with how often each occurs.
 * @param colors Six-digit colors the resume's styles use.
 * @param size Most colors to return.
 * @returns {number[]} Packed RGB values. Configured colors stay exact, most used first.
 * @example pagePalette(new Map([[0x4d0000, 900]]), ["#4D0000"], 16)[1] // 0x4d0000
 */
export function pagePalette(
  pixels: ReadonlyMap<number, number>,
  colors: readonly string[],
  size: PaletteSize,
): number[] {
  const count = (color: number) =>
    (pixels.get(color) ?? 0) + (pixels.get(DRAWN_AS.get(color) ?? -1) ?? 0);
  const used = [...new Set(colors.map(parseHex))]
    .filter((color) => color !== WHITE && count(color) > 0)
    .sort((left, right) => count(right) - count(left))
    // Text needs at least a few edge colors to stay readable.
    .slice(0, Math.ceil(size * 0.6));
  const base = used.length ? used : [0];
  const palette = new Set([WHITE, ...base]);
  for (const share of [0.5, 0.75, 0.25, 0.875, 0.625, 0.375, 0.125])
    for (const color of base) {
      if (palette.size >= size) break;
      const [red, green, blue] = channels(color).map((value) =>
        Math.round(value + (255 - value) * share),
      );
      palette.add((red << 16) | (green << 8) | blue);
    }
  return [...palette];
}

/** Encode a PNG with few colors, which keeps text sharp in a small file.
 * @param rgba Opaque canvas pixels.
 * @param width Image width.
 * @param height Image height.
 * @param colors Six-digit colors to keep exact, such as those of the resume's styles.
 * @param size Most colors to store; fewer make a smaller file.
 * @returns {Uint8Array<ArrayBuffer>} Complete PNG file.
 * @example encodeIndexedPng(context.getImageData(0, 0, w, h).data, w, h, ["#4D0000"], 16)
 */
export function encodeIndexedPng(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  colors: readonly string[],
  size: PaletteSize,
): Uint8Array<ArrayBuffer> {
  const at = (index: number) =>
    (rgba[index * 4] << 16) | (rgba[index * 4 + 1] << 8) | rgba[index * 4 + 2];
  const pixels = new Map<number, number>();
  for (let index = 0; index < width * height; index++) {
    const color = at(index);
    pixels.set(color, (pixels.get(color) ?? 0) + 1);
  }
  const palette = pagePalette(pixels, colors, size);
  const entries = palette.map(channels);
  const nearest = new Map<number, number>();
  for (const color of pixels.keys()) {
    const own = channels(color);
    let best = 0;
    let distance = Infinity;
    entries.forEach((entry, index) => {
      const next = entry.reduce(
        (sum, value, channel) => sum + (value - own[channel]) ** 2,
        0,
      );
      if (next < distance) [best, distance] = [index, next];
    });
    nearest.set(color, best);
  }
  const depth = size === 4 ? 2 : 4;
  const stride = Math.ceil((width * depth) / 8) + 1;
  const raw = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const bit = x * depth;
      raw[y * stride + 1 + (bit >> 3)] |=
        nearest.get(at(y * width + x))! << (8 - depth - (bit & 7));
    }
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header[8] = depth;
  header[9] = 3;
  const parts = [
    Uint8Array.from(SIGNATURE),
    chunk("IHDR", header),
    chunk("PLTE", Uint8Array.from(entries.flat())),
    chunk("IDAT", zlibSync(raw, { level: 9, mem: 9 })),
    chunk("IEND", new Uint8Array()),
  ];
  const png = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    png.set(part, offset);
    offset += part.length;
  }
  return png;
}

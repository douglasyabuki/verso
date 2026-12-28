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

/** Encode a grayscale PNG with few shades, which keeps text sharp in a small file.
 * @param rgba Opaque canvas pixels.
 * @param width Image width.
 * @param height Image height.
 * @param shades Gray levels from black to white: 8, or 4 for a smaller file.
 * @returns {Uint8Array<ArrayBuffer>} Complete PNG file.
 * @example encodeGrayPng(context.getImageData(0, 0, w, h).data, w, h, 8)
 */
export function encodeGrayPng(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  shades: 4 | 8,
): Uint8Array<ArrayBuffer> {
  // PNG stores 2 or 4 bits per pixel; eight shades use evenly spread 4-bit values.
  const depth = shades === 4 ? 2 : 4;
  const values = Array.from({ length: shades }, (_, level) =>
    Math.round((level * ((1 << depth) - 1)) / (shades - 1)),
  );
  const stride = Math.ceil((width * depth) / 8) + 1;
  const raw = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4;
      const luminance =
        rgba[at] * 0.299 + rgba[at + 1] * 0.587 + rgba[at + 2] * 0.114;
      const value = values[Math.round((luminance * (shades - 1)) / 255)];
      const bit = x * depth;
      raw[y * stride + 1 + (bit >> 3)] |= value << (8 - depth - (bit & 7));
    }
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header[8] = depth;
  const parts = [
    Uint8Array.from(SIGNATURE),
    chunk("IHDR", header),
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

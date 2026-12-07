/** Read rules and positioned specials. Every glyph belongs to a shaped atom. */
export function readDvi(bytes) {
  let at = 0;
  const unsigned = (size) => {
    let value = 0;
    for (let index = 0; index < size; index++)
      value = value * 256 + bytes[at++];
    return value;
  };
  const signed = (size) => {
    const value = unsigned(size);
    const limit = 2 ** (8 * size);
    return value >= limit / 2 ? value - limit : value;
  };
  const string = (size) => {
    const value = new TextDecoder().decode(bytes.subarray(at, at + size));
    at += size;
    return value;
  };
  const pages = [];
  let page;
  let state;
  let stack = [];
  const move = (dx, dy) => {
    state.h += dx;
    state.v += dy;
  };
  const rule = (advance) => {
    const height = signed(4);
    const width = signed(4);
    if (height > 0 && width > 0)
      page.push({ type: "rule", x: state.h, y: state.v, width, height });
    if (advance) state.h += width;
  };
  while (at < bytes.length) {
    const op = bytes[at++];
    if (op < 128 || (op >= 128 && op <= 131) || (op >= 133 && op <= 136))
      throw new Error("TeX set a character outside the renderer contract");
    else if (op === 132) rule(true);
    else if (op === 137) rule(false);
    else if (op === 138) continue;
    else if (op === 139) {
      at += 44;
      page = [];
      pages.push(page);
      state = { h: 0, v: 0, w: 0, x: 0, y: 0, z: 0 };
      stack = [];
    } else if (op === 140) state = undefined;
    else if (op === 141) stack.push({ ...state });
    else if (op === 142) state = stack.pop();
    else if (op >= 143 && op <= 146) move(signed(op - 142), 0);
    else if (op >= 147 && op <= 151) {
      if (op > 147) state.w = signed(op - 147);
      move(state.w, 0);
    } else if (op >= 152 && op <= 156) {
      if (op > 152) state.x = signed(op - 152);
      move(state.x, 0);
    } else if (op >= 157 && op <= 160) move(0, signed(op - 156));
    else if (op >= 161 && op <= 165) {
      if (op > 161) state.y = signed(op - 161);
      move(0, state.y);
    } else if (op >= 166 && op <= 170) {
      if (op > 166) state.z = signed(op - 166);
      move(0, state.z);
    } else if (op >= 171 && op <= 234) continue;
    else if (op >= 235 && op <= 238) at += op - 234;
    else if (op >= 239 && op <= 242) {
      const length = unsigned(op - 238);
      const value = string(length);
      if (page && state)
        page.push({ type: "special", value, x: state.h, y: state.v });
    } else if (op >= 243 && op <= 246) {
      at += op - 242 + 12;
      const size = bytes[at] + bytes[at + 1];
      at += 2 + size;
    } else if (op === 247) {
      const id = bytes[at++];
      if (id !== 2) throw new Error(`Unsupported DVI version ${id}`);
      // Numerator and denominator select scaled points at any magnification of 1.
      if (
        unsigned(4) !== 25400000 ||
        unsigned(4) !== 473628672 ||
        unsigned(4) !== 1000
      )
        throw new Error("Unsupported DVI units");
      at += 1 + bytes[at];
    } else if (op === 248) break;
    else throw new Error(`Unsupported DVI opcode ${op}`);
  }
  return { pages };
}

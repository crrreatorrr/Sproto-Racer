/**
 * Compact text form of Time Trial ghost frames (RACE-003).
 *
 * A frame is `[elapsed, s, x, y, yaw, rescues, flying]`; older builds wrote five or six fields.
 * `src/session.js` rounds every field to 0.001 before it keeps a frame, so the packed form stores
 * each field as an integer number of thousandths. A frame from the game unpacks to the same
 * numbers; any other value is rounded to the nearest 0.001 (0.5 mm, 0.0005 rad, 0.5 ms at most).
 *
 * Layout: `G1` (format 1), the frame width as one digit (5-7), then every field of every frame in
 * frame order as a variable-length number. Positions change smoothly, so each column is stored as
 * its second difference (`q[i] - 2q[i-1] + q[i-2]`, with zeros before the first frame), which is
 * small. Each number is zigzag-coded (0, -1, 1, -2, ... become 0, 1, 2, 3, ...) and written five
 * bits at a time, low bits first: characters 0-31 of `DIGITS` end a number, 32-63 continue it.
 * The characters need no escaping inside JSON. A 0.095 s sample then takes about 9 characters
 * instead of about 40 as a JSON array.
 */

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_';
const VALUE = new Int8Array(128).fill(-1);
for (let i = 0; i < DIGITS.length; i += 1) VALUE[DIGITS.charCodeAt(i)] = i;
const HEAD = 'G1';
const MAX_ABS = 2 ** 50;

export const PACKED_GHOST = /^G1[5-7][0-9A-Za-z_-]*$/;

/** True for a string in this format (its numbers are checked by `unpackGhost`). */
export function isPackedGhost(value) {
  return typeof value === 'string' && PACKED_GHOST.test(value);
}

/**
 * Pack frames that `cleanFrames` accepted. Frames shorter than the widest one are padded with
 * zeros, which the ghost reads the same way (no rescue, not flying). Null when rounding to 0.001
 * would leave two frames at the same time, or a value is too large to store exactly.
 */
export function packGhost(frames) {
  if (!Array.isArray(frames) || frames.length < 2) return null;
  let width = 0;
  for (const frame of frames) width = Math.max(width, frame.length);
  if (width < 5 || width > 7) return null;
  const prev1 = new Array(width).fill(0);
  const prev2 = new Array(width).fill(0);
  let out = HEAD + width;
  let lastTime = -Infinity;
  for (const frame of frames) {
    for (let c = 0; c < width; c += 1) {
      const raw = c < frame.length ? frame[c] : 0;
      const q = Math.round(raw * 1000);
      if (!Number.isFinite(q) || Math.abs(q) > MAX_ABS) return null;
      if (c === 0) {
        if (q <= lastTime) return null;
        lastTime = q;
      }
      out += digits(q - 2 * prev1[c] + prev2[c]);
      prev2[c] = prev1[c];
      prev1[c] = q;
    }
  }
  return out;
}

/** Frames from `packGhost` output, or null when the text is not a whole, valid ghost. */
export function unpackGhost(text, maxFrames = Infinity) {
  if (!isPackedGhost(text)) return null;
  const width = text.charCodeAt(2) - 48;
  const prev1 = new Array(width).fill(0);
  const prev2 = new Array(width).fill(0);
  const frames = [];
  let frame = [];
  let pos = 3;
  let lastTime = -Infinity;
  while (pos < text.length) {
    // One zigzag number, five bits per character.
    let z = 0;
    let scale = 1;
    for (;;) {
      if (pos >= text.length) return null;
      const code = text.charCodeAt(pos);
      const d = code < 128 ? VALUE[code] : -1;
      pos += 1;
      if (d < 0) return null;
      z += (d & 31) * scale;
      scale *= 32;
      if (d < 32) break;
      if (scale > 2 ** 55) return null;
    }
    const c = frame.length;
    const e = z % 2 === 0 ? z / 2 : -(z + 1) / 2;
    const q = e + 2 * prev1[c] - prev2[c];
    if (Math.abs(q) > MAX_ABS) return null;
    prev2[c] = prev1[c];
    prev1[c] = q;
    if (c === 0) {
      if (q <= lastTime) return null;
      lastTime = q;
    }
    frame.push(q / 1000);
    if (frame.length === width) {
      if (width === 7 && frame[6] !== 0 && frame[6] !== 1) return null;
      frames.push(frame);
      if (frames.length > maxFrames) return null;
      frame = [];
    }
  }
  if (frame.length || frames.length < 2) return null;
  return frames;
}

function digits(n) {
  let z = n >= 0 ? n * 2 : -n * 2 - 1;
  let s = '';
  while (z >= 32) {
    s += DIGITS[32 + (z % 32)];
    z = Math.floor(z / 32);
  }
  return s + DIGITS[z];
}

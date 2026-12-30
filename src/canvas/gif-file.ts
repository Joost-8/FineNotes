/**
 * Reading an animated GIF: its frames, and the picture after each of them.
 * PURE: bytes in, RGBA out; no DOM, so it runs in a worker and under Node.
 *
 * Why our own reader: an `<img>` plays a GIF but cannot hold it on the frame
 * it shows, which is what a page does while the pen writes, and a canvas is
 * handed only its first frame. `ImageDecoder` can do it but is missing in
 * WebKit versions FineNotes runs on.
 *
 * A file cut short plays the frames that are whole; anything that is not a
 * GIF answers `null`. Nothing here trusts a length the file states.
 */

/** One frame as the file lays it out. Its pixels are decoded when asked for. */
export interface GifFrame {
  /** Where it lies on the picture, px. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** How long it shows, ms (see {@link frameDelay}). */
  delay: number;
  /** What happens to its place before the next frame: 2 clears it, 3 puts back what was there. */
  disposal: number;
  /** The palette index that is see-through, or -1. */
  transparent: number;
  interlaced: boolean;
  /** Offset of its palette (RGB triples) in the file, and how many colours it has. */
  palette: number;
  colors: number;
  /** Offset of its compressed data: the byte that states the code size. */
  data: number;
}

export interface GifFile {
  width: number;
  height: number;
  /** How often it plays; `Infinity` for a GIF that repeats for ever. */
  plays: number;
  frames: GifFrame[];
}

/** Below this a stated delay is not meant: every browser shows such a frame for {@link DEFAULT_DELAY_MS}. */
const MIN_DELAY_MS = 20;
const DEFAULT_DELAY_MS = 100;

/** A frame's time from the file's hundredths of a second, as browsers read it. */
export function frameDelay(hundredths: number): number {
  const ms = hundredths * 10;
  return ms < MIN_DELAY_MS ? DEFAULT_DELAY_MS : ms;
}

/** The frames of a GIF, or `null` for bytes that are not one or hold no whole frame. */
export function parseGif(bytes: Uint8Array): GifFile | null {
  const word = (at: number): number => bytes[at] | (bytes[at + 1] << 8);
  if (bytes.length < 13 || bytes[0] !== 0x47 || bytes[1] !== 0x49 || bytes[2] !== 0x46) return null;
  const width = word(6);
  const height = word(8);
  if (width === 0 || height === 0) return null;
  let at = 13;
  let globalPalette = 0;
  let globalColors = 0;
  if (bytes[10] & 0x80) {
    globalColors = 2 << (bytes[10] & 7);
    globalPalette = at;
    at += globalColors * 3;
  }
  /** Past a run of data blocks; -1 when the file ends inside it. */
  const skipBlocks = (from: number): number => {
    let p = from;
    while (p < bytes.length) {
      const size = bytes[p];
      p += size + 1;
      if (size === 0) return p;
    }
    return -1;
  };

  const frames: GifFrame[] = [];
  let plays = 1;
  let unbacked = true;
  let control = { delay: 0, disposal: 0, transparent: -1 };
  while (at >= 0 && at < bytes.length) {
    const kind = bytes[at];
    if (kind === 0x21) {
      const label = bytes[at + 1];
      if (label === 0xf9 && at + 7 < bytes.length) {
        const flags = bytes[at + 3];
        control = {
          delay: word(at + 4),
          disposal: (flags >> 2) & 7,
          transparent: flags & 1 ? bytes[at + 6] : -1,
        };
      } else if (label === 0xff && bytes[at + 2] === 11 && at + 18 < bytes.length) {
        const name = String.fromCharCode(...bytes.subarray(at + 3, at + 14));
        const loops = bytes[at + 14] === 3 && bytes[at + 15] === 1;
        if (loops && (name === "NETSCAPE2.0" || name === "ANIMEXTS1.0")) {
          const repeats = word(at + 16);
          plays = repeats === 0 ? Infinity : repeats + 1;
        }
      }
      at = skipBlocks(at + 2);
    } else if (kind === 0x2c && at + 10 < bytes.length) {
      const flags = bytes[at + 9];
      const own = (flags & 0x80) !== 0;
      const colors = own ? 2 << (flags & 7) : globalColors;
      const data = at + 10 + (own ? colors * 3 : 0);
      const end = data < bytes.length ? skipBlocks(data + 1) : -1;
      // The last frame of a file cut short is left out.
      if (end < 0) break;
      if (colors > 0) {
        // The first frames may ask for what was there before them: nothing. Browsers leave them.
        unbacked &&= control.disposal === 3;
        frames.push({
          x: word(at + 1),
          y: word(at + 3),
          w: word(at + 5),
          h: word(at + 7),
          delay: frameDelay(control.delay),
          disposal: unbacked ? 1 : control.disposal,
          transparent: control.transparent,
          interlaced: (flags & 0x40) !== 0,
          palette: own ? at + 10 : globalPalette,
          colors,
          data,
        });
      }
      control = { delay: 0, disposal: 0, transparent: -1 };
      at = end;
    } else {
      break;
    }
  }
  return frames.length > 0 ? { width, height, plays, frames } : null;
}

const MAX_CODES = 4096;

/**
 * Decompress a frame's palette indices (LZW) into `out`, in the order the
 * file has them. Returns how many it wrote: fewer than asked for where the
 * data is damaged, and those that came are good.
 */
export function readIndices(bytes: Uint8Array, data: number, out: Uint8Array): number {
  const rootBits = bytes[data];
  if (!(rootBits >= 1 && rootBits <= 11)) return 0;
  const clear = 1 << rootBits;
  const prefix = new Uint16Array(MAX_CODES);
  const suffix = new Uint8Array(MAX_CODES);
  const length = new Uint16Array(MAX_CODES);
  for (let i = 0; i < clear; i++) {
    suffix[i] = i;
    length[i] = 1;
  }
  let at = data + 1;
  let left = 0;
  let bits = 0;
  let held = 0;
  let size = rootBits + 1;
  let next = clear + 2;
  let last = -1;
  let first = 0;
  let written = 0;
  while (written < out.length) {
    while (held < size) {
      if (left === 0) {
        left = bytes[at++] ?? 0;
        if (left === 0) return written;
      }
      bits |= (bytes[at++] ?? 0) << held;
      held += 8;
      left--;
    }
    const code = bits & ((1 << size) - 1);
    bits >>>= size;
    held -= size;
    if (code === clear) {
      size = rootBits + 1;
      next = clear + 2;
      last = -1;
      continue;
    }
    if (code === clear + 1) return written;
    if (last < 0) {
      if (code >= clear) return written;
      out[written++] = first = code;
      last = code;
      continue;
    }
    if (code > next || (code === next && next >= MAX_CODES)) return written;
    // A code not made yet is the last one with its own first pixel again.
    const fresh = code === next;
    let walk = fresh ? last : code;
    const count = length[walk];
    for (let i = written + count - 1; i >= written; i--) {
      if (i < out.length) out[i] = suffix[walk];
      first = suffix[walk];
      walk = prefix[walk];
    }
    written += count;
    if (fresh && written < out.length) out[written] = first;
    if (fresh) written++;
    if (next < MAX_CODES) {
      prefix[next] = last;
      suffix[next] = first;
      length[next] = length[last] + 1;
      next++;
      if (next === 1 << size && size < 12) size++;
    }
    last = code;
  }
  return out.length;
}

/** The row an interlaced frame's `n`th stored row belongs to. */
export function interlacedRow(n: number, height: number): number {
  let row = n;
  for (const [start, step] of [
    [0, 8],
    [4, 8],
    [2, 4],
    [1, 2],
  ]) {
    const rows = Math.max(0, Math.ceil((height - start) / step));
    if (row < rows) return start + row * step;
    row -= rows;
  }
  return height;
}

/**
 * The picture a GIF shows, frame after frame. A frame often holds only what
 * changed, so they are laid over one another in order; there is no jumping
 * ahead without going through those between.
 */
export class GifPicture {
  /** RGBA of the whole picture as it is now. */
  readonly rgba: Uint8ClampedArray<ArrayBuffer>;
  /** The frame shown, or -1 before the first. */
  index = -1;
  private indices = new Uint8Array(0);
  /** What lay under a frame that puts it back. */
  private kept: Uint8ClampedArray | null = null;

  constructor(
    private readonly bytes: Uint8Array,
    readonly file: GifFile,
  ) {
    this.rgba = new Uint8ClampedArray(file.width * file.height * 4);
  }

  /** Lay the next frame, starting over after the last. */
  advance(): GifFrame {
    const { frames } = this.file;
    const past = frames[this.index];
    if (this.index + 1 >= frames.length) {
      this.rgba.fill(0);
      this.index = -1;
    } else if (past) {
      this.dispose(past);
    }
    const frame = frames[++this.index];
    if (frame.disposal === 3)
      (this.kept ??= new Uint8ClampedArray(this.rgba.length)).set(this.rgba);
    this.lay(frame);
    return frame;
  }

  /** Go to frame `index`, through those before it. */
  seek(index: number): GifFrame {
    const to = Math.max(0, Math.min(this.file.frames.length - 1, Math.floor(index) || 0));
    let frame = this.advance();
    while (this.index !== to) frame = this.advance();
    return frame;
  }

  /** Whether every pixel shown now is opaque. */
  isOpaque(): boolean {
    for (let i = 3; i < this.rgba.length; i += 4) if (this.rgba[i] !== 255) return false;
    return true;
  }

  private dispose(frame: GifFrame): void {
    if (frame.disposal === 3 && this.kept) this.rgba.set(this.kept);
    if (frame.disposal !== 2) return;
    const { width, height } = this.file;
    const right = Math.min(width, frame.x + frame.w);
    if (right <= frame.x) return;
    for (let y = frame.y; y < Math.min(height, frame.y + frame.h); y++) {
      this.rgba.fill(0, (y * width + frame.x) * 4, (y * width + right) * 4);
    }
  }

  private lay(frame: GifFrame): void {
    const { width, height } = this.file;
    const { bytes, rgba } = this;
    // A frame may be stated larger than the picture; what lies outside is not kept.
    const count = Math.min(frame.w * frame.h, MAX_FRAME_PIXELS);
    if (this.indices.length < count) this.indices = new Uint8Array(count);
    const got = readIndices(bytes, frame.data, this.indices.subarray(0, count));
    for (let row = 0; row * frame.w < got; row++) {
      const y = frame.y + (frame.interlaced ? interlacedRow(row, frame.h) : row);
      if (y >= height) continue;
      const from = row * frame.w;
      const cols = Math.min(frame.w, width - frame.x, got - from);
      let to = (y * width + frame.x) * 4;
      for (let col = 0; col < cols; col++, to += 4) {
        const index = this.indices[from + col];
        if (index === frame.transparent || index >= frame.colors) continue;
        const p = frame.palette + index * 3;
        rgba[to] = bytes[p];
        rgba[to + 1] = bytes[p + 1];
        rgba[to + 2] = bytes[p + 2];
        rgba[to + 3] = 255;
      }
    }
  }
}

/** Largest frame worth reading: far past what the player's memory budget lets play. */
const MAX_FRAME_PIXELS = 16 * 1024 * 1024;

/**
 * Whether the picture stays opaque all the way through, given that its first
 * frame is: only a frame that clears its place can open a hole afterwards.
 */
export function staysOpaque(file: GifFile): boolean {
  return file.frames.every((frame) => frame.disposal !== 2);
}

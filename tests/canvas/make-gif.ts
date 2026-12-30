/** Writes small GIFs for the tests, compressed as real encoders do (LZW with growing codes). */

export interface TestFrame {
  x?: number;
  y?: number;
  w: number;
  h: number;
  /** Palette indices, row by row as stored. */
  indices: number[];
  /** Hundredths of a second. */
  delay?: number;
  disposal?: number;
  transparent?: number;
  interlaced?: boolean;
  /** A palette of its own, RGB triples. */
  palette?: number[];
}

/** Four colours: red, green, blue, white. */
export const PALETTE = [255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255];

function compress(indices: number[], rootBits: number): number[] {
  const out: number[] = [];
  let bits = 0;
  let held = 0;
  const clear = 1 << rootBits;
  let size = rootBits + 1;
  let next = clear + 2;
  let table = new Map<string, number>();
  const put = (code: number): void => {
    bits |= code << held;
    held += size;
    while (held >= 8) {
      out.push(bits & 255);
      bits >>>= 8;
      held -= 8;
    }
  };
  const codeOf = (key: string): number => table.get(key) ?? Number(key);
  put(clear);
  let run = "";
  for (const index of indices) {
    const longer = run === "" ? String(index) : `${run},${index}`;
    if (run === "" || table.has(longer)) {
      run = longer;
      continue;
    }
    put(codeOf(run));
    if (next < 4096) {
      table.set(longer, next++);
      if (next > 1 << size && size < 12) size++;
    } else {
      put(clear);
      table = new Map();
      size = rootBits + 1;
      next = clear + 2;
    }
    run = String(index);
  }
  if (run !== "") put(codeOf(run));
  put(clear + 1);
  if (held > 0) out.push(bits & 255);
  return out;
}

const word = (n: number): number[] => [n & 255, n >> 8];

/** `plays`: a number of repeats as the file states them (0: for ever), or none stated. */
export function makeGif(
  width: number,
  height: number,
  frames: TestFrame[],
  repeats?: number,
): Uint8Array {
  const out = [...new TextEncoder().encode("GIF89a"), ...word(width), ...word(height)];
  out.push(0x80 | 1, 0, 0, ...PALETTE);
  if (repeats !== undefined) {
    out.push(0x21, 0xff, 11, ...new TextEncoder().encode("NETSCAPE2.0"), 3, 1, ...word(repeats), 0);
  }
  for (const frame of frames) {
    const { transparent, palette } = frame;
    const flags = ((frame.disposal ?? 0) << 2) | (transparent === undefined ? 0 : 1);
    out.push(0x21, 0xf9, 4, flags, ...word(frame.delay ?? 10), transparent ?? 0, 0);
    out.push(0x2c, ...word(frame.x ?? 0), ...word(frame.y ?? 0), ...word(frame.w));
    out.push(...word(frame.h), (palette ? 0x81 : 0) | (frame.interlaced ? 0x40 : 0));
    if (palette) out.push(...palette);
    out.push(2);
    const data = compress(frame.indices, 2);
    for (let i = 0; i < data.length; i += 255) {
      const block = data.slice(i, i + 255);
      out.push(block.length, ...block);
    }
    out.push(0);
  }
  out.push(0x3b);
  return Uint8Array.from(out);
}

import { describe, expect, it } from "vitest";
import {
  GifPicture,
  frameDelay,
  interlacedRow,
  parseGif,
  readIndices,
  staysOpaque,
} from "../../src/canvas/gif-file";
import { makeGif } from "./make-gif";

const fill = (n: number, index: number): number[] => new Array<number>(n).fill(index);

/** The picture as letters: r, g, b, w, or "." where it is see-through. */
function shown(picture: GifPicture): string {
  const names: Record<string, string> = {
    "255,0,0": "r",
    "0,255,0": "g",
    "0,0,255": "b",
    "255,255,255": "w",
  };
  const { width, height } = picture.file;
  const rows: string[] = [];
  for (let y = 0; y < height; y++) {
    let row = "";
    for (let x = 0; x < width; x++) {
      const px = picture.rgba.subarray((y * width + x) * 4, (y * width + x) * 4 + 4);
      row += px[3] === 0 ? "." : (names[px.subarray(0, 3).join(",")] ?? "?");
    }
    rows.push(row);
  }
  return rows.join("/");
}

function open(bytes: Uint8Array): GifPicture {
  const file = parseGif(bytes);
  if (!file) throw new Error("not read");
  return new GifPicture(bytes, file);
}

describe("parseGif", () => {
  it("reads size, frames, their time and how often it plays", () => {
    const bytes = makeGif(
      3,
      2,
      [
        { w: 3, h: 2, indices: fill(6, 0), delay: 4 },
        { x: 1, y: 1, w: 2, h: 1, indices: [1, 1], delay: 0, disposal: 2, transparent: 3 },
      ],
      0,
    );
    const file = parseGif(bytes);
    expect(file).toMatchObject({ width: 3, height: 2, plays: Infinity });
    expect(file?.frames).toHaveLength(2);
    expect(file?.frames[0]).toMatchObject({ delay: 40, transparent: -1, disposal: 0 });
    expect(file?.frames[1]).toMatchObject({ x: 1, y: 1, w: 2, h: 1, delay: 100, transparent: 3 });
  });

  it("plays once without a count, and once more than the repeats stated", () => {
    const frames = [{ w: 1, h: 1, indices: [0] }];
    expect(parseGif(makeGif(1, 1, frames))?.plays).toBe(1);
    expect(parseGif(makeGif(1, 1, frames, 2))?.plays).toBe(3);
  });

  it("refuses what is not a GIF", () => {
    expect(parseGif(new Uint8Array(0))).toBeNull();
    expect(parseGif(new TextEncoder().encode("\x89PNG and more than thirteen"))).toBeNull();
    expect(parseGif(makeGif(0, 4, []))).toBeNull();
    expect(parseGif(makeGif(4, 4, []))).toBeNull();
  });

  it("keeps the whole frames of a file cut short, wherever it is cut", () => {
    const bytes = makeGif(4, 4, [
      { w: 4, h: 4, indices: fill(16, 0) },
      { w: 4, h: 4, indices: fill(16, 1) },
    ]);
    for (let end = 0; end < bytes.length; end++) {
      const file = parseGif(bytes.slice(0, end));
      if (file) expect(shown(open(bytes.slice(0, end)))).toBeTypeOf("string");
    }
    expect(parseGif(bytes.slice(0, bytes.length - 3))?.frames).toHaveLength(1);
  });
});

describe("frameDelay", () => {
  it("shows a frame with no real time for a tenth of a second, as browsers do", () => {
    expect([0, 1, 2, 3, 50].map(frameDelay)).toEqual([100, 100, 20, 30, 500]);
  });
});

describe("readIndices", () => {
  it("reads back a long, varied run past the largest code", () => {
    // More than 4096 codes, so the table fills and is cleared.
    let seed = 7;
    const indices = Array.from({ length: 60_000 }, () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return (seed >> 16) & 3;
    });
    const bytes = makeGif(300, 200, [{ w: 300, h: 200, indices }]);
    const out = new Uint8Array(indices.length);
    expect(readIndices(bytes, parseGif(bytes)?.frames[0].data ?? 0, out)).toBe(indices.length);
    expect(Buffer.compare(out, Uint8Array.from(indices))).toBe(0);
  });

  it("stops at damage and keeps what came before it", () => {
    const bytes = makeGif(8, 8, [{ w: 8, h: 8, indices: fill(64, 2) }]);
    const at = parseGif(bytes)?.frames[0].data ?? 0;
    for (let i = at + 2; i < bytes.length; i++) {
      const bad = bytes.slice();
      bad[i] ^= 0xff;
      const got = readIndices(bad, at, new Uint8Array(64));
      expect(got).toBeGreaterThanOrEqual(0);
      expect(got).toBeLessThanOrEqual(64);
    }
    expect(readIndices(Uint8Array.of(0), 0, new Uint8Array(4))).toBe(0);
  });
});

describe("interlacedRow", () => {
  it("covers every row once, in the four passes", () => {
    expect(Array.from({ length: 10 }, (_, n) => interlacedRow(n, 10))).toEqual([
      0, 8, 4, 2, 6, 1, 3, 5, 7, 9,
    ]);
    expect(interlacedRow(10, 10)).toBe(10);
  });
});

describe("GifPicture", () => {
  it("lays frames over one another, and a see-through colour leaves what is there", () => {
    const picture = open(
      makeGif(3, 1, [
        { w: 3, h: 1, indices: [0, 0, 0] },
        { x: 1, w: 2, h: 1, indices: [1, 3], transparent: 3 },
      ]),
    );
    picture.advance();
    expect(shown(picture)).toBe("rrr");
    expect(picture.isOpaque()).toBe(true);
    picture.advance();
    expect(shown(picture)).toBe("rgr");
    // And over again from the start.
    picture.advance();
    expect([picture.index, shown(picture)]).toEqual([0, "rrr"]);
  });

  it("clears a frame's place, or puts back what lay there", () => {
    const picture = open(
      makeGif(3, 1, [
        { w: 3, h: 1, indices: [0, 0, 0] },
        { x: 1, w: 1, h: 1, indices: [1], disposal: 3 },
        { x: 2, w: 1, h: 1, indices: [2], disposal: 2 },
        { x: 0, w: 1, h: 1, indices: [3] },
      ]),
    );
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      picture.advance();
      seen.push(shown(picture));
    }
    expect(seen).toEqual(["rrr", "rgr", "rrb", "wr."]);
    expect(picture.isOpaque()).toBe(false);
  });

  it("puts interlaced rows where they belong, and uses a frame's own palette", () => {
    const rows = [0, 2, 1, 3].flatMap((index) => [index, index]);
    const interlaced = makeGif(2, 4, [{ w: 2, h: 4, indices: rows, interlaced: true }]);
    expect(shown(seekTo(interlaced, 0))).toBe("rr/gg/bb/ww");
    const own = [0, 0, 255, 255, 0, 0, 0, 255, 0, 255, 255, 255];
    expect(shown(seekTo(makeGif(1, 1, [{ w: 1, h: 1, indices: [0], palette: own }]), 0))).toBe("b");
  });

  it("leaves a first frame standing that asks for what was before it, as browsers do", () => {
    const bytes = makeGif(2, 1, [
      { w: 2, h: 1, indices: [0, 0], disposal: 3 },
      { x: 1, w: 1, h: 1, indices: [1], disposal: 3 },
      { x: 0, w: 1, h: 1, indices: [2] },
    ]);
    expect(shown(seekTo(bytes, 2))).toBe("bg");
  });

  it("keeps a frame larger than the picture inside it", () => {
    const picture = seekTo(makeGif(2, 2, [{ x: 1, y: 1, w: 3, h: 3, indices: fill(9, 1) }]), 0);
    expect(shown(picture)).toBe("../.g");
  });

  it("goes to a frame through those before it, and never past the last", () => {
    const bytes = makeGif(2, 1, [
      { w: 2, h: 1, indices: [0, 0] },
      { x: 1, w: 1, h: 1, indices: [1] },
    ]);
    expect(shown(seekTo(bytes, 1))).toBe("rg");
    expect(seekTo(bytes, 99).index).toBe(1);
  });
});

function seekTo(bytes: Uint8Array, index: number): GifPicture {
  const picture = open(bytes);
  picture.seek(index);
  return picture;
}

describe("staysOpaque", () => {
  const withDisposals = (...disposals: number[]) => {
    const frames = disposals.map((disposal) => ({ w: 1, h: 1, indices: [0], disposal }));
    const file = parseGif(makeGif(1, 1, frames));
    return file !== null && staysOpaque(file);
  };
  it("is false when a frame can leave a hole", () => {
    expect(withDisposals(0, 1, 3)).toBe(true);
    expect(withDisposals(0, 2)).toBe(false);
  });
});

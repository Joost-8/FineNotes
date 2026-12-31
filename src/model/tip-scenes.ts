/**
 * The moving pictures of Tips and What's new, as data. PURE.
 *
 * A picture is a little loop drawn on a 320 x 180 sheet: shapes, each with
 * tracks saying how it moves over one loop (offset 0 to 1). The plugin ships
 * no image files, so a scene is ink and marks, and costs a few hundred bytes.
 * The pages in them are a student's biology notes, in a print hand of
 * separate letters, so the pen can write them as it does ink.
 */

export const SCENE_WIDTH = 320;
export const SCENE_HEIGHT = 180;
/** One loop of every picture, in ms. */
export const SCENE_MS = 5200;

export type Tone =
  | "ink"
  | "print"
  | "accent"
  | "red"
  | "green"
  | "blue"
  | "mark"
  | "rule"
  | "soft"
  | "desk"
  | "page";

/** A value over one loop: `[offset, value]` pairs, offsets ascending. */
export type Track = ReadonlyArray<readonly [number, number]>;

export interface Motion {
  opacity?: Track;
  /** How much of a path is drawn, 0 to 1. */
  draw?: Track;
  x?: Track;
  y?: Track;
  rotate?: Track;
  scale?: Track;
}

interface Painted {
  tone: Tone;
  motion?: Motion;
  fill?: boolean;
  width?: number;
  dashed?: boolean;
}

export type SceneShape =
  | (Painted & {
      kind: "path";
      d: string;
      /** The offsets between which a pen rides along this path. */
      pen?: readonly [number, number];
      /** A fingertip rides instead of the pen. */
      rider?: "pen" | "finger";
    })
  | (Painted & { kind: "rect"; x: number; y: number; w: number; h: number; r?: number })
  | (Painted & { kind: "circle"; cx: number; cy: number; r: number })
  | (Painted & {
      kind: "text";
      x: number;
      y: number;
      text: string;
      size: number;
      /** The width the text is set to, whatever font the device has. */
      fit?: number;
      face?: "typed" | "print";
    })
  | {
      kind: "group";
      motion?: Motion;
      /** A fixed position and size, under whatever moves it. */
      place?: { x: number; y: number; scale: number };
      children: SceneShape[];
    };

export interface TipScene {
  /** The offset that reads best as a still, for reduced motion and off-screen pictures. */
  rest: number;
  shapes: SceneShape[];
}

// --- Keyframes ---------------------------------------------------------------

export interface SceneKeyframe {
  offset: number;
  [property: string]: number | string;
}

/** The value of a track at `t`, straight between its points. */
export function sampleTrack(track: Track, t: number): number {
  const first = track[0];
  if (!first) return 0;
  if (t <= first[0]) return first[1];
  for (let i = 1; i < track.length; i++) {
    const [at, value] = track[i];
    if (t <= at) {
      const [fromAt, from] = track[i - 1];
      return at === fromAt ? value : from + ((t - fromAt) / (at - fromAt)) * (value - from);
    }
  }
  return track[track.length - 1][1];
}

function offsetsOf(tracks: ReadonlyArray<Track | undefined>): number[] {
  const offsets = new Set<number>([0, 1]);
  for (const track of tracks) for (const [at] of track ?? []) offsets.add(at);
  return [...offsets].sort((a, b) => a - b);
}

function frames(track: Track, make: (value: number) => number | string, key: string) {
  return offsetsOf([track]).map((offset): SceneKeyframe => {
    return { offset, [key]: make(sampleTrack(track, offset)) };
  });
}

/**
 * The Web Animations keyframes of a motion, one list per animated property.
 * Position, turn and size are one `transform`, so they cannot override each
 * other.
 */
export function motionKeyframes(motion: Motion): SceneKeyframe[][] {
  const lists: SceneKeyframe[][] = [];
  if (motion.opacity) lists.push(frames(motion.opacity, (v) => v, "opacity"));
  if (motion.draw) lists.push(frames(motion.draw, (v) => 1 - v, "strokeDashoffset"));
  const { x, y, rotate, scale } = motion;
  if (x || y || rotate || scale) {
    lists.push(
      offsetsOf([x, y, rotate, scale]).map((offset) => {
        const dx = x ? sampleTrack(x, offset) : 0;
        const dy = y ? sampleTrack(y, offset) : 0;
        const turn = rotate ? sampleTrack(rotate, offset) : 0;
        const size = scale ? sampleTrack(scale, offset) : 1;
        return {
          offset,
          transform: `translate(${dx}px, ${dy}px) rotate(${turn}deg) scale(${size})`,
        };
      }),
    );
  }
  return lists;
}

/** A pen's opacity over the loop: there only while it rides its path. */
export function penPresence(from: number, to: number): Track {
  return [
    [0, 0],
    [Math.max(0, from - 0.03), 0],
    [from, 1],
    [to, 1],
    [Math.min(1, to + 0.04), 0],
    [1, 0],
  ];
}

// --- Building blocks ---------------------------------------------------------

const END = 0.95;

/** Hidden until `a`, then shown until `out`. */
function shownFrom(a: number, out = END): Track {
  return [
    [0, 0],
    [a, 0],
    [a + 0.02, 1],
    [out, 1],
    [Math.min(1, out + 0.03), 0],
    [1, 0],
  ];
}

/** Shown until `b`, gone, and back in time for the next loop. */
function shownUntil(b: number): Track {
  return [
    [0, 1],
    [b, 1],
    [b + 0.03, 0],
    [0.95, 0],
    [0.98, 1],
    [1, 1],
  ];
}

function drawnBetween(a: number, b: number): Track {
  return [
    [0, 0],
    [a, 0],
    [b, 1],
    [1, 1],
  ];
}

/** Still, then moved to `value` between `a` and `b`, and put back when the loop ends. */
function movedTo(value: number, a: number, b: number, from = 0): Track {
  return [
    [0, from],
    [a, from],
    [b, value],
    [END, value],
    [0.98, from],
    [1, from],
  ];
}

function rng(seed: number): () => number {
  let state = seed * 2654435761;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

const round = (value: number): number => Math.round(value * 10) / 10;

/** The humps of an unsteady hand, for a line that is not writing. */
function humps(x: number, y: number, width: number, seed: number, height: number): string {
  const random = rng(seed);
  let at = x;
  let d = `M${x} ${y}`;
  while (at < x + width) {
    const step = height * 0.75 + random() * height * 0.55;
    const top = y - height * 0.72 - random() * 3;
    d += ` C${round(at + step * 0.08)} ${round(y)} ${round(at + step * 0.2)} ${round(top)}`;
    d += ` ${round(at + step * 0.52)} ${round(top)}`;
    d += ` S${round(at + step * 0.72)} ${round(y + 2.5)} ${round(at + step)} ${round(y)}`;
    at += step;
  }
  return d;
}

/**
 * A print hand: each letter its own strokes, the pen lifting between them and
 * between letters, so the words write themselves like ink, letter by letter.
 * x-height 9, ascenders 17, baseline 0, y down. `[advance, path]`; every path
 * starts with a move, so nothing joins one letter to the next.
 */
export const LETTERS: Readonly<Record<string, readonly [number, string]>> = {
  a: [10.5, "M7 -7C5.5 -9.8 0 -9.5 0 -4.5C0 0.5 5.5 0.8 7 -2.5M7 -9L7 0"],
  b: [10.5, "M0 -17L0 0M0 -5C1 -10 7 -10 7 -4.5C7 1 1 1 0 -3"],
  c: [10, "M7 -7.5C5.5 -9.8 0 -9.5 0 -4.5C0 0.5 5.5 0.8 7 -1.5"],
  d: [10.5, "M7 -7C5.5 -9.8 0 -9.5 0 -4.5C0 0.5 5.5 0.8 7 -2.5M7 -17L7 0"],
  e: [10, "M0.3 -4.5L7 -4.5C7.3 -9.5 0.5 -10.5 0 -5C-0.4 0.3 5 1.2 7 -1.5"],
  f: [8, "M6 -15.5C4.5 -17.8 2 -17 2 -14L2 0M0 -9L5.5 -9"],
  g: [10.5, "M7 -7C5.5 -9.8 0 -9.5 0 -4.5C0 0.5 5.5 0.8 7 -2.5M7 -9L7 4C7 8 2 8.5 0.5 5"],
  h: [10.5, "M0 -17L0 0M0 -5C1 -10 7 -10 7 -5L7 0"],
  i: [5, "M1 -9L1 0M1 -13L1 -12.4"],
  j: [6, "M3 -9L3 4C3 7.5 0 7.5 -1 5M3 -13L3 -12.4"],
  k: [9.5, "M0 -17L0 0M6.5 -9L0.5 -4L6.5 0"],
  l: [5, "M1 -17L1 0"],
  m: [14, "M0 -9L0 0M0 -5C0.5 -10 5 -10 5 -5L5 0M5 -5C5.5 -10 10 -10 10 -5L10 0"],
  n: [10.5, "M0 -9L0 0M0 -5C1 -10 7 -10 7 -5L7 0"],
  o: [10.5, "M3.5 -9C-1 -9 -1 0 3.5 0C8 0 8 -9 3.5 -9"],
  p: [10.5, "M0 -9L0 7M0 -5C1 -10 7 -10 7 -4.5C7 1 1 1 0 -3"],
  q: [10.5, "M7 -7C5.5 -9.8 0 -9.5 0 -4.5C0 0.5 5.5 0.8 7 -2.5M7 -9L7 7"],
  r: [8, "M0 -9L0 0M0 -5C1 -9 4 -10 6 -8.5"],
  s: [9, "M6 -8C4.5 -10 0 -9.5 0.5 -6.8C1 -4.5 6 -5 6 -2.2C6 1 1 0.8 0 -1"],
  t: [7, "M2 -14L2 -1.5C2 0 4 0.5 5 -0.5M0 -9L5 -9"],
  u: [10.5, "M0 -9L0 -4C0 1 7 1 7 -4M7 -9L7 0"],
  v: [10.5, "M0 -9L3.5 0L7 -9"],
  w: [13.5, "M0 -9L2.5 0L5 -7L7.5 0L10 -9"],
  x: [10, "M0 -9L7 0M7 -9L0 0"],
  y: [10.5, "M0 -9L3.5 0M7 -9L2 7"],
  z: [10, "M0 -9L7 -9L0 0L7 0"],
  A: [15, "M0 0L6 -17L12 0M2.5 -6L9.5 -6"],
  D: [13, "M0 0L0 -17C11 -17 11 0 0 0"],
  N: [13.5, "M0 0L0 -17L10 0L10 -17"],
  P: [11.5, "M0 0L0 -17C9 -17 9 -8 0 -8"],
  R: [12, "M0 0L0 -17C9 -17 9 -8 0 -8L8 0"],
  T: [14, "M0 -17L12 -17M6 -17L6 0"],
  " ": [6, "M6 0"],
};

/** What the pictures' pages say. Their lengths cover the widths scenes ask for. */
export const BIOLOGY: readonly string[] = [
  "cell",
  "gene",
  "DNA",
  "RNA",
  "ATP",
  "lipid",
  "virus",
  "algae",
  "tissue",
  "enzyme",
  "mitosis",
  "meiosis",
  "osmosis",
  "protein",
  "nucleus",
  "ribosome",
  "membrane",
  "organism",
  "bacteria",
  "chromosome",
  "chloroplast",
  "mitochondria",
  "cell membrane",
  "the cell cycle",
  "active transport",
  "golgi apparatus",
  "photosynthesis",
  "gene expression",
  "the krebs cycle",
  "DNA replication",
  "natural selection",
  "protein synthesis",
  "cells divide by mitosis",
  "cellular respiration",
  "the nucleus holds the DNA",
  "endoplasmic reticulum",
  "ribosomes build proteins",
  "plants make sugar from light",
  "mitochondria make ATP for cells",
  "enzymes lower activation energy",
  "every cell comes from another cell",
];

const widthOf = (text: string): number =>
  [...text].reduce((sum, letter) => sum + (LETTERS[letter]?.[0] ?? 7), 0);

/** `text` as one pen path starting at (x, y), filling `width` where it can. */
export function handwrite(text: string, x: number, y: number, width: number, height = 12): string {
  const unit = (height * 0.85) / 9;
  const stretch = Math.min(1.3, Math.max(0.65, width / Math.max(1, widthOf(text) * unit)));
  const sx = unit * stretch;
  const random = rng(text.length * 7 + 3);
  let at = x;
  let d = `M${round(x)} ${round(y)}`;
  for (const letter of text) {
    const [advance, path] = LETTERS[letter] ?? LETTERS[" "];
    const lift = (random() - 0.5) * height * 0.08;
    d += path.replace(/([MLC])([^MLC]+)/g, (_, command: string, numbers: string) => {
      const values = numbers.trim().split(/\s+/).map(Number);
      const placed = values.map((value, i) =>
        round(i % 2 === 0 ? at + value * sx : y + lift + value * unit),
      );
      return command + placed.join(" ");
    });
    at += advance * sx;
  }
  return d;
}

/** Some biology about as wide as `width`, in handwriting; `seed` picks among the nearest. */
export function scrawl(x: number, y: number, width: number, seed = 1, height = 12): string {
  const unit = (height * 0.85) / 9;
  const distance = (text: string): number => Math.abs(Math.log((widthOf(text) * unit) / width));
  const nearest = [...BIOLOGY].sort((a, b) => distance(a) - distance(b)).slice(0, 5);
  return handwrite(nearest[seed % nearest.length], x, y, width, height);
}

/** A scribble: passes straight up and down, stepping along. */
export function zigzag(x: number, top: number, bottom: number, passes: number, width: number) {
  const step = width / passes;
  let d = `M${x} ${bottom}`;
  for (let i = 1; i <= passes; i++) {
    d += `L${round(x + i * step)} ${i % 2 ? top : bottom}`;
  }
  return d;
}

function ellipsePath(cx: number, cy: number, rx: number, ry: number): string {
  return `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0`;
}

function ink(d: string, motion?: Motion, pen?: readonly [number, number]): SceneShape {
  return { kind: "path", d, tone: "ink", width: 2.6, motion, pen };
}

/** Handwriting that writes itself between `a` and `b`, gone again at the end. */
function written(d: string, a: number, b: number, pen = true): SceneShape {
  return ink(d, { draw: drawnBetween(a, b), opacity: shownFrom(a) }, pen ? [a, b] : undefined);
}

function ruledPaper(): SceneShape[] {
  return [46, 78, 110, 142].map((y) => ({
    kind: "path",
    d: `M0 ${y}H320`,
    tone: "rule",
    width: 1,
  }));
}

const PRINT_WORDS = [
  "of",
  "the",
  "in",
  "and",
  "cell",
  "gene",
  "into",
  "each",
  "with",
  "form",
  "cells",
  "which",
  "plant",
  "water",
  "sugar",
  "lipid",
  "virus",
  "spore",
  "fungi",
  "light",
  "acids",
  "roots",
  "enzyme",
  "oxygen",
  "glucose",
  "hormone",
  "energy",
  "carbon",
  "tissue",
  "protein",
  "nucleus",
  "mitosis",
  "osmosis",
  "membrane",
  "organism",
  "bacteria",
  "ribosome",
  "cytoplasm",
  "organelle",
  "metabolism",
  "chromosome",
  "chloroplast",
  "respiration",
];

/** A word as long as a printed gap of `w`, varying with `index`. */
/** Roughly how wide a serif sets each letter, in em; the rest count as 0.55. */
const PRINT_EM: Record<string, number> = {
  " ": 0.26,
  i: 0.29,
  j: 0.29,
  l: 0.29,
  f: 0.34,
  t: 0.35,
  r: 0.41,
  s: 0.43,
  a: 0.5,
  c: 0.46,
  e: 0.48,
  g: 0.51,
  z: 0.45,
  k: 0.53,
  v: 0.5,
  x: 0.5,
  y: 0.5,
  m: 0.88,
  w: 0.75,
};
const PRINT_SIZE = 11;

const printWidth = (text: string): number =>
  [...text].reduce((sum, letter) => sum + (PRINT_EM[letter] ?? 0.57), 0) * PRINT_SIZE;

type Print = readonly [text: string, width: number];
const sized = (text: string): Print => [text, printWidth(text)];
const SMALL_WORDS = PRINT_WORDS.slice(0, 4);
const PRINT_SINGLES: readonly Print[] = PRINT_WORDS.map(sized);
/** For the gaps no word fills: a small word before a noun, "in water". */
const PRINT_PAIRS: readonly Print[] = SMALL_WORDS.flatMap((small) =>
  PRINT_WORDS.slice(10).map((noun) => sized(`${small} ${noun}`)),
);

/**
 * Print as wide as a gap of `w`, varying with `index`, never `after` twice
 * running. Set to the gap it is stretched or squeezed, so only what a serif
 * sets within a twelfth of the gap is offered: letters of one size across a
 * page, on any device's font. One word where one fits.
 */
function printWord(w: number, index: number, after = ""): string {
  const near = (from: readonly Print[]): Print[] =>
    from.filter(([text, width]) => text !== after && Math.abs(width - w) <= w / 12);
  let pool = near(PRINT_SINGLES);
  if (pool.length === 0) pool = near(PRINT_PAIRS);
  if (pool.length === 0) {
    pool = [...PRINT_SINGLES, ...PRINT_PAIRS]
      .filter(([text]) => text !== after)
      .sort((x, y) => Math.abs(x[1] - w) - Math.abs(y[1] - w))
      .slice(0, 1);
  }
  return pool[(index * 7) % pool.length][0];
}

/** Typed text across `w`, its top where a bar of that width would be. */
function typed(
  text: string,
  x: number,
  y: number,
  w: number,
  tone: Tone = "ink",
  motion?: Motion,
): SceneShape {
  const size = Math.min(12.5, (w / Math.max(1, text.length)) * 2.05);
  return { kind: "text", x, y: y + 9, text, size, fit: w, face: "typed", tone, motion };
}

/** Rows of printed words: a page of a textbook. */
function printed(rows: ReadonlyArray<readonly [y: number, widths: readonly number[]]>, left = 34) {
  const shapes: SceneShape[] = [];
  let index = 0;
  let last = "";
  for (const [y, widths] of rows) {
    let x = left;
    for (const w of widths) {
      last = printWord(w, index, last);
      shapes.push({
        kind: "text",
        x,
        y: y + 8,
        text: last,
        size: PRINT_SIZE,
        fit: w,
        face: "print",
        tone: "print",
      });
      index += 1;
      x += w + 7;
    }
  }
  return shapes;
}

const PRINT: ReadonlyArray<readonly [number, readonly number[]]> = [
  [38, [34, 58, 26, 66, 40]],
  [68, [48, 30, 74, 36, 52]],
  [98, [26, 62, 44, 70, 30]],
  [128, [58, 36, 52, 44, 42]],
];

/** Finger touches at the given offsets. */
function taps(x: number, y: number, at: readonly number[]): SceneShape {
  const opacity: Array<readonly [number, number]> = [[0, 0]];
  const scale: Array<readonly [number, number]> = [[0, 0.6]];
  for (const t of at) {
    opacity.push([t - 0.03, 0], [t, 0.5], [t + 0.03, 0.5], [t + 0.06, 0]);
    scale.push([t - 0.03, 0.6], [t, 1], [t + 0.03, 1], [t + 0.06, 0.6]);
  }
  opacity.push([1, 0]);
  scale.push([1, 0.6]);
  return {
    kind: "circle",
    cx: x,
    cy: y,
    r: 16,
    tone: "accent",
    fill: true,
    motion: { opacity, scale },
  };
}

/** The ring that says "the pen is holding still". */
function holdRing(x: number, y: number, a: number, b: number): SceneShape {
  return {
    kind: "circle",
    cx: x,
    cy: y,
    r: 18,
    tone: "accent",
    width: 3,
    motion: {
      opacity: [
        [0, 0],
        [a, 0],
        [(a + b) / 2, 0.8],
        [b, 0],
        [1, 0],
      ],
      scale: [
        [0, 0.5],
        [a, 0.5],
        [b, 1.3],
        [1, 1.3],
      ],
    },
  };
}

/** A selection's dashed box and corner squares. */
function selection(x: number, y: number, w: number, h: number): SceneShape[] {
  const corners = [
    [x, y],
    [x + w, y],
    [x, y + h],
    [x + w, y + h],
  ];
  return [
    { kind: "rect", x, y, w, h, tone: "accent", width: 1.5, dashed: true },
    ...corners.map(([cx, cy]): SceneShape => ({
      kind: "rect",
      x: cx - 4,
      y: cy - 4,
      w: 8,
      h: 8,
      r: 2,
      tone: "accent",
      fill: true,
    })),
  ];
}

const swatch = (cx: number, cy: number, tone: Tone, motion?: Motion): SceneShape => ({
  kind: "circle",
  cx,
  cy,
  r: 11,
  tone,
  fill: true,
  motion,
});

const miniPage = (x: number, y: number, motion?: Motion): SceneShape => ({
  kind: "rect",
  x,
  y,
  w: 64,
  h: 86,
  r: 4,
  tone: "page",
  fill: true,
  motion,
});

function searchPill(typeA: number, typeB: number): SceneShape[] {
  return [
    { kind: "rect", x: 60, y: 12, w: 200, h: 30, r: 10, tone: "page", fill: true },
    { kind: "rect", x: 60, y: 12, w: 200, h: 30, r: 10, tone: "soft", width: 1 },
    { kind: "circle", cx: 79, cy: 26, r: 5.5, tone: "soft", width: 2 },
    { kind: "path", d: "M83 30l5 5", tone: "soft", width: 2 },
    written(handwrite("mitosis", 100, 32, 62, 9), typeA, typeB, false),
  ];
}

// --- A kit for the pictures of the interface ----------------------------------

const between = (a: number, b: number): Track => [
  [0, 0],
  [a, 0],
  [a + 0.02, 1],
  [b, 1],
  [b + 0.02, 0],
  [1, 0],
];

function sc(rest: number, ...shapes: Array<SceneShape | SceneShape[]>): TipScene {
  return { rest, shapes: shapes.flat() };
}

const desk = (): SceneShape => ({
  kind: "rect",
  x: 0,
  y: 0,
  w: 320,
  h: 180,
  tone: "desk",
  fill: true,
});

const word = (x: number, y: number, w: number, seed: number, h = 12, motion?: Motion): SceneShape =>
  ink(scrawl(x, y, w, seed, h), motion);

function box(
  x: number,
  y: number,
  w: number,
  h: number,
  tone: Tone = "page",
  r = 4,
  motion?: Motion,
): SceneShape {
  return { kind: "rect", x, y, w, h, r, tone, fill: true, motion };
}

function frame(
  x: number,
  y: number,
  w: number,
  h: number,
  tone: Tone = "soft",
  r = 4,
  motion?: Motion,
  dashed = false,
): SceneShape {
  return { kind: "rect", x, y, w, h, r, tone, width: 1.5, dashed, motion };
}

const dot = (cx: number, cy: number, r: number, tone: Tone, motion?: Motion): SceneShape => ({
  kind: "circle",
  cx,
  cy,
  r,
  tone,
  fill: true,
  motion,
});

const group = (
  motion: Motion | undefined,
  ...children: Array<SceneShape | SceneShape[]>
): SceneShape => ({
  kind: "group",
  motion,
  children: children.flat(),
});

const line = (d: string, tone: Tone, width = 2, motion?: Motion): SceneShape => ({
  kind: "path",
  d,
  tone,
  width,
  motion,
});

const ICONS = {
  star: "M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8-6.2-3.2L5.8 21 7 14.2l-5-4.9 6.9-1z",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  bucket:
    "M19 11l-8-8-8.6 8.6a2 2 0 0 0 0 2.8l5.2 5.2c.8.8 2 .8 2.8 0zM5 2l5 5M2 13h15M22 20a2 2 0 1 1-4 0c0-1.6 1.7-2.4 2-4 .3 1.6 2 2.4 2 4z",
  magnet: "M6 3v9a6 6 0 0 0 12 0V3h-4v9a2 2 0 0 1-4 0V3zM6 7h4M14 7h4",
  camera: "M3 8h4l2-3h6l2 3h4v11H3zM12 16a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z",
  lock: "M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4",
  link: "M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2",
  check: "M4 12l5 5L20 6",
  speech: "M3 4h18v13H9l-5 4v-4H3z",
  eraser: "M8 20l-5-5L14 4l7 7-9 9zM3 15l6 6M12 20h9",
  pen: "M4 20l1-5L17 3l4 4L9 19z",
  folder: "M3 6h6l2 3h10v11H3z",
  file: "M6 2h9l5 5v15H6zM15 2v5h5",
  // Lucide, as Obsidian draws them (setIcon): the toolbar's own icons.
  pin: "M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z",
  lasso:
    "M3.704 14.467a10 8 0 1 1 3.115 2.375M7 22a5 5 0 0 1-2-3.994M3 16a2 2 0 1 0 4 0a2 2 0 1 0-4 0",
  penTool:
    "M15.707 21.293a1 1 0 0 1-1.414 0l-1.586-1.586a1 1 0 0 1 0-1.414l5.586-5.586a1 1 0 0 1 1.414 0l1.586 1.586a1 1 0 0 1 0 1.414zM18 13l-1.375-6.874a1 1 0 0 0-.746-.776L3.235 2.028a1 1 0 0 0-1.207 1.207L5.35 15.879a1 1 0 0 0 .776.746L13 18M2.3 2.3l7.286 7.286M9 11a2 2 0 1 0 4 0a2 2 0 1 0-4 0",
  eraserTool:
    "M21 21H8a2 2 0 0 1-1.42-.587l-3.994-3.999a2 2 0 0 1 0-2.828l10-10a2 2 0 0 1 2.829 0l5.999 6a2 2 0 0 1 0 2.828L12.834 21M5.082 11.09l8.828 8.828",
  type: "M12 4v16M4 7V5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v2M9 20h6",
  shapes:
    "M8.3 10a.7.7 0 0 1-.626-1.079L11.4 3a.7.7 0 0 1 1.198-.043L16.3 8.9a.7.7 0 0 1-.572 1.1ZM4 14h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1zM14 17.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0",
  audioLines: "M2 10v3M6 6v11M10 3v18M14 8v7M18 5v13M22 10v3",
  chevronDown: "M6 9l6 6 6-6",
  list: "M3 6h.01M8 6h13M3 12h.01M8 12h13M3 18h.01M8 18h13",
  plus: "M5 12h14M12 5v14",
  house: "M3 10.5 12 3l9 7.5V21H3zM9 21v-8h6v8",
  sparkle: "M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2z",
  rotateCcw: "M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5",
  pause:
    "M15 3h3a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1M6 3h3a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1",
} as const;

function icon(
  name: keyof typeof ICONS,
  x: number,
  y: number,
  tone: Tone = "ink",
  size = 24,
  motion?: Motion,
): SceneShape {
  return {
    kind: "group",
    place: { x: x - size / 2, y: y - size / 2, scale: size / 24 },
    motion,
    children: [{ kind: "path", d: ICONS[name], tone, width: 2 }],
  };
}

/** The outline and inked tip of a pen type's toolbar glyph (view/pen-glyphs.ts), upright. */
const PEN_GLYPHS = {
  ball: { body: "M9.8 1.5h4.4v11H9.8zM14.2 3h1.3v6.5", tip: "M9.4 12.5h5.2l-1.8 7.4h-1.6z" },
  highlighter: {
    body: "M8.5 1.5h7v10h-7zM9.2 11.5h5.6l-.6 3H9.8z",
    tip: "M9.8 14.5h4.4v3.2l-4.4 3.3z",
  },
} as const;

/** A pen button on the bar: the pen's glyph leaning 45°, its tip in the pen's ink, a pin at its top right. */
function penButton(
  type: keyof typeof PEN_GLYPHS,
  x: number,
  y: number,
  ink: Tone,
  motion?: Motion,
): SceneShape {
  const glyph = PEN_GLYPHS[type];
  return group(
    motion,
    {
      kind: "group",
      place: { x: x - 10, y: y - 10, scale: 20 / 24 },
      children: [
        group(
          {
            rotate: [
              [0, 45],
              [1, 45],
            ],
          },
          { kind: "path", d: glyph.body, tone: "print", width: 1.6 },
          { kind: "path", d: glyph.tip, tone: ink, fill: true },
        ),
      ],
    },
    icon("pin", x + 10, y - 9, "accent", 9),
  );
}

/** A small menu of bars; `pick` is the row a tap lands on. */
function popover(x: number, y: number, w: number, rows: number, a: number, b: number, pick = -1) {
  const h = 16 + rows * 22;
  return group(
    { opacity: between(a, b) },
    box(x, y, w, h, "page", 10),
    frame(x, y, w, h, "soft", 10),
    Array.from({ length: rows }, (_, i): SceneShape => {
      const label = ["Paste", "Text box", "Select all"][i % 3];
      return typed(
        label,
        x + 14,
        y + 13 + i * 22,
        label.length * 6.2,
        i === pick ? "accent" : "print",
      );
    }),
  );
}

const penStick = (x: number, tone: Tone, motion?: Motion): SceneShape =>
  group(motion, box(x - 7, 56, 14, 52, tone, 4), {
    kind: "path",
    d: `M${x - 7} 108L${x} 126L${x + 7} 108Z`,
    tone,
    fill: true,
  });

const toolbarRow = (y = 14): SceneShape[] => [
  box(44, y, 232, 36, "page", 18),
  frame(44, y, 232, 36, "soft", 18),
  ...[0, 1, 2, 3, 4].map((i) => box(70 + i * 40, y + 9, 18, 18, "soft", 5)),
];

const LIFT: Track = [
  [0, 1],
  [0.2, 1],
  [0.3, 1.12],
  [0.72, 1.12],
  [0.8, 1],
  [1, 1],
];

const NOTES = [
  "Cells are the basic unit of life.",
  "Every cell comes from a cell.",
  "DNA carries the genetic code.",
  "Enzymes speed up reactions.",
];
const SHORT_NOTES = ["Cell theory", "Mitosis", "Meiosis", "Genes"];

const textBars = (x: number, y: number, rows: number, w = 150): SceneShape[] =>
  Array.from({ length: rows }, (_, i) => {
    const width = w - (i % 2) * 34;
    return typed((width < 110 ? SHORT_NOTES : NOTES)[i % 4], x, y + i * 18, width, "print");
  });

function keyCap(x: number, y: number, w: number, label: string): SceneShape[] {
  return [
    box(x, y, w, 36, "page", 8),
    frame(x, y, w, 36, "soft", 8),
    {
      kind: "text",
      x: x + w / 2 - label.length * 5,
      y: y + 24,
      text: label,
      size: 17,
      tone: "ink",
    },
  ];
}

const tableGrid = (
  x: number,
  y: number,
  cols: number,
  rows: number,
  cw = 56,
  rh = 28,
): SceneShape[] => [
  frame(x, y, cols * cw, rows * rh, "ink", 0),
  ...Array.from({ length: cols - 1 }, (_, i) =>
    line(`M${x + (i + 1) * cw} ${y}V${y + rows * rh}`, "ink", 1.2),
  ),
  ...Array.from({ length: rows - 1 }, (_, i) =>
    line(`M${x} ${y + (i + 1) * rh}H${x + cols * cw}`, "ink", 1.2),
  ),
];

const HEART =
  "M160 142C110 104 100 70 126 56C142 48 156 60 160 74C164 60 180 48 196 56C222 70 212 104 160 142Z";
const WOBBLY_HEART =
  "M160 144C106 106 96 68 124 56C144 46 154 58 161 76C166 56 184 46 198 57C226 74 208 108 158 146";
const AXES = "M40 150H284M60 166V20";
const CURVE = "M60 138C110 130 150 110 180 76C200 54 230 34 272 28";

// --- The pictures ------------------------------------------------------------

const WOBBLY_RING =
  "M112 62C128 40 186 36 208 58C232 82 226 128 196 142C164 156 116 148 102 118C92 96 100 74 118 58";

const FOUND: Motion = { opacity: shownFrom(0.48) };

const SCENES = {
  flashcards: () =>
    sc(
      0.62,
      desk(),
      box(74, 34, 172, 92, "page", 10, { y: movedTo(-6, 0.05, 0.15) }),
      frame(82, 28, 172, 92, "soft", 10),
      // The question, a tap, and the answer under it.
      typed("What divides?", 128, 48, 80, "ink"),
      group(
        { opacity: shownFrom(0.36) },
        line("M106 72H230", "rule"),
        typed("The cell", 144, 84, 48, "accent"),
      ),
      taps(168, 96, [0.3]),
      group(
        { opacity: shownFrom(0.42) },
        (["red", "mark", "green", "blue"] as const).map((tone, i) =>
          box(78 + i * 42, 142, 36, 20, tone, 7),
        ),
      ),
      taps(180, 152, [0.7]),
      icon("check", 180, 152, "page", 16, { opacity: shownFrom(0.74) }),
    ),
  lassoPages: () =>
    sc(
      0.5,
      desk(),
      box(70, -30, 180, 112, "page", 4),
      box(70, 94, 180, 120, "page", 4),
      group(
        { x: movedTo(34, 0.56, 0.8) },
        word(104, 48, 58, 3, 14),
        word(104, 116, 58, 7, 14),
        group({ opacity: shownFrom(0.44) }, selection(94, 26, 80, 98)),
      ),
      {
        kind: "path",
        d: ellipsePath(133, 75, 56, 62),
        tone: "accent",
        width: 2,
        dashed: true,
        pen: [0.08, 0.4],
        motion: { opacity: between(0.08, 0.42) },
      },
    ),
  commentCard: () =>
    sc(
      0.6,
      desk(),
      box(40, 8, 240, 180, "page", 6),
      word(60, 40, 90, 4, 14),
      word(60, 72, 70, 9, 14),
      icon("speech", 166, 48, "accent", 20),
      taps(166, 48, [0.14]),
      group(
        { opacity: shownFrom(0.2) },
        box(182, 40, 88, 64, "page", 9),
        frame(182, 40, 88, 64, "soft", 9),
        typed("Check", 192, 48, 34, "ink", { opacity: shownFrom(0.32) }),
        typed("the sign", 192, 66, 46, "ink", { opacity: shownFrom(0.42) }),
      ),
    ),
  cornerSize: () =>
    sc(
      0.2,
      desk(),
      ruledPaper(),
      group(
        { opacity: shownUntil(0.5) },
        box(70, 28, 100, 84, "page", 10),
        frame(70, 28, 100, 84, "soft", 10),
        typed("12 + 30", 84, 40, 48, "print"),
        typed("42", 84, 62, 16, "accent"),
        line("M160 118A16 16 0 0 0 176 102", "accent", 3),
      ),
      group(
        { opacity: shownFrom(0.5) },
        box(70, 28, 164, 124, "page", 10),
        frame(70, 28, 164, 124, "soft", 10),
        typed("12 + 30", 84, 40, 48, "print"),
        typed("42", 84, 62, 16, "accent"),
        textBars(84, 92, 3, 130),
        line("M224 158A16 16 0 0 0 240 142", "accent", 3),
      ),
      dot(173, 115, 9, "accent", { x: movedTo(64, 0.3, 0.6), y: movedTo(40, 0.3, 0.6) }),
    ),
  askWord: () =>
    sc(
      0.7,
      desk(),
      box(30, 10, 260, 160, "page", 6),
      word(54, 44, 60, 2, 14),
      word(126, 44, 44, 6, 14),
      word(182, 44, 62, 8, 14),
      word(54, 82, 90, 5, 14),
      icon("sparkle", 262, 30, "accent", 20, { opacity: shownFrom(0.08) }),
      taps(262, 30, [0.14]),
      line("M124 51H172", "red", 3, { draw: drawnBetween(0.34, 0.46) }),
      group(
        { opacity: shownFrom(0.52) },
        box(110, 108, 108, 34, "page", 8),
        frame(110, 108, 108, 34, "accent", 8),
        typed("Not this one", 124, 116, 72, "ink"),
      ),
    ),
  homeAsk: () =>
    sc(
      0.72,
      desk(),
      [0, 1, 2].map((i) =>
        box(28 + i * 46, 60, 38, 52, (["blue", "green", "accent"] as const)[i], 5),
      ),
      icon("sparkle", 150, 28, "accent", 22),
      taps(150, 28, [0.12]),
      group(
        { opacity: shownFrom(0.2) },
        box(176, 20, 124, 142, "page", 12),
        frame(176, 20, 124, 142, "soft", 12),
        box(204, 30, 86, 22, "desk", 8),
        typed("Mitosis?", 218, 33, 50, "ink"),
      ),
      group({ opacity: shownFrom(0.46) }, textBars(188, 62, 2, 98)),
      group({ opacity: shownFrom(0.6) }, miniPage(190, 92)),
      taps(206, 116, [0.82]),
    ),
  recentTab: () =>
    sc(
      0.5,
      desk(),
      box(0, 0, 320, 34, "soft", 0),
      box(12, 8, 34, 26, "page", 6),
      icon("house", 29, 21, "accent", 16),
      icon("plus", 66, 21, "ink", 16),
      taps(66, 21, [0.12]),
      group(
        { opacity: shownFrom(0.2) },
        ["Biology", "Maths", "Physics"]
          .map((name, i) => [
            box(96, 54 + i * 36, 128, 28, "page", 14),
            icon("pen", 114, 68 + i * 36, "accent", 14),
            typed(name, 130, 61 + i * 36, 48, "ink"),
          ])
          .flat(),
        icon("check", 206, 104, "accent", 14),
      ),
      taps(160, 68, [0.66]),
    ),
  putInOrder: () =>
    sc(
      0.8,
      desk(),
      [0, 1, 2].map((i) =>
        group(
          { opacity: shownUntil(0.56) },
          box(52, 26 + i * 44, 216, 34, "page", 8),
          typed("Scan", 66, 36 + i * 44, 28, "print"),
          icon("check", 246, 43 + i * 44, "green", 16, { opacity: shownFrom(0.2 + i * 0.1) }),
        ),
      ),
      [0, 1, 2].map((i) =>
        group(
          { opacity: shownFrom(0.6) },
          box(52, 26 + i * 44, 216, 34, "page", 8),
          icon("folder", 72, 43 + i * 44, "accent", 18),
          typed(["Biology", "Maths", "Physics"][i], 92, 36 + i * 44, 48, "ink"),
        ),
      ),
    ),
  hold: () => ({
    rest: 0.75,
    shapes: [
      ink(WOBBLY_RING, { draw: drawnBetween(0.03, 0.34), opacity: shownUntil(0.52) }, [0.03, 0.34]),
      holdRing(118, 58, 0.36, 0.54),
      ink(ellipsePath(162, 92, 64, 56), { opacity: shownFrom(0.53) }),
    ],
  }),
  scribble: () => ({
    rest: 0.4,
    shapes: [
      ...ruledPaper(),
      ink(scrawl(60, 106, 196, 3, 14), { opacity: shownUntil(0.5) }),
      {
        kind: "path",
        d: zigzag(58, 72, 116, 16, 200),
        tone: "red",
        width: 2.6,
        pen: [0.16, 0.46],
        motion: { draw: drawnBetween(0.16, 0.46), opacity: shownUntil(0.5) },
      },
    ],
  }),
  circleLasso: () => ({
    rest: 0.76,
    shapes: [
      ...ruledPaper(),
      {
        kind: "group",
        motion: { x: movedTo(44, 0.6, 0.76), y: movedTo(24, 0.6, 0.76) },
        children: [
          ink(scrawl(86, 92, 144, 5, 14)),
          {
            kind: "group",
            motion: { opacity: shownFrom(0.47) },
            children: selection(76, 62, 166, 46),
          },
        ],
      },
      {
        kind: "path",
        d: "M72 72C110 44 214 44 246 74C264 96 240 124 196 128C146 134 84 130 68 100C62 88 66 80 76 70",
        tone: "accent",
        width: 2.4,
        pen: [0.03, 0.3],
        motion: { draw: drawnBetween(0.03, 0.3), opacity: shownUntil(0.45) },
      },
      holdRing(76, 70, 0.31, 0.46),
    ],
  }),
  holdResize: () => ({
    rest: 0.76,
    shapes: [
      ink(
        "M104 58L208 54L214 124L102 128L104 56",
        { draw: drawnBetween(0.03, 0.26), opacity: shownUntil(0.42) },
        [0.03, 0.26],
      ),
      holdRing(104, 56, 0.28, 0.43),
      {
        kind: "group",
        motion: {
          opacity: shownFrom(0.42),
          scale: movedTo(1.32, 0.52, 0.76, 1),
        },
        children: [{ kind: "rect", x: 104, y: 56, w: 110, h: 70, tone: "ink", width: 2.6 }],
      },
      {
        kind: "path",
        d: "M214 126L252 150",
        tone: "ink",
        width: 0,
        pen: [0.5, 0.78],
        motion: {
          opacity: [
            [0, 0],
            [1, 0],
          ],
        },
      },
    ],
  }),
  arrow: () => ({
    rest: 0.78,
    shapes: [
      ink(
        "M46 136C110 110 190 80 266 48L240 58",
        { draw: drawnBetween(0.03, 0.38), opacity: shownUntil(0.58) },
        [0.03, 0.38],
      ),
      holdRing(240, 58, 0.4, 0.58),
      ink("M46 136L266 48M266 48L238 48M266 48L252 74", { opacity: shownFrom(0.58) }),
    ],
  }),
  coverTape: () => ({
    rest: 0.32,
    shapes: [
      ...ruledPaper(),
      ink(scrawl(40, 74, 100, 6, 12)),
      ink(scrawl(160, 74, 110, 8, 12)),
      ink(scrawl(40, 106, 220, 9, 12)),
      {
        kind: "path",
        d: "M158 68H276",
        tone: "blue",
        width: 28,
        pen: [0.04, 0.24],
        motion: {
          draw: drawnBetween(0.04, 0.24),
          opacity: [
            [0, 0],
            [0.04, 0],
            [0.05, 1],
            [0.42, 1],
            [0.45, 0.14],
            [0.72, 0.14],
            [0.75, 1],
            [0.95, 1],
            [0.98, 0],
            [1, 0],
          ],
        },
      },
      taps(218, 68, [0.42, 0.72]),
    ],
  }),
  hear: () => ({
    rest: 0.55,
    shapes: [
      ...ruledPaper(),
      {
        kind: "rect",
        x: 118,
        y: 80,
        w: 74,
        h: 30,
        r: 5,
        tone: "accent",
        fill: true,
        motion: {
          opacity: [
            [0, 0],
            [0.3, 0],
            [0.34, 0.25],
            [0.86, 0.25],
            [0.9, 0],
            [1, 0],
          ],
        },
      },
      ink(scrawl(44, 106, 78, 11, 13)),
      ink(scrawl(124, 106, 62, 12, 13)),
      ink(scrawl(196, 106, 76, 13, 13)),
      taps(152, 92, [0.26]),
      ...[0, 1, 2, 3, 4, 5, 6].map((i): SceneShape => ({
        kind: "rect",
        x: 122 + i * 11,
        y: 126,
        w: 6,
        h: 34,
        r: 3,
        tone: "accent",
        fill: true,
        motion: {
          scale: [
            [0, 0.14],
            [0.3, 0.14],
            [0.38 + i * 0.012, 1],
            [0.46, 0.4 + (i % 3) * 0.2],
            [0.56 + i * 0.01, 1],
            [0.66, 0.3 + (i % 2) * 0.4],
            [0.76 - i * 0.008, 0.95],
            [0.88, 0.14],
            [1, 0.14],
          ],
        },
      })),
    ],
  }),
  snap: () => ({
    rest: 0.76,
    shapes: [
      ...printed(PRINT),
      {
        kind: "rect",
        x: 32,
        y: 62,
        w: 262,
        h: 20,
        r: 2,
        tone: "mark",
        fill: true,
        motion: { opacity: shownFrom(0.47) },
      },
      {
        kind: "path",
        d: "M36 78C80 66 120 84 162 72C204 66 244 84 288 70",
        tone: "mark",
        width: 16,
        pen: [0.06, 0.38],
        motion: { draw: drawnBetween(0.06, 0.38), opacity: shownUntil(0.46) },
      },
    ],
  }),
  holdWord: () => ({
    rest: 0.72,
    shapes: [
      ...printed(PRINT),
      {
        kind: "rect",
        x: 88,
        y: 63,
        w: 40,
        h: 18,
        r: 2,
        tone: "accent",
        fill: true,
        motion: {
          opacity: [
            [0, 0],
            [0.44, 0],
            [0.48, 0.3],
            [0.92, 0.3],
            [0.95, 0],
            [1, 0],
          ],
        },
      },
      holdRing(108, 72, 0.14, 0.44),
      {
        kind: "circle",
        cx: 88,
        cy: 60,
        r: 4,
        tone: "accent",
        fill: true,
        motion: { opacity: shownFrom(0.47) },
      },
      {
        kind: "circle",
        cx: 128,
        cy: 84,
        r: 4,
        tone: "accent",
        fill: true,
        motion: { opacity: shownFrom(0.47) },
      },
    ],
  }),
  calc: () => ({
    rest: 0.78,
    shapes: [
      ...ruledPaper(),
      {
        kind: "text",
        x: 62,
        y: 106,
        text: "3 × 2 =",
        size: 34,
        tone: "ink",
        motion: { opacity: shownFrom(0.02) },
      },
      {
        kind: "rect",
        x: 200,
        y: 76,
        w: 42,
        h: 34,
        r: 12,
        tone: "accent",
        fill: true,
        motion: {
          opacity: [
            [0, 0],
            [0.26, 0],
            [0.3, 1],
            [0.58, 1],
            [0.61, 0],
            [1, 0],
          ],
        },
      },
      {
        kind: "text",
        x: 213,
        y: 101,
        text: "6",
        size: 22,
        tone: "page",
        motion: {
          opacity: [
            [0, 0],
            [0.26, 0],
            [0.3, 1],
            [0.58, 1],
            [0.61, 0],
            [1, 0],
          ],
        },
      },
      taps(221, 92, [0.52]),
      {
        kind: "text",
        x: 206,
        y: 106,
        text: "6",
        size: 34,
        tone: "ink",
        motion: { opacity: shownFrom(0.6) },
      },
    ],
  }),
  searchInk: () => ({
    rest: 0.76,
    shapes: [
      ...searchPill(0.1, 0.38),
      ...[110, 142].map((y): SceneShape => ({
        kind: "path",
        d: `M0 ${y}H320`,
        tone: "rule",
        width: 1,
      })),
      { kind: "rect", x: 130, y: 80, w: 82, h: 28, r: 3, tone: "mark", fill: true, motion: FOUND },
      ink(scrawl(44, 104, 76, 14, 13)),
      ink(handwrite("mitosis", 134, 104, 72, 12)),
      ink(scrawl(216, 104, 60, 16, 13)),
      ink(scrawl(44, 136, 170, 17, 13)),
    ],
  }),
  homeSearch: () => ({
    rest: 0.76,
    shapes: [
      { kind: "rect", x: 0, y: 0, w: 320, h: 180, tone: "desk", fill: true },
      ...searchPill(0.1, 0.34),
      ...[54, 128, 202].map((x) => miniPage(x, 68)),
      ink(scrawl(62, 96, 46, 4, 7)),
      ink(scrawl(62, 116, 50, 7, 7)),
      ink(scrawl(136, 96, 48, 8, 7)),
      { kind: "rect", x: 134, y: 106, w: 52, h: 16, r: 2, tone: "mark", fill: true, motion: FOUND },
      ink(handwrite("mitosis", 136, 118, 46, 7)),
      ink(scrawl(210, 96, 50, 10, 7)),
      ink(scrawl(210, 116, 44, 12, 7)),
    ],
  }),
  inkLink: () => ({
    rest: 0.74,
    shapes: [
      ...ruledPaper(),
      ink("M72 80H62V112H72M82 80H72V112H82"),
      ink(scrawl(92, 106, 110, 18, 13)),
      ink("M212 80H222V112H212M222 80H232V112H222"),
      taps(150, 96, [0.26]),
      {
        kind: "group",
        motion: {
          opacity: shownFrom(0.34),
          scale: movedTo(1, 0.32, 0.46, 0.84),
          y: movedTo(0, 0.32, 0.46, 14),
        },
        children: [
          { kind: "rect", x: 72, y: 22, w: 176, h: 140, r: 10, tone: "page", fill: true },
          { kind: "rect", x: 72, y: 22, w: 176, h: 140, r: 10, tone: "accent", width: 2 },
          ink(scrawl(88, 62, 120, 18, 11)),
          ink(scrawl(88, 92, 136, 19, 9)),
          ink(scrawl(88, 122, 120, 20, 9)),
        ],
      },
    ],
  }),
  undo: () => ({
    rest: 0.24,
    shapes: [
      ...ruledPaper(),
      ink(handwrite("the cell cycle", 44, 106, 150, 15)),
      ink("M214 96C232 66 244 120 258 88C268 66 280 110 296 82", { opacity: shownUntil(0.42) }),
      taps(136, 138, [0.26, 0.38]),
      taps(192, 144, [0.26, 0.38]),
    ],
  }),
  pullPage: () => ({
    rest: 0.76,
    shapes: [
      { kind: "rect", x: 0, y: 0, w: 320, h: 180, tone: "desk", fill: true },
      {
        kind: "group",
        motion: { y: movedTo(-52, 0.2, 0.5) },
        children: [
          { kind: "rect", x: 90, y: -60, w: 140, h: 192, r: 3, tone: "page", fill: true },
          ink(scrawl(106, 60, 104, 3, 11)),
          ink(scrawl(106, 90, 88, 4, 11)),
          {
            kind: "rect",
            x: 90,
            y: 148,
            w: 140,
            h: 100,
            r: 3,
            tone: "page",
            fill: true,
            motion: { opacity: shownFrom(0.54) },
          },
        ],
      },
      {
        kind: "path",
        d: "M160 132a18 18 0 1 1-.01 0",
        tone: "accent",
        width: 4,
        motion: { draw: drawnBetween(0.2, 0.5), opacity: shownUntil(0.54) },
      },
      taps(160, 150, [0.12]),
    ],
  }),
  tapColour: () => ({
    rest: 0.5,
    shapes: [
      { kind: "rect", x: 90, y: 12, w: 140, h: 40, r: 20, tone: "desk", fill: true },
      swatch(122, 32, "ink"),
      swatch(160, 32, "red"),
      swatch(198, 32, "green"),
      { kind: "circle", cx: 160, cy: 32, r: 15, tone: "accent", width: 2 },
      swatch(160, 32, "blue", { opacity: shownFrom(0.66) }),
      taps(160, 32, [0.22]),
      {
        kind: "group",
        motion: {
          opacity: [
            [0, 0],
            [0.28, 0],
            [0.32, 1],
            [0.64, 1],
            [0.67, 0],
            [1, 0],
          ],
          y: [
            [0, 8],
            [0.28, 8],
            [0.36, 0],
            [1, 0],
          ],
        },
        children: [
          { kind: "rect", x: 76, y: 62, w: 168, h: 92, r: 12, tone: "page", fill: true },
          { kind: "rect", x: 76, y: 62, w: 168, h: 92, r: 12, tone: "soft", width: 1 },
          ...(["ink", "red", "green", "blue", "mark", "accent"] as const).map((tone, i) =>
            swatch(112 + (i % 3) * 48, 86 + Math.floor(i / 3) * 44, tone),
          ),
        ],
      },
      taps(112, 130, [0.58]),
    ],
  }),
  zoomBox: () => ({
    rest: 0.62,
    shapes: [
      { kind: "rect", x: 24, y: 104, w: 272, h: 64, r: 10, tone: "desk", fill: true },
      { kind: "rect", x: 40, y: 38, w: 96, h: 24, tone: "accent", width: 1.5, dashed: true },
      ...ruledPaper().slice(0, 1),
      ink(scrawl(44, 56, 86, 25, 9), { draw: drawnBetween(0.08, 0.72), opacity: shownFrom(0.08) }),
      ink(
        scrawl(44, 152, 236, 25, 25),
        { draw: drawnBetween(0.08, 0.72), opacity: shownFrom(0.08) },
        [0.08, 0.72],
      ),
    ],
  }),
  eraseLine: () => ({
    rest: 0.44,
    shapes: [
      ...ruledPaper(),
      ink(scrawl(40, 74, 240, 26, 13), { opacity: shownUntil(0.52) }),
      ink(scrawl(40, 106, 200, 27, 13)),
      ink(scrawl(40, 138, 230, 28, 13)),
      {
        kind: "circle",
        cx: 60,
        cy: 66,
        r: 13,
        tone: "soft",
        width: 2,
        motion: {
          x: [
            [0, 0],
            [0.14, 0],
            [0.5, 170],
            [1, 170],
          ],
          opacity: [
            [0, 0],
            [0.12, 0],
            [0.15, 1],
            [0.5, 1],
            [0.54, 0],
            [1, 0],
          ],
        },
      },
    ],
  }),
  typedEquation: () => ({
    rest: 0.76,
    shapes: [
      {
        kind: "text",
        x: 94,
        y: 98,
        text: "\\frac{a+b}{2}",
        size: 18,
        tone: "soft",
        motion: { opacity: shownUntil(0.42) },
      },
      {
        kind: "group",
        motion: { opacity: shownFrom(0.46) },
        children: [
          { kind: "text", x: 124, y: 76, text: "a + b", size: 30, tone: "ink" },
          { kind: "path", d: "M118 88H204", tone: "ink", width: 2 },
          { kind: "text", x: 152, y: 122, text: "2", size: 30, tone: "ink" },
        ],
      },
    ],
  }),
  typeInShape: () => ({
    rest: 0.76,
    shapes: [
      { kind: "circle", cx: 160, cy: 90, r: 66, tone: "ink", width: 2.6 },
      taps(160, 90, [0.16]),
      {
        kind: "path",
        d: "M124 76V104",
        tone: "accent",
        width: 2,
        motion: {
          opacity: [
            [0, 0],
            [0.24, 0],
            [0.26, 1],
            [0.34, 1],
            [0.36, 0],
            [1, 0],
          ],
        },
      },
      ...[0, 1, 2].map((i): SceneShape => ({
        kind: "text",
        x: 160 - [50, 32, 68][i] / 2,
        y: 83 + i * 15,
        text: ["Plasma", "lipid", "membrane"][i],
        size: 13,
        fit: [50, 32, 68][i],
        face: "typed",
        tone: "ink",
        motion: { opacity: shownFrom(0.38 + i * 0.1) },
      })),
    ],
  }),
  turnKnob: () => ({
    rest: 0.78,
    shapes: [
      ...ruledPaper(),
      {
        kind: "group",
        motion: { rotate: movedTo(24, 0.2, 0.78) },
        children: [
          ink(scrawl(92, 96, 140, 30, 14)),
          ...selection(80, 62, 164, 48),
          { kind: "path", d: "M162 110V134", tone: "accent", width: 1.5 },
          { kind: "circle", cx: 162, cy: 140, r: 6, tone: "accent", fill: true },
        ],
      },
    ],
  }),
  pinchSelection: () => ({
    rest: 0.7,
    shapes: [
      ...ruledPaper(),
      {
        kind: "group",
        motion: { rotate: movedTo(32, 0.24, 0.66) },
        children: [ink(scrawl(100, 96, 120, 31, 13)), ...selection(90, 68, 140, 40)],
      },
      {
        kind: "circle",
        cx: 110,
        cy: 88,
        r: 16,
        tone: "accent",
        fill: true,
        motion: {
          opacity: [
            [0, 0],
            [0.12, 0],
            [0.18, 0.5],
            [0.72, 0.5],
            [0.76, 0],
            [1, 0],
          ],
          x: movedTo(8, 0.24, 0.66),
          y: movedTo(-30, 0.24, 0.66),
        },
      },
      {
        kind: "circle",
        cx: 210,
        cy: 88,
        r: 16,
        tone: "accent",
        fill: true,
        motion: {
          opacity: [
            [0, 0],
            [0.12, 0],
            [0.18, 0.5],
            [0.72, 0.5],
            [0.76, 0],
            [1, 0],
          ],
          x: movedTo(-8, 0.24, 0.66),
          y: movedTo(30, 0.24, 0.66),
        },
      },
    ],
  }),
  pasteHere: () => ({
    rest: 0.8,
    shapes: [
      ...ruledPaper(),
      holdRing(160, 96, 0.08, 0.32),
      {
        kind: "rect",
        x: 126,
        y: 42,
        w: 68,
        h: 30,
        r: 12,
        tone: "accent",
        fill: true,
        motion: {
          opacity: [
            [0, 0],
            [0.3, 0],
            [0.34, 1],
            [0.54, 1],
            [0.57, 0],
            [1, 0],
          ],
        },
      },
      typed("Paste", 140, 52, 40, "page", {
        opacity: [
          [0, 0],
          [0.3, 0],
          [0.34, 1],
          [0.54, 1],
          [0.57, 0],
          [1, 0],
        ],
      }),
      taps(160, 57, [0.5]),
      ink(scrawl(100, 106, 124, 33, 14), { opacity: shownFrom(0.58) }),
    ],
  }),
  turnIntoText: () => ({
    rest: 0.8,
    shapes: [
      ...ruledPaper(),
      ink(handwrite("cells split into two halves", 66, 76, 190, 13), { opacity: shownUntil(0.5) }),
      ink(handwrite("every cell makes more", 66, 108, 150, 13), { opacity: shownUntil(0.5) }),
      {
        kind: "group",
        motion: {
          opacity: [
            [0, 0],
            [0.12, 0],
            [0.16, 1],
            [0.48, 1],
            [0.51, 0],
            [1, 0],
          ],
        },
        children: selection(56, 50, 208, 68),
      },
      typed("Cells split into two halves.", 66, 62, 186, "ink", { opacity: shownFrom(0.52) }),
      typed("Every cell makes more.", 66, 94, 150, "ink", { opacity: shownFrom(0.62) }),
    ],
  }),
  correctWord: () => ({
    rest: 0.5,
    shapes: [
      ...ruledPaper(),
      ink(scrawl(44, 106, 74, 37, 13)),
      ink(handwrite("mitosis", 130, 106, 76, 13)),
      ink(scrawl(218, 106, 58, 39, 13)),
      {
        kind: "path",
        d: "M130 114H206",
        tone: "red",
        width: 2,
        dashed: true,
        motion: { opacity: shownUntil(0.66) },
      },
      taps(168, 96, [0.2]),
      {
        kind: "group",
        motion: {
          opacity: [
            [0, 0],
            [0.26, 0],
            [0.3, 1],
            [0.64, 1],
            [0.67, 0],
            [1, 0],
          ],
        },
        children: [
          { kind: "rect", x: 104, y: 122, w: 128, h: 50, r: 10, tone: "page", fill: true },
          { kind: "rect", x: 104, y: 122, w: 128, h: 50, r: 10, tone: "soft", width: 1 },
          typed("mitosis", 118, 133, 62),
          typed("meiosis", 118, 151, 62, "print"),
        ],
      },
      taps(150, 138, [0.58]),
    ],
  }),
  ribbon: () => ({
    rest: 0.72,
    shapes: [
      { kind: "rect", x: 0, y: 0, w: 320, h: 180, tone: "desk", fill: true },
      ...[54, 128, 202].map((x) => miniPage(x, 46)),
      { kind: "path", d: "M172 46V76L166 70L160 76V46", tone: "soft", width: 2 },
      {
        kind: "path",
        d: "M172 46V76L166 70L160 76V46Z",
        tone: "accent",
        fill: true,
        motion: { opacity: shownFrom(0.34) },
      },
      taps(166, 62, [0.3]),
    ],
  }),
  reorder: () => ({
    rest: 0.76,
    shapes: [
      { kind: "rect", x: 0, y: 0, w: 320, h: 180, tone: "desk", fill: true },
      miniPage(54, 46),
      ink(scrawl(62, 76, 46, 42, 7)),
      {
        kind: "group",
        motion: { x: movedTo(-74, 0.46, 0.68) },
        children: [miniPage(202, 46), ink(scrawl(210, 76, 44, 41, 7))],
      },
      {
        kind: "group",
        motion: {
          x: movedTo(74, 0.34, 0.72),
          scale: [
            [0, 1],
            [0.2, 1],
            [0.3, 1.1],
            [0.74, 1.1],
            [0.82, 1],
            [1, 1],
          ],
        },
        children: [miniPage(128, 46), ink(scrawl(136, 76, 46, 40, 7))],
      },
      holdRing(160, 90, 0.08, 0.24),
    ],
  }),
  scan: () => ({
    rest: 0.76,
    shapes: [
      { kind: "rect", x: 0, y: 0, w: 320, h: 180, tone: "desk", fill: true },
      {
        kind: "group",
        motion: { opacity: shownUntil(0.5) },
        children: [
          { kind: "path", d: "M92 34L232 22L250 156L78 150Z", tone: "page", fill: true },
          { kind: "path", d: "M92 34L232 22L250 156L78 150Z", tone: "accent", width: 2 },
          ink(scrawl(106, 74, 118, 43, 10)),
          ink(scrawl(104, 108, 124, 44, 10)),
          ...[
            [92, 34],
            [232, 22],
            [250, 156],
            [78, 150],
          ].map(([cx, cy]): SceneShape => ({
            kind: "circle",
            cx,
            cy,
            r: 6,
            tone: "accent",
            fill: true,
          })),
        ],
      },
      {
        kind: "group",
        motion: { opacity: shownFrom(0.52), scale: movedTo(1, 0.52, 0.66, 0.92) },
        children: [
          { kind: "rect", x: 100, y: 14, w: 120, h: 152, r: 3, tone: "page", fill: true },
          ink(scrawl(112, 64, 92, 43, 10)),
          ink(scrawl(112, 98, 96, 44, 10)),
        ],
      },
    ],
  }),
  importBooks: () => ({
    rest: 0.8,
    shapes: [
      { kind: "rect", x: 0, y: 0, w: 320, h: 180, tone: "desk", fill: true },
      { kind: "path", d: "M36 150H284", tone: "soft", width: 3 },
      ...(
        [
          ["blue", 70, 0.1],
          ["red", 136, 0.26],
          ["green", 202, 0.42],
        ] as const
      ).map(([tone, x, at]): SceneShape => ({
        kind: "rect",
        x,
        y: 58,
        w: 54,
        h: 90,
        r: 4,
        tone,
        fill: true,
        motion: { y: movedTo(0, at, at + 0.2, -96), opacity: shownFrom(at) },
      })),
    ],
  }),
  textTurns: () => ({
    rest: 0.76,
    shapes: [
      {
        kind: "group",
        motion: { rotate: movedTo(15, 0.2, 0.6) },
        children: [
          { kind: "rect", x: 86, y: 60, w: 148, h: 54, tone: "accent", width: 1.5 },
          typed("The cell cycle", 104, 71, 112),
          typed("Chapter 3", 104, 91, 80, "print"),
          { kind: "path", d: "M160 114V134", tone: "accent", width: 1.5 },
          { kind: "circle", cx: 160, cy: 140, r: 6, tone: "accent", fill: true },
        ],
      },
    ],
  }),
  lineSpacing: () => ({
    rest: 0.76,
    shapes: [0, 1, 2, 3].map((i): SceneShape => ({
      kind: "path",
      d: `M40 ${40 + i * 24}H280`,
      tone: "blue",
      width: 1.5,
      motion: { y: movedTo(i * 12, 0.2, 0.6) },
    })),
  }),
  penOrder: () =>
    sc(
      0.76,
      box(68, 40, 184, 104, "desk", 22),
      holdRing(160, 90, 0.08, 0.26),
      penStick(110, "ink"),
      penStick(210, "blue", { x: movedTo(-50, 0.42, 0.68) }),
      penStick(160, "red", { x: movedTo(50, 0.32, 0.7), scale: LIFT }),
    ),
  pillDock: () =>
    sc(
      0.76,
      desk(),
      box(60, 16, 200, 150, "page", 3),
      holdRing(160, 40, 0.06, 0.24),
      group(
        { x: movedTo(108, 0.3, 0.7), y: movedTo(52, 0.3, 0.7), rotate: movedTo(90, 0.3, 0.7) },
        box(92, 24, 136, 32, "accent", 16),
        [0, 1, 2].map((i) => dot(122 + i * 38, 40, 7, "page")),
      ),
    ),
  colourOff: () =>
    sc(
      0.72,
      box(70, 56, 180, 56, "desk", 28),
      swatch(110, 84, "ink"),
      swatch(210, 84, "green", { x: movedTo(-50, 0.54, 0.72) }),
      holdRing(160, 84, 0.08, 0.24),
      swatch(160, 84, "red", {
        y: movedTo(66, 0.28, 0.58),
        x: movedTo(46, 0.28, 0.58),
        scale: movedTo(0.1, 0.42, 0.62, 1),
        opacity: shownUntil(0.6),
      }),
    ),
  customizeBar: () =>
    sc(
      0.76,
      desk(),
      box(44, 58, 232, 44, "page", 22),
      [0, 1, 3, 4].map((i) => box(66 + i * 44, 69, 22, 22, "soft", 5)),
      box(154, 69, 22, 22, "accent", 5, { x: movedTo(88, 0.32, 0.72), scale: LIFT }),
      holdRing(165, 80, 0.08, 0.26),
    ),
  savedPens: () =>
    sc(
      0.8,
      icon("star", 160, 44, "accent", 34, {
        scale: [
          [0, 1],
          [0.18, 1],
          [0.24, 1.3],
          [0.3, 1],
          [1, 1],
        ],
      }),
      taps(160, 44, [0.2]),
      box(70, 100, 180, 50, "desk", 25),
      (["ink", "red", "blue"] as const).map((tone, i) =>
        swatch(112 + i * 48, 125, tone, {
          opacity: shownFrom(0.34 + i * 0.12),
          y: movedTo(0, 0.34 + i * 0.12, 0.46 + i * 0.12, -30),
        }),
      ),
    ),
  toolbarEdge: () =>
    sc(
      0.76,
      desk(),
      box(70, 20, 180, 150, "page", 3),
      group({ y: movedTo(118, 0.28, 0.68) }, toolbarRow(12)),
      holdRing(160, 30, 0.06, 0.24),
    ),
  dockOptions: () =>
    sc(
      0.76,
      desk(),
      box(60, 62, 200, 108, "page", 3),
      toolbarRow(10),
      group(
        { y: movedTo(-62, 0.28, 0.66), x: movedTo(-12, 0.28, 0.66) },
        box(84, 112, 152, 30, "accent", 15),
        [0, 1, 2, 3].map((i) => dot(114 + i * 31, 127, 6, "page")),
      ),
    ),
  redoThree: () =>
    sc(
      0.8,
      ruledPaper(),
      word(44, 106, 130, 44, 13),
      ink("M190 98C208 70 220 122 234 92C244 70 258 112 276 86", { opacity: shownFrom(0.46) }),
      [120, 164, 206].map((x, i) => taps(x, 138 + (i % 2) * 8, [0.24, 0.36])),
    ),
  fillScreen: () =>
    sc(
      0.5,
      desk(),
      group(
        {
          scale: [
            [0, 0.62],
            [0.32, 0.62],
            [0.46, 1.1],
            [0.72, 1.1],
            [0.86, 0.62],
            [1, 0.62],
          ],
        },
        box(92, 12, 136, 156, "page", 3),
        word(106, 62, 100, 3, 11),
        word(106, 96, 86, 4, 11),
      ),
      taps(160, 96, [0.16, 0.26, 0.76]),
    ),
  fingerHoldMenu: () =>
    sc(
      0.6,
      ruledPaper(),
      holdRing(160, 118, 0.08, 0.3),
      dot(160, 118, 16, "accent", {
        opacity: [
          [0, 0],
          [0.05, 0],
          [0.08, 0.5],
          [0.34, 0.5],
          [0.38, 0],
          [1, 0],
        ],
      }),
      popover(100, 18, 120, 3, 0.32, 0.92),
    ),
  drawFinger: () =>
    sc(0.5, ruledPaper(), {
      kind: "path",
      d: "M60 110C90 50 130 140 170 80C200 44 240 110 268 72",
      tone: "ink",
      width: 3,
      pen: [0.08, 0.78],
      rider: "finger",
      motion: { draw: drawnBetween(0.08, 0.78), opacity: shownFrom(0.08) },
    }),
  stylusOnly: () =>
    sc(
      0.7,
      ruledPaper(),
      {
        kind: "circle",
        cx: 236,
        cy: 136,
        r: 34,
        tone: "soft",
        fill: true,
        motion: {
          opacity: [
            [0, 0.5],
            [1, 0.5],
          ],
          scale: [
            [0, 1],
            [0.5, 1.08],
            [1, 1],
          ],
        },
      },
      written(scrawl(44, 106, 150, 45, 13), 0.1, 0.8),
    ),
  fingerPick: () =>
    sc(
      0.76,
      ruledPaper(),
      frame(100, 56, 120, 70, "ink", 3),
      taps(160, 92, [0.3]),
      group({ opacity: shownFrom(0.38) }, selection(94, 50, 132, 82)),
    ),
  copyStyle: () =>
    sc(
      0.76,
      ruledPaper(),
      { kind: "path", d: scrawl(40, 74, 110, 46, 12), tone: "blue", width: 4.5 },
      word(170, 106, 110, 47, 12, { opacity: shownUntil(0.7) }),
      {
        kind: "path",
        d: scrawl(170, 106, 110, 47, 12),
        tone: "blue",
        width: 4.5,
        pen: [0.28, 0.68],
        motion: { draw: drawnBetween(0.28, 0.68), opacity: shownFrom(0.28) },
      },
    ),
  dragToPage: () =>
    sc(
      0.76,
      desk(),
      box(20, 22, 130, 136, "page", 3),
      box(170, 22, 130, 136, "page", 3),
      group({ x: movedTo(150, 0.26, 0.72) }, word(40, 92, 90, 48, 12), selection(32, 66, 106, 38)),
    ),
  oneItem: () =>
    sc(
      0.78,
      ruledPaper(),
      group(
        { x: movedTo(130, 0.3, 0.72), y: movedTo(30, 0.3, 0.72) },
        icon("star", 90, 66, "green", 54),
      ),
      {
        kind: "path",
        d: "M90 66C130 70 180 80 220 96",
        tone: "ink",
        width: 0,
        pen: [0.28, 0.72],
        motion: {
          opacity: [
            [0, 0],
            [1, 0],
          ],
        },
      },
    ),
  saveSticker: () =>
    sc(
      0.82,
      ruledPaper(),
      icon("star", 110, 90, "red", 62),
      frame(70, 50, 82, 82, "accent", 8, { opacity: between(0.08, 0.42) }, true),
      group(
        {
          opacity: shownFrom(0.44),
          x: movedTo(120, 0.44, 0.72),
          scale: movedTo(0.7, 0.44, 0.72, 1),
        },
        box(74, 54, 74, 74, "page", 10),
        frame(74, 54, 74, 74, "soft", 10),
        icon("star", 111, 91, "red", 50),
      ),
    ),
  screenshotLasso: () =>
    sc(
      0.78,
      printed(PRINT),
      frame(60, 58, 150, 62, "accent", 3, { opacity: shownFrom(0.08) }, true),
      group(
        { opacity: between(0.26, 0.56) },
        box(113, 16, 44, 32, "ink", 16),
        icon("camera", 135, 32, "page", 20),
      ),
      taps(135, 32, [0.48]),
      group(
        { opacity: shownFrom(0.56), x: movedTo(84, 0.58, 0.8), y: movedTo(58, 0.58, 0.8) },
        box(60, 58, 150, 62, "page", 4),
        frame(60, 58, 150, 62, "accent", 4),
        printed(
          [
            [68, [48, 30, 44]],
            [98, [26, 62, 34]],
          ],
          70,
        ),
      ),
    ),
  shapeContent: () =>
    sc(
      0.72,
      ruledPaper(),
      group(
        { x: movedTo(136, 0.3, 0.7), y: movedTo(28, 0.3, 0.7) },
        frame(34, 40, 116, 76, "red", 2),
        word(52, 72, 76, 48, 13),
        word(52, 98, 54, 21, 13),
        group({ opacity: shownFrom(0.2) }, selection(28, 34, 128, 88)),
      ),
      taps(34, 78, [0.14]),
    ),
  lassoFilter: () =>
    sc(
      0.76,
      ruledPaper(),
      box(190, 54, 86, 66, "blue", 4),
      group(
        { y: movedTo(36, 0.48, 0.72) },
        word(46, 94, 120, 50, 13),
        group({ opacity: shownFrom(0.42) }, selection(36, 66, 140, 40)),
      ),
      line(
        "M26 80C60 30 240 24 292 70C310 116 250 146 150 146C60 146 14 124 26 80",
        "accent",
        2.2,
        {
          draw: drawnBetween(0.05, 0.36),
          opacity: shownUntil(0.42),
        },
      ),
    ),
  lockPicture: () =>
    sc(
      0.76,
      desk(),
      box(70, 24, 180, 132, "page", 3),
      printed([
        [60, [40, 50, 30]],
        [90, [60, 44, 26]],
        [120, [36, 60, 34]],
      ]).map((s) => ({ ...s, x: (s as { x: number }).x + 56 }) as SceneShape),
      taps(160, 90, [0.22]),
      icon("lock", 160, 90, "accent", 44, {
        opacity: shownFrom(0.34),
        scale: movedTo(1, 0.34, 0.46, 1.5),
      }),
    ),
  pictureFront: () =>
    sc(
      0.76,
      ruledPaper(),
      word(60, 106, 200, 51, 14),
      box(120, 40, 110, 100, "blue", 5, {
        opacity: [
          [0, 0.95],
          [0.4, 0.95],
          [0.66, 0.35],
          [0.94, 0.35],
          [0.98, 0.95],
          [1, 0.95],
        ],
      }),
    ),
  playGif: () =>
    sc(
      0.3,
      ruledPaper(),
      frame(100, 34, 120, 104, "blue", 6),
      icon("star", 160, 86, "accent", 44, {
        rotate: [
          [0, 0],
          [0.5, 180],
          [1, 180],
        ],
      }),
      taps(160, 152, [0.5]),
      icon("pause", 160, 152, "accent", 22, { opacity: shownFrom(0.2) }),
    ),
  insertSpace: () =>
    sc(
      0.76,
      ruledPaper(),
      word(60, 74, 200, 52, 12),
      {
        kind: "path",
        d: "M30 92v18m-6-6l6 6l6-6",
        tone: "accent",
        width: 2.4,
        motion: { y: movedTo(32, 0.24, 0.68) },
      },
      group({ y: movedTo(32, 0.24, 0.68) }, word(60, 106, 180, 53, 12), word(60, 138, 210, 54, 12)),
    ),
  zoomAdvance: () =>
    sc(
      0.5,
      ruledPaper().slice(0, 2),
      frame(36, 36, 70, 42, "accent", 3, { x: movedTo(170, 0.12, 0.88) }, true),
      written(scrawl(42, 72, 230, 55, 11), 0.1, 0.88),
    ),
  zoomFrame: () =>
    sc(
      0.7,
      ruledPaper(),
      group(
        {
          x: [
            [0, 0],
            [0.12, 0],
            [0.42, 90],
            [0.95, 90],
            [0.98, 0],
            [1, 0],
          ],
          scale: [
            [0, 1],
            [0.5, 1],
            [0.8, 1.4],
            [0.95, 1.4],
            [0.98, 1],
            [1, 1],
          ],
        },
        selection(50, 56, 100, 46),
      ),
    ),
  eyedropper: () =>
    sc(
      0.8,
      box(186, 40, 96, 96, "accent", 48),
      box(26, 74, 92, 40, "desk", 20),
      swatch(72, 94, "ink"),
      swatch(72, 94, "accent", { opacity: shownFrom(0.54) }),
      {
        kind: "path",
        d: "M90 60C130 56 180 60 232 88",
        tone: "ink",
        width: 0,
        pen: [0.14, 0.48],
        motion: {
          opacity: [
            [0, 0],
            [1, 0],
          ],
        },
      },
      holdRing(232, 88, 0.48, 0.62),
    ),
  eraseHighlightOnly: () =>
    sc(
      0.76,
      ruledPaper(),
      box(60, 76, 200, 32, "mark", 2, { opacity: shownUntil(0.56) }),
      word(70, 104, 180, 56, 14),
      {
        kind: "circle",
        cx: 66,
        cy: 92,
        r: 15,
        tone: "soft",
        width: 2,
        motion: {
          x: [
            [0, 0],
            [0.14, 0],
            [0.56, 190],
            [1, 190],
          ],
          opacity: between(0.12, 0.56),
        },
      },
    ),
  hideOptions: () =>
    sc(
      0.7,
      ruledPaper(),
      box(92, 16, 136, 34, "accent", 17, { y: movedTo(-60, 0.16, 0.34) }),
      written(scrawl(44, 106, 220, 57, 13), 0.16, 0.84),
    ),
  backToPen: () =>
    sc(
      0.82,
      ruledPaper().slice(1),
      icon("eraser", 160, 42, "ink", 40, { opacity: shownUntil(0.5) }),
      icon("pen", 160, 42, "accent", 40, { opacity: shownFrom(0.52) }),
      word(70, 120, 180, 58, 13, { opacity: shownUntil(0.46) }),
      {
        kind: "circle",
        cx: 70,
        cy: 112,
        r: 12,
        tone: "soft",
        width: 2,
        motion: {
          x: [
            [0, 0],
            [0.1, 0],
            [0.46, 180],
            [1, 180],
          ],
          opacity: between(0.08, 0.46),
        },
      },
    ),
  chisel: () =>
    sc(
      0.76,
      word(60, 96, 200, 59, 14),
      box(50, 72, 220, 30, "mark", 15, { opacity: shownUntil(0.48) }),
      box(50, 72, 220, 30, "mark", 0, { opacity: shownFrom(0.5) }),
    ),
  stabilization: () =>
    sc(
      0.8,
      line(humps(40, 92, 240, 60, 3), "red", 2.4, {
        draw: drawnBetween(0.04, 0.4),
        opacity: shownUntil(0.5),
      }),
      line("M40 92C100 60 180 124 280 86", "ink", 2.8, {
        draw: drawnBetween(0.52, 0.82),
        opacity: shownFrom(0.52),
      }),
    ),
  rulerUse: () =>
    sc(
      0.8,
      group(
        { rotate: movedTo(-16, 0.1, 0.34) },
        box(30, 84, 260, 40, "soft", 4),
        Array.from({ length: 12 }, (_, i): SceneShape =>
          line(`M${46 + i * 20} 84v${i % 3 ? 8 : 14}`, "page", 1.5),
        ),
      ),
      {
        kind: "path",
        d: "M44 112L272 46",
        tone: "ink",
        width: 2.8,
        pen: [0.42, 0.82],
        motion: { draw: drawnBetween(0.42, 0.82), opacity: shownFrom(0.42) },
      },
    ),
  rulerKinds: () =>
    sc(
      0.5,
      box(40, 70, 240, 40, "soft", 4, { opacity: between(0, 0.3) }),
      {
        kind: "path",
        d: "M80 146L240 146L80 40Z",
        tone: "soft",
        fill: true,
        motion: { opacity: between(0.34, 0.62) },
      },
      {
        kind: "path",
        d: "M60 140A100 100 0 0 1 260 140Z",
        tone: "soft",
        fill: true,
        motion: { opacity: shownFrom(0.66) },
      },
    ),
  checklist: () =>
    sc(
      0.8,
      [0, 1, 2].map((i) =>
        typed(
          ["Label the cell", "Revise meiosis", "Learn the organelles"][i],
          106,
          56 + i * 30,
          [92, 100, 130][i],
          "ink",
          {
            opacity: shownFrom(0.02),
          },
        ),
      ),
      [0, 1, 2].map((i) =>
        frame(76, 52 + i * 30, 20, 20, "ink", 4, { opacity: shownFrom(0.14 + i * 0.08) }),
      ),
      taps(86, 62, [0.52]),
      icon("check", 86, 62, "accent", 22, { opacity: shownFrom(0.58) }),
    ),
  widthMm: () =>
    sc(
      0.5,
      [0, 1, 2].map((i) =>
        box(50, 86 - i * 6, 220, 8 + i * 12, "ink", 4 + i * 6, {
          opacity: between(i * 0.3, i * 0.3 + 0.28),
        }),
      ),
    ),
  linkedShapes: () =>
    sc(
      0.8,
      frame(40, 62, 84, 56, "ink", 3),
      dot(124, 90, 6, "accent", { opacity: between(0.08, 0.5) }),
      {
        kind: "path",
        d: "M124 90H196",
        tone: "ink",
        width: 2.4,
        pen: [0.14, 0.5],
        rider: "finger",
        motion: { draw: drawnBetween(0.14, 0.5), opacity: shownFrom(0.14) },
      },
      {
        kind: "path",
        d: "M186 82L198 90L186 98",
        tone: "ink",
        width: 2.4,
        motion: { opacity: shownFrom(0.5) },
      },
      frame(198, 62, 84, 56, "ink", 3, { opacity: shownFrom(0.52) }),
    ),
  cornerPoints: () =>
    sc(
      0.78,
      line("M90 50H220V130H90Z", "ink", 2.6, { opacity: shownUntil(0.5) }),
      line("M90 50H250L262 150L90 130Z", "ink", 2.6, { opacity: shownFrom(0.52) }),
      [
        [90, 50],
        [90, 130],
      ].map(([cx, cy]) => ({ kind: "circle", cx, cy, r: 6, tone: "accent", width: 2 })),
      {
        kind: "circle",
        cx: 220,
        cy: 130,
        r: 7,
        tone: "accent",
        fill: true,
        motion: { x: movedTo(42, 0.2, 0.5), y: movedTo(20, 0.2, 0.5) },
      },
      {
        kind: "circle",
        cx: 220,
        cy: 50,
        r: 6,
        tone: "accent",
        width: 2,
        motion: { x: movedTo(30, 0.2, 0.5) },
      },
    ),
  bendCurves: () =>
    sc(
      0.78,
      ink(ellipsePath(160, 92, 64, 56), { opacity: shownUntil(0.5) }),
      ink(
        "M96 92C96 40 150 36 190 36C258 30 290 92 224 104C210 136 190 148 160 148C124 148 96 124 96 92",
        { opacity: shownFrom(0.52) },
      ),
      dot(224, 92, 7, "accent", { x: movedTo(46, 0.2, 0.5), y: movedTo(-20, 0.2, 0.5) }),
    ),
  fillTool: () =>
    sc(
      0.5,
      {
        kind: "path",
        d: ellipsePath(160, 90, 72, 60),
        tone: "blue",
        fill: true,
        motion: { opacity: between(0.2, 0.56) },
      },
      {
        kind: "path",
        d: ellipsePath(160, 90, 72, 60),
        tone: "green",
        fill: true,
        motion: { opacity: shownFrom(0.58) },
      },
      ink(ellipsePath(160, 90, 72, 60)),
      taps(160, 92, [0.18, 0.56]),
    ),
  scribbleFill: () =>
    sc(
      0.8,
      {
        kind: "path",
        d: ellipsePath(160, 90, 72, 60),
        tone: "red",
        fill: true,
        motion: { opacity: shownFrom(0.54) },
      },
      ink(ellipsePath(160, 90, 72, 60)),
      {
        kind: "path",
        d: zigzag(112, 62, 118, 12, 96),
        tone: "red",
        width: 2.6,
        pen: [0.08, 0.46],
        motion: { draw: drawnBetween(0.08, 0.46), opacity: shownUntil(0.52) },
      },
    ),
  arcsHearts: () =>
    sc(
      0.78,
      ink(
        WOBBLY_HEART,
        { draw: drawnBetween(0.04, 0.36), opacity: shownUntil(0.54) },
        [0.04, 0.36],
      ),
      holdRing(158, 146, 0.38, 0.54),
      ink(HEART, { opacity: shownFrom(0.54) }),
    ),
  curvedElbow: () =>
    sc(
      0.9,
      // A curve drawn by hand becomes a clean curved arrow on lifting.
      ink(
        "M40 70C80 40 120 30 160 34C210 38 250 52 280 70",
        {
          draw: drawnBetween(0.04, 0.3),
          opacity: between(0.04, 0.34),
        },
        [0.04, 0.3],
      ),
      line("M40 70Q160 2 280 70", "ink", 2.4, { opacity: shownFrom(0.34) }),
      line("M280 70L260 64M280 70L268 52", "ink", 2.4, { opacity: shownFrom(0.34) }),
      // An elbow drawn with its turns keeps them, level and upright.
      ink(
        "M40 112C42 130 40 148 44 160C90 162 150 158 200 160C202 140 198 124 202 104",
        {
          draw: drawnBetween(0.44, 0.74),
          opacity: between(0.44, 0.78),
        },
        [0.44, 0.74],
      ),
      line("M42 108V160H200V106", "ink", 2.4, { opacity: shownFrom(0.78) }),
      line("M200 106L189 122M200 106L211 122", "ink", 2.4, { opacity: shownFrom(0.78) }),
    ),
  lineUpMoves: () =>
    sc(
      0.78,
      line("M60 8V172", "red", 1.2, { opacity: between(0.5, 0.74) }),
      line("M8 62H312", "red", 1.2, { opacity: between(0.5, 0.74) }),
      frame(60, 62, 76, 56, "ink", 3),
      group(
        { x: movedTo(-120, 0.1, 0.5) },
        box(180, 62, 76, 76, "soft", 3),
        frame(180, 62, 76, 76, "accent", 3),
      ),
    ),
  lockFit: () =>
    sc(
      0.8,
      desk(),
      box(0, 0, 320, 180, "page", 0),
      printed([
        [40, [70, 60, 40, 80]],
        [76, [90, 50, 70, 40]],
        [112, [50, 80, 60, 60]],
        [148, [80, 40, 90, 50]],
      ]),
      dot(230, 92, 13, "accent", {
        x: movedTo(-140, 0.18, 0.56),
        opacity: between(0.14, 0.6),
      }),
      icon("lock", 160, 90, "accent", 40, {
        opacity: shownFrom(0.58),
        scale: movedTo(1, 0.58, 0.7, 1.4),
      }),
    ),
  pathArrow: () =>
    sc(
      0.78,
      ink(
        "M50 40C60 80 52 110 60 132C110 138 170 130 226 134L262 134",
        { draw: drawnBetween(0.04, 0.38), opacity: shownUntil(0.56) },
        [0.04, 0.38],
      ),
      holdRing(262, 134, 0.4, 0.56),
      ink("M56 40V134H262M262 134L240 122M262 134L240 146", { opacity: shownFrom(0.56) }),
    ),
  shapeSnap: () =>
    sc(
      0.76,
      frame(190, 42, 92, 80, "ink", 0),
      {
        kind: "path",
        d: "M36 150L188 44",
        tone: "ink",
        width: 2.6,
        pen: [0.1, 0.5],
        motion: { draw: drawnBetween(0.1, 0.5), opacity: shownFrom(0.1) },
      },
      holdRing(190, 42, 0.5, 0.7),
    ),
  tableTab: () =>
    sc(
      0.8,
      tableGrid(76, 40, 3, 2),
      box(78, 42, 52, 24, "accent", 2, {
        opacity: [
          [0, 0.3],
          [1, 0.3],
        ],
        x: [
          [0, 0],
          [0.2, 0],
          [0.3, 56],
          [0.46, 56],
          [0.56, 112],
          [0.72, 112],
          [0.8, 0],
          [1, 0],
        ],
        y: [
          [0, 0],
          [0.72, 0],
          [0.8, 56],
          [0.95, 56],
          [0.98, 0],
          [1, 0],
        ],
      }),
      group(
        { opacity: shownFrom(0.78) },
        frame(76, 96, 168, 28, "ink", 0),
        line("M132 96V124M188 96V124", "ink", 1.2),
      ),
    ),
  tableResize: () =>
    sc(
      0.76,
      frame(60, 44, 200, 90, "ink", 0),
      line("M60 74H260M60 104H260M200 44V134", "ink", 1.2),
      line("M120 44V134", "accent", 3, { x: movedTo(40, 0.22, 0.68) }),
    ),
  tableFill: () =>
    sc(
      0.8,
      box(60, 78, 200, 28, "mark", 0, { opacity: shownFrom(0.3) }),
      box(60, 50, 66, 84, "green", 0, {
        opacity: [
          [0, 0],
          [0.6, 0],
          [0.64, 0.4],
          [1, 0.4],
        ],
      }),
      box(60, 78, 66, 28, "mark", 0, { opacity: shownFrom(0.3) }),
      frame(60, 50, 200, 84, "ink", 0),
      line("M60 78H260M60 106H260M126 50V134M193 50V134", "ink", 1.2),
      icon("bucket", 160, 26, "accent", 28),
      taps(160, 26, [0.24, 0.56]),
    ),
  tapeFill: () =>
    sc(
      0.76,
      ruledPaper(),
      word(84, 74, 150, 31, 10),
      word(84, 106, 140, 32, 10),
      line(
        "M160 34C222 34 252 60 252 88C252 118 220 140 160 140C100 140 68 118 68 88C68 60 98 34 158 34",
        "blue",
        18,
        {
          draw: drawnBetween(0.05, 0.42),
          opacity: shownUntil(0.6),
        },
      ),
      holdRing(158, 34, 0.44, 0.6),
      {
        kind: "path",
        d: "M160 25C230 25 261 56 261 88C261 122 228 149 160 149C92 149 59 122 59 88C59 56 90 25 160 25Z",
        tone: "blue",
        fill: true,
        motion: { opacity: shownFrom(0.6) },
      },
    ),
  tapeEye: () =>
    sc(
      0.5,
      ruledPaper(),
      [66, 98, 130].map((y, i) =>
        box(50 + i * 26, y, 170, 22, "blue", 3, {
          opacity: [
            [0, 1],
            [0.34, 1],
            [0.38, 0.14],
            [0.7, 0.14],
            [0.74, 1],
            [1, 1],
          ],
        }),
      ),
      [66, 98, 130].map((y, i) => word(58 + i * 26, y + 18, 150, 61 + i, 10)),
      icon("eye", 160, 28, "accent", 32),
      taps(160, 28, [0.32, 0.68]),
    ),
  tapeMagnet: () =>
    sc(
      0.78,
      printed(PRINT),
      line("M36 44L290 136", "blue", 18, {
        draw: drawnBetween(0.08, 0.4),
        opacity: shownUntil(0.46),
      }),
      [
        [32, 34, 262],
        [32, 64, 262],
        [32, 94, 262],
        [32, 124, 262],
      ].map(([x, y, w], i) => box(x, y, w, 16, "blue", 2, { opacity: shownFrom(0.48 + i * 0.05) })),
    ),
  tapeExport: () =>
    sc(
      0.8,
      desk(),
      box(40, 24, 104, 132, "page", 3),
      word(52, 66, 78, 3, 9),
      box(50, 80, 86, 16, "blue", 2),
      word(52, 124, 74, 4, 9),
      { kind: "path", d: "M152 90H176M168 82l8 8l-8 8", tone: "accent", width: 2.4 },
      group(
        { opacity: shownFrom(0.4) },
        box(186, 24, 104, 132, "page", 3),
        word(198, 66, 78, 3, 9),
        word(198, 94, 82, 5, 9),
        word(198, 124, 74, 4, 9),
      ),
    ),
  askSelection: () =>
    sc(
      0.78,
      ruledPaper(),
      ink(handwrite("krebs cycle", 86, 126, 112, 14)),
      line(
        "M70 96C110 80 190 82 214 100C232 124 204 146 150 146C96 148 58 128 70 96",
        "accent",
        2.2,
        { draw: drawnBetween(0.05, 0.34), opacity: shownFrom(0.05) },
      ),
      icon("speech", 244, 54, "accent", 58, {
        opacity: shownFrom(0.44),
        scale: movedTo(1, 0.44, 0.58, 0.6),
      }),
    ),
  laser: () =>
    sc(0.6, printed(PRINT), {
      kind: "path",
      d: "M50 150C120 60 180 150 280 50",
      tone: "red",
      width: 4,
      pen: [0.08, 0.72],
      rider: "finger",
      motion: {
        draw: drawnBetween(0.08, 0.72),
        opacity: [
          [0, 0],
          [0.08, 0],
          [0.1, 1],
          [0.72, 1],
          [0.92, 0],
          [1, 0],
        ],
      },
    }),
  copyHighlighted: () =>
    sc(
      0.78,
      printed(PRINT),
      box(32, 62, 262, 20, "mark", 2),
      group(
        {
          x: movedTo(96, 0.34, 0.68),
          y: movedTo(74, 0.34, 0.68),
          scale: movedTo(0.15, 0.34, 0.68, 1),
          opacity: shownFrom(0.34),
        },
        box(32, 66, 262, 11, "ink", 3),
      ),
      frame(232, 124, 54, 44, "accent", 6),
    ),
  pasteTranscript: () =>
    sc(
      0.82,
      Array.from({ length: 11 }, (_, i): SceneShape =>
        box(66 + i * 18, 72 - (i % 3) * 10, 8, 36 + (i % 3) * 20, "accent", 4, {
          opacity: shownUntil(0.46),
        }),
      ),
      textBars(66, 56, 4, 190).map((s, i) => ({
        ...s,
        motion: { opacity: shownFrom(0.48 + i * 0.07) },
      })),
    ),
  homePreview: () =>
    sc(
      0.72,
      desk(),
      box(30, 30, 76, 110, "blue", 5),
      box(120, 30, 76, 110, "red", 5, { opacity: shownUntil(0.4) }),
      taps(68, 86, [0.22]),
      group(
        { x: movedTo(0, 0.28, 0.5, 170), opacity: shownFrom(0.28) },
        box(190, 10, 120, 160, "page", 8),
        [0, 1].map((i) => frame(214, 22 + i * 72, 72, 62, "soft", 2)),
        word(222, 56, 54, 3, 7),
        word(222, 128, 50, 4, 7),
      ),
    ),
  homeDrag: () =>
    sc(
      0.56,
      desk(),
      box(46, 40, 74, 100, "green", 5, {
        x: movedTo(150, 0.26, 0.64),
        y: movedTo(10, 0.26, 0.64),
        scale: movedTo(0.34, 0.5, 0.68, 1),
        opacity: shownUntil(0.68),
      }),
      icon("folder", 230, 92, "accent", 92, {
        scale: [
          [0, 1],
          [0.66, 1],
          [0.72, 1.14],
          [0.8, 1],
          [1, 1],
        ],
      }),
    ),
  folderColour: () =>
    sc(
      0.8,
      desk(),
      icon("folder", 160, 90, "soft", 104, { opacity: shownUntil(0.5) }),
      {
        kind: "path",
        d: "M116 66h28l10 14h50v56H116z",
        tone: "green",
        fill: true,
        motion: { opacity: shownFrom(0.52) },
      },
      icon("star", 164, 106, "page", 26, { opacity: shownFrom(0.62) }),
    ),
  foldNote: () =>
    sc(
      0.5,
      ruledPaper(),
      group(
        {
          scale: [
            [0, 1],
            [0.2, 1],
            [0.4, 0.26],
            [0.66, 0.26],
            [0.84, 1],
            [1, 1],
          ],
        },
        box(100, 40, 120, 104, "mark", 5),
        word(114, 80, 90, 66, 9),
        word(114, 110, 80, 67, 9),
      ),
      taps(160, 92, [0.14, 0.62]),
    ),
  pageTab: () =>
    sc(
      0.76,
      desk(),
      box(80, 16, 150, 150, "page", 3),
      box(226, 50, 34, 26, "red", 4, { opacity: shownFrom(0.28), x: movedTo(0, 0.28, 0.42, -26) }),
      taps(244, 62, [0.58]),
      word(96, 92, 110, 68, 11, { opacity: shownUntil(0.64) }),
      word(96, 92, 90, 69, 11, { opacity: shownFrom(0.66) }),
      word(96, 124, 104, 70, 11, { opacity: shownFrom(0.66) }),
    ),
  contentsHeading: () =>
    sc(
      0.8,
      ruledPaper(),
      word(30, 74, 130, 71, 15),
      frame(22, 42, 148, 44, "accent", 6, { opacity: between(0.08, 0.5) }, true),
      box(196, 20, 108, 140, "desk", 8),
      typed("Cell biology", 208, 37, 70, "print"),
      typed("The nucleus", 208, 59, 80, "accent", {
        opacity: shownFrom(0.52),
        x: movedTo(0, 0.52, 0.66, -60),
      }),
      typed("Genetics", 208, 81, 60, "print"),
    ),
  inkTask: () =>
    sc(
      0.82,
      ruledPaper(),
      word(90, 106, 170, 72, 13),
      frame(52, 84, 24, 24, "ink", 5, {
        opacity: shownFrom(0.28),
        scale: movedTo(1, 0.28, 0.4, 0.5),
      }),
      taps(64, 96, [0.56]),
      icon("check", 64, 96, "accent", 24, { opacity: shownFrom(0.62) }),
    ),
  linkTo: () =>
    sc(
      0.82,
      ruledPaper(),
      word(70, 106, 180, 73, 13),
      line("M70 114H250", "accent", 2.4, {
        draw: drawnBetween(0.14, 0.4),
        opacity: shownFrom(0.14),
      }),
      icon("link", 268, 92, "accent", 26, { opacity: shownFrom(0.4) }),
      taps(160, 100, [0.52]),
      group(
        { opacity: shownFrom(0.6), scale: movedTo(1, 0.6, 0.72, 0.8) },
        box(90, 16, 140, 74, "page", 8),
        frame(90, 16, 140, 74, "accent", 8),
        word(104, 58, 104, 74, 9),
      ),
    ),
  embedPages: () =>
    sc(
      0.8,
      textBars(40, 24, 2, 230),
      group(
        { opacity: shownFrom(0.28), y: movedTo(0, 0.28, 0.52, -30) },
        box(90, 62, 140, 92, "page", 3),
        frame(90, 62, 140, 92, "soft", 3),
        word(104, 100, 106, 75, 10),
        word(104, 132, 90, 76, 10),
      ),
    ),
  copyPageLink: () =>
    sc(
      0.76,
      desk(),
      box(30, 26, 100, 130, "page", 3),
      word(42, 76, 74, 77, 9),
      box(190, 26, 100, 130, "page", 3),
      textBars(202, 48, 2, 76),
      icon("link", 80, 110, "accent", 34, {
        x: movedTo(160, 0.22, 0.66),
        y: movedTo(0, 0.22, 0.66),
      }),
    ),
  spotLink: () =>
    sc(
      0.8,
      desk(),
      box(24, 26, 92, 130, "page", 3),
      textBars(36, 60, 3, 68),
      icon("link", 70, 81, "accent", 26, { opacity: shownUntil(0.5) }),
      taps(70, 81, [0.24]),
      box(170, 16, 124, 150, "page", 3),
      word(196, 100, 72, 77, 11),
      frame(186, 76, 92, 38, "accent", 6, { opacity: shownFrom(0.5) }),
    ),
  noteLasso: () =>
    sc(
      0.8,
      desk(),
      box(40, 8, 240, 164, "page", 8),
      typed("Cell biology", 56, 18, 86, "ink"),
      frame(52, 42, 216, 118, "soft", 6, undefined, true),
      // A loop round the cell picks it, and it is carried across.
      group(
        { x: movedTo(84, 0.5, 0.74) },
        ink(ellipsePath(110, 100, 32, 22)),
        dot(116, 102, 7, "ink"),
        group({ opacity: shownFrom(0.4) }, selection(70, 70, 80, 60)),
      ),
      {
        kind: "path",
        d: ellipsePath(110, 100, 46, 36),
        tone: "accent",
        width: 2,
        dashed: true,
        pen: [0.08, 0.36],
        motion: { opacity: between(0.08, 0.38) },
      },
    ),
  noteContents: () =>
    sc(
      0.46,
      desk(),
      box(40, 8, 240, 164, "page", 8),
      icon("list", 60, 26, "accent", 18),
      taps(60, 26, [0.12]),
      group(
        { opacity: shownUntil(0.62) },
        typed("Cells", 60, 44, 40, "ink"),
        textBars(60, 64, 6, 200),
      ),
      group(
        { opacity: shownFrom(0.64) },
        typed("Mitosis", 60, 44, 56, "ink"),
        textBars(60, 64, 6, 200),
      ),
      group(
        { opacity: between(0.18, 0.62) },
        box(48, 42, 98, 98, "page", 8),
        frame(48, 42, 98, 98, "soft", 8),
        box(54, 49, 86, 20, "desk", 5),
        typed("Cells", 62, 52, 34, "accent"),
        typed("Nucleus", 72, 74, 48, "print"),
        typed("Mitosis", 62, 96, 46, "print"),
        typed("Osmosis", 62, 118, 50, "print"),
      ),
      taps(86, 102, [0.54]),
    ),
  noteFind: () =>
    sc(
      0.5,
      desk(),
      box(40, 8, 240, 164, "page", 8),
      box(150, 16, 118, 24, "desk", 8),
      typed("cell", 162, 20, 24, "ink", { opacity: shownFrom(0.1) }),
      [58, 90, 122].flatMap((y, i) => [
        box(54 + i * 30, y - 3, 34, 19, "mark", 3, { opacity: shownFrom(0.16) }),
        typed("cell", 59 + i * 30, y, 24, "ink", { opacity: shownUntil(0.66) }),
        typed("cells", 58 + i * 30, y, 27, "accent", { opacity: shownFrom(0.68) }),
        typed("divides here", 96 + i * 30, y, 76, "print"),
      ]),
      group(
        { opacity: shownFrom(0.34) },
        box(150, 144, 118, 22, "accent", 7),
        typed("Replace all", 176, 147, 66, "page"),
      ),
      taps(209, 155, [0.6]),
    ),
  noteMove: () =>
    sc(
      0.84,
      desk(),
      box(40, 16, 240, 148, "page", 8),
      group(
        { y: movedTo(-44, 0.4, 0.6) },
        dot(66, 88, 4, "print"),
        typed("Draw a cell", 80, 80, 70, "ink"),
      ),
      group(
        { y: movedTo(-44, 0.46, 0.66) },
        dot(66, 110, 4, "print"),
        typed("Learn the words", 80, 102, 96, "ink"),
      ),
      // What is held rides over the lines that make room.
      group(
        { y: movedTo(44, 0.3, 0.62) },
        box(54, 30, 200, 44, "page", 6),
        frame(54, 30, 200, 44, "soft", 6, { opacity: between(0.28, 0.66) }),
        dot(66, 44, 4, "accent"),
        typed("Read chapter 3", 80, 36, 90, "ink"),
        dot(86, 66, 3, "print"),
        typed("Pages 40 to 52", 98, 58, 84, "print"),
      ),
      holdRing(66, 44, 0.08, 0.28),
    ),
  addCover: () =>
    sc(
      0.84,
      desk(),
      box(112, 18, 100, 140, "page", 3),
      typed("Lecture 1", 124, 32, 56, "ink"),
      textBars(124, 54, 7, 76),
      group(
        { opacity: shownUntil(0.46) },
        box(196, 40, 100, 30, "page", 8),
        frame(196, 40, 100, 30, "soft", 8),
        typed("Add cover", 214, 47, 60, "accent"),
      ),
      taps(246, 55, [0.34]),
      group(
        { opacity: shownFrom(0.48), x: movedTo(0, 0.48, 0.72, -90) },
        box(112, 18, 100, 140, "blue", 4),
        box(128, 44, 68, 30, "page", 4),
        typed("Biology", 138, 51, 48, "ink"),
        line("M122 18V158", "page", 1.5),
      ),
    ),
  pdfPick: () =>
    sc(
      0.76,
      desk(),
      [0, 1, 2, 3].flatMap((i) => [
        box(20 + i * 72, 44, 62, 86, "page", 3),
        ...textBars(28 + i * 72, 58, 5, 44),
      ]),
      // Tapped third, first, fourth: each wears its place in the order.
      (
        [
          [2, 0.16, "1"],
          [0, 0.34, "2"],
          [3, 0.52, "3"],
        ] as const
      ).flatMap(([i, at, place]) => [
        taps(51 + i * 72, 90, [at]),
        frame(20 + i * 72, 44, 62, 86, "accent", 3, { opacity: shownFrom(at + 0.02) }),
        dot(74 + i * 72, 52, 10, "accent", { opacity: shownFrom(at + 0.02) }),
        typed(place, 71 + i * 72, 47, 6, "page", { opacity: shownFrom(at + 0.02) }),
      ]),
    ),
  fingerTaps: () =>
    sc(
      0.72,
      ruledPaper(),
      ink(scrawl(40, 78, 170, 3), { opacity: shownUntil(0.8) }),
      taps(130, 122, [0.2]),
      taps(168, 112, [0.2]),
      // The tap takes the eraser in hand.
      box(236, 20, 56, 96, "page", 12),
      frame(236, 20, 56, 96, "soft", 12),
      box(246, 28, 36, 36, "accent", 8, { opacity: shownUntil(0.26) }),
      box(246, 72, 36, 36, "accent", 8, { opacity: shownFrom(0.28) }),
      icon("penTool", 264, 46, "print", 20),
      icon("eraserTool", 264, 90, "print", 20),
    ),
  colourOrder: () =>
    sc(
      0.84,
      box(50, 56, 220, 56, "desk", 28),
      swatch(90, 84, "ink"),
      swatch(137, 84, "blue", { x: movedTo(47, 0.4, 0.56) }),
      swatch(184, 84, "green", { x: movedTo(47, 0.32, 0.48) }),
      holdRing(231, 84, 0.08, 0.24),
      swatch(231, 84, "red", {
        x: movedTo(-94, 0.28, 0.6),
        scale: [
          [0, 1],
          [0.24, 1],
          [0.3, 1.25],
          [0.58, 1.25],
          [0.66, 1],
          [1, 1],
        ],
      }),
    ),
  pdfLinks: () =>
    sc(
      0.76,
      printed(PRINT.slice(0, 2)),
      printed(PRINT.slice(2)).map((s) => ({ ...s, motion: { opacity: shownUntil(0.4) } })),
      box(252, 96, 44, 24, "red", 4),
      taps(274, 108, [0.3]),
      group({ opacity: shownFrom(0.42) }, tableGrid(40, 92, 3, 2, 60, 30)),
    ),
  learnWriting: () =>
    sc(
      0.8,
      ruledPaper().slice(0, 2),
      line(scrawl(50, 74, 220, 78, 13), "soft", 2.2),
      {
        kind: "path",
        d: scrawl(50, 106, 220, 78, 13),
        tone: "ink",
        width: 2.6,
        pen: [0.08, 0.6],
        motion: { draw: drawnBetween(0.08, 0.6), opacity: shownFrom(0.08) },
      },
      box(50, 138, 220, 12, "desk", 6),
      box(50, 138, 220, 12, "accent", 6, {
        opacity: [
          [0, 0.2],
          [0.6, 0.2],
          [0.82, 1],
          [0.95, 1],
          [0.98, 0.2],
          [1, 0.2],
        ],
      }),
    ),
  margins: () =>
    sc(
      0.8,
      desk(),
      group(
        { x: movedTo(-54, 0.2, 0.46) },
        box(84, 26, 152, 128, "page", 3),
        printed([
          [52, [40, 34, 46]],
          [82, [52, 30, 34]],
          [112, [32, 44, 40]],
        ]).map((s) => ({ ...s, x: (s as { x: number }).x + 66 }) as SceneShape),
      ),
      box(182, 26, 92, 128, "page", 3, { opacity: shownFrom(0.34) }),
      written(scrawl(192, 90, 72, 79, 11), 0.5, 0.82),
    ),
  joinedPages: () =>
    sc(
      0.8,
      desk(),
      box(30, 30, 126, 120, "page", 0, { x: movedTo(4, 0.14, 0.38) }),
      box(164, 30, 126, 120, "page", 0, { x: movedTo(-4, 0.14, 0.38) }),
      {
        kind: "path",
        d: "M60 100C110 70 190 130 262 84",
        tone: "ink",
        width: 2.8,
        pen: [0.44, 0.82],
        motion: { draw: drawnBetween(0.44, 0.82), opacity: shownFrom(0.44) },
      },
    ),
  twoPages: () =>
    sc(
      0.8,
      desk(),
      box(62, 14, 94, 122, "page", 2, { x: movedTo(49, 0.14, 0.4) }),
      box(162, 14, 94, 122, "page", 2, { opacity: shownFrom(0.4) }),
      box(62, 146, 94, 30, "page", 2, { opacity: shownFrom(0.5) }),
      box(162, 146, 94, 30, "page", 2, { opacity: shownFrom(0.5) }),
    ),
  pageGrid: () =>
    sc(
      0.8,
      desk(),
      Array.from({ length: 8 }, (_, i): SceneShape =>
        box(40 + (i % 4) * 62, 18 + Math.floor(i / 4) * 78, 50, 68, "page", 3),
      ),
      [0, 2, 5].map((i, n) =>
        dot(82 + (i % 4) * 62, 26 + Math.floor(i / 4) * 78, 8, "accent", {
          opacity: shownFrom(0.3 + n * 0.14),
        }),
      ),
      [0, 2, 5].map((i, n) =>
        taps(65 + (i % 4) * 62, 52 + Math.floor(i / 4) * 78, [0.28 + n * 0.14]),
      ),
    ),
  moveToNotebook: () =>
    sc(
      0.5,
      desk(),
      box(226, 44, 66, 92, "green", 5),
      miniPage(40, 46, {
        x: movedTo(190, 0.24, 0.66),
        y: movedTo(0, 0.24, 0.66),
        scale: movedTo(0.4, 0.46, 0.68, 1),
        opacity: shownUntil(0.68),
      }),
    ),
  saveTemplate: () =>
    sc(
      0.8,
      desk(),
      [0, 1, 2].map((i) => box(214 + i * 8, 62 - i * 6, 58, 76, "page", 3)),
      group(
        {
          x: movedTo(136, 0.24, 0.66),
          y: movedTo(0, 0.24, 0.66),
          scale: movedTo(0.42, 0.24, 0.66, 1),
          opacity: shownUntil(0.68),
        },
        box(50, 16, 112, 148, "page", 3),
        [60, 90, 120].map((y) => line(`M58 ${y}H154`, "rule", 1.5)),
      ),
    ),
  designPaper: () =>
    sc(
      0.82,
      desk(),
      box(90, 12, 140, 156, "page", 3),
      box(90, 12, 140, 156, "mark", 3, {
        opacity: [
          [0, 0],
          [0.6, 0],
          [0.72, 0.28],
          [0.94, 0.28],
          [0.97, 0],
          [1, 0],
        ],
      }),
      [44, 72, 100, 128, 156].map((y, i) =>
        line(`M90 ${y}H230`, "blue", 1.2, { opacity: shownFrom(0.1 + i * 0.08) }),
      ),
      line("M120 12V168", "red", 1.2, { opacity: shownFrom(0.52) }),
    ),
  newBoard: () =>
    sc(
      0.8,
      desk(),
      group({ scale: movedTo(1.6, 0.4, 0.78, 1) }, box(110, 50, 100, 80, "page", 3)),
      written(scrawl(122, 96, 80, 80, 10), 0.08, 0.4),
    ),
  boardsInFile: () =>
    sc(
      0.5,
      desk(),
      box(8, 8, 64, 164, "page", 8),
      frame(8, 8, 64, 164, "soft", 8),
      // Three boards in the sidebar, a fourth added by the +.
      [0, 1, 2].map((i) => frame(16, 18 + i * 38, 48, 30, "soft", 4)),
      frame(16, 132, 48, 30, "soft", 4, { opacity: shownFrom(0.7) }),
      line("M28 33h24M40 26v14", "soft", 1.5),
      line("M24 62h32M24 70h22", "soft", 1.5),
      dot(40, 109, 8, "soft"),
      line("M40 140v14M33 147h14", "accent", 2, { opacity: shownUntil(0.7) }),
      frame(16, 18, 48, 30, "accent", 4, { opacity: shownUntil(0.32) }),
      frame(16, 56, 48, 30, "accent", 4, { opacity: between(0.32, 0.68) }),
      frame(16, 132, 48, 30, "accent", 4, { opacity: shownFrom(0.7) }),
      taps(40, 71, [0.3]),
      taps(40, 147, [0.68]),
      box(82, 8, 230, 164, "page", 8),
      // Board 1: a mind map.
      group(
        { opacity: shownUntil(0.32) },
        line("M197 90L130 46M197 90L268 46M197 90L140 140M197 90L262 140", "soft", 1.5),
        ink(ellipsePath(197, 90, 34, 20)),
        ink(scrawl(178, 95, 40, 3, 10)),
        ink(ellipsePath(130, 46, 24, 14)),
        ink(ellipsePath(268, 46, 24, 14)),
        ink(ellipsePath(140, 140, 24, 14)),
        ink(ellipsePath(262, 140, 24, 14)),
      ),
      // Board 2: notes.
      group(
        { opacity: between(0.32, 0.68) },
        word(100, 46, 150, 21, 13),
        word(100, 78, 180, 22, 13),
        word(100, 110, 120, 23, 13),
      ),
      // Board 3: new and empty, then written on.
      written(scrawl(110, 70, 140, 24, 14), 0.76, 0.94),
    ),
  boardLayers: () =>
    sc(
      0.6,
      desk(),
      box(12, 12, 200, 156, "page", 6),
      // The cell, on the locked bottom layer.
      ink(ellipsePath(108, 92, 70, 46)),
      ink(ellipsePath(112, 92, 18, 13)),
      // Its labels, on the layer written on.
      word(28, 30, 40, 31),
      word(150, 40, 44, 32),
      // The answers, on the top layer, hidden with its eye.
      group({ opacity: shownUntil(0.5) }, word(120, 148, 60, 33), word(26, 146, 46, 34)),
      // The layers panel, top layer first.
      box(220, 22, 90, 104, "page", 6),
      frame(220, 22, 90, 104, "soft", 6),
      frame(226, 30, 78, 26, "soft", 4),
      frame(226, 62, 78, 26, "accent", 4),
      frame(226, 94, 78, 26, "soft", 4),
      line("M232 43h26", "soft", 1.5),
      line("M232 75h26", "accent", 1.5),
      line("M232 107h26", "soft", 1.5),
      icon("eye", 282, 36, "soft", 14, { opacity: shownUntil(0.5) }),
      group(
        { opacity: shownFrom(0.5) },
        icon("eye", 282, 36, "soft", 14),
        line("M283 37l12 12", "soft", 1.5),
      ),
      icon("eye", 282, 68, "accent", 14),
      icon("lock", 264, 100, "soft", 14),
      icon("eye", 282, 100, "soft", 14),
      taps(289, 43, [0.46]),
    ),
  frameEmbed: () =>
    sc(
      0.9,
      desk(),
      box(8, 8, 148, 164, "page", 8),
      line("M62 66L112 134", "soft", 1.5),
      ink(ellipsePath(62, 66, 34, 20)),
      ink(scrawl(42, 71, 40, 5, 10)),
      ink(ellipsePath(112, 134, 30, 18)),
      ink(scrawl(96, 139, 32, 6, 9)),
      {
        kind: "path",
        d: ellipsePath(62, 64, 50, 36),
        tone: "accent",
        width: 1.8,
        dashed: true,
        pen: [0.06, 0.3],
        motion: { draw: drawnBetween(0.06, 0.3), opacity: between(0.06, 0.4) },
      },
      frame(14, 28, 98, 72, "accent", 6, { opacity: shownFrom(0.4) }),
      typed("Krebs cycle", 16, 14, 64, "accent", { opacity: shownFrom(0.4) }),
      icon("link", 62, 64, "accent", 22, {
        opacity: between(0.44, 0.62),
        x: movedTo(178, 0.46, 0.62),
        y: movedTo(-30, 0.46, 0.62),
      }),
      box(166, 8, 146, 164, "page", 8),
      typed("Respiration", 180, 18, 70, "ink"),
      typed("![[Mind map#Krebs cycle]]", 180, 40, 118, "print", { opacity: between(0.6, 0.64) }),
      frame(180, 64, 118, 86, "soft", 6, { opacity: shownFrom(0.64) }),
      group(
        { opacity: shownFrom(0.64), scale: movedTo(1, 0.64, 0.76, 0.9) },
        ink(ellipsePath(239, 107, 44, 26)),
        ink(scrawl(213, 113, 52, 5, 13)),
      ),
    ),
  markdownText: () =>
    sc(
      0.9,
      box(0, 0, 320, 180, "page", 0),
      frame(36, 22, 248, 138, "accent", 6, { opacity: shownUntil(0.56) }),
      typed("# Mitosis", 50, 36, 56, "print", { opacity: between(0.04, 0.56) }),
      typed("**Prophase**: chromosomes", 50, 64, 152, "print", { opacity: between(0.18, 0.56) }),
      typed("- [ ] Learn the phases", 50, 92, 132, "print", { opacity: between(0.32, 0.56) }),
      typed("- [ ] Draw the spindle", 50, 120, 128, "print", { opacity: between(0.44, 0.56) }),
      {
        kind: "text",
        x: 50,
        y: 52,
        text: "Mitosis",
        size: 22,
        fit: 82,
        face: "typed",
        tone: "ink",
        motion: { opacity: shownFrom(0.58) },
      },
      typed("Prophase", 50, 68, 62, "ink", { opacity: shownFrom(0.58) }),
      typed("Prophase", 50.6, 68, 62, "ink", { opacity: shownFrom(0.58) }),
      typed(": chromosomes", 114, 68, 84, "print", { opacity: shownFrom(0.58) }),
      frame(52, 94, 13, 13, "ink", 3, { opacity: shownFrom(0.58) }),
      typed("Learn the phases", 74, 94, 104, "print", { opacity: shownFrom(0.58) }),
      frame(52, 120, 13, 13, "ink", 3, { opacity: shownFrom(0.58) }),
      typed("Draw the spindle", 74, 120, 100, "print", { opacity: shownFrom(0.58) }),
      taps(58, 100, [0.76]),
      icon("check", 58, 100, "accent", 14, { opacity: shownFrom(0.78) }),
    ),
  penOnBar: () =>
    sc(
      0.62,
      desk(),
      box(24, 12, 272, 36, "page", 18),
      frame(24, 12, 272, 36, "soft", 18),
      icon("lasso", 50, 30, "print", 18),
      box(73, 19, 22, 22, "soft", 6),
      icon("penTool", 84, 30, "accent", 18),
      icon("eraserTool", 118, 30, "print", 18),
      icon("type", 152, 30, "print", 18),
      icon("shapes", 186, 30, "print", 18),
      // The highlighter in hand, added as a button of its own.
      penButton("highlighter", 222, 30, "mark", {
        opacity: shownFrom(0.36),
        scale: movedTo(1, 0.36, 0.46, 0.4),
      }),
      // A saved pen pinned from Saved pens.
      penButton("ball", 260, 30, "red", {
        opacity: shownFrom(0.78),
        scale: movedTo(1, 0.78, 0.88, 0.4),
      }),
      // The pen's menu: Add to toolbar.
      group(
        { opacity: between(0.04, 0.36) },
        box(40, 56, 170, 106, "page", 10),
        frame(40, 56, 170, 106, "soft", 10),
        typed("Ball pen", 56, 68, 50, "print"),
        typed("Highlighter", 56, 92, 66, "accent"),
        line("M52 122H198", "soft", 1),
        icon("pin", 62, 140, "print", 14),
        typed("Add to toolbar", 76, 133, 86, "ink"),
      ),
      taps(110, 140, [0.3]),
      // Saved pens: the pin at the end of a row.
      group(
        { opacity: between(0.44, 0.78) },
        box(90, 56, 200, 106, "page", 10),
        frame(90, 56, 200, 106, "soft", 10),
        typed("Saved pens", 104, 64, 64, "print"),
        [0, 1, 2].flatMap((i): SceneShape[] => [
          dot(112, 96 + i * 22, 7, (["ink", "red", "blue"] as const)[i]),
          typed(["Fine black", "Red 0.5", "Blue 0.7"][i], 128, 89 + i * 22, 60, "print"),
          icon("pin", 270, 96 + i * 22, "print", 13),
        ]),
        icon("pin", 270, 118, "accent", 13, { opacity: shownFrom(0.73) }),
      ),
      taps(270, 118, [0.72]),
    ),
  onlineTranscribe: () =>
    sc(
      0.9,
      desk(),
      // Settings: Transcribe recordings with › Groq.
      group(
        { opacity: between(0.02, 0.36) },
        box(20, 30, 280, 46, "page", 10),
        typed("Transcribe recordings with", 34, 40, 150, "print"),
        box(206, 40, 80, 26, "soft", 6),
        typed("Groq", 216, 44, 30, "ink"),
        icon("chevronDown", 272, 53, "print", 12),
      ),
      taps(246, 53, [0.2]),
      // The recording, then its transcript with times.
      box(20, 18, 280, 40, "page", 20, { opacity: shownFrom(0.38) }),
      icon("audioLines", 44, 38, "accent", 18, { opacity: shownFrom(0.38) }),
      line("M64 38H200", "soft", 3, { opacity: shownFrom(0.38) }),
      box(212, 26, 76, 24, "soft", 12, { opacity: shownFrom(0.38) }),
      typed("Transcribe", 220, 29, 60, "ink", { opacity: shownFrom(0.38) }),
      taps(250, 38, [0.5]),
      box(20, 70, 280, 98, "page", 10, { opacity: shownFrom(0.54) }),
      [0, 1, 2].flatMap((i): SceneShape[] => {
        const at = 0.58 + i * 0.1;
        return [
          typed(["0:00", "0:14", "0:31"][i], 32, 80 + i * 28, 26, "accent", {
            opacity: shownFrom(at),
          }),
          typed(NOTES[i], 66, 80 + i * 28, 170 - i * 20, "print", { opacity: shownFrom(at) }),
        ];
      }),
    ),
  tryGesture: () =>
    sc(
      0.86,
      desk(),
      // The tip, and its Try it.
      group(
        { opacity: between(0.02, 0.3) },
        box(60, 20, 200, 140, "page", 12),
        box(76, 32, 168, 70, "desk", 8),
        word(96, 58, 100, 31, 11),
        line(zigzag(96, 50, 70, 8, 100), "ink", 2),
        typed("Scribble to erase", 76, 110, 104, "ink"),
        box(176, 132, 68, 22, "accent", 11),
        typed("Try it", 190, 135, 40, "page"),
      ),
      taps(210, 143, [0.24]),
      // The scratch page: a word scribbled away, and the check fills.
      box(20, 12, 280, 156, "page", 8, { opacity: shownFrom(0.3) }),
      word(44, 52, 120, 31, 13, { opacity: shownFrom(0.3) }),
      word(44, 90, 150, 32, 13, { opacity: between(0.3, 0.64) }),
      word(44, 128, 100, 33, 13, { opacity: shownFrom(0.3) }),
      {
        kind: "path",
        d: zigzag(44, 78, 100, 10, 150),
        tone: "ink",
        width: 2.4,
        pen: [0.38, 0.62],
        motion: { draw: drawnBetween(0.38, 0.62), opacity: between(0.38, 0.64) },
      },
      {
        kind: "circle",
        cx: 268,
        cy: 40,
        r: 14,
        tone: "soft",
        width: 2,
        motion: { opacity: between(0.3, 0.7) },
      },
      dot(268, 40, 15, "accent", { opacity: shownFrom(0.7), scale: movedTo(1, 0.7, 0.78, 0.5) }),
      icon("check", 268, 40, "page", 16, { opacity: shownFrom(0.7) }),
    ),
  dockColours: () =>
    sc(
      0.8,
      desk(),
      box(24, 12, 272, 36, "page", 18),
      frame(24, 12, 272, 36, "soft", 18),
      icon("lasso", 50, 30, "print", 18),
      box(73, 19, 22, 22, "soft", 6),
      icon("penTool", 84, 30, "accent", 18),
      icon("eraserTool", 118, 30, "print", 18),
      icon("type", 152, 30, "print", 18),
      icon("shapes", 186, 30, "print", 18),
      box(24, 58, 272, 36, "page", 18),
      frame(24, 58, 272, 36, "soft", 18),
      // Before: three widths and four colours.
      group(
        { opacity: shownUntil(0.4) },
        [0, 1, 2].map((i) => line(`M${44 + i * 30} 76h16`, "ink", 1.5 + i * 2)),
        (["ink", "red", "blue", "green"] as const).map((tone, i) => dot(150 + i * 30, 76, 9, tone)),
      ),
      // After: one width button and every colour.
      group(
        { opacity: shownFrom(0.44) },
        box(36, 66, 34, 20, "soft", 10),
        line("M45 76h16", "ink", 3.5),
        (["ink", "red", "blue", "green", "mark", "accent", "print"] as const).map((tone, i) =>
          dot(92 + i * 28, 76, 9, tone, {
            opacity: shownFrom(0.44 + i * 0.04),
            scale: movedTo(1, 0.44 + i * 0.04, 0.52 + i * 0.04, 0.4),
          }),
        ),
      ),
      word(40, 138, 180, 34, 13),
    ),
  widthPresets: () =>
    sc(
      0.86,
      desk(),
      box(40, 20, 240, 140, "page", 12),
      frame(40, 20, 240, 140, "soft", 12),
      // Three presets; the middle one is picked and changed.
      [0, 1, 2].map((i) => box(64 + i * 66, 36, 56, 40, "soft", 8)),
      frame(130, 36, 56, 40, "accent", 8, { opacity: shownFrom(0.18) }),
      taps(158, 56, [0.16]),
      line("M78 56h28", "ink", 2),
      line("M144 56h28", "ink", 4, { opacity: shownUntil(0.5) }),
      line("M144 56h28", "ink", 8, { opacity: shownFrom(0.5) }),
      line("M210 56h28", "ink", 7),
      // The slider moves; only the picked preset follows.
      line("M64 112H256", "soft", 4),
      dot(140, 112, 9, "accent", { x: movedTo(60, 0.26, 0.56) }),
      icon("rotateCcw", 256, 140, "print", 14),
    ),
  plainExport: () =>
    sc(
      0.8,
      box(0, 0, 320, 180, "page", 0),
      ruledPaper().map((s) => ({ ...s, motion: { opacity: shownUntil(0.5) } })),
      word(50, 74, 200, 81, 13),
      word(50, 106, 170, 82, 13),
    ),
  pictureExport: () =>
    sc(
      0.8,
      desk(),
      [-18, 0, 18].map((deg, i) =>
        group(
          { rotate: movedTo(deg, 0.26, 0.66), x: movedTo((i - 1) * 62, 0.26, 0.66) },
          box(122, 26, 76, 128, "page", 3),
          word(132, 86, 56, 83 + i, 8),
        ),
      ),
    ),
  pageNumbers: () =>
    sc(
      0.8,
      desk(),
      [0, 1, 2].map((i) => box(40 + i * 86, 22, 70, 136, "page", 3)),
      ["1", "2", "3"].map((n, i): SceneShape => ({
        kind: "text",
        x: 70 + i * 86,
        y: 150,
        text: n,
        size: 16,
        tone: "ink",
        motion: { opacity: shownFrom(0.26 + i * 0.12) },
      })),
      [0, 1, 2].map((i) =>
        box(50 + i * 86, 32, 50, 6, "accent", 3, { opacity: shownFrom(0.26 + i * 0.12) }),
      ),
    ),
  darkDesk: () =>
    sc(
      0.8,
      desk(),
      box(70, 12, 180, 156, "page", 3),
      box(70, 12, 180, 156, "ink", 3, { opacity: shownFrom(0.4) }),
      word(86, 84, 150, 84, 12, { opacity: shownUntil(0.42) }),
      line(scrawl(86, 84, 150, 84, 12), "page", 2.6, { opacity: shownFrom(0.42) }),
      line(scrawl(86, 118, 130, 85, 12), "page", 2.6, { opacity: shownFrom(0.42) }),
    ),
  readOnly: () =>
    sc(0.7, ruledPaper(), word(44, 106, 230, 86, 13), icon("lock", 160, 54, "accent", 46), {
      kind: "path",
      d: "M90 150L132 112",
      tone: "ink",
      width: 0,
      pen: [0.14, 0.5],
      motion: {
        opacity: [
          [0, 0],
          [1, 0],
        ],
      },
    }),
  dropPdf: () =>
    sc(
      0.8,
      desk(),
      box(60, 86, 200, 84, "page", 3),
      icon("file", 160, 34, "red", 52, { y: movedTo(68, 0.14, 0.46), opacity: shownUntil(0.5) }),
      [-1, 0, 1].map((n) =>
        group(
          { x: movedTo(n * 62, 0.5, 0.74), opacity: shownFrom(0.5) },
          box(136, 96, 48, 64, "desk", 3),
        ),
      ),
    ),
  graphPin: () =>
    sc(
      0.78,
      line(AXES, "soft", 1.5),
      line(CURVE, "blue", 2.8),
      holdRing(180, 76, 0.1, 0.34),
      dot(180, 76, 6, "accent", { opacity: shownFrom(0.34) }),
      group(
        { opacity: shownFrom(0.4) },
        box(192, 90, 62, 26, "page", 6),
        frame(192, 90, 62, 26, "accent", 6),
        { kind: "text", x: 202, y: 109, text: "1.2", size: 15, tone: "ink" },
      ),
    ),
  graphFit: () =>
    sc(
      0.78,
      line(AXES, "soft", 1.5),
      group(
        {
          x: [
            [0, 80],
            [0.34, 80],
            [0.6, 0],
            [0.94, 0],
            [0.98, 80],
            [1, 80],
          ],
          y: [
            [0, 60],
            [0.34, 60],
            [0.6, 0],
            [0.94, 0],
            [0.98, 60],
            [1, 60],
          ],
          scale: [
            [0, 0.5],
            [0.34, 0.5],
            [0.6, 1],
            [0.94, 1],
            [0.98, 0.5],
            [1, 0.5],
          ],
        },
        line(CURVE, "blue", 2.8),
      ),
      taps(160, 90, [0.16, 0.26]),
    ),
  sumGlow: () =>
    sc(
      0.8,
      ruledPaper(),
      { kind: "text", x: 34, y: 106, text: "3 × 4 =", size: 34, tone: "ink" },
      // The glow: the same ink in the accent, with a soft line under it.
      {
        kind: "text",
        x: 34,
        y: 106,
        text: "3 × 4 =",
        size: 34,
        tone: "accent",
        motion: { opacity: shownFrom(0.2) },
      },
      line("M34 116H150", "accent", 3, { opacity: shownFrom(0.2), draw: drawnBetween(0.2, 0.3) }),
      taps(92, 94, [0.4]),
      group(
        {
          opacity: between(0.46, 0.75),
          y: [
            [0, 8],
            [0.46, 8],
            [0.52, 0],
            [1, 0],
          ],
        },
        box(170, 44, 124, 98, "page", 12),
        frame(170, 44, 124, 98, "soft", 12),
        { kind: "text", x: 184, y: 70, text: "3 × 4", size: 16, tone: "print" },
        { kind: "text", x: 184, y: 98, text: "= 12", size: 24, tone: "ink" },
        box(184, 110, 60, 22, "accent", 11),
        typed("Write", 199, 115, 30, "page"),
      ),
      taps(214, 121, [0.72]),
      {
        kind: "text",
        x: 160,
        y: 106,
        text: "12",
        size: 34,
        tone: "ink",
        motion: { opacity: shownFrom(0.78) },
      },
    ),
  solveLetter: () =>
    sc(
      0.82,
      ruledPaper(),
      { kind: "text", x: 44, y: 76, text: "2x + 3 = 7", size: 30, tone: "ink" },
      {
        kind: "text",
        x: 44,
        y: 128,
        text: "x =",
        size: 30,
        tone: "ink",
        motion: { opacity: shownFrom(0.16) },
      },
      {
        kind: "text",
        x: 44,
        y: 128,
        text: "x =",
        size: 30,
        tone: "accent",
        motion: { opacity: between(0.32, 0.66) },
      },
      line("M44 138H92", "accent", 3, {
        opacity: between(0.32, 0.66),
        draw: drawnBetween(0.32, 0.4),
      }),
      taps(68, 118, [0.48]),
      group(
        { opacity: between(0.54, 0.7) },
        box(130, 100, 92, 40, "page", 12),
        frame(130, 100, 92, 40, "soft", 12),
        { kind: "text", x: 146, y: 127, text: "x = 2", size: 20, tone: "ink" },
      ),
      taps(176, 120, [0.64]),
      {
        kind: "text",
        x: 106,
        y: 128,
        text: "2",
        size: 30,
        tone: "ink",
        motion: { opacity: shownFrom(0.7) },
      },
    ),
  insertGraph: () =>
    sc(
      0.82,
      ruledPaper(),
      word(30, 62, 110, 41, 12),
      // The calculator's graph, with its Insert graph button.
      box(176, 14, 130, 132, "page", 10),
      frame(176, 14, 130, 132, "soft", 10),
      typed("y = x² − 2", 190, 22, 64, "print"),
      line("M190 98H292M241 108V44", "soft", 1.2),
      line("M200 46C216 112 266 112 282 46", "blue", 2.6, { draw: drawnBetween(0.04, 0.22) }),
      box(196, 116, 90, 22, "accent", 11),
      typed("Insert graph", 208, 121, 66, "page"),
      taps(241, 127, [0.34]),
      // Its copy lands on the page.
      group(
        {
          opacity: shownFrom(0.38),
          x: movedTo(-158, 0.4, 0.7),
          y: movedTo(40, 0.4, 0.7),
        },
        box(186, 38, 110, 76, "page", 6),
        frame(186, 38, 110, 76, "accent", 6),
        line("M190 98H292M241 108V44", "soft", 1.2),
        line("M200 46C216 112 266 112 282 46", "blue", 2.6),
      ),
    ),
  looks: () =>
    sc(
      0.5,
      desk(),
      // One tool bar, three looks.
      group(
        { opacity: shownUntil(0.28) },
        box(44, 46, 232, 40, "page", 20),
        frame(44, 46, 232, 40, "soft", 20),
        box(62, 54, 24, 24, "accent", 12),
        [1, 2, 3, 4].map((i) => box(66 + i * 42, 57, 18, 18, "soft", 5)),
      ),
      group(
        { opacity: between(0.33, 0.6) },
        box(48, 50, 232, 40, "ink", 0),
        box(44, 46, 232, 40, "page", 0),
        { kind: "rect", x: 44, y: 46, w: 232, h: 40, tone: "ink", width: 3 },
        box(62, 54, 24, 24, "mark", 0),
        { kind: "rect", x: 62, y: 54, w: 24, h: 24, tone: "ink", width: 3 },
        [1, 2, 3, 4].map((i) => box(66 + i * 42, 57, 18, 18, "ink", 0)),
      ),
      group(
        { opacity: between(0.65, 0.93) },
        box(44, 46, 232, 40, "page", 8),
        { kind: "rect", x: 44, y: 46, w: 232, h: 40, r: 8, tone: "ink", width: 1 },
        { kind: "rect", x: 62, y: 54, w: 24, h: 24, r: 4, tone: "ink", width: 1.5 },
        [0, 1, 2, 3, 4].map((i): SceneShape => ({
          kind: "circle",
          cx: 74 + i * 42 + (i === 0 ? 0 : 1),
          cy: 66,
          r: 7,
          tone: "ink",
          width: 1.2,
        })),
      ),
      // The chips that pick one.
      ...["Default", "Brutalist", "Line"].map((name, i): SceneShape[] => [
        box(52 + i * 76, 118, 66, 26, "page", 13),
        frame(52 + i * 76, 118, 66, 26, "soft", 13),
        {
          kind: "rect",
          x: 52 + i * 76,
          y: 118,
          w: 66,
          h: 26,
          r: 13,
          tone: "accent",
          width: 2.5,
          motion: { opacity: i === 0 ? shownUntil(0.28) : between(0.03 + i * 0.3, 0.3 + i * 0.3) },
        },
        typed(name, 62 + i * 76, 126, 46, "print"),
      ]),
      taps(161, 131, [0.31]),
      taps(237, 131, [0.63]),
    ),
  lassoTray: () =>
    sc(
      0.8,
      ruledPaper(),
      word(40, 132, 96, 23, 13),
      selection(32, 110, 112, 34),
      // The bar: colour, Copy, Duplicate, Delete, and the menu's dots.
      box(36, 70, 132, 30, "ink", 15),
      dot(54, 85, 6, "accent"),
      [0, 1].map((i) => box(71 + i * 24, 78, 14, 14, "soft", 4)),
      box(119, 78, 14, 14, "red", 4),
      [0, 1, 2].map((i) => dot(145 + i * 6, 85, 2, "page")),
      taps(151, 85, [0.24]),
      // The menu: a tray of four, then rows.
      group(
        {
          opacity: shownFrom(0.3),
          y: [
            [0, -8],
            [0.3, -8],
            [0.38, 0],
            [1, 0],
          ],
        },
        box(176, 30, 124, 128, "ink", 12),
        box(184, 38, 108, 44, "print", 9),
        [0, 1, 2, 3].flatMap((i): SceneShape[] => [
          box(193 + i * 26, 45, 12, 12, "page", 3, { opacity: shownFrom(0.36 + i * 0.05) }),
          box(191 + i * 26, 64, 16, 5, "soft", 2, { opacity: shownFrom(0.36 + i * 0.05) }),
        ]),
        [0, 1, 2].map((i) => box(190, 96 + i * 20, 70 - i * 14, 7, "soft", 3)),
      ),
      taps(199, 58, [0.72]),
    ),
  graphPopOut: () =>
    sc(
      0.8,
      ruledPaper(),
      word(40, 106, 120, 87, 13),
      group(
        { x: movedTo(60, 0.24, 0.64), y: movedTo(-38, 0.24, 0.64), scale: LIFT },
        box(150, 70, 120, 92, "page", 8),
        frame(150, 70, 120, 92, "soft", 8),
        line("M160 148H260M168 158V80", "soft", 1.2),
        line("M168 142C200 134 226 110 256 84", "blue", 2.4),
      ),
    ),
  basicCalc: () =>
    sc(
      0.5,
      Array.from({ length: 24 }, (_, i): SceneShape =>
        box(60 + (i % 6) * 34, 18 + Math.floor(i / 6) * 37, 28, 28, "desk", 5, {
          opacity: between(0, 0.42),
        }),
      ),
      Array.from({ length: 12 }, (_, i): SceneShape =>
        dot(70 + (i % 4) * 60, 34 + Math.floor(i / 4) * 56, 22, i % 4 === 3 ? "accent" : "desk", {
          opacity: shownFrom(0.48),
        }),
      ),
    ),
  spaceDrag: () =>
    sc(
      0.76,
      desk(),
      group(
        { x: movedTo(-70, 0.24, 0.7) },
        box(120, 10, 140, 116, "page", 3),
        word(136, 66, 104, 88, 11),
      ),
      keyCap(90, 134, 140, "Space"),
    ),
  altZoom: () =>
    sc(
      0.76,
      desk(),
      group(
        { scale: movedTo(1.5, 0.24, 0.7, 0.8) },
        box(110, 36, 100, 80, "page", 3),
        word(122, 82, 76, 89, 9),
      ),
      keyCap(132, 136, 56, "Alt"),
    ),
  shiftErase: () =>
    sc(
      0.76,
      ruledPaper().slice(0, 2),
      word(70, 74, 180, 90, 13, { opacity: shownUntil(0.56) }),
      {
        kind: "path",
        d: "M60 62H262",
        tone: "ink",
        width: 0,
        pen: [0.2, 0.56],
        motion: {
          opacity: [
            [0, 0],
            [1, 0],
          ],
        },
      },
      keyCap(126, 118, 68, "Shift"),
    ),
  shortcutSheet: () =>
    sc(
      0.8,
      Array.from({ length: 12 }, (_, i): SceneShape =>
        box(66 + (i % 4) * 50, 22 + Math.floor(i / 4) * 40, 40, 30, "desk", 6, {
          opacity: shownFrom(0.3 + i * 0.03),
        }),
      ),
      keyCap(140, 136, 40, "?"),
      taps(160, 154, [0.2]),
    ),
  // --- 3.0.0 ---------------------------------------------------------------
  textNote: () =>
    sc(
      0.9,
      desk(),
      box(40, 8, 240, 164, "page", 8),
      typed("Cell biology", 56, 18, 86, "ink", { opacity: shownFrom(0.04) }),
      typed("The cell is the unit of life.", 56, 40, 168, "print", { opacity: shownFrom(0.14) }),
      // The pen touches below: a handwriting section opens across the note.
      frame(52, 62, 216, 62, "soft", 6, { opacity: shownFrom(0.34) }, true),
      ink(ellipsePath(110, 93, 40, 22), { opacity: shownFrom(0.44) }),
      dot(116, 95, 7, "ink", { opacity: shownFrom(0.5) }),
      line("M124 92L170 86", "ink", 1.5, { opacity: shownFrom(0.54) }),
      written(handwrite("nucleus", 176, 92, 66, 11), 0.56, 0.72),
      typed("It holds the DNA.", 56, 134, 104, "print", { opacity: shownFrom(0.78) }),
    ),
  handwriteHere: () =>
    sc(
      0.88,
      desk(),
      box(30, 8, 260, 164, "page", 8),
      typed("Lecture 4", 46, 18, 64, "ink"),
      typed("Mitosis has four phases:", 46, 40, 146, "print"),
      // The command at the cursor, then a block for the pen.
      group(
        { opacity: between(0.06, 0.3) },
        box(80, 58, 160, 26, "soft", 8),
        icon("pen", 96, 71, "accent", 14),
        typed("Handwrite here", 108, 62, 92, "ink"),
      ),
      taps(160, 71, [0.26]),
      box(46, 62, 228, 82, "desk", 6, { opacity: shownFrom(0.32) }),
      frame(46, 62, 228, 82, "accent", 6, { opacity: shownFrom(0.32) }),
      written(handwrite("prophase", 62, 92, 80, 11), 0.38, 0.56),
      written(handwrite("anaphase", 62, 124, 80, 11), 0.6, 0.78),
      ink(ellipsePath(214, 102, 30, 22), { opacity: shownFrom(0.82) }),
      typed("Next: meiosis", 46, 152, 84, "print"),
    ),
  beautify: () =>
    sc(
      0.86,
      desk(),
      box(20, 12, 280, 156, "page", 8),
      group({ opacity: shownFrom(0.58) }, line("M36 60H284M36 96H284M36 132H284", "rule", 1)),
      // Uneven lines, lassoed, then written again neater in the same hand.
      group(
        { opacity: shownUntil(0.56) },
        group(
          {
            rotate: [
              [0, -4],
              [1, -4],
            ],
          },
          ink(handwrite("the cell cycle", 46, 58, 120, 13)),
        ),
        group(
          {
            rotate: [
              [0, 3],
              [1, 3],
            ],
          },
          ink(handwrite("cells divide by mitosis", 36, 98, 220, 11)),
        ),
        group(
          {
            rotate: [
              [0, -2],
              [1, -2],
            ],
          },
          ink(handwrite("gene expression", 52, 134, 150, 14)),
        ),
      ),
      {
        kind: "path",
        d: ellipsePath(150, 96, 126, 62),
        tone: "accent",
        width: 1.8,
        dashed: true,
        pen: [0.08, 0.3],
        motion: { draw: drawnBetween(0.08, 0.3), opacity: between(0.08, 0.5) },
      },
      group(
        { opacity: between(0.32, 0.52) },
        box(196, 20, 92, 26, "soft", 8),
        typed("Beautify", 210, 24, 56, "ink"),
      ),
      taps(240, 33, [0.48]),
      written(handwrite("the cell cycle", 40, 58, 130, 12), 0.58, 0.7, false),
      written(handwrite("cells divide by mitosis", 40, 94, 200, 12), 0.68, 0.8, false),
      written(handwrite("gene expression", 40, 130, 140, 12), 0.78, 0.9, false),
    ),
  writeInHand: () =>
    sc(
      0.9,
      desk(),
      box(20, 12, 280, 156, "page", 8),
      line("M36 70H284M36 104H284M36 138H284", "rule", 1),
      // A typed text box, lassoed, turned into the writer's handwriting.
      group(
        { opacity: shownUntil(0.5) },
        frame(40, 44, 210, 64, "soft", 4),
        typed("Ribosomes build proteins", 50, 56, 150, "print"),
        typed("from amino acids.", 50, 80, 104, "print"),
      ),
      ...selection(40, 44, 210, 64).map((s) => group({ opacity: between(0.08, 0.5) }, s)),
      group(
        { opacity: between(0.16, 0.46) },
        box(150, 118, 140, 40, "page", 8),
        frame(150, 118, 140, 40, "soft", 8),
        typed("Turn into ›", 160, 122, 64, "print"),
        typed("Handwriting", 210, 138, 70, "accent"),
      ),
      taps(244, 146, [0.42]),
      written(handwrite("ribosomes build proteins", 40, 68, 220, 12), 0.52, 0.72, false),
      written(handwrite("from amino acids", 40, 102, 140, 12), 0.72, 0.88, false),
    ),
  pdfTabs: () =>
    sc(
      0.7,
      desk(),
      box(8, 8, 304, 28, "page", 8),
      icon("lasso", 30, 22, "print", 14),
      icon("penTool", 56, 22, "accent", 14),
      icon("eraserTool", 82, 22, "print", 14),
      // The tab strip under the bar: Notes, then the lecture PDF.
      box(14, 42, 64, 20, "soft", 6, { opacity: shownUntil(0.4) }),
      typed("Notes", 26, 44, 40, "ink"),
      box(84, 42, 88, 20, "soft", 6, { opacity: shownFrom(0.4) }),
      typed("Lecture 4", 94, 44, 60, "ink", { opacity: shownFrom(0.22) }),
      taps(126, 52, [0.38]),
      box(14, 68, 292, 104, "page", 6),
      group(
        { opacity: shownUntil(0.4) },
        word(30, 96, 160, 51, 12),
        word(30, 124, 200, 52, 12),
        word(30, 152, 120, 53, 12),
      ),
      // The slide, written on.
      group(
        { opacity: shownFrom(0.4) },
        box(30, 76, 260, 18, "soft", 3),
        ...printed(
          [
            [104, [70, 90]],
            [124, [110, 40]],
          ],
          40,
        ),
      ),
      written(handwrite("anaphase", 180, 160, 80, 10), 0.6, 0.82),
    ),
  translate: () =>
    sc(
      0.85,
      desk(),
      box(20, 12, 280, 156, "page", 8),
      typed("La cellule est l'unité", 40, 30, 140, "print"),
      typed("de base de la vie.", 40, 50, 110, "print"),
      box(38, 28, 146, 42, "mark", 3, { opacity: shownFrom(0.08) }),
      group(
        { opacity: between(0.12, 0.4) },
        box(86, 78, 100, 26, "soft", 8),
        typed("Translate", 104, 82, 60, "ink"),
      ),
      taps(136, 91, [0.34]),
      group(
        { opacity: shownFrom(0.42) },
        box(60, 80, 220, 78, "page", 10),
        frame(60, 80, 220, 78, "soft", 10),
        typed("French › English", 74, 88, 100, "accent"),
        line("M74 108H266", "soft", 1),
      ),
      typed("The cell is the basic", 74, 116, 130, "ink", { opacity: shownFrom(0.52) }),
      typed("unit of life.", 74, 134, 76, "ink", { opacity: shownFrom(0.6) }),
    ),
  writingGuides: () =>
    sc(
      0.7,
      desk(),
      box(20, 12, 280, 156, "page", 8),
      // Guides fade in over blank paper, then the hand writes along them.
      group(
        { opacity: shownFrom(0.16) },
        line("M36 52H284M36 84H284M36 116H284M36 148H284", "accent", 0.8),
      ),
      // The Writing guides button.
      box(254, 18, 24, 24, "soft", 6),
      line("M259 25h14M259 30h14M259 35h14", "print", 1.5),
      box(254, 18, 24, 24, "accent", 6, { opacity: shownFrom(0.14) }),
      line("M259 25h14M259 30h14M259 35h14", "page", 1.5, { opacity: shownFrom(0.14) }),
      taps(266, 30, [0.12]),
      written(handwrite("the krebs cycle", 44, 50, 140, 12), 0.3, 0.48),
      written(handwrite("cellular respiration", 44, 82, 180, 12), 0.54, 0.72),
      written(handwrite("chloroplast", 44, 114, 110, 12), 0.78, 0.92),
    ),
  holdToolbar: () =>
    sc(
      0.4,
      desk(),
      // The bar along the top, until it is held by its empty space and moved.
      group(
        { opacity: shownUntil(0.6) },
        box(24, 12, 272, 36, "page", 18),
        frame(24, 12, 272, 36, "soft", 18),
        // The other tools make room as Shapes is dragged to the front.
        group(
          { x: movedTo(34, 0.24, 0.42) },
          icon("lasso", 50, 30, "print", 18),
          icon("penTool", 84, 30, "print", 18),
          icon("eraserTool", 118, 30, "print", 18),
          icon("type", 152, 30, "print", 18),
        ),
        group(
          { x: movedTo(-136, 0.24, 0.42), y: movedTo(-3, 0.18, 0.22) },
          box(175, 19, 22, 22, "soft", 6, { opacity: between(0.16, 0.44) }),
          icon("shapes", 186, 30, "accent", 18),
        ),
        box(24, 58, 272, 110, "page", 8),
        word(40, 100, 160, 61, 12),
        word(40, 136, 120, 62, 12),
      ),
      holdRing(186, 30, 0.04, 0.18),
      holdRing(250, 30, 0.46, 0.56),
      frame(10, 12, 36, 156, "accent", 18, { opacity: between(0.5, 0.6) }, true),
      // Docked on the left, in its new order.
      group(
        { opacity: shownFrom(0.62) },
        box(10, 12, 36, 156, "page", 18),
        frame(10, 12, 36, 156, "soft", 18),
        icon("shapes", 28, 36, "print", 18),
        icon("lasso", 28, 64, "print", 18),
        icon("penTool", 28, 92, "print", 18),
        icon("eraserTool", 28, 120, "print", 18),
        icon("type", 28, 148, "print", 18),
        box(56, 12, 256, 156, "page", 8),
        word(72, 60, 160, 61, 12),
        word(72, 96, 120, 62, 12),
      ),
    ),
  eraseKinds: () =>
    sc(
      0.82,
      desk(),
      box(20, 12, 180, 156, "page", 8),
      word(34, 44, 120, 71, 12),
      ink(ellipsePath(80, 98, 32, 18), { opacity: shownUntil(0.66) }),
      line("M130 98L178 98", "ink", 2, { opacity: shownUntil(0.7) }),
      line("M170 92L178 98L170 104", "ink", 2, { opacity: shownUntil(0.7) }),
      word(34, 146, 140, 72, 12),
      // The eraser's list: Shapes and Arrows stay on, Handwriting is switched off.
      box(206, 22, 104, 118, "page", 10),
      frame(206, 22, 104, 118, "soft", 10),
      typed("All ink", 216, 28, 46, "accent"),
      ["Handwriting", "Highlighter", "Shapes", "Arrows"].flatMap((name, i): SceneShape[] => [
        typed(name, 216, 52 + i * 21, 56, "print"),
        box(282, 54 + i * 21, 18, 10, i === 0 ? "soft" : "accent", 5),
      ]),
      box(282, 54, 18, 10, "accent", 5, { opacity: shownUntil(0.2) }),
      taps(291, 59, [0.18]),
      {
        kind: "path",
        d: zigzag(50, 80, 116, 6, 130),
        tone: "soft",
        width: 6,
        pen: [0.36, 0.66],
        motion: { draw: drawnBetween(0.36, 0.66), opacity: between(0.36, 0.68) },
      },
    ),
  clearKinds: () =>
    sc(
      0.82,
      desk(),
      box(20, 12, 180, 156, "page", 8),
      group(
        { opacity: shownUntil(0.6) },
        word(34, 44, 120, 71, 12),
        ink(ellipsePath(80, 98, 32, 18)),
        word(34, 146, 140, 72, 12),
      ),
      // The picture is not ticked, so it stays.
      box(134, 72, 52, 44, "soft", 4),
      line("M140 110L154 90L164 102L170 96L180 110", "print", 2),
      box(206, 22, 104, 118, "page", 10),
      frame(206, 22, 104, 118, "soft", 10),
      ["Handwriting", "Shapes", "Images"].flatMap((name, i): SceneShape[] => [
        typed(name, 216, 34 + i * 24, 56, "print"),
        frame(284, 33 + i * 24, 14, 14, i === 2 ? "soft" : "accent", 7),
      ]),
      box(287, 36, 8, 8, "accent", 4),
      box(287, 60, 8, 8, "accent", 4, { opacity: shownFrom(0.26) }),
      box(216, 110, 84, 20, "soft", 8),
      typed("Clear", 238, 115, 40, "accent"),
      taps(291, 64, [0.24]),
      taps(258, 120, [0.56]),
    ),
  stickerFavorites: () =>
    sc(
      0.8,
      desk(),
      box(30, 12, 260, 156, "page", 10),
      typed("Favorites", 44, 22, 56, "accent", { opacity: shownFrom(0.56) }),
      typed("Recent", 110, 22, 40, "print"),
      typed("Biology", 160, 22, 46, "print"),
      icon("folder", 268, 30, "print", 14),
      line("M44 44H276", "soft", 1),
      ...Array.from({ length: 8 }, (_, i): SceneShape[] => {
        const x = 50 + (i % 4) * 58;
        const y = 56 + Math.floor(i / 4) * 54;
        return [
          box(x, y, 46, 46, "desk", 8),
          dot(x + 23, y + 23, 12, (["red", "green", "blue", "mark"] as const)[i % 4]),
          icon("star", x + 38, y + 8, "soft", 11),
        ];
      }),
      // A star tapped: the sticker joins Favorites, which then holds only it.
      icon("star", 146, 64, "accent", 11, { opacity: shownFrom(0.3) }),
      taps(146, 64, [0.28]),
      taps(72, 32, [0.54]),
      group(
        { opacity: shownFrom(0.58) },
        box(40, 50, 240, 112, "page", 0),
        box(50, 56, 46, 46, "desk", 8),
        dot(73, 79, 12, "green"),
        icon("star", 88, 64, "accent", 11),
      ),
    ),
  grape3: () =>
    sc(
      0.84,
      desk(),
      box(20, 12, 280, 156, "page", 8),
      // A line with maths signs is written; its reading appears below as typed text.
      written("M40 62L58 62L44 78L58 94L40 94", 0.08, 0.26),
      written(handwrite("x", 66, 90, 14, 12), 0.26, 0.34),
      written("M116 80L121 86L128 62L148 62", 0.36, 0.5),
      written(handwrite("pi", 160, 90, 26, 12), 0.5, 0.6),
      line("M60 112H260", "soft", 1, { opacity: shownFrom(0.62) }),
      typed("∑x  √  π", 40, 120, 110, "ink", { opacity: shownFrom(0.7) }),
      icon("check", 262, 120, "accent", 16, { opacity: shownFrom(0.72) }),
    ),
  spelling: () =>
    sc(
      0.84,
      desk(),
      box(20, 12, 280, 156, "page", 8),
      word(40, 50, 90, 81, 12),
      ink(handwrite("protien", 140, 50, 76, 12), { opacity: shownUntil(0.64) }),
      written(handwrite("protein", 140, 50, 76, 12), 0.66, 0.8),
      {
        kind: "path",
        d: "M140 58q3 3 6 0t6 0t6 0t6 0t6 0t6 0t6 0t6 0t6 0t6 0t6 0t6 0t4 0",
        tone: "red",
        width: 1.4,
        motion: { opacity: between(0.12, 0.62) },
      },
      taps(176, 46, [0.3]),
      group(
        { opacity: between(0.34, 0.62) },
        box(110, 70, 150, 74, "page", 10),
        frame(110, 70, 150, 74, "soft", 10),
        typed("You wrote protien", 122, 78, 110, "print"),
        box(122, 104, 70, 26, "soft", 8),
        typed("protein", 132, 108, 50, "ink"),
      ),
      taps(157, 117, [0.6]),
    ),
  companionPdf: () =>
    sc(
      0.86,
      desk(),
      // The notebook, written on; its PDF beside it follows.
      box(20, 20, 120, 140, "page", 8),
      word(34, 52, 80, 91, 11),
      word(34, 80, 90, 92, 11),
      written(scrawl(34, 108, 70, 93, 11), 0.2, 0.42),
      line("M150 90H170", "soft", 2),
      line("M164 84L170 90L164 96", "soft", 2),
      box(180, 20, 120, 140, "page", 8),
      box(270, 26, 24, 14, "red", 3),
      typed("PDF", 274, 28, 16, "page"),
      word(194, 52, 80, 91, 11),
      word(194, 80, 90, 92, 11),
      word(194, 108, 70, 93, 11, { opacity: shownFrom(0.6) }),
      icon("check", 240, 144, "accent", 16, { opacity: shownFrom(0.64) }),
      icon("rotateCcw", 240, 144, "soft", 16, { opacity: between(0.44, 0.6) }),
    ),
  copyOut: () =>
    sc(
      0.86,
      desk(),
      // The notebook, its ink lassoed and copied; another app beside it takes it as a picture.
      box(12, 20, 150, 140, "page", 8),
      word(28, 62, 110, 101, 12),
      word(28, 94, 90, 102, 12),
      ...selection(22, 44, 128, 64).map((s) => group({ opacity: between(0.06, 0.5) }, s)),
      group(
        { opacity: between(0.14, 0.46) },
        box(52, 116, 64, 26, "soft", 8),
        typed("Copy", 68, 120, 32, "ink"),
      ),
      taps(84, 129, [0.38]),
      box(176, 20, 132, 140, "page", 8),
      frame(176, 20, 132, 140, "soft", 8),
      line("M176 44H308", "soft", 1),
      textBars(188, 54, 1, 90),
      group(
        { opacity: shownFrom(0.6), y: movedTo(0, 0.6, 0.72, 10) },
        frame(182, 80, 122, 64, "accent", 4, undefined, true),
        word(188, 102, 110, 101, 12),
        word(188, 134, 90, 102, 12),
      ),
    ),
  penCursor: () =>
    sc(
      0.36,
      ruledPaper(),
      // The Pencil hovers: a dot follows under its tip, then it writes where the dot was.
      group(
        { x: movedTo(110, 0.06, 0.42), opacity: shownUntil(0.5) },
        group(
          { y: movedTo(10, 0.42, 0.5) },
          line("M66 90L69 79L103 45L113 55L79 88Z", "print", 1.6),
          line("M66 90L69 79L79 88Z", "soft", 1.6),
        ),
        dot(66, 100, 4, "ink"),
      ),
      written(handwrite("cells", 176, 106, 54, 13), 0.52, 0.8),
    ),
  savedLaser: () =>
    sc(
      0.7,
      desk(),
      box(60, 12, 200, 36, "page", 18),
      frame(60, 12, 200, 36, "soft", 18),
      penButton("ball", 90, 30, "ink"),
      penButton("ball", 126, 30, "blue"),
      // The saved laser: a red dot pinned beside the pens.
      box(150, 18, 24, 24, "soft", 6, { opacity: between(0.12, 0.76) }),
      dot(162, 30, 7, "red"),
      icon("pin", 172, 21, "accent", 9),
      taps(162, 30, [0.12, 0.78]),
      box(24, 58, 272, 112, "page", 8),
      word(40, 96, 170, 103, 12),
      word(40, 132, 130, 104, 12),
      {
        kind: "path",
        d: "M50 150C110 70 170 150 270 80",
        tone: "red",
        width: 4,
        pen: [0.2, 0.62],
        rider: "finger",
        motion: { draw: drawnBetween(0.2, 0.62), opacity: between(0.2, 0.7) },
      },
    ),
  lockToolbar: () =>
    sc(
      0.8,
      desk(),
      toolbarRow(14),
      // Customize toolbar's tray: the bar's four edges, then the padlock (toolbar-edit.ts).
      box(36, 62, 248, 48, "page", 10),
      frame(36, 62, 248, 48, "soft", 10),
      box(58, 72, 24, 28, "soft", 5),
      [0, 1, 2, 3].flatMap((i): SceneShape[] => {
        const x = 58 + i * 40;
        const bar = [
          [x + 3, 77, 18, 4],
          [x + 3, 91, 18, 4],
          [x + 3, 77, 4, 18],
          [x + 17, 77, 4, 18],
        ][i];
        return [
          frame(x + 3, 77, 18, 18, "print", 3),
          box(bar[0], bar[1], bar[2], bar[3], "print", 1),
        ];
      }),
      box(220, 72, 28, 28, "accent", 7, { opacity: shownFrom(0.3) }),
      // Open until tapped (the shackle lifted), then shut.
      group(
        { opacity: shownUntil(0.3) },
        box(226, 86, 16, 11, "print", 2),
        line("M229 86V81a5 5 0 0 1 10 0", "print", 2),
      ),
      group(
        { opacity: shownFrom(0.3) },
        box(226, 86, 16, 11, "page", 2),
        line("M229 86V82a5 5 0 0 1 10 0V86", "page", 2),
      ),
      taps(234, 86, [0.28]),
      box(24, 122, 272, 48, "page", 8),
      word(40, 152, 150, 107, 12),
      // Held afterwards, the bar stays where it is.
      holdRing(160, 32, 0.56, 0.74),
      icon("lock", 160, 32, "accent", 14, { opacity: between(0.66, 0.9) }),
    ),
  keepOptions: () =>
    sc(
      0.8,
      desk(),
      box(70, 12, 180, 36, "page", 18),
      frame(70, 12, 180, 36, "soft", 18),
      box(129, 19, 22, 22, "soft", 6, { opacity: shownUntil(0.44) }),
      box(169, 19, 22, 22, "soft", 6, { opacity: shownFrom(0.46) }),
      icon("lasso", 100, 30, "print", 18),
      icon("penTool", 140, 30, "print", 18),
      icon("eraserTool", 180, 30, "print", 18),
      icon("type", 220, 30, "print", 18),
      taps(180, 30, [0.44]),
      // The options stay open from one tool to the next.
      box(90, 58, 140, 40, "page", 20),
      frame(90, 58, 140, 40, "soft", 20),
      group(
        { opacity: shownUntil(0.46) },
        (["ink", "red", "blue"] as const).map((tone, i) => swatch(120 + i * 40, 78, tone)),
      ),
      group(
        { opacity: shownFrom(0.48) },
        [6, 10, 14].map((r, i) => ({
          kind: "circle" as const,
          cx: 120 + i * 40,
          cy: 78,
          r,
          tone: "print" as const,
          width: 1.5,
        })),
      ),
      box(24, 108, 272, 62, "page", 8),
      word(40, 142, 160, 105, 12),
    ),
  columnSums: () =>
    sc(
      0.86,
      ruledPaper(),
      { kind: "text", x: 70, y: 56, text: "12", size: 26, face: "print", tone: "ink" },
      { kind: "text", x: 48, y: 88, text: "−", size: 26, face: "print", tone: "ink" },
      { kind: "text", x: 70, y: 88, text: "5", size: 26, face: "print", tone: "ink" },
      { kind: "text", x: 70, y: 120, text: "30", size: 26, face: "print", tone: "ink" },
      written("M44 130H118", 0.06, 0.2),
      // Read: the column glows; a tap shows the total, and Write puts it under the line.
      box(40, 30, 82, 104, "mark", 6, { opacity: shownFrom(0.24) }),
      taps(80, 80, [0.36]),
      group(
        { opacity: between(0.42, 0.74) },
        box(150, 50, 130, 86, "page", 12),
        frame(150, 50, 130, 86, "soft", 12),
        typed("12 − 5 + 30", 164, 62, 80, "print"),
        { kind: "text", x: 164, y: 98, text: "= 37", size: 22, tone: "ink" },
        box(164, 106, 60, 22, "accent", 11),
        typed("Write", 179, 111, 30, "page"),
      ),
      taps(194, 117, [0.7]),
      {
        kind: "text",
        x: 70,
        y: 156,
        text: "37",
        size: 26,
        face: "print",
        tone: "ink",
        motion: { opacity: shownFrom(0.76) },
      },
    ),
  rememberedWords: () =>
    sc(
      0.86,
      desk(),
      box(20, 12, 280, 156, "page", 8),
      // Corrected once, the word is the writer's own: written again, it is left alone.
      ink(handwrite("krebs", 40, 54, 62, 12)),
      word(112, 54, 90, 106, 12),
      {
        kind: "path",
        d: "M40 62H102",
        tone: "accent",
        width: 1.6,
        dashed: true,
        motion: { opacity: shownUntil(0.44) },
      },
      taps(70, 48, [0.16]),
      group(
        { opacity: between(0.2, 0.44) },
        box(110, 70, 150, 60, "page", 10),
        frame(110, 70, 150, 60, "soft", 10),
        box(122, 92, 60, 26, "soft", 8),
        typed("krebs", 134, 96, 36, "ink"),
      ),
      taps(152, 105, [0.4]),
      written(handwrite("the krebs cycle", 40, 104, 150, 12), 0.54, 0.8),
      icon("check", 210, 98, "accent", 18, { opacity: shownFrom(0.84) }),
    ),
  // 3.1.0.
  arrangePage: () =>
    sc(
      0.74,
      desk(),
      // A pill on the sheet's edge sets a margin: the sheet narrows.
      box(50, 14, 220, 152, "page", 3, { opacity: shownUntil(0.4) }),
      box(50, 14, 196, 152, "page", 3, { opacity: shownFrom(0.38) }),
      group({ x: movedTo(-24, 0.14, 0.38) }, box(266, 78, 8, 26, "accent", 4)),
      taps(270, 91, [0.1]),
      // Then the page itself slides to the middle, and a guide says it is equal.
      group(
        { x: movedTo(28, 0.48, 0.7) },
        box(70, 44, 100, 74, "soft", 2),
        word(82, 86, 64, 121, 9),
      ),
      line("M148 14V166", "red", 1, { opacity: between(0.68, 0.92) }),
    ),
  roomBelow: () =>
    sc(
      0.8,
      desk(),
      box(70, 8, 180, 100, "page", 3),
      word(86, 40, 100, 125, 10),
      word(86, 64, 130, 126, 10),
      // The room appears under the page: lined paper to write on.
      box(70, 110, 180, 58, "page", 3, { opacity: shownFrom(0.28) }),
      line("M70 110H250", "soft", 1.2, { opacity: shownFrom(0.28) }),
      group({ opacity: shownFrom(0.3) }, line("M82 128H238M82 144H238M82 160H238", "rule", 1)),
      written(handwrite("check this", 86, 138, 90, 11), 0.5, 0.82),
    ),
  pageMenu: () =>
    sc(
      0.8,
      desk(),
      group(
        { rotate: movedTo(90, 0.34, 0.5) },
        box(24, 20, 56, 78, "page", 3),
        word(34, 60, 36, 127, 8),
      ),
      frame(21, 17, 62, 84, "accent", 5, { opacity: shownUntil(0.9) }),
      box(24, 112, 56, 56, "page", 3, { opacity: shownFrom(0.78) }),
      group(
        { opacity: between(0.1, 0.88) },
        box(100, 26, 140, 82, "page", 8),
        frame(100, 26, 140, 82, "soft", 8),
        typed("Rotate page", 116, 36, 70, "print"),
        typed("Copy page", 116, 60, 60, "print"),
        typed("Paste page", 116, 84, 64, "print"),
      ),
      taps(170, 46, [0.3]),
      taps(170, 94, [0.74]),
    ),
  textHeight: () =>
    sc(
      0.6,
      box(0, 0, 320, 180, "page", 0),
      frame(70, 60, 180, 34, "accent", 3, { opacity: shownUntil(0.46) }),
      frame(70, 60, 180, 70, "accent", 3, { opacity: shownFrom(0.44) }),
      typed("Cells are the basic unit", 82, 68, 150, "print"),
      typed("of life.", 82, 86, 40, "print"),
      // The top pill, and the bottom one that is pulled down.
      box(148, 56, 24, 7, "accent", 3),
      group({ y: movedTo(36, 0.2, 0.46) }, box(148, 91, 24, 7, "accent", 3)),
      taps(160, 95, [0.16]),
    ),
  exportClean: () =>
    sc(
      0.8,
      desk(),
      box(30, 14, 260, 152, "page", 10),
      frame(30, 14, 260, 152, "soft", 10),
      [0, 1].flatMap((i): SceneShape[] => [
        box(48 + i * 80, 34, 66, 94, "soft", 3),
        line(`M${58 + i * 80} 50H${100 + i * 80}M${58 + i * 80} 60H${96 + i * 80}`, "print", 3),
        word(56 + i * 80, 96, 50, 128 + i, 9, { opacity: shownUntil(0.34) }),
      ]),
      // The pen switch goes dark: the ink leaves the previews.
      box(224, 40, 36, 36, "accent", 8, { opacity: shownUntil(0.32) }),
      box(224, 40, 36, 36, "soft", 8, { opacity: shownFrom(0.34) }),
      icon("pen", 242, 58, "page", 18, { opacity: shownUntil(0.32) }),
      icon("pen", 242, 58, "print", 18, { opacity: shownFrom(0.34) }),
      taps(242, 58, [0.3]),
      box(180, 138, 80, 20, "accent", 6),
      typed("Export", 202, 141, 36, "page"),
    ),
  pdfPassword: () =>
    sc(
      0.5,
      desk(),
      group(
        { opacity: shownUntil(0.62) },
        box(60, 24, 200, 132, "page", 10),
        frame(60, 24, 200, 132, "soft", 10),
        icon("lock", 160, 52, "accent", 26),
        box(84, 78, 152, 26, "soft", 6),
        [0, 1, 2, 3, 4, 5].map((i) =>
          dot(100 + i * 14, 91, 3, "ink", { opacity: shownFrom(0.12 + i * 0.05, 0.6) }),
        ),
        box(180, 118, 56, 22, "accent", 6),
        typed("Open", 192, 122, 32, "page"),
      ),
      taps(208, 129, [0.56]),
      group(
        { opacity: shownFrom(0.64) },
        box(100, 14, 120, 152, "page", 3),
        textBars(112, 36, 5, 90),
      ),
      icon("lock", 214, 24, "accent", 14, { opacity: shownFrom(0.7) }),
    ),
  dictionary: () =>
    sc(
      0.9,
      desk(),
      box(40, 16, 240, 148, "page", 10),
      frame(40, 16, 240, 148, "soft", 10),
      typed("huis", 58, 30, 40, "ink"),
      line("M58 54H262", "soft", 1),
      typed("house", 58, 64, 50, "accent", { opacity: shownFrom(0.2) }),
      group(
        { opacity: shownFrom(0.5) },
        typed("noun: a building to live in", 58, 96, 170, "print"),
        typed("noun: a home, a household", 58, 118, 160, "print"),
        typed("noun: a family line", 58, 140, 120, "print"),
      ),
    ),
  hiddenPens: () =>
    sc(
      0.9,
      desk(),
      box(40, 30, 240, 44, "page", 22),
      frame(40, 30, 240, 44, "soft", 22),
      icon("pen", 76, 52, "print", 20),
      // The held pen is carried to the ⌄, which turns into a crossed-out eye.
      holdRing(112, 52, 0.1, 0.26),
      group(
        { x: movedTo(128, 0.28, 0.54), opacity: shownUntil(0.58) },
        icon("pen", 112, 52, "accent", 20),
      ),
      group({ x: movedTo(-36, 0.6, 0.76) }, icon("pen", 148, 52, "print", 20)),
      box(224, 38, 32, 28, "soft", 8),
      icon("chevronDown", 240, 52, "print", 18, { opacity: shownUntil(0.26) }),
      group(
        { opacity: between(0.26, 0.6) },
        icon("eye", 240, 52, "red", 18),
        line("M230 62L250 42", "red", 2),
      ),
      // It waits in the pen's menu, under Hidden pens.
      group(
        { opacity: shownFrom(0.78) },
        box(100, 90, 150, 62, "page", 10),
        frame(100, 90, 150, 62, "soft", 10),
        typed("Hidden pens", 116, 98, 70, "print"),
        icon("pen", 126, 132, "accent", 18),
      ),
    ),
  moreToolsMenu: () =>
    sc(
      0.5,
      desk(),
      box(24, 10, 150, 100, "page", 10),
      frame(24, 10, 150, 100, "soft", 10),
      typed("Image", 40, 22, 40, "print"),
      typed("Ruler", 40, 46, 40, "print"),
      typed("Lasso", 40, 70, 40, "print"),
      icon("chevronDown", 154, 54, "print", 16),
      taps(154, 54, [0.26]),
      // The ⌄ opens the ruler's menu.
      group(
        { opacity: shownFrom(0.3, 0.56) },
        box(190, 40, 110, 70, "page", 10),
        frame(190, 40, 110, 70, "soft", 10),
        line("M204 60H286M204 78L240 96M204 78V96H240", "print", 2),
      ),
      // A tool held on the bar is let go over the open menu.
      toolbarRow(134),
      group(
        { y: movedTo(-74, 0.62, 0.84), opacity: shownUntil(0.9) },
        box(150, 143, 18, 18, "accent", 5),
      ),
      frame(24, 10, 150, 100, "accent", 10, { opacity: between(0.78, 0.92) }, true),
    ),
  rulerDial: () =>
    sc(
      0.74,
      ruledPaper(),
      group(
        { rotate: movedTo(-24, 0.3, 0.7) },
        box(30, 70, 260, 44, "soft", 4),
        Array.from({ length: 12 }, (_, i): SceneShape =>
          line(`M${46 + i * 20} 70v${i % 3 ? 8 : 14}`, "page", 1.5),
        ),
        { kind: "circle", cx: 160, cy: 96, r: 12, tone: "print", width: 1.5 },
        {
          kind: "text",
          x: 160,
          y: 100,
          text: "0",
          size: 10,
          tone: "print",
          motion: { opacity: shownUntil(0.5) },
        },
        {
          kind: "text",
          x: 160,
          y: 100,
          text: "24",
          size: 10,
          tone: "print",
          motion: { opacity: shownFrom(0.5) },
        },
        // The end a mouse takes hold of.
        dot(40, 92, 5, "accent"),
      ),
    ),
} satisfies Record<string, () => TipScene>;

export type SceneId = keyof typeof SCENES;

const sceneCache: Partial<Record<SceneId, TipScene>> = {};

export function tipScene(id: SceneId): TipScene {
  return (sceneCache[id] ??= SCENES[id]());
}

export const SCENE_IDS = Object.keys(SCENES) as SceneId[];

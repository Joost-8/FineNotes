/**
 * What a text note's blocks were read from, so that saving the note writes
 * every block nobody touched exactly as the file had it: its escapes, its
 * list markers, its spacing. PURE.
 *
 * Blocks are never changed in place (`text-note.ts`), so a block that is
 * still the same object is a block nobody edited. What it was read from is
 * kept beside it, not in it: copies, undo and comparisons never see it.
 */

import { ListCounter, MAX_INDENT, letterOf, type NoteBlock, type TextKind } from "./text-note";

/** A list item's line in its parts: the whitespace before it, its number or letter, the rest. */
export interface ItemSource {
  lead: string;
  /** Empty for an item that is not counted: its marker is then part of `tail`. */
  number: string;
  tail: string;
}

/** Lines of the file that were read together, and the blocks they made. */
export interface BlockSource {
  lines: readonly string[];
  /** One block, or a code fence's lines. */
  blocks: readonly NoteBlock[];
  /** The empty lines before them that only separate them from what is above. */
  gap: readonly string[];
  /** Whether what is above was a list, a quote or a table. */
  afterGroup: boolean;
  item?: ItemSource;
  /** A fence or a comment the file ends in without closing: what closes it. */
  unclosed?: string;
}

const sources = new WeakMap<NoteBlock, BlockSource>();

export function keepSource(source: BlockSource): void {
  for (const block of source.blocks) sources.set(block, source);
}

/**
 * The source the blocks from `index` on were read from, when all of them
 * are still there, in order and untouched; else null.
 */
export function sourceAt(blocks: readonly NoteBlock[], index: number): BlockSource | null {
  const source = sources.get(blocks[index]);
  if (!source) return null;
  return source.blocks.every((block, i) => blocks[index + i] === block) ? source : null;
}

// ---------------------------------------------------------------- lists

/** A lettered item: `A.` or `a.` (one letter; the view counts them). */
export const LETTER = /^([\t ]*)([A-Za-z])([.)])(?: (.*)|$)/;

/**
 * Reads a list's markers as the file goes by: how deep an item sits, which
 * number it would have, and whether a line that starts with a letter and a
 * dot is an item at all. The reader and the writer each run one, so what is
 * written is read back the same.
 */
export class ListReader {
  readonly counter = new ListCounter();
  private levels: Array<{ width: number; depth: number }> = [];
  /** The letter last written at each depth. */
  private letters: Array<string | undefined> = [];

  /** A block that is no list item: what follows starts a new list. */
  end(): void {
    this.counter.reset();
    this.levels = [];
    this.letters = [];
  }

  /**
   * How deep an item behind `lead` sits: a tab is a level, as FineNotes
   * writes it; spaces count against the items above, since two, three and
   * four of them are all in use.
   */
  depth(lead: string): number {
    if (!lead.includes(" ")) return Math.min(MAX_INDENT, lead.length);
    const width = widthOf(lead);
    for (let i = this.levels.length - 1; i >= 0; i--) {
      const level = this.levels[i];
      if (width >= level.width + 2) return Math.min(MAX_INDENT, level.depth + 1);
      if (width >= level.width) return level.depth;
    }
    return width >= 2 ? 1 : 0;
  }

  /** An item behind `lead` was read or written; `letter` is its marker, for a lettered one. */
  item(lead: string, letter?: string): void {
    const depth = this.depth(lead);
    const width = widthOf(lead);
    while (this.levels.length > 0 && this.levels[this.levels.length - 1].width >= width) {
      this.levels.pop();
    }
    this.levels.push({ width, depth });
    this.letters.length = depth + 1;
    this.letters[depth] = letter;
  }

  /**
   * Whether a line starting `letter.` is a lettered item and not a name
   * ("J. Smith"): a list starts at A, or is seen to go on, above or below.
   */
  isItem(lead: string, letter: string, next: string | undefined): boolean {
    if (letter === "A" || letter === "a") return true;
    const above = this.letters[this.depth(lead)];
    if (above !== undefined && follows(above, letter)) return true;
    const below = next === undefined ? null : LETTER.exec(next);
    return below !== null && below[1] === lead && follows(letter, below[2]);
  }
}

function widthOf(lead: string): number {
  let width = 0;
  for (const c of lead) width += c === "\t" ? 4 : 1;
  return width;
}

function follows(letter: string, next: string): boolean {
  const upper = letter === letter.toUpperCase();
  return next === letterOf(numberOfLetter(letter) + 1, upper);
}

/** A letter's place in the alphabet, from 1. */
export function numberOfLetter(letter: string): number {
  return letter.toLowerCase().charCodeAt(0) - 96;
}

/** How a counted item of `kind` writes number `n`, without its dot. */
export function numberText(kind: TextKind, n: number): string {
  return kind === "number" ? String(n) : letterOf(n, kind === "upper");
}

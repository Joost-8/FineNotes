/** How many words a text note holds: typed, in tables and captions, and handwriting as it was read. PURE. */

import { shownText } from "./note-links";
import { blockText, type NoteBlock, type TextNote } from "./text-note";

/** Scripts written without spaces: each character counts, as word counters have it. */
const SINGLE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu;
const WORD = /[\p{L}\p{N}]+(?:['’.,\-_][\p{L}\p{N}]+)*/gu;

export function countWords(text: string): number {
  const single = text.match(SINGLE)?.length ?? 0;
  return single + (text.replace(SINGLE, " ").match(WORD)?.length ?? 0);
}

function wordsOf(block: NoteBlock): string {
  switch (block.type) {
    case "text":
      return shownText(blockText(block));
    case "table":
      return block.rows.map((row) => row.join(" ")).join(" ");
    case "ink":
      return block.reading?.text ?? "";
    case "image":
      return block.caption ?? "";
    default:
      return "";
  }
}

const counted = new WeakMap<NoteBlock, number>();

export function noteWords(note: TextNote): number {
  let total = 0;
  for (const block of note.blocks) {
    let n = counted.get(block);
    // Blocks never change in place: only what was edited is counted again.
    if (n === undefined) counted.set(block, (n = countWords(wordsOf(block))));
    total += n;
  }
  return total;
}

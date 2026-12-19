/**
 * Find and replace inside one text note: every place it holds the words, in
 * the order they are read (typed lines, table cells, handwriting by its
 * reading), and the note with some of them replaced. PURE.
 */

import { setCell } from "../model/note-table";
import { replaceBlock, sliceRuns, textBlock, type TextNote } from "../model/text-note";
import { noteHits, notePageText } from "./note-search";
import { holdsPhrase, matchText, queryTerms } from "./notebook-search";

export type NoteHit =
  | { kind: "text"; block: number; start: number; end: number }
  | { kind: "cell"; block: number; row: number; column: number; start: number; end: number }
  /** A handwriting section whose reading holds the words: found, never replaced. */
  | { kind: "ink"; block: number };

export interface Found {
  hits: NoteHit[];
  /** Each hit is all that was asked for, not one word of several: it can be replaced. */
  exact: boolean;
}

export function findInNote(note: TextNote, query: string): Found {
  const terms = queryTerms(query);
  if (terms.length === 0) return { hits: [], exact: false };
  const phrase = holdsPhrase(notePageText(note), query);
  const { text, ink } = noteHits(note, query);
  const hits: NoteHit[] = [
    ...text.map((hit): NoteHit => ({ kind: "text", ...hit })),
    ...ink.map((block): NoteHit => ({ kind: "ink", block })),
  ];
  note.blocks.forEach((block, index) => {
    if (block.type !== "table") return;
    block.rows.forEach((cells, row) =>
      cells.forEach((cell, column) => {
        for (const span of matchText(cell, query, phrase)) {
          hits.push({ kind: "cell", block: index, row, column, ...span });
        }
      }),
    );
  });
  // A stable sort: hits in one block were found in their order.
  return { hits: hits.sort((a, b) => a.block - b.block), exact: phrase || terms.length === 1 };
}

/** The first hit at or after block `from`, else the first of all. */
export function firstFrom(hits: readonly NoteHit[], from: number): number {
  const at = hits.findIndex((hit) => hit.block >= from);
  return at < 0 ? 0 : at;
}

/** The note with these hits' words replaced, and how many were: handwriting stays as it is. */
export function replaceHits(
  note: TextNote,
  hits: readonly NoteHit[],
  text: string,
): { note: TextNote; count: number } {
  let count = 0;
  let next = note;
  // From the end, so a hit's place still holds when its turn comes.
  for (const hit of [...hits].reverse()) {
    const block = next.blocks[hit.block];
    if (hit.kind === "text" && block?.type === "text") {
      const marks = sliceRuns(block.runs, hit.start, hit.start + 1)[0]?.marks ?? 0;
      const runs = [
        ...sliceRuns(block.runs, 0, hit.start),
        { text, marks },
        ...sliceRuns(block.runs, hit.end),
      ];
      next = replaceBlock(next, hit.block, textBlock(block.id, block.kind, runs, block));
      count++;
    } else if (hit.kind === "cell" && block?.type === "table") {
      const cell = block.rows[hit.row]?.[hit.column];
      if (cell === undefined) continue;
      const words = cell.slice(0, hit.start) + text + cell.slice(hit.end);
      next = replaceBlock(next, hit.block, setCell(block, hit.row, hit.column, words));
      count++;
    }
  }
  return { note: next, count };
}

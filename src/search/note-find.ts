/**
 * Find and replace inside one text note: every place it holds the words, in
 * the order they are read (typed lines, table cells, handwriting by its
 * reading), and the note with some of them replaced. PURE.
 */

import { setCell } from "../model/note-table";
import { blockText, captioned, sliceRuns, textBlock, type TextNote } from "../model/text-note";
import { noteHits, noteHoldsPhrase } from "./note-search";
import { isAsTyped, matchText, queryTerms } from "./notebook-search";

/** `same`: what stands there is what was typed, not one word of several, so it can be replaced. */
export type NoteHit =
  | { kind: "text" | "caption"; block: number; start: number; end: number; same: boolean }
  | {
      kind: "cell";
      block: number;
      row: number;
      column: number;
      start: number;
      end: number;
      same: boolean;
    }
  /** A handwriting section whose reading holds the words: found, never replaced. */
  | { kind: "ink"; block: number };

/** Every place the note holds the query, as typed (spaces at its ends and all). */
export function findInNote(note: TextNote, query: string): NoteHit[] {
  if (queryTerms(query).length === 0) return [];
  const phrase = noteHoldsPhrase(note, query);
  const { text, ink } = noteHits(note, query, phrase);
  const hits: NoteHit[] = ink.map((block) => ({ kind: "ink", block }));
  for (const hit of text) {
    const block = note.blocks[hit.block];
    const same = block?.type === "text" && isAsTyped(blockText(block), hit, query);
    hits.push({ kind: "text", ...hit, same });
  }
  note.blocks.forEach((block, index) => {
    if (block.type === "image" && block.caption) {
      for (const span of matchText(block.caption, query, phrase)) {
        const same = isAsTyped(block.caption, span, query);
        hits.push({ kind: "caption", block: index, ...span, same });
      }
    }
    if (block.type !== "table") return;
    block.rows.forEach((cells, row) =>
      cells.forEach((cell, column) => {
        for (const span of matchText(cell, query, phrase)) {
          const same = isAsTyped(cell, span, query);
          hits.push({ kind: "cell", block: index, row, column, ...span, same });
        }
      }),
    );
  });
  // A stable sort: hits in one block were found in their order.
  return hits.sort((a, b) => a.block - b.block);
}

/** Whether a hit's words may be replaced: typed, and just what was asked for. */
export function canReplace(hit: NoteHit | undefined): boolean {
  return hit !== undefined && hit.kind !== "ink" && hit.same;
}

/** The first hit at or after block `from`, else the first of all. */
export function firstFrom(hits: readonly NoteHit[], from: number): number {
  const at = hits.findIndex((hit) => hit.block >= from);
  return at < 0 ? 0 : at;
}

/** The note with these hits' words replaced, and how many were: handwriting, and what only resembles the query, stay. */
export function replaceHits(
  note: TextNote,
  hits: readonly NoteHit[],
  text: string,
): { note: TextNote; count: number } {
  let count = 0;
  const blocks = [...note.blocks];
  // From the end, so a hit's place still holds when its turn comes.
  for (const hit of [...hits].reverse()) {
    if (!canReplace(hit)) continue;
    const block = blocks[hit.block];
    if (hit.kind === "text" && block?.type === "text") {
      const marks = sliceRuns(block.runs, hit.start, hit.start + 1)[0]?.marks ?? 0;
      const runs = [
        ...sliceRuns(block.runs, 0, hit.start),
        { text, marks },
        ...sliceRuns(block.runs, hit.end),
      ];
      blocks[hit.block] = textBlock(block.id, block.kind, runs, block);
      count++;
    } else if (hit.kind === "caption" && block?.type === "image" && block.caption) {
      const { caption } = block;
      const words = caption.slice(0, hit.start) + text + caption.slice(hit.end);
      blocks[hit.block] = captioned(block, words);
      count++;
    } else if (hit.kind === "cell" && block?.type === "table") {
      const cell = block.rows[hit.row]?.[hit.column];
      if (cell === undefined) continue;
      const words = cell.slice(0, hit.start) + text + cell.slice(hit.end);
      blocks[hit.block] = setCell(block, hit.row, hit.column, words);
      count++;
    }
  }
  return { note: count > 0 ? { ...note, blocks } : note, count };
}

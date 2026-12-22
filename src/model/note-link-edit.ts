/**
 * Changing a link or a formula in a text note: which one the caret is in or
 * what words are to become one, and the note with it changed. PURE.
 */

import { wordsOutsideCode } from "./note-code";
import { findMarks, linkAround, type TextMark } from "./note-links";
import {
  CODE,
  deleteRange,
  insertText,
  marksBefore,
  runsText,
  type IdSource,
  type NoteEdit,
  type NoteRange,
  type TextNote,
} from "./text-note";

/** A place in one line that a link is, or is to be. */
export interface LinkPlace {
  /** The line's id: the note may change while the address is typed. */
  readonly id: string;
  /** The line's text then: a line that says something else now is left alone. */
  readonly text: string;
  readonly from: number;
  readonly to: number;
  /** The words that show, inside `from` to `to`. */
  readonly shown: { readonly from: number; readonly to: number };
  /** Where it goes now; "" for no link yet. */
  readonly target: string;
}

/** The link the caret is in, or the selected words; null where no link can be. */
export function linkPlace(note: TextNote, range: NoteRange): LinkPlace | null {
  const block = note.blocks[range.start.block];
  if (range.start.block !== range.end.block) return null;
  if (block?.type !== "text" || block.kind === "mono") return null;
  const from = range.start.offset;
  const to = range.end.offset;
  const marks = findMarks(wordsOutsideCode(block)).filter((mark) => mark.kind !== "escape");
  const text = runsText(block.runs);
  const base = { id: block.id, text };
  const inside = marks.find((mark) => from >= mark.from && to <= mark.to);
  if (inside) {
    if (inside.kind === "formula") return null;
    // A bare address has no words of its own.
    const shown = inside.shown ?? { from: inside.from, to: inside.from };
    const { target } = inside;
    return { ...base, from: inside.from, to: inside.to, shown, target };
  }
  // Half a link, or words with one in them, cannot be a link.
  if (marks.some((mark) => mark.from < to && mark.to > from)) return null;
  const words = text.slice(from, to);
  const start = from + (words.length - words.trimStart().length);
  const end = Math.max(start, from + words.trimEnd().length);
  if (/[[\]]/.test(words)) return null;
  const at = { from: start, to: end };
  return { ...base, ...at, shown: at, target: "" };
}

/**
 * The words at `place` linked to `to` ("" takes the link off), the caret
 * after them; null when `to` is neither a note nor an address.
 */
export function withLink(
  note: TextNote,
  place: LinkPlace,
  to: string,
  isNote: (name: string) => boolean,
  newId: IdSource,
): NoteEdit | null {
  const block = note.blocks.findIndex((b) => b.id === place.id);
  const line = note.blocks[block];
  if (line?.type !== "text" || runsText(line.runs) !== place.text) return null;
  const { shown } = place;
  const words = place.text.slice(shown.from, shown.to);
  let around = { before: "", after: "" };
  // Nothing changed, or a bare address, which is its own words: it stays as it is.
  if (to.trim() === place.target || (to.trim() === "" && words === "")) {
    return { note, caret: { block, offset: place.to } };
  }
  if (to.trim() !== "") {
    const link = linkAround(words, to, isNote);
    if (!link) return null;
    around = link;
  }
  // From the end back, so that the offsets in front stay right.
  const marks = marksBefore(line.runs, words === "" ? place.from : shown.from + 1) & ~CODE;
  const swap = (now: TextNote, from: number, end: number, text: string): TextNote => {
    const cut = { start: { block, offset: from }, end: { block, offset: end } };
    const left = deleteRange(now, cut, newId);
    return insertText(left.note, left.caret, text, marks).note;
  };
  let next = swap(note, shown.to, place.to, around.after);
  next = swap(next, place.from, shown.from, around.before);
  const end = place.from + around.before.length + words.length + around.after.length;
  // Past the space after it: right against a link, the caret shows its source.
  const past = /\s/.test(place.text[place.to] ?? "") ? 1 : 0;
  return { note: next, caret: { block, offset: end + past } };
}

/** The formula that starts `from` characters into line `id`, saying `tex`; null when it has gone. */
export function withFormula(
  note: TextNote,
  id: string,
  was: TextMark,
  tex: string,
  newId: IdSource,
): NoteEdit | null {
  const block = note.blocks.findIndex((b) => b.id === id);
  const line = note.blocks[block];
  if (line?.type !== "text") return null;
  const now = findMarks(wordsOutsideCode(line)).find((mark) => mark.from === was.from);
  if (now?.kind !== "formula" || now.target !== was.target) return null;
  const range = { start: { block, offset: now.from }, end: { block, offset: now.to } };
  const marks = marksBefore(line.runs, now.from + 1);
  const cut = deleteRange(note, range, newId);
  return insertText(cut.note, cut.caret, formulaText(tex, now.display === true), marks);
}

/** A formula as a line holds it. */
export function formulaText(tex: string, display: boolean): string {
  const edge = display ? "$$" : "$";
  return `${edge}${tex.replace(/\s*\n\s*/g, " ").trim()}${edge}`;
}

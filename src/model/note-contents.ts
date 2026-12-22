/**
 * A text note's headings: for its Contents, and for a jump that arrives as a
 * line of the file (Obsidian's Outline) or as a heading's name (a link to
 * `Note#Heading`). PURE.
 */

import { encodeNote } from "./text-note-file";
import { blockText, headingRank, type TextNote } from "./text-note";

export interface NoteHeading {
  /** The block it is. */
  index: number;
  id: string;
  /** 1 the highest, 6 the lowest. */
  rank: number;
  text: string;
}

/** Every heading with words in it, the note's title included. */
export function noteHeadings(note: TextNote): NoteHeading[] {
  const out: NoteHeading[] = [];
  note.blocks.forEach((block, index) => {
    const rank = headingRank(block);
    const text = rank > 0 ? blockText(block).trim() : "";
    if (text) out.push({ index, id: block.id, rank, text });
  });
  return out;
}

/** Whether a note has enough headings for a list of them: two besides its title. */
export function hasContents(note: TextNote): boolean {
  let count = 0;
  for (let i = 1; i < note.blocks.length; i++) {
    const block = note.blocks[i];
    if (headingRank(block) > 0 && blockText(block).trim() !== "" && ++count === 2) return true;
  }
  return false;
}

/** How far each heading is set in: a rank the note skips takes no room. */
export function headingDepths(headings: readonly NoteHeading[]): number[] {
  const above: number[] = [];
  return headings.map(({ rank }) => {
    while (above.length > 0 && above[above.length - 1] >= rank) above.pop();
    above.push(rank);
    return above.length - 1;
  });
}

/** The block written at line `line` of the note's file (its first is 0), or -1 in the frontmatter. */
export function blockAtLine(note: TextNote, frontmatter: string, line: number): number {
  const starts: number[] = [];
  encodeNote(note, { starts });
  const body = line - (frontmatter.match(/\n/g)?.length ?? 0);
  let found = -1;
  starts.forEach((start, index) => {
    if (start <= body) found = index;
  });
  return found;
}

/** A heading's name as a link spells it: no marks or punctuation a link cannot hold. */
function linkName(text: string): string {
  return text
    .replace(/[#|^:%[\]\\*_~=`]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** The heading a link's `#Heading` or `#Heading#Below it` names, as a block index; -1 for none. */
export function blockOfSubpath(note: TextNote, subpath: string): number {
  const names = subpath.split("#").map(linkName).filter(Boolean);
  if (names.length === 0) return -1;
  let at = 0;
  let found = -1;
  for (const heading of noteHeadings(note)) {
    if (linkName(heading.text) !== names[at]) continue;
    found = heading.index;
    if (++at === names.length) return found;
  }
  return -1;
}

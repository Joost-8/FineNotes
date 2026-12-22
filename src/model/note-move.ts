/**
 * Moving lines of a text note: a list item goes with what is indented under
 * it, a heading with everything it holds, a callout or a code block whole.
 * PURE.
 */

import { calloutLines } from "./note-callout";
import { codeBlockAt } from "./note-code";
import { headingRank, isList, type NoteBlock, type NoteRange, type TextNote } from "./text-note";

/** Blocks `from` to `to`, the last one included. */
export interface Group {
  readonly from: number;
  readonly to: number;
}

/** A list item and the deeper items right under it. */
export function itemGroup(blocks: readonly NoteBlock[], index: number): Group {
  const block = blocks[index];
  if (block?.type !== "text" || !isList(block.kind)) return { from: index, to: index };
  const depth = block.indent ?? 0;
  let to = index;
  for (let i = index + 1; i < blocks.length; i++) {
    const next = blocks[i];
    if (next.type !== "text" || !isList(next.kind) || (next.indent ?? 0) <= depth) break;
    to = i;
  }
  return { from: index, to };
}

/** A heading and all it holds, up to the next of its rank or higher. */
export function headingGroup(blocks: readonly NoteBlock[], index: number): Group {
  const rank = headingRank(blocks[index]);
  let to = index;
  if (rank > 0) {
    for (let i = index + 1; i < blocks.length; i++) {
      const next = headingRank(blocks[i]);
      if (next > 0 && next <= rank) break;
      to = i;
    }
  }
  return { from: index, to };
}

/** What moves with the line at `index`: a callout or code block whole, a list item with its own. */
export function groupAt(blocks: readonly NoteBlock[], index: number): Group {
  const code = codeBlockAt(blocks, index);
  if (code) return code;
  const callouts = calloutLines(blocks);
  if (!callouts[index]) return itemGroup(blocks, index);
  let from = index;
  let to = index;
  while (!callouts[from]?.start) from--;
  while (!callouts[to]?.end) to++;
  return { from, to };
}

/** The blocks of `group` put before what is now at `target` (`blocks.length`: last). */
export function moveGroup(note: TextNote, group: Group, target: number): TextNote {
  const { from, to } = group;
  if (from < 0 || to >= note.blocks.length || (target >= from && target <= to + 1)) return note;
  const next = note.blocks.slice();
  const moved = next.splice(from, to - from + 1);
  next.splice(target > to ? target - moved.length : target, 0, ...moved);
  return { blocks: next };
}

/**
 * What a range touches moved over the group above or below it; the range
 * goes along. Null at the note's edge, and nothing goes above the title. A
 * heading in `folded` takes what it hides with it.
 */
export function moveLines(
  note: TextNote,
  range: NoteRange,
  direction: -1 | 1,
  folded: ReadonlySet<string> = new Set(),
): { note: TextNote; range: NoteRange } | null {
  const { blocks } = note;
  const whole = (index: number): Group =>
    folded.has(blocks[index].id) ? headingGroup(blocks, index) : groupAt(blocks, index);
  const group = whole(range.start.block);
  const { from } = group;
  let { to } = group;
  while (to < range.end.block) to = whole(to + 1).to;
  const first = blocks[0]?.type === "text" && blocks[0].kind === "title" ? 1 : 0;
  if (from < first) return null;
  let target: number;
  if (direction < 0) {
    if (from <= first) return null;
    target = startOfGroupEnding(blocks, from - 1, from);
  } else {
    if (to + 1 >= blocks.length) return null;
    target = groupAt(blocks, to + 1).to + 1;
  }
  const by = direction < 0 ? target - from : target - to - 1;
  return {
    note: moveGroup(note, { from, to }, target),
    range: {
      start: { ...range.start, block: range.start.block + by },
      end: { ...range.end, block: range.end.block + by },
    },
  };
}

/** Where the group whose last block is `last` starts, seen from the line under it. */
function startOfGroupEnding(blocks: readonly NoteBlock[], last: number, mover: number): number {
  const moving = blocks[mover];
  const block = blocks[last];
  const listed = moving.type === "text" && isList(moving.kind);
  if (!listed || block.type !== "text" || !isList(block.kind)) return groupAt(blocks, last).from;
  // An item steps over the one before it at its own depth, that one's items with it.
  const depth = moving.indent ?? 0;
  let at = last;
  while (at > 0) {
    const here = blocks[at];
    if (here.type !== "text" || !isList(here.kind)) return at + 1;
    if ((here.indent ?? 0) <= depth) return at;
    at--;
  }
  return at;
}

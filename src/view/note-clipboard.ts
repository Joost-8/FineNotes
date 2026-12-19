/**
 * Copy, cut and paste in a text note. The browser's own copy takes only the
 * words, so a cut drawing, picture or table would be gone; here the blocks
 * go too. Other apps get plain text and HTML. What was copied is also kept
 * in memory, and a paste that brings the same words back uses that: the
 * iPad's clipboard passes on no type of our own.
 */

import { clipBlocks, clipOf, samePlain, withOwnStrokes, type NoteClip } from "../model/note-clip";
import { decodeNote } from "../model/text-note-file";
import {
  isCollapsed,
  type IdSource,
  type NoteBlock,
  type NoteRange,
  type TextNote,
} from "../model/text-note";

export interface NoteClipboardHost {
  note(): TextNote;
  /** What is selected: text, or a whole section; null when nothing of the note is. */
  range(): NoteRange | null;
  /** Take what is selected out: one undo step. */
  remove(range: NoteRange): void;
  newId: IdSource;
  newStrokeId(): string;
  /** What a drawing without a reading is called in plain text. */
  drawingWord(): string;
}

/** The last thing copied in any note. */
let last: NoteClip | null = null;

export class NoteClipboard {
  constructor(private readonly host: NoteClipboardHost) {}

  /** A copy, or a cut, of what is selected in the note; false when that is nothing of ours. */
  take(event: ClipboardEvent, cut: boolean): boolean {
    const range = this.host.range();
    if (!range || !event.clipboardData) return false;
    const section = this.host.note().blocks[range.start.block]?.type !== "text";
    if (isCollapsed(range) && !section) return false;
    const clip = clipOf(clipBlocks(this.host.note(), range), this.host.drawingWord());
    event.clipboardData.setData("text/plain", clip.plain);
    event.clipboardData.setData("text/html", clip.html);
    event.preventDefault();
    last = clip;
    if (cut) this.host.remove(range);
    return true;
  }

  /** Pasted text as blocks: whole ones when it was copied from a note, else read as Markdown. */
  read(text: string): NoteBlock[] {
    const own = last !== null && samePlain(last.plain, text) ? last.markdown : null;
    const plain = text.replace(/\r\n?/g, "\n").replace(/\n+$/, "");
    if (own === null && !plain) return [];
    const { blocks } = decodeNote(own ?? plain, this.host.newId);
    return withOwnStrokes(blocks, this.host.note(), () => this.host.newStrokeId());
  }
}

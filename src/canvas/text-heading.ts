/**
 * Turn into › Contents heading for typed text (FineNotes#633): what a
 * selected text box is called in the contents, and where its heading sits.
 * The entry itself is a `PageSection`, as a handwritten heading's is: a point
 * and a title, tied to neither ink nor box, so the file needs nothing new.
 *
 * PURE: no DOM, no Obsidian.
 */

import { MAX_PAGE_TITLE_LENGTH, normalizePageTitle } from "../model/contents";
import type { TextBoxElement } from "../model/document";
import { parseMarkdown } from "../model/markdown-text";
import { lineHeightOf } from "../model/text-style";
import { HEADING_SCALE } from "./markdown-layout";
import { textInset } from "./text-layout";

type HeadingBox = Pick<
  TextBoxElement,
  "text" | "markdown" | "fontSize" | "lineHeight" | "padding" | "border" | "rotation"
>;

/** A box and the area it covers on its page, page px. */
export interface CoveredBox {
  box: HeadingBox;
  cover: { x: number; y: number; h: number };
}

export interface TextHeading {
  title: string;
  /** The left of the box and the middle of the title's line, page px. */
  at: { x: number; y: number };
}

/** What starts a plain line without being part of what it says: `#`, a bullet, a tick box. */
const PLAIN_MARK = /^\s*(?:#{1,6}\s+|[•☐☑]\s+|[-*+]\s+(?:\[[ xX]\]\s+)?)/;

/** The line a box's title is on: `scale` is how much larger than the box's text it is drawn. */
interface TitleLine {
  title: string;
  line: number;
  scale: number;
}

/** The first line of a box that says something. */
function firstLine(box: HeadingBox): TitleLine | null {
  if (box.markdown === true) {
    for (const { kind, level, marker, line, spans } of parseMarkdown(box.text)) {
      const said = spans.map((span) => span.text).join("");
      // A numbered title keeps its number, which the reader sees and looks for.
      const title = cutTitle(kind === "number" ? `${marker} ${said}` : said);
      if (title !== undefined && said.trim() !== "") {
        return { title, line, scale: HEADING_SCALE[level - 1] ?? 1 };
      }
    }
    return null;
  }
  const lines = box.text.split("\n");
  for (let line = 0; line < lines.length; line++) {
    const title = cutTitle(lines[line].replace(PLAIN_MARK, ""));
    if (title !== undefined) return { title, line, scale: 1 };
  }
  return null;
}

/** A line as a title: a long one ends after a whole word where it can. */
function cutTitle(raw: string): string | undefined {
  const line = raw.replace(/\s+/g, " ").trim();
  const title = normalizePageTitle(line);
  if (title === undefined || line.length <= MAX_PAGE_TITLE_LENGTH) return title;
  // The cut already fell between two words.
  if (line[title.length] === " ") return title;
  const space = title.lastIndexOf(" ");
  return space >= MAX_PAGE_TITLE_LENGTH / 2 ? title.slice(0, space) : title;
}

/**
 * The heading the selected boxes make: the first line of the topmost box
 * that says anything, level with that line. `null` when none does.
 */
export function textHeading(boxes: readonly CoveredBox[]): TextHeading | null {
  const topDown = [...boxes].sort((a, b) => a.cover.y - b.cover.y || a.cover.x - b.cover.x);
  for (const { box, cover } of topDown) {
    const first = firstLine(box);
    if (!first) continue;
    const middle = cover.y + cover.h / 2;
    const lineBox = box.fontSize * lineHeightOf(box);
    const level = cover.y + textInset(box).y + (first.line + first.scale / 2) * lineBox;
    // A turned box has no level first line: its middle, as ink has.
    const y = box.rotation ? middle : Math.min(middle, level);
    return { title: first.title, at: { x: cover.x, y } };
  }
  return null;
}

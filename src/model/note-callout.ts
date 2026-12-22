/**
 * Callouts in a text note: a group of quote lines whose first names a type,
 * as Obsidian writes them (`> [!warning] Mind the step`). The type is kept on
 * that first line ({@link Callout}); what follows it is its title, and the
 * quote lines under it are what it says. PURE.
 */

import {
  blockText,
  replaceBlock,
  textBlock,
  type Callout,
  type NoteBlock,
  type NoteRange,
  type TextBlock,
  type TextNote,
  type TextRun,
} from "./text-note";

/** How a callout looks: Obsidian's many types come down to these. */
export type CalloutLook =
  "note" | "tip" | "info" | "question" | "success" | "warning" | "danger" | "example";

/** The types offered, each look once. */
export const CALLOUT_LOOKS: readonly CalloutLook[] = [
  "note",
  "tip",
  "info",
  "question",
  "success",
  "warning",
  "danger",
  "example",
];

/** Each look's icon, from Obsidian's own set. */
export const CALLOUT_ICONS: Readonly<Record<CalloutLook, string>> = {
  note: "pencil",
  tip: "lightbulb",
  info: "info",
  question: "circle-help",
  success: "circle-check",
  warning: "triangle-alert",
  danger: "zap",
  example: "list",
};

/** Obsidian's other names for them. */
const ALIASES: Readonly<Record<string, CalloutLook>> = {
  hint: "tip",
  important: "tip",
  abstract: "info",
  summary: "info",
  tldr: "info",
  todo: "info",
  help: "question",
  faq: "question",
  check: "success",
  done: "success",
  caution: "warning",
  attention: "warning",
  failure: "danger",
  fail: "danger",
  missing: "danger",
  error: "danger",
  bug: "danger",
};

/** How a type is shown; one nobody knows (a theme's own) as a note. */
export function calloutLook(type: string): CalloutLook {
  // "info|left": what follows the bar is a theme's.
  const id = type.split("|")[0].trim().toLowerCase();
  return CALLOUT_LOOKS.find((look) => look === id) ?? ALIASES[id] ?? "note";
}

const OPENER = /^\[!([^\]\n]+)\]([+-]?)(?: +|$)/;

/** A quote line's callout and the text after it, when it opens one. */
export function readCallout(text: string): { callout: Callout; rest: string } | null {
  const open = OPENER.exec(text);
  if (!open) return null;
  const fold = open[2] === "+" || open[2] === "-" ? open[2] : undefined;
  return {
    callout: { type: open[1], ...(fold ? { fold } : {}) },
    rest: text.slice(open[0].length),
  };
}

/** What a callout's first line starts with in the file. */
export function calloutOpener(callout: Callout): string {
  return `[!${callout.type}]${callout.fold ?? ""}`;
}

function isQuote(block: NoteBlock | undefined): block is TextBlock {
  return block?.type === "text" && block.kind === "quote";
}

/** Whether quote line `index` starts a group of its own, rather than going on with the one above. */
function startsGroup(blocks: readonly NoteBlock[], index: number): boolean {
  const block = blocks[index] as TextBlock;
  return block.callout !== undefined || block.apart === true || !isQuote(blocks[index - 1]);
}

/** Each line's place in a callout: its look, and whether it is the first or the last; null outside. */
export function calloutLines(
  blocks: readonly NoteBlock[],
): Array<{ look: CalloutLook; start: boolean; end: boolean } | null> {
  let look: CalloutLook | null = null;
  return blocks.map((block, i) => {
    if (!isQuote(block)) {
      look = null;
      return null;
    }
    const start = startsGroup(blocks, i);
    if (start) look = block.callout ? calloutLook(block.callout.type) : null;
    if (!look) return null;
    const end = !isQuote(blocks[i + 1]) || startsGroup(blocks, i + 1);
    return { look, start, end };
  });
}

/** The runs without their first `count` characters. */
function dropped(runs: readonly TextRun[], count: number): TextRun[] {
  let left = count;
  return runs.map((run) => {
    const cut = Math.min(left, run.text.length);
    left -= cut;
    return { ...run, text: run.text.slice(cut) };
  });
}

/**
 * A callout typed as in Markdown: "[!tip]" at the start of a line of text or
 * a quote, with the caret right after it. The note with the line a callout,
 * or null.
 */
export function typedCallout(note: TextNote, index: number, caret: number): TextNote | null {
  const block = note.blocks[index];
  if (block?.type !== "text" || (block.kind !== "body" && block.kind !== "quote")) return null;
  const typed = blockText(block).slice(0, caret);
  const found = /^\[![\p{L}\p{N}_ -]+\][+-]?$/u.test(typed) ? readCallout(typed) : null;
  if (!found) return null;
  const line = textBlock(block.id, "quote", dropped(block.runs, caret), {
    indent: block.indent,
    callout: found.callout,
  });
  return replaceBlock(note, index, line);
}

/**
 * The callout button: the lines a range touches become one callout, the
 * first its title. On a callout it takes the callout off: what it said is
 * text again.
 */
export function toggleCallout(note: TextNote, range: NoteRange): TextNote {
  const { blocks } = note;
  let from = range.start.block;
  let to = range.end.block;
  const lines = calloutLines(blocks);
  const next = blocks.slice();
  if (lines[from]) {
    while (!lines[from]?.start) from--;
    while (!lines[to]?.end && to < blocks.length - 1 && lines[to + 1]) to++;
    for (let i = from; i <= to; i++) {
      const block = next[i];
      if (lines[i] && block.type === "text") {
        next[i] = textBlock(block.id, "body", block.runs, { indent: block.indent });
      }
    }
    return { blocks: next };
  }
  let first = true;
  for (let i = from; i <= to; i++) {
    const block = next[i];
    if (block.type !== "text" || block.kind === "mono") continue;
    next[i] = textBlock(block.id, "quote", block.runs, {
      indent: block.indent,
      ...(first ? { callout: { type: "note" } } : {}),
    });
    first = false;
  }
  return first ? note : { blocks: next };
}

/** The callout that starts at `index` with another type; how it folds in Obsidian is kept. */
export function setCalloutType(note: TextNote, index: number, type: CalloutLook): TextNote {
  const block = note.blocks[index];
  if (block?.type !== "text" || !block.callout) return note;
  if (calloutLook(block.callout.type) === type) return note;
  const callout = { ...block.callout, type };
  return replaceBlock(note, index, textBlock(block.id, "quote", block.runs, { ...block, callout }));
}

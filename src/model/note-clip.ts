/**
 * What copying or cutting in a text note puts on the clipboard, in the
 * three forms a paste may want: the blocks themselves as the note's own
 * Markdown (pasting into a note brings drawings, pictures, tables and
 * styles back whole), plain text for an app that takes only that, and HTML
 * for one that shows styles. PURE.
 */

import { inkReadingHash } from "./ink-reading";
import { encodeNote } from "./text-note-file";
import {
  BOLD,
  CODE,
  HIGHLIGHTS,
  ITALIC,
  STRIKE,
  UNDERLINE,
  blockLength,
  blockText,
  isList,
  listMarkers,
  sliceRuns,
  textBlock,
  type GraphBlock,
  type NoteBlock,
  type NoteRange,
  type TextBlock,
  type TextKind,
  type TextNote,
  type TextRun,
} from "./text-note";

export interface NoteClip {
  /** The note's own Markdown, drawings included. */
  markdown: string;
  plain: string;
  html: string;
}

/**
 * The blocks a range covers, cut to it at both ends. Part of one paragraph
 * is words, not a heading or a list item: it flows into where it is pasted.
 */
export function clipBlocks(note: TextNote, range: NoteRange): NoteBlock[] {
  const { start, end } = range;
  const out: NoteBlock[] = [];
  for (let i = start.block; i <= end.block; i++) {
    const block = note.blocks[i];
    if (!block) continue;
    if (block.type !== "text") {
      out.push(block);
      continue;
    }
    const from = i === start.block ? start.offset : 0;
    const to = i === end.block ? end.offset : blockLength(block);
    if (start.block === end.block) {
      return [textBlock(block.id, "body", sliceRuns(block.runs, from, to))];
    }
    if (i === end.block && to === 0) continue;
    const whole = from === 0 && to === blockLength(block);
    out.push(
      whole ? block : textBlock(block.id, block.kind, sliceRuns(block.runs, from, to), block),
    );
  }
  return out;
}

/** `drawing` is what handwriting nobody has read is called in plain text: it never goes silently. */
export function clipOf(blocks: readonly NoteBlock[], drawing = ""): NoteClip {
  return {
    markdown: encodeNote({ blocks }),
    plain: plainOf(blocks, drawing),
    html: htmlOf(blocks, drawing),
  };
}

/** Plain text as two clipboards compare it: line breaks, hard spaces and the end may have changed on the way. */
export function samePlain(a: string, b: string): boolean {
  const clean = (text: string): string =>
    text
      .replace(/\r\n?/g, "\n")
      .replace(/\u00a0/g, " ")
      .trimEnd();
  return clean(a) === clean(b);
}

/**
 * Pasted drawings get strokes of their own where the note still has the
 * ones they were copied from: two sections never share a stroke's id.
 */
export function withOwnStrokes(
  blocks: readonly NoteBlock[],
  note: TextNote,
  newStrokeId: () => string,
): NoteBlock[] {
  const taken = new Set<string>();
  for (const block of note.blocks) {
    if (block.type === "ink") for (const stroke of block.strokes) taken.add(stroke.id);
  }
  return blocks.map((block) => {
    if (block.type !== "ink" || !block.strokes.some((s) => taken.has(s.id))) return block;
    const strokes = block.strokes.map((s) => ({ ...s, id: newStrokeId() }));
    const { reading } = block;
    // The reading still fits: only the ids it was hashed with are new.
    if (reading?.of !== inkReadingHash(block.strokes)) return { ...block, strokes };
    return { ...block, strokes, reading: { ...reading, of: inkReadingHash(strokes) } };
  });
}

// ---------------------------------------------------------------- plain text

function plainOf(blocks: readonly NoteBlock[], drawing: string): string {
  const markers = listMarkers(blocks);
  const lines: string[] = [];
  blocks.forEach((block, i) => {
    switch (block.type) {
      case "text":
        lines.push(plainLine(block, markers[i]));
        break;
      case "ink":
        if (block.reading?.text || drawing) lines.push(block.reading?.text || drawing);
        break;
      case "image":
      case "audio":
        lines.push(`![[${block.path}]]`);
        if (block.type === "image" && block.caption) lines.push(block.caption);
        break;
      case "rule":
        lines.push("---");
        break;
      case "table":
        lines.push(...block.rows.map((row) => row.join("\t").replace(/\n/g, " ")));
        break;
      case "graph":
        lines.push(graphWords(block) || drawing);
        break;
      case "raw":
        lines.push(block.text);
        break;
    }
  });
  return lines.join("\n");
}

/** What a graph plots, one function after another. */
function graphWords(block: GraphBlock): string {
  const lines: unknown = block.spec.expressions;
  return Array.isArray(lines) ? lines.filter((l) => typeof l === "string" && l).join(", ") : "";
}

function plainLine(block: TextBlock, marker: string | null): string {
  const text = blockText(block);
  if (!isList(block.kind)) return text;
  const sign = block.kind === "check" ? (block.checked ? "[x]" : "[ ]") : (marker ?? "-");
  return `${"\t".repeat(block.indent ?? 0)}${sign} ${text}`;
}

// ---------------------------------------------------------------- HTML

const TAGS: Partial<Record<TextKind, string>> = {
  title: "h1",
  heading: "h2",
  subheading: "h3",
  quote: "blockquote",
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function htmlRuns(runs: readonly TextRun[]): string {
  let out = "";
  for (const run of runs) {
    let html = escapeHtml(run.text);
    if (run.marks & CODE) html = `<code>${html}</code>`;
    if (HIGHLIGHTS.some((h) => (run.marks & h.mark) !== 0)) html = `<mark>${html}</mark>`;
    if (run.marks & STRIKE) html = `<s>${html}</s>`;
    if (run.marks & UNDERLINE) html = `<u>${html}</u>`;
    if (run.marks & ITALIC) html = `<i>${html}</i>`;
    if (run.marks & BOLD) html = `<b>${html}</b>`;
    out += html;
  }
  return out;
}

function listTag(kind: TextKind): string {
  if (kind === "number") return "<ol>";
  if (kind === "upper") return '<ol type="A">';
  return kind === "lower" ? '<ol type="a">' : "<ul>";
}

function htmlOf(blocks: readonly NoteBlock[], drawing: string): string {
  let out = "";
  /** The lists open now, outermost first. */
  const open: string[] = [];
  const closeTo = (depth: number): void => {
    while (open.length > depth) out += open.pop()?.startsWith("<ol") ? "</ol>" : "</ul>";
  };
  blocks.forEach((block, i) => {
    if (block.type === "text" && isList(block.kind)) {
      const depth = (block.indent ?? 0) + 1;
      const tag = listTag(block.kind);
      closeTo(depth);
      if (open.length === depth && open[depth - 1] !== tag) closeTo(depth - 1);
      while (open.length < depth) {
        open.push(tag);
        out += tag;
      }
      const box = block.kind === "check" ? (block.checked ? "&#9745; " : "&#9744; ") : "";
      out += `<li>${box}${htmlRuns(block.runs)}</li>`;
      return;
    }
    closeTo(0);
    if (block.type === "text" && block.kind === "mono") {
      const before = blocks[i - 1];
      const after = blocks[i + 1];
      if (!(before?.type === "text" && before.kind === "mono")) out += "<pre><code>";
      out += escapeHtml(blockText(block));
      out += after?.type === "text" && after.kind === "mono" ? "\n" : "</code></pre>";
    } else if (block.type === "text") {
      const tag = TAGS[block.kind] ?? "p";
      out += `<${tag}>${htmlRuns(block.runs) || "<br>"}</${tag}>`;
    } else if (block.type === "table") {
      const rows = block.rows.map((row, r) => {
        const cell = r === 0 ? "th" : "td";
        const html = (text: string): string => escapeHtml(text).replace(/\n/g, "<br>");
        return `<tr>${row.map((text) => `<${cell}>${html(text)}</${cell}>`).join("")}</tr>`;
      });
      out += `<table>${rows.join("")}</table>`;
    } else if (block.type === "ink" && (block.reading?.text || drawing)) {
      out += `<p>${escapeHtml(block.reading?.text || drawing).replace(/\n/g, "<br>")}</p>`;
    } else if (block.type === "image" || block.type === "audio") {
      out += `<p>${escapeHtml(`![[${block.path}]]`)}</p>`;
      if (block.type === "image" && block.caption) out += `<p>${escapeHtml(block.caption)}</p>`;
    } else if (block.type === "rule") {
      out += "<hr>";
    } else if (block.type === "graph" || block.type === "raw") {
      out += `<p>${escapeHtml(plainOf([block], drawing)).replace(/\n/g, "<br>")}</p>`;
    }
  });
  closeTo(0);
  return out;
}

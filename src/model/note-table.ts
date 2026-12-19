/**
 * A table in a text note: rows of plain-text cells, the first row its
 * header, as in Apple Notes and Markdown. PURE: every edit returns a new
 * block and leaves the one it was given alone.
 *
 * On disk a table is a GitHub-style Markdown table (`text-note-file.ts`),
 * so Obsidian's reading view shows it as a table too.
 */

import type { ColumnAlign, TableBlock } from "./text-note";

/** A new table's size: a header and two rows, two columns (Apple Notes' first table). */
export const TABLE_DEFAULT_ROWS = 3;
export const TABLE_DEFAULT_COLUMNS = 2;
/** The most a table is made or grown to here; one a file brings in larger is kept whole. */
export const TABLE_MAX_ROWS = 200;
export const TABLE_MAX_COLUMNS = 12;

/** A table of `rows` by `columns` empty cells. */
export function emptyTable(
  id: string,
  rows = TABLE_DEFAULT_ROWS,
  columns = TABLE_DEFAULT_COLUMNS,
): TableBlock {
  const r = Math.max(1, Math.min(TABLE_MAX_ROWS, Math.round(rows)));
  const c = Math.max(1, Math.min(TABLE_MAX_COLUMNS, Math.round(columns)));
  return { type: "table", id, rows: Array.from({ length: r }, () => Array<string>(c).fill("")) };
}

/** Every row as long as the longest: a ragged table read from a file is squared up. */
export function squareRows(rows: readonly (readonly string[])[]): string[][] {
  const width = Math.max(1, ...rows.map((row) => row.length));
  const out = rows.map((row) => {
    const cells = row.map((cell) => cleanCell(cell));
    while (cells.length < width) cells.push("");
    return cells;
  });
  return out.length > 0 ? out : [[""]];
}

/** A cell's text, its line breaks all one kind; on disk each is a `<br>`. */
export function cleanCell(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

/** How many lines a row is tall. */
export function rowLineCount(cells: readonly string[]): number {
  return Math.max(1, ...cells.map((cell) => cell.split("\n").length));
}

export function columnCount(block: TableBlock): number {
  return block.rows[0]?.length ?? 0;
}

/** The table with one cell's text set; the same block when nothing changed. */
export function setCell(block: TableBlock, row: number, column: number, text: string): TableBlock {
  const current = block.rows[row]?.[column];
  const clean = cleanCell(text);
  if (current === undefined || current === clean) return block;
  const rows = block.rows.map((cells, r) =>
    r === row ? cells.map((cell, c) => (c === column ? clean : cell)) : cells,
  );
  return { ...block, rows };
}

/** A new empty row at index `at` (clamped), below the header at the least. */
export function addRow(block: TableBlock, at: number): TableBlock {
  if (block.rows.length >= TABLE_MAX_ROWS) return block;
  const index = Math.max(1, Math.min(block.rows.length, Math.round(at)));
  const rows = block.rows.slice();
  rows.splice(index, 0, Array<string>(columnCount(block)).fill(""));
  return { ...block, rows };
}

/** A new empty column at index `at` (clamped). */
export function addColumn(block: TableBlock, at: number): TableBlock {
  const width = columnCount(block);
  if (width >= TABLE_MAX_COLUMNS) return block;
  const index = Math.max(0, Math.min(width, Math.round(at)));
  const rows = block.rows.map((cells) => {
    const next = cells.slice();
    next.splice(index, 0, "");
    return next;
  });
  if (!block.align) return { ...block, rows };
  const align = block.align.slice();
  align.splice(index, 0, null);
  return { ...block, rows, align };
}

/** The table without row `at`; null when that would leave no row. */
export function removeRow(block: TableBlock, at: number): TableBlock | null {
  if (at < 0 || at >= block.rows.length) return block;
  if (block.rows.length <= 1) return null;
  return { ...block, rows: block.rows.filter((_, r) => r !== at) };
}

/** The table without column `at`; null when that would leave no column. */
export function removeColumn(block: TableBlock, at: number): TableBlock | null {
  const width = columnCount(block);
  if (at < 0 || at >= width) return block;
  if (width <= 1) return null;
  const rows = block.rows.map((cells) => cells.filter((_, c) => c !== at));
  return withAlign(
    { ...block, rows },
    block.align?.filter((_, c) => c !== at),
  );
}

/** `block` with its columns aligned so; the field is absent when none is. */
function withAlign(block: TableBlock, align: readonly ColumnAlign[] | undefined): TableBlock {
  const { align: _old, ...rest } = block;
  return align?.some((side) => side !== null) ? { ...rest, align } : rest;
}

// ---------------------------------------------------------------- Markdown

/**
 * The line each row was read from. An edit makes a new row only where it
 * changed one, so every other row is written as the file had it.
 */
const rowLines = new WeakMap<readonly string[], string>();

/** A cell's text as a Markdown table cell: a pipe is escaped, and a backslash that would escape. */
function encodeCell(text: string): string {
  return text
    .trim()
    .replace(/\\(?=[\\|\n]|$)/g, "\\\\")
    .replace(/\|/g, "\\|")
    .replace(/\n/g, "<br>");
}

const RULES: Readonly<Record<"left" | "center" | "right", string>> = {
  left: ":---",
  center: ":---:",
  right: "---:",
};

/** A table as its Markdown lines: header, separator, rows. */
export function encodeTable(block: TableBlock): string[] {
  const width = Math.max(1, ...block.rows.map((row) => row.length));
  const rows = block.rows.length > 0 ? block.rows : [Array<string>(width).fill("")];
  const line = (cells: readonly string[]): string =>
    rowLines.get(cells) ?? fresh([...cells, ...Array<string>(width - cells.length).fill("")]);
  const fresh = (cells: readonly string[]): string =>
    `| ${cells.map((cell) => encodeCell(cell) || " ").join(" | ")} |`.replace(/ {2,}\|/g, " |");
  const rule = (column: number): string => {
    const side = block.align?.[column];
    return side ? RULES[side] : "---";
  };
  const separator = `| ${Array.from({ length: width }, (_, c) => rule(c)).join(" | ")} |`;
  return [line(rows[0]), separator, ...rows.slice(1).map(line)];
}

/** A Markdown table row's cells, its escapes undone. */
export function splitTableRow(line: string): string[] {
  let text = line.trim();
  if (text.startsWith("|")) text = text.slice(1);
  if (text.endsWith("|") && !text.endsWith("\\|")) text = text.slice(0, -1);
  const cells: string[] = [];
  let cell = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\\" && (text[i + 1] === "|" || text[i + 1] === "\\")) {
      cell += text[i + 1];
      i++;
    } else if (c === "|") {
      cells.push(cell.trim());
      cell = "";
    } else {
      cell += c;
    }
  }
  cells.push(cell.trim());
  return cells.map((text) => text.replace(/ *<br *\/?> */gi, "\n"));
}

const SEPARATOR = /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

/** Whether a table starts at line `i`: a row of pipes, then a separator line. */
export function tableStartsAt(lines: readonly string[], i: number): boolean {
  const head = lines[i];
  const rule = lines[i + 1];
  return (
    head !== undefined &&
    rule !== undefined &&
    head.trimStart().startsWith("|") &&
    SEPARATOR.test(rule.trim()) &&
    // A lone dash is a list item.
    /\||-{3}/.test(rule) &&
    splitTableRow(rule).length === splitTableRow(head).length
  );
}

/** The table starting at line `i` and the index of its last line. */
export function readTable(
  lines: readonly string[],
  i: number,
  id: string,
): { block: TableBlock; end: number } {
  const rows: string[][] = [splitTableRow(lines[i])];
  let end = i + 1;
  while (end + 1 < lines.length && lines[end + 1].trimStart().startsWith("|")) {
    end++;
    rows.push(splitTableRow(lines[end]));
  }
  const square = squareRows(rows);
  square.forEach((row, r) => rowLines.set(row, lines[r === 0 ? i : i + 1 + r]));
  const align = splitTableRow(lines[i + 1]).map((cell): ColumnAlign => {
    const left = cell.startsWith(":");
    const right = cell.endsWith(":");
    return left && right ? "center" : right ? "right" : left ? "left" : null;
  });
  return { block: withAlign({ type: "table", id, rows: square }, align), end };
}

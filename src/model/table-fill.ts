/**
 * The colours of a table's rows and columns: `TableElement.rowFills` and
 * `colFills`, one entry per row and per column, `null` where there is none.
 *
 * Each colour is kept as a soft tint ({@link softFill}, as a shape's soft
 * fill), never solid: the paper shows through it, so typed text and
 * handwriting read on it on white paper, on dark paper and on dark pages
 * alike, whichever colour was picked.
 *
 * A colour belongs to its row or column and travels with it. A new row or
 * column has none of its own; the colours that cross it run on through it.
 * Which one shows where a row crosses a column is `canvas/table-layout`'s
 * `cellFills`: the row's.
 *
 * Pure: no DOM, no Obsidian.
 */

import type { TableElement } from "./document";
import { hexToRgb, parseHexColor, rgbToHex } from "./colors";
import { TINT_ALPHA, readFill, withAlpha } from "./shape-style";

/** What a colour is given to: the row or the column of a cell. */
export type FillAxis = "row" | "col";

/** The colours offered for a row or a column, each shown and kept as its tint: with "none", one row. */
export const TABLE_FILL_COLORS: readonly string[] = [
  "#fa5252",
  "#fd7e14",
  "#fcc419",
  "#40c057",
  "#228be6",
  "#7950f2",
  "#868e96",
];

/** `color` as a row or a column keeps it: a soft tint. */
export function softFill(color: string): string {
  return withAlpha(color, TINT_ALPHA);
}

/** The colour a kept fill was made from, `#rrggbb`; `null` for none. */
export function fillBase(fill: string | null): string | null {
  return fill === null ? null : fill.slice(0, 7);
}

/** `color`'s tint as it looks on `paper` (both `#rrggbb`; other paper counts as white). */
export function tintOn(color: string, paper: string): string {
  const over = hexToRgb(color);
  if (!over) return color;
  const under = hexToRgb(parseHexColor(paper) ?? "#ffffff") ?? { r: 255, g: 255, b: 255 };
  const mix = (a: number, b: number): number => Math.round(a * TINT_ALPHA + b * (1 - TINT_ALPHA));
  return rgbToHex({ r: mix(over.r, under.r), g: mix(over.g, under.g), b: mix(over.b, under.b) });
}

/** The colour of row or column `index`, `null` when it has none or is not there. */
export function fillAt(
  table: Pick<TableElement, "rowFills" | "colFills">,
  axis: FillAxis,
  index: number,
): string | null {
  return (axis === "row" ? table.rowFills : table.colFills)?.[index] ?? null;
}

/**
 * Give row or column `index` the tint of `color`, or take its colour away
 * (`null`). Nothing outside the table, and nothing for what is no colour. The
 * list is made with the first colour and goes again with the last.
 */
export function setTableFill(
  table: TableElement,
  axis: FillAxis,
  index: number,
  color: string | null,
): void {
  const count = axis === "row" ? table.rows.length : table.cols.length;
  if (!Number.isInteger(index) || index < 0 || index >= count) return;
  const hex = color === null ? null : parseHexColor(color);
  if (color !== null && hex === null) return;
  const key = axis === "row" ? "rowFills" : "colFills";
  if (hex === null && !table[key]) return;
  const fills = (table[key] ??= Array.from({ length: count }, () => null));
  fills[index] = hex === null ? null : softFill(hex);
  dropEmptyFills(table);
}

/** A row or column went in at `index`: it has no colour of its own. */
export function insertFill(table: TableElement, axis: FillAxis, index: number): void {
  (axis === "row" ? table.rowFills : table.colFills)?.splice(index, 0, null);
}

/** Row or column `index` went out, and its colour with it. */
export function removeFill(table: TableElement, axis: FillAxis, index: number): void {
  (axis === "row" ? table.rowFills : table.colFills)?.splice(index, 1);
  dropEmptyFills(table);
}

/** The stored colours of `count` rows or columns, padded and cut to them; `undefined` for none. */
export function readFills(raw: unknown, count: number): Array<string | null> | undefined {
  if (!Array.isArray(raw)) return undefined;
  const fills = Array.from({ length: count }, (_, i) => readFill(raw[i]) ?? null);
  return fills.some((fill) => fill !== null) ? fills : undefined;
}

/** A table without colours is stored as it always was. */
function dropEmptyFills(table: TableElement): void {
  if (table.rowFills?.every((fill) => fill === null)) delete table.rowFills;
  if (table.colFills?.every((fill) => fill === null)) delete table.colFills;
}

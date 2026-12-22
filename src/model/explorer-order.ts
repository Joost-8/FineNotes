/**
 * Where a notebook's folder goes in the file explorer: among the files, in the
 * order the explorer is set to, as the notebook it stands for. Obsidian lists
 * every folder first, by name, then the files in the chosen order.
 *
 * Pure: the view says what each row is.
 */

import { byName } from "./natural-sort";

export interface ExplorerRow {
  kind: "folder" | "notebook" | "file";
  /** What it is sorted by: a file's name without extension, a notebook's folder name. */
  name: string;
  /** A file's own times, or those of a notebook folder's notebook file. */
  mtime?: number;
  ctime?: number;
}

type Compare = (a: ExplorerRow, b: ExplorerRow) => number;

const newest =
  (key: "mtime" | "ctime"): Compare =>
  (a, b) =>
    (b[key] ?? NaN) - (a[key] ?? NaN);
const reverse =
  (compare: Compare): Compare =>
  (a, b) =>
    compare(b, a);
const name: Compare = (a, b) => byName(a.name, b.name);

/** Obsidian's names for the explorer's six orders. */
const ORDERS = new Map<unknown, Compare>([
  ["alphabetical", name],
  ["alphabeticalReverse", reverse(name)],
  ["byModifiedTime", newest("mtime")],
  ["byModifiedTimeReverse", reverse(newest("mtime"))],
  ["byCreatedTime", newest("ctime")],
  ["byCreatedTimeReverse", reverse(newest("ctime"))],
]);

/**
 * The order to show `rows` in, as indexes into it, or `null` to leave them as
 * they are: when no notebook is among them, when `sortOrder` is not one of
 * Obsidian's, or when the rows do not come as Obsidian sorts them (folders
 * first, then files in that order), so another plugin's own order stays.
 *
 * Folders keep their places before the files. Equal rows keep the order they
 * came in, a notebook before a file.
 */
export function explorerOrder(rows: readonly ExplorerRow[], sortOrder: unknown): number[] | null {
  const compare = ORDERS.get(sortOrder);
  if (!compare || !rows.some((row) => row.kind === "notebook")) return null;
  const folders: number[] = [];
  const notebooks: number[] = [];
  const files: number[] = [];
  for (const [i, row] of rows.entries()) {
    if (row.kind === "file") {
      const last = files.at(-1);
      // Written so that a missing time (NaN) counts as out of order.
      if (last !== undefined && !(compare(rows[last], row) <= 0)) return null;
      files.push(i);
    } else {
      if (files.length > 0) return null;
      (row.kind === "folder" ? folders : notebooks).push(i);
    }
  }
  const listed = [...notebooks, ...files];
  if (listed.some((i) => Number.isNaN(compare(rows[i], rows[i])))) return null;
  listed.sort((a, b) => compare(rows[a], rows[b]));
  return [...folders, ...listed];
}

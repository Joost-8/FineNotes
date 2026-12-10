/**
 * Files a note points at follow it when they are renamed or moved (#14): PDF
 * pages, pictures, recordings and their transcripts, and the note's own
 * attachment folders. Those paths live inside the compressed payload, where
 * Obsidian's "Automatically update internal links" cannot see them, so the
 * plugin keeps a log of the moves it saw in the vault and relinks a note from
 * it: an open note at once, a closed one the next time it opens.
 *
 * A path is only ever relinked when its file is gone and the move it is
 * followed through leads to a file that exists. A guess by file name (a PDF
 * moved outside Obsidian, or before this log existed) is never made here: two
 * courses can both have a "Lecture 1.pdf", and the right one may simply not
 * have synced yet. A note that came in from outside with its files beside it
 * finds them relative to itself instead (`nearbyTarget`).
 *
 * Pure: no DOM, no Obsidian.
 */

import type { InkDocument } from "./document";

/** One rename or move seen in the vault; a folder's covers everything inside it. */
export interface FileMove {
  from: string;
  to: string;
}

/** Moves kept, newest last. A note closed for longer than this many moves keeps its old paths. */
export const MOVE_LOG_LIMIT = 500;

/** `path` itself or anything inside it, as a folder. */
function inside(path: string, folder: string): boolean {
  return path === folder || path.startsWith(`${folder}/`);
}

/**
 * `log` with the move of `from` to `to` added. Earlier moves *away* from
 * `to` (or from inside it) are dropped: something is there again now, and a
 * note that still points there means the new arrival. Untrusted entries (not
 * two different non-empty strings) are dropped too, so a hand-edited
 * `data.json` cannot make a lookup throw.
 */
export function recordMove(log: readonly unknown[], from: string, to: string): FileMove[] {
  const kept = cleanMoveLog(log).filter((move) => !inside(move.from, to));
  if (from && to && from !== to) kept.push({ from, to });
  return kept.slice(-MOVE_LOG_LIMIT);
}

/** A stored log, with anything that is not a move left out. */
export function cleanMoveLog(log: unknown): FileMove[] {
  if (!Array.isArray(log)) return [];
  const moves: FileMove[] = [];
  for (const entry of log as unknown[]) {
    if (typeof entry !== "object" || entry === null) continue;
    const { from, to } = entry as Record<string, unknown>;
    if (typeof from === "string" && typeof to === "string" && from && to && from !== to) {
      moves.push({ from, to });
    }
  }
  return moves.slice(-MOVE_LOG_LIMIT);
}

/**
 * Where `path` went: every move from the oldest on that names it (or a folder
 * it is in) carries it along, so "folder renamed, then the file moved out of
 * it" lands where the file is now. One pass in order, so a move and its move
 * back cannot loop.
 */
export function followMoves(log: readonly FileMove[], path: string): string {
  let current = path;
  for (const move of log) {
    if (inside(current, move.from)) current = move.to + current.slice(move.from.length);
  }
  return current;
}

/**
 * The relink for `path`, or `undefined` to leave it: only when nothing is at
 * `path` and the log leads to something that is.
 */
export function movedTarget(
  log: readonly FileMove[],
  exists: (path: string) => boolean,
  path: string,
): string | undefined {
  if (!path || exists(path)) return undefined;
  const to = followMoves(log, path);
  return to !== path && exists(to) ? to : undefined;
}

/**
 * The relink for a folder the note saves its files in, or `undefined` to
 * leave it. Such a folder is made when the first file is saved there, so it
 * may not exist yet: a board makes only its own folder. It then follows the
 * nearest folder above it that moved to a place that exists (a board's
 * folder renamed from "Ideas" to "Plans" takes "Ideas/Images" along to
 * "Plans/Images"), so the next picture does not bring back the old folder.
 * Nothing is relinked while the folder, or a folder above it on the way up,
 * is still there: what is there now is where it saves.
 */
export function movedFolderTarget(
  log: readonly FileMove[],
  exists: (path: string) => boolean,
  path: string,
): string | undefined {
  const moved = movedTarget(log, exists, path);
  if (moved !== undefined || !path || exists(path)) return moved;
  for (let above = parentOf(path); above; above = parentOf(above)) {
    if (exists(above)) return undefined;
    const to = followMoves(log, above);
    if (to !== above && exists(to)) {
      const target = followMoves(log, path);
      return target.startsWith(`${to}/`) ? target : undefined;
    }
  }
  return undefined;
}

/** The folder `path` is in; `""` at the vault's root. */
function parentOf(path: string): string {
  return path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
}

/**
 * Where a path a note holds is now when nothing is at it and no logged move
 * explains it: the note came in from outside the vault with its files beside
 * it (another vault, a converter, a folder copied in by hand), so its paths
 * still begin where it was made, and the vault Obsidian saw no move in.
 *
 * Its paths are then read as relative to the note: the longest tail of the
 * path found below the note's own folder, or below a folder above it
 * (`Physik/Heft/Images/a.pdf` → `School/Physik/Heft/Images/a.pdf`). A tail of
 * the file name alone is only looked for in the note's own folder. What is
 * found must lie in the note's own folder or below it, or directly in a
 * folder above it (a course's shared PDF): never in a folder beside it,
 * where another notebook's `Images/page 1.png` may sit, so this stays the
 * note's own files and never a guess by name across the vault.
 * Either Unicode spelling is found (macOS writes "ü" as "u" and a mark).
 */
export function nearbyTarget(
  notePath: string,
  exists: (path: string) => boolean,
  path: string,
): string | undefined {
  if (!path || exists(path)) return undefined;
  const segments = path.split("/").filter((s) => s !== "");
  const noteFolder = notePath.includes("/") ? notePath.slice(0, notePath.lastIndexOf("/")) : "";
  const folders: string[] = [];
  for (let f = noteFolder; ; f = f.includes("/") ? f.slice(0, f.lastIndexOf("/")) : "") {
    folders.push(f);
    if (f === "") break;
  }
  const ours = (candidate: string): boolean => {
    const dir = candidate.includes("/") ? candidate.slice(0, candidate.lastIndexOf("/")) : "";
    return folders.includes(dir) || noteFolder === "" || candidate.startsWith(`${noteFolder}/`);
  };
  for (let n = segments.length; n >= 1; n--) {
    const tail = segments.slice(-n).join("/");
    const spellings = [...new Set([tail, tail.normalize("NFC"), tail.normalize("NFD")])];
    for (const folder of n === 1 ? [noteFolder] : folders) {
      for (const spelling of spellings) {
        const candidate = folder ? `${folder}/${spelling}` : spelling;
        if (candidate !== path && ours(candidate) && exists(candidate)) return candidate;
      }
    }
  }
  return undefined;
}

/**
 * Rewrite, in place, every vault path `doc` holds that `relink` has a new
 * path for; the number rewritten. The folders it saves in go through
 * `relinkFolder` (`movedFolderTarget`), as they may not exist yet. In place
 * on purpose: commands in the undo history hold these same page, picture and
 * recording objects, so undoing an insert puts back the relinked path, not
 * the dead one.
 */
export function relinkDocument(
  doc: InkDocument,
  relink: (path: string) => string | undefined,
  relinkFolder: (path: string) => string | undefined = relink,
): number {
  let changed = 0;
  const swap = (path: string, how = relink): string => {
    const to = how(path);
    if (to === undefined || to === path) return path;
    changed++;
    return to;
  };
  for (const page of doc.pages) {
    if (page.backdrop.kind === "pdf") page.backdrop.path = swap(page.backdrop.path);
    // A cover's picture (`cover-picture.ts`), most often in the notebook's own Images folder.
    else if (page.backdrop.coverImage) page.backdrop.coverImage = swap(page.backdrop.coverImage);
    for (const image of page.images) image.path = swap(image.path);
  }
  // A PDF kept beside the notes, and its pages of ink, which name it too.
  for (const beside of doc.beside ?? []) {
    const from = beside.path;
    beside.path = swap(from);
    for (const page of beside.marks) {
      if (page.backdrop.kind === "pdf") {
        page.backdrop.path = page.backdrop.path === from ? beside.path : swap(page.backdrop.path);
      }
      for (const image of page.images) image.path = swap(image.path);
    }
  }
  for (const recording of doc.recordings ?? []) {
    recording.path = swap(recording.path);
    if (recording.transcript !== undefined) recording.transcript = swap(recording.transcript);
  }
  if (doc.folders) {
    for (const kind of Object.keys(doc.folders) as Array<keyof typeof doc.folders>) {
      const folder = doc.folders[kind];
      if (folder !== undefined) doc.folders[kind] = swap(folder, relinkFolder);
    }
  }
  return changed;
}

/**
 * Telling ink files by their name: `.notebook.md`, `.page.md`, `.ink.md`.
 *
 * Apart from `new-notebook.ts` (which re-exports both) because that module
 * speaks the interface language, and the notebook reader
 * (`view/read-worker.ts`) needs only these two: through it the worker
 * carried every English string a second time.
 *
 * No DOM, no Obsidian.
 */

import { INK_FILE_SUFFIXES } from "../constants";

/**
 * The ink suffix a file name ends in — `.notebook.md`, `.page.md`, or the
 * legacy `.ink.md` — or `undefined`. Compared case-insensitively, as the
 * file systems a vault syncs to are.
 */
export function inkFileSuffix(name: string): string | undefined {
  const lower = name.toLowerCase();
  return INK_FILE_SUFFIXES.find((suffix) => lower.endsWith(suffix));
}

/** A file name or basename without its ink suffix: "Physics.notebook" -> "Physics". */
export function stripInkSuffix(name: string): string {
  const lower = name.toLowerCase();
  for (const suffix of INK_FILE_SUFFIXES) {
    // With or without the ".md" (Obsidian's basename has none).
    for (const tail of [suffix, suffix.slice(0, -".md".length)]) {
      if (lower.endsWith(tail) && lower.length > tail.length) return name.slice(0, -tail.length);
    }
  }
  return name;
}

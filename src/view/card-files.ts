/**
 * Reading the files named like card files: `<name> flashcards.md` is also a
 * name for a note of the user's own, so what is in one says whether it holds
 * FineNotes' flashcards (`isCardFile`).
 */

import type { App } from "obsidian";
import { isDeckFile, notebookOf } from "../model/flashcard-files";
import { isCardFile } from "../model/flashcards/deck";

/**
 * Each file with a card file's name: its text, or null when it is a note of
 * the user's own or cannot be read now.
 */
export async function readCardFiles(
  app: App,
  isNotebook: (path: string) => boolean,
): Promise<Map<string, string | null>> {
  const files = app.vault.getFiles();
  const named = files.filter((file) => isDeckFile(file.path));
  if (named.length === 0) return new Map();
  const notebooks = files.map((file) => file.path).filter(isNotebook);
  return new Map(
    await Promise.all(
      named.map(async (file): Promise<[string, string | null]> => {
        const text = await app.vault.cachedRead(file).catch(() => null);
        const ours = text !== null && isCardFile(text, notebookOf(file.path, notebooks) !== null);
        return [file.path, ours ? text : null];
      }),
    ),
  );
}

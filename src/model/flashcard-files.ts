/**
 * Where a notebook's flashcards are: `<Notebook> flashcards.md` beside the
 * notebook, in the form the Spaced Repetition plugin reads
 * (`flashcards/deck.ts`); and which files hold what was answered.
 *
 * Pure: `view/flashcards.ts` reads and writes them.
 */

import { baseName, isFolderNotebook, parentPath } from "./folder-notebook";
import { stripInkSuffix } from "./new-notebook";
import { ASSETS_FOLDER } from "./vault-folders";

export const DECK_SUFFIX = " flashcards.md";
/** One log of answers per device, which only that device adds to. */
export const REVIEWS_FOLDER = `${ASSETS_FOLDER}/Flashcards`;

const join = (folder: string, name: string): string => (folder === "" ? name : `${folder}/${name}`);

/** Whether it has a card file's name; what it holds decides (`isCardFile`, `flashcards/deck.ts`). */
export function isDeckFile(path: string): boolean {
  const name = baseName(path);
  return (
    name.length > DECK_SUFFIX.length &&
    name.toLowerCase().endsWith(DECK_SUFFIX) &&
    !name.startsWith(".")
  );
}

export function isReviewLog(path: string): boolean {
  return parentPath(path) === REVIEWS_FOLDER && /\.(?:jsonl|reviews\.md)$/.test(path);
}

/**
 * A device's log, and its twin with the same lines as a note: Obsidian Sync
 * does not carry `.jsonl` files unless it is told to, and always carries notes.
 */
export const reviewLogsOf = (deviceId: string): [jsonl: string, twin: string] => [
  `${REVIEWS_FOLDER}/${deviceId}.reviews.jsonl`,
  `${REVIEWS_FOLDER}/${deviceId}.reviews.md`,
];

/** "Physics flashcards.md" is of "Physics". */
export const deckTitle = (deck: string): string => baseName(deck).slice(0, -DECK_SUFFIX.length);

export const notebookTitle = (note: string): string => stripInkSuffix(baseName(note));

/** The card file named after the notebook at `note`. */
export const deckNamedAfter = (note: string): string =>
  join(parentPath(note), notebookTitle(note) + DECK_SUFFIX);

/**
 * The card file of the notebook at `note`, there or not yet. A notebook in a
 * folder of its own that was renamed elsewhere keeps the one card file in
 * that folder.
 */
export function deckOf(note: string, files: readonly string[]): string {
  const own = deckNamedAfter(note);
  const same = files.find((path) => path.toLowerCase() === own.toLowerCase());
  if (same !== undefined || !isFolderNotebook(note)) return same ?? own;
  const beside = files.filter((path) => parentPath(path) === parentPath(note) && isDeckFile(path));
  return beside.length === 1 ? beside[0] : own;
}

/** The notebook a card file belongs to, among `notebooks`; null when it is gone. */
export function notebookOf(deck: string, notebooks: readonly string[]): string | null {
  const beside = notebooks.filter((path) => parentPath(path) === parentPath(deck));
  const want = deckTitle(deck).toLowerCase();
  const named = beside.find((path) => notebookTitle(path).toLowerCase() === want);
  if (named !== undefined) return named;
  return beside.length === 1 && isFolderNotebook(beside[0]) ? beside[0] : null;
}

/**
 * Whether the card file `deck` goes when the notebooks `going` do: no other
 * notebook has it (`X.notebook.md` and `X.page.md` in one folder share one).
 */
export function deckGoes(
  deck: string,
  notebooks: readonly string[],
  going: ReadonlySet<string>,
  decks: readonly string[],
): boolean {
  return !notebooks.some(
    (note) =>
      !going.has(note) && parentPath(note) === parentPath(deck) && deckOf(note, decks) === deck,
  );
}

/**
 * Where the card file of a notebook that went from `from` to `to` goes with
 * it. Null when it has none, or when the name is taken: then it stays.
 */
export function carriedDeck(
  from: string,
  to: string,
  exists: (path: string) => boolean,
): { from: string; to: string } | null {
  const [old, next] = [deckNamedAfter(from), deckNamedAfter(to)];
  if (old === next || !exists(old)) return null;
  // A file system that does not tell capitals apart finds the old one there.
  if (old.toLowerCase() !== next.toLowerCase() && exists(next)) return null;
  return { from: old, to: next };
}

/**
 * What the library's Move, Duplicate and Delete act on. A notebook with a
 * folder of its own (`X/X.notebook.md` beside `Images/`, `Recordings/`,
 * `Transcripts/`, `AI chats/` and `Exports/`, see `notebookPaths`) is that
 * folder: it moves whole, a copy gets a folder of its own, and a delete takes
 * the folder with it, so the two never part. Files of the user's own that
 * share a folder with notebooks are never deleted with them.
 *
 * Pure: the view lists the vault's files and does the moving.
 */

import { byName } from "./natural-sort";
import { baseName, isFolderNotebook, parentPath } from "./folder-notebook";
import { t, tn } from "../i18n/translate";
import { freeName } from "./library-style";
import { NOTEBOOK_FILE_SUFFIX } from "../constants";
import { OWN_FOLDERS, OWN_FOLDER_PAGES, inkFileSuffix, stripInkSuffix } from "./new-notebook";
import { deckGoes, deckOf } from "./flashcard-files";
import { devicePagesFolderOfFile, isSharedPagesId, readDeviceFileName } from "./device-pages";

/** Whether `path` lies below `folder`. */
function under(path: string, folder: string): boolean {
  return path.startsWith(`${folder}/`);
}

function join(folder: string, name: string): string {
  return folder === "" ? name : `${folder}/${name}`;
}

/**
 * What goes where the notebook at `notePath` goes: its own folder, when it
 * is in one that holds no other notebook, else the note itself. `files` is
 * every file in the vault.
 */
export function notebookUnit(
  notePath: string,
  files: readonly string[],
  isNotebook: (path: string) => boolean,
): string {
  if (!isFolderNotebook(notePath)) return notePath;
  const folder = parentPath(notePath);
  const other = files.some((p) => p !== notePath && under(p, folder) && isNotebook(p));
  return other ? notePath : folder;
}

/**
 * Whether `path`, in `folder`, the own folder of the notebook at `notePath`,
 * is the notebook's: the note, what its own sub-folders hold, and its
 * sidecars beside it (`X.transcript.md`).
 */
function ownedBy(path: string, folder: string, notePath: string): boolean {
  if (path === notePath) return true;
  const rest = path.slice(folder.length + 1).toLowerCase();
  const slash = rest.indexOf("/");
  if (slash >= 0) {
    const sub = rest.slice(0, slash);
    return OWN_FOLDERS.some((name) => name.toLowerCase() === sub);
  }
  return rest.startsWith(`${stripInkSuffix(baseName(notePath)).toLowerCase()}.`);
}

/**
 * The files that are part of a notebook with a folder of its own (its
 * pictures, recordings, transcripts, chats, exports and sidecars), which the
 * library shows as the notebook and never as files of their own. The
 * notebooks themselves are not in it. `decks`: the files that hold flashcards.
 */
export function notebookOwnedFiles(
  files: readonly string[],
  isNotebook: (path: string) => boolean,
  decks: readonly string[] = [],
): Set<string> {
  const notebooks = files.filter(isNotebook);
  // How many notebooks each folder holds, at any depth.
  const held = new Map<string, number>();
  for (const note of notebooks) {
    for (let at = parentPath(note); at !== ""; at = parentPath(at))
      held.set(at, (held.get(at) ?? 0) + 1);
  }
  // Own folders: a notebook's folder named after it, holding no other notebook.
  const owner = new Map<string, string>();
  for (const note of notebooks) {
    const folder = parentPath(note);
    if (isFolderNotebook(note) && held.get(folder) === 1) owner.set(folder, note);
  }
  const owned = new Set<string>();
  // A transcript beside its notebook, in any folder (`X.transcript.md` by `X.page.md`).
  const sidecars = new Set(
    notebooks.map((note) =>
      join(parentPath(note), `${stripInkSuffix(baseName(note))}.transcript.md`).toLowerCase(),
    ),
  );
  for (const path of files) if (sidecars.has(path.toLowerCase())) owned.add(path);
  // Its flashcards, which may not be there yet.
  const there = new Set(files);
  for (const deck of notebooks.map((note) => deckOf(note, decks)))
    if (there.has(deck)) owned.add(deck);
  if (owner.size === 0) return owned;
  for (const path of files) {
    for (let at = parentPath(path); at !== ""; at = parentPath(at)) {
      const note = owner.get(at);
      if (note === undefined) continue;
      if (path !== note && ownedBy(path, at, note)) owned.add(path);
      break;
    }
  }
  return owned;
}

/** A notebook, a file or a folder picked in the library. */
export interface Picked {
  path: string;
  folder: boolean;
}

/** What a Delete puts in the trash. */
export interface TrashPlan {
  /** Outermost first: whole folders where everything in them goes, else single files. */
  trash: string[];
  /** The notebooks that go. */
  notebooks: string[];
  /** The user's files that go: picked one by one, never for being in a picked folder. */
  files: string[];
  /** Flashcards that go with their notebooks. */
  decks?: string[];
  /** Files of the user's own left where they are, in the picked folders. */
  kept: number;
}

/**
 * The page folders (`X/Pages/<id>`) whose notebook is gone: no notebook in
 * `X` outlives `going`, the folder holds a `_meta` file, and nothing in it but
 * page files. A notebook sent to the trash without its folder leaves these,
 * and they are no files of the user's. A folder of the user's own that only
 * looks like one (`Pages/ch1/intro.draft.md`) has no `_meta` and stays. One in
 * the vault's folder for pages (`pages-<id>`) stays: its notebook is anywhere.
 */
function lostPageFolders(
  files: readonly string[],
  isNotebook: (path: string) => boolean,
  going: ReadonlySet<string>,
): Set<string> {
  const live = new Set(files.filter((p) => isNotebook(p) && !going.has(p)).map(parentPath));
  const meta = new Set<string>();
  const mixed = new Set<string>();
  for (const p of files) {
    const folder = parentPath(p);
    const name = readDeviceFileName(baseName(p));
    const shared = isSharedPagesId(baseName(folder));
    if (shared || devicePagesFolderOfFile(p) === null || name === null) mixed.add(folder);
    else if (name.kind === "meta") meta.add(folder);
  }
  return new Set(
    [...meta].filter((folder) => !mixed.has(folder) && !live.has(parentPath(parentPath(folder)))),
  );
}

/**
 * Deleting `picked`: every notebook picked, or in a picked folder, with the
 * folder of its own, and every other file picked. A folder goes whole only
 * when nothing else is in it; otherwise only the notebooks in it go, and the
 * rest stays. Page files a gone notebook left go with a picked folder too.
 * `decks`: the files that hold flashcards; one goes with its last notebook.
 */
export function trashPlan(
  picked: readonly Picked[],
  files: readonly string[],
  isNotebook: (path: string) => boolean,
  decks: readonly string[] = [],
): TrashPlan {
  const notebooks = new Set<string>();
  const others = new Set<string>();
  const roots: string[] = [];
  for (const item of picked) {
    if (item.folder) {
      roots.push(item.path);
      for (const p of files) if (under(p, item.path) && isNotebook(p)) notebooks.add(p);
    } else if (isNotebook(item.path)) {
      notebooks.add(item.path);
    } else if (files.includes(item.path)) {
      others.add(item.path);
    }
  }
  // Page files left by a notebook that is gone, or goes now, go with a picked folder.
  const lostFolders = lostPageFolders(files, isNotebook, notebooks);
  const lost = files.filter(
    (p) =>
      lostFolders.has(parentPath(p)) && picked.some((item) => item.folder && under(p, item.path)),
  );
  const doomed = new Set<string>([...others, ...lost]);
  const every = files.filter(isNotebook);
  const cards = new Set<string>();
  for (const note of notebooks) {
    doomed.add(note);
    const deck = deckOf(note, decks);
    if (decks.includes(deck) && deckGoes(deck, every, notebooks, decks)) {
      doomed.add(deck);
      if (!others.has(deck)) cards.add(deck);
    }
    const unit = notebookUnit(note, files, isNotebook);
    if (unit === note) continue;
    roots.push(unit);
    for (const p of files) {
      // Pages in the vault's folder for pages may be any notebook's, wherever that folder is.
      if (isSharedPagesId(parentPath(p))) continue;
      if (under(p, unit) && ownedBy(p, unit, note)) doomed.add(p);
    }
  }

  const trash = new Set<string>();
  let kept = 0;
  /** `folder` whole when all it holds goes (the outermost may hold nothing), else what goes in it. */
  const walk = (folder: string, outermost: boolean): void => {
    const inside = files.filter((p) => under(p, folder));
    const going = inside.filter((p) => doomed.has(p));
    if (going.length === inside.length && (outermost || going.length > 0)) {
      trash.add(folder);
      return;
    }
    const subfolders = new Set<string>();
    for (const p of inside) {
      const rest = p.slice(folder.length + 1);
      const slash = rest.indexOf("/");
      if (slash >= 0) subfolders.add(join(folder, rest.slice(0, slash)));
      else if (doomed.has(p)) trash.add(p);
      else kept++;
    }
    for (const sub of subfolders) walk(sub, false);
  };
  const outer = [...new Set(roots)]
    .sort((a, b) => a.length - b.length)
    .filter((root, i, all) => !all.slice(0, i).some((above) => under(root, above)));
  for (const root of outer) walk(root, true);
  for (const p of doomed) if (!outer.some((root) => under(p, root))) trash.add(p);

  return {
    trash: [...trash],
    notebooks: [...notebooks],
    files: [...others],
    ...(cards.size > 0 ? { decks: [...cards] } : {}),
    kept,
  };
}

/** The question a Delete asks before it does anything: what goes, and what stays. */
export function trashQuestion(plan: TrashPlan): { title: string; message: string } {
  const names = [...plan.notebooks, ...plan.files]
    .map((p) => stripInkSuffix(baseName(p)))
    .sort(byName)
    .map((name) => `"${name}"`);
  const count = names.length;
  const shown =
    count > 4
      ? [...names.slice(0, 3), t("notebooks.home.deleteMore", { count: count - 3 })]
      : names;
  const list =
    shown.length > 1
      ? t("ai.list.and", { head: shown.slice(0, -1).join(", "), last: shown.at(-1) ?? "" })
      : (shown[0] ?? "");
  const own = new Set(plan.files);
  const folders = plan.trash.filter((p) => !inkFileSuffix(baseName(p)) && !own.has(p));
  const title =
    count === 1
      ? t("notebooks.home.deleteOne", { name: names[0] ?? "" })
      : count > 1
        ? plan.files.length === 0
          ? tn("notebooks.home.deleteNotebooks", count)
          : tn("notebooks.home.deleteItems", count)
        : folders.length === 1
          ? t("notebooks.home.deleteFolder", { name: baseName(folders[0] ?? "") })
          : tn("notebooks.home.deleteFolders", folders.length);
  const parts: string[] = [];
  if (plan.notebooks.length === 0 && count > 0) {
    // A file has no files of its own to go with it.
    parts.push(t("notebooks.home.deleteListPlain", { list }));
  } else if (count > 0) {
    parts.push(
      t(count === 1 ? "notebooks.home.deleteListOne" : "notebooks.home.deleteListMany", { list }),
    );
  } else parts.push(t("notebooks.home.deleteEmptyFolders"));
  if (plan.decks) parts.push(t("notebooks.home.deleteCards"));
  if (plan.kept > 0) parts.push(tn("notebooks.home.keptFiles", plan.kept));
  return { title, message: parts.join(" ") };
}

/** Where a Duplicate of the notebook at `notePath` goes. */
export interface DuplicatePlan {
  /** Folders to make first, outermost first: a copy of an own-folder notebook gets one too. */
  folders: string[];
  /** The copy's path. */
  note: string;
}

/**
 * `X copy` beside the notebook, or `X copy 2`…; a notebook whose own folder
 * is `unit` is copied into an own folder of its own, beside the original's.
 * `taken` says whether a path is in use.
 */
export function duplicatePlan(
  notePath: string,
  unit: string,
  taken: (path: string) => boolean,
): DuplicatePlan {
  const suffix = inkFileSuffix(baseName(notePath)) ?? NOTEBOOK_FILE_SUFFIX;
  const base = t("notebooks.home.copyName", { name: stripInkSuffix(baseName(notePath)) });
  if (unit === notePath) {
    const dir = parentPath(notePath);
    return {
      folders: [],
      note: join(
        dir,
        freeName(base, suffix, (n) => taken(join(dir, n))),
      ),
    };
  }
  const above = parentPath(unit);
  const name = freeName(base, "", (n) => taken(join(above, n)));
  const folder = join(above, name);
  return {
    // Its pages' folder is made at its first page written.
    folders: [
      folder,
      ...OWN_FOLDERS.filter((sub) => sub !== OWN_FOLDER_PAGES).map((sub) => `${folder}/${sub}`),
    ],
    note: `${folder}/${name}${suffix}`,
  };
}

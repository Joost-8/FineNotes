/**
 * The file explorer shows a notebook's own folder as the notebook
 * (`model/folder-notebook.ts`): the notebook file is not listed inside it, and
 * the folder's row is typeset as a file row (`nav-file-title`) with a NOTEBOOK
 * badge where a file shows its extension. A tap on the folder's name opens the
 * notebook (its arrow still opens the folder, and is hidden while the folder
 * holds nothing else), "Reveal active file" lands on the folder, and the row
 * is marked active while its notebook is open. It is listed among the files, in
 * the explorer's own sort order (`model/explorer-order.ts`). The folders inside
 * one get an icon for what they hold.
 *
 * Read from Obsidian 1.14's `app.js`, none of it public API:
 * - the explorer view sorts each folder through
 *   `view.getSortedFolderItems(folder)` and lays out the list it returns, each
 *   item holding its `TAbstractFile` as `file` and its row as `selfEl`;
 *   `view.requestSort()` sorts again; `view.sortOrder` names the order;
 * - a row's click handler does nothing for a click whose default is
 *   prevented, so a capture listener above it can take the click.
 * Each explorer is checked for `getSortedFolderItems` and `requestSort` before
 * anything is wrapped, and one that lacks them is left as Obsidian made it;
 * `revealActiveFile` and `revealInFolder` are wrapped only where present. The
 * wrappers sit on the view object, so removing them brings back Obsidian's own
 * methods.
 */

import { Keymap, Platform, TFile, TFolder, setIcon, type WorkspaceLeaf } from "obsidian";
import { type ExplorerRow, explorerOrder } from "../model/explorer-order";
import {
  NOTEBOOK_ICON,
  type FolderEntry,
  folderNotebookName,
  ownFolderIcon,
} from "../model/folder-notebook";
import { inkFileSuffix } from "../model/new-notebook";
import { isElement, isHTMLElement, winOf } from "./host-window";

interface ExplorerItem {
  file?: unknown;
  selfEl?: HTMLElement;
}

interface ExplorerView {
  containerEl?: HTMLElement;
  fileItems?: Record<string, ExplorerItem>;
  /** The active file's item, which `revealActiveFile` scrolls to. */
  activeDom?: ExplorerItem | null;
  leaf?: WorkspaceLeaf;
  tree?: {
    setFocusedItem?: (item: unknown, scroll?: boolean) => void;
    clearSelectedDoms?: () => void;
  };
  getSortedFolderItems?: (folder: unknown) => unknown;
  requestSort?: () => void;
  sortOrder?: unknown;
  revealActiveFile?: () => void;
  revealInFolder?: (target: unknown) => void;
}

export interface FolderNotebookHost {
  /** The vault folder at `path`, or `null`. */
  folder(path: string): TFolder | null;
  /** The file open right now, or `null`. */
  activeFile(): TFile | null;
  /** Called with each file the workspace opens; returns an unregister. */
  onFileOpen(handler: (file: TFile | null) => void): () => void;
  /** Focus a workspace leaf, as Obsidian does on a second click. */
  activateLeaf?(leaf: WorkspaceLeaf): void;
  /** Open the notebook `file`, in a new tab when `newTab`. */
  open(file: TFile, newTab: boolean): void;
}

const WRAPPED = Symbol("finenotes-folder-notebooks");
type Wrapped = ExplorerView & { [WRAPPED]?: () => void };

/** The icon element this added to a row, so it is made once and can be taken away. */
const ICON_CLASS = "goodobsidian-explorer-icon";
const NOTEBOOK_ROW_CLASS = "goodobsidian-folder-notebook";
/** The extension-badge look-alike on a notebook folder's row. */
const TAG_CLASS = "goodobsidian-notebook-tag";
/** On a notebook row whose folder holds only the notebook (a new board): no arrow to an empty list. */
const ALONE_CLASS = "is-notebook-alone";

export class ExplorerFolderNotebooks {
  private readonly wrapped = new Set<Wrapped>();
  /** The folder row currently marked active per explorer, if any. */
  private readonly markedRows = new Map<
    Wrapped,
    { addClass: (cls: string) => void; removeClass: (cls: string) => void }
  >();
  private fileOpenStop: (() => void) | null = null;

  constructor(private readonly host: FolderNotebookHost) {}

  /** Take over every explorer in `views` (when `on`), or give them all back. */
  sync(views: readonly unknown[], on: boolean): void {
    const host = this.host;
    if (!on) {
      this.destroy();
      return;
    }
    for (const value of views) {
      const view = value as Wrapped;
      if (!view || view[WRAPPED]) continue;
      const original = view.getSortedFolderItems;
      if (typeof original !== "function" || typeof view.requestSort !== "function") continue;
      view.getSortedFolderItems = function (this: unknown, folder: unknown): unknown {
        const items: unknown = original.call(this, folder);
        return Array.isArray(items)
          ? arrange(folder, items as ExplorerItem[], view.sortOrder)
          : items;
      };
      const originalRevealInFolder = view.revealInFolder;
      const revealFolder = (folder: TFolder, self: unknown): void => {
        originalRevealInFolder?.call(self, folder);
        // setFocusedItem leaves a focus ring on the row; files never get one.
        view.fileItems?.[folder.path]?.selfEl?.removeClass("has-focus");
        // revealInFolder flashes the row for ~750ms; a notebook folder is not
        // a search hit, so the flash is dropped before it can paint, and the
        // active mark is put back once the scroll has settled.
        const clear = () => {
          view.fileItems?.[folder.path]?.selfEl?.removeClass("is-flashing");
          this.markActiveFolder(host.activeFile());
        };
        // Timers belong to the window the explorer is shown in: the main
        // window's frames stop while a popout covers it.
        const el = view.containerEl;
        if (el) {
          const win = winOf(el);
          if (typeof win.requestAnimationFrame === "function") {
            win.requestAnimationFrame(clear);
          } else {
            win.setTimeout(clear, 0);
          }
        }
      };
      if (typeof originalRevealInFolder === "function") {
        view.revealInFolder = function (this: unknown, target: unknown): void {
          const folder = target instanceof TFile ? notebookParent(target) : null;
          if (folder) {
            revealFolder(folder, this);
            return;
          }
          return originalRevealInFolder.call(this, target);
        };
      }
      const originalRevealActive = view.revealActiveFile;
      if (typeof originalRevealActive === "function") {
        // Auto-reveal calls this on every file opened and every sort, so it
        // may only scroll: `revealInFolder` would take the focus from the
        // notebook and leave the folder as what Delete deletes.
        view.revealActiveFile = function (this: ExplorerView): void {
          const file = host.activeFile();
          const folder = file ? notebookParent(file) : null;
          const row = folder ? this.fileItems?.[folder.path] : undefined;
          if (!row) return originalRevealActive.call(this);
          const active = this.activeDom;
          this.activeDom = row;
          try {
            originalRevealActive.call(this);
          } finally {
            this.activeDom = active;
          }
        };
      }
      const click = (event: MouseEvent) => {
        const target = event.target;
        if (
          event.button !== 2 &&
          !event.shiftKey &&
          !event.altKey &&
          isElement(target) &&
          target.closest(`.nav-file-title:not(.${NOTEBOOK_ROW_CLASS})`) &&
          this.markedRows.has(view)
        ) {
          // A file is about to open; drop the folder mark now rather than
          // when file-open lands a few frames later.
          this.markedRows.get(view)?.removeClass("is-active");
          this.markedRows.delete(view);
        }
        this.onClick(event, view);
      };
      view.containerEl?.addEventListener("click", click, true);
      view.containerEl?.addEventListener("auxclick", click, true);
      view[WRAPPED] = () => {
        view.containerEl?.removeEventListener("click", click, true);
        view.containerEl?.removeEventListener("auxclick", click, true);
        delete view.revealActiveFile;
        delete view.revealInFolder;
      };
      this.wrapped.add(view);
      sortAgain(view);
    }
    this.fileOpenStop ??= host.onFileOpen((file) => this.markActiveFolder(file));
    // Enabling while a notebook is already open fires no file-open, so mark
    // the active row now; a plain file or nothing open just clears marks.
    this.markActiveFolder(host.activeFile());
  }

  /**
   * The open notebook's own row is not in the tree, so Obsidian marks nothing
   * visible active; each explorer's folder row stands in for it instead.
   */
  private markActiveFolder(file: TFile | null): void {
    for (const view of this.wrapped) {
      this.markedRows.get(view)?.removeClass("is-active");
      this.markedRows.delete(view);
    }
    const folder = file ? notebookParent(file) : null;
    if (!folder) return;
    for (const view of this.wrapped) {
      const item = view.fileItems?.[folder.path];
      const row = item?.selfEl;
      if (item && row) {
        // A row not sorted yet (its folder never opened) has no notebook
        // classes; give it them before it is marked active.
        const parent = folder.parent;
        if (typeof row.toggleClass === "function") {
          decorate(item, parent instanceof TFolder && notebookOf(parent) !== null);
        }
        row.addClass("is-active");
        this.markedRows.set(view, row);
      }
    }
  }

  /**
   * Give every explorer back its own listing, rows and reveal methods, without the
   * icons or badges, and sort it again.
   */
  destroy(): void {
    this.fileOpenStop?.();
    this.fileOpenStop = null;
    for (const row of this.markedRows.values()) row.removeClass("is-active");
    this.markedRows.clear();
    for (const view of this.wrapped) {
      view[WRAPPED]?.();
      // The wrapper is an own property; the original lives on the prototype.
      delete view.getSortedFolderItems;
      delete view[WRAPPED];
      // From the items, not the page: the rows of a closed folder and those
      // scrolled away are out of the document, and come back as they were.
      for (const item of Object.values(view.fileItems ?? {})) undecorate(item.selfEl);
      sortAgain(view);
    }
    this.wrapped.clear();
  }

  /**
   * A click on a notebook folder's name opens the notebook; a second click on the open
   * one only moves focus. Its arrow, shift and alt are Obsidian's.
   */
  private onClick(event: MouseEvent, view: Wrapped): void {
    if (event.defaultPrevented || event.shiftKey || event.altKey) return;
    if (event.button !== 0 && event.button !== 1) return;
    const target = event.target;
    if (!isElement(target) || target.closest(".collapse-icon")) return;
    const row = target.closest(`.tree-item-self.${NOTEBOOK_ROW_CLASS}`);
    if (!isHTMLElement(row)) return;
    const path = row.dataset.path;
    if (!path) return;
    const note = notebookOf(this.host.folder(path));
    if (!note) return;
    event.preventDefault();
    const item = view.fileItems?.[path];
    const newTab = event.button === 1 || Keymap.isModEvent(event) !== false;
    if (!newTab && !fromTablet(event) && this.host.activeFile()?.path === note.path) {
      // Its notebook is already open: like Obsidian's second click on an
      // active file, only the roving focus moves here for the focus ring. A
      // finger or pen opens it again, which closes the drawer over it.
      if (item) view.tree?.setFocusedItem?.(item, false);
      if (view.leaf) this.host.activateLeaf?.(view.leaf);
      return;
    }
    // A different file is opening: drop the roving focus and selections the
    // way Obsidian's own click would have, so no stale ring is left behind.
    view.tree?.clearSelectedDoms?.();
    view.tree?.setFocusedItem?.(null);
    // Mark the row active now; the file-open listener re-marks it once the
    // notebook opens, so the hover colour never shows through in between.
    this.markedRows.get(view)?.removeClass("is-active");
    view.containerEl?.querySelectorAll(".tree-item-self.is-active").forEach((el) => {
      if (el !== row) el.removeClass("is-active");
    });
    row.addClass("is-active");
    this.markedRows.set(view, row);
    this.host.open(note, newTab);
  }
}

function entriesOf(folder: TFolder): FolderEntry[] {
  return folder.children.map((child) => ({ name: child.name, folder: child instanceof TFolder }));
}

/**
 * A click a finger or a pen made, as against a mouse's. WebKit can call a tap's
 * click a mouse's, so on a phone or tablet every click counts as a tap.
 */
function fromTablet(event: MouseEvent): boolean {
  if (Platform.isMobile) return true;
  const type = (event as Partial<PointerEvent>).pointerType;
  return type === "touch" || type === "pen";
}

/** The folder a file is the hidden notebook of, or `null`. */
function notebookParent(file: TFile): TFolder | null {
  const parent = file.parent;
  if (!(parent instanceof TFolder)) return null;
  return notebookOf(parent)?.path === file.path ? parent : null;
}

/** The notebook a folder is the folder of, or `null`. */
export function notebookOf(folder: TFolder | null): TFile | null {
  if (!folder || folder.isRoot()) return null;
  const name = folderNotebookName(folder.name, entriesOf(folder));
  const note = name ? folder.children.find((child) => child.name === name) : undefined;
  return note instanceof TFile ? note : null;
}

/**
 * One folder's sorted items, without its own notebook, each row given its icon
 * and the notebook folders in it sorted among the files.
 */
function arrange(folder: unknown, items: ExplorerItem[], sortOrder: unknown): ExplorerItem[] {
  const parent = folder instanceof TFolder ? folder : null;
  const own = notebookOf(parent);
  const inNotebook = own !== null;
  const out: ExplorerItem[] = [];
  for (const item of items) {
    if (own && item.file === own) continue;
    decorate(item, inNotebook);
    out.push(item);
  }
  const order = explorerOrder(out.map(explorerRow), sortOrder);
  return order ? order.map((i) => out[i]) : out;
}

/** An item as the sort sees it: a notebook's folder with its notebook file's times. */
function explorerRow({ file }: ExplorerItem): ExplorerRow {
  if (file instanceof TFolder) {
    const note = notebookOf(file);
    if (!note) return { kind: "folder", name: file.name };
    return { kind: "notebook", name: file.name, mtime: note.stat.mtime, ctime: note.stat.ctime };
  }
  if (!(file instanceof TFile)) return { kind: "file", name: "" };
  return { kind: "file", name: file.basename, mtime: file.stat.mtime, ctime: file.stat.ctime };
}

function decorate(item: ExplorerItem, inNotebook: boolean): void {
  const row = item.selfEl;
  if (!row) return;
  const file = item.file;
  let icon: string | undefined;
  let notebookFolder = false;
  let alone = false;
  if (file instanceof TFolder) {
    notebookFolder = notebookOf(file) !== null;
    alone = notebookFolder && file.children.length === 1;
    // Notebook folders carry the NOTEBOOK badge instead of a leading icon.
    icon = inNotebook ? ownFolderIcon(file.name) : undefined;
  } else if (file instanceof TFile && inkFileSuffix(file.name)) {
    icon = NOTEBOOK_ICON;
  }
  row.toggleClass(NOTEBOOK_ROW_CLASS, notebookFolder);
  row.toggleClass(ALONE_CLASS, alone);
  if (file instanceof TFolder) {
    // A notebook folder is typeset as the file it stands in for: the row
    // drops nav-folder-title for nav-file-title (and the same on the inner
    // content element), so every theme rule for file rows applies as-is.
    row.toggleClass("nav-file-title", notebookFolder);
    row.toggleClass("nav-folder-title", !notebookFolder);
    const inner = row.querySelector(":scope > .tree-item-inner");
    inner?.classList.toggle("nav-file-title-content", notebookFolder);
    inner?.classList.toggle("nav-folder-title-content", !notebookFolder);
  }
  let tag = row.querySelector<HTMLElement>(`:scope > .${TAG_CLASS}`);
  if (!notebookFolder) {
    tag?.remove();
  } else if (!tag) {
    tag = row.createDiv({ cls: `nav-file-tag ${TAG_CLASS}` });
    tag.setText("NOTEBOOK");
    row.insertBefore(tag, row.querySelector(".tree-item-flair-outer"));
  }
  let el = row.querySelector<HTMLElement>(`:scope > .${ICON_CLASS}`);
  if (!icon) {
    el?.remove();
    return;
  }
  if (!el) {
    el = createDiv({ cls: ICON_CLASS });
    // After the arrow, before the name.
    const name = row.querySelector(":scope > .tree-item-inner");
    row.insertBefore(el, name);
  }
  if (el.dataset.icon !== icon) {
    el.dataset.icon = icon;
    el.empty();
    setIcon(el, icon);
  }
  // Every notebook in the accent colour, a file or a folder; its folders stay grey.
  el.toggleClass("is-notebook", icon === NOTEBOOK_ICON);
}

function sortAgain(view: ExplorerView): void {
  try {
    view.requestSort?.();
  } catch {
    // An explorer half torn down: it sorts itself when it is built again.
  }
}

/** Give `row` back as Obsidian made it: no icon, no badge, a folder's classes. */
function undecorate(row: HTMLElement | undefined): void {
  if (typeof row?.hasClass !== "function") return;
  row
    .querySelectorAll(`:scope > .${ICON_CLASS}, :scope > .${TAG_CLASS}`)
    .forEach((el) => el.remove());
  if (!row.hasClass(NOTEBOOK_ROW_CLASS)) return;
  row.removeClass(NOTEBOOK_ROW_CLASS, ALONE_CLASS);
  row.toggleClass("nav-file-title", false);
  row.toggleClass("nav-folder-title", true);
  const inner = row.querySelector(":scope > .tree-item-inner");
  inner?.classList.toggle("nav-file-title-content", false);
  inner?.classList.toggle("nav-folder-title-content", true);
}

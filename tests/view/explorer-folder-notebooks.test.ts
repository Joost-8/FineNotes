import { describe, expect, it, vi } from "vitest";
import type { TFile as RealTFile } from "obsidian";
vi.mock("obsidian", () => import("./fake-obsidian"));
const { Platform, TFile, TFolder } = await import("./fake-obsidian");
const { ExplorerFolderNotebooks, notebookOf } =
  await import("../../src/view/explorer-folder-notebooks");

type Child = InstanceType<typeof TFile> | InstanceType<typeof TFolder>;

function folder(path: string, children: Child[] = []) {
  return Object.assign(new TFolder(path), {
    name: path.slice(path.lastIndexOf("/") + 1),
    children,
  });
}

/** Obsidian's explorer, as far as the wrapper reads it: folders first. */
class Explorer {
  sorts = 0;
  getSortedFolderItems(dir: { children: Child[] }): unknown {
    return dir.children.map((file) => ({ file }));
  }
  requestSort(): void {
    this.sorts++;
  }
}

/** A row of the explorer: enough of an element for the click and the clean-up. */
class FakeRow {
  readonly nodeType = 1;
  readonly instanceOf = () => true;
  readonly style = {};
  readonly classes = new Set<string>();
  removed = 0;
  closest(selector: string) {
    return selector.startsWith(".tree-item-self") ? this : null;
  }
  querySelector() {
    return null;
  }
  querySelectorAll() {
    return [{ remove: () => this.removed++ }];
  }
  hasClass(cls: string) {
    return this.classes.has(cls);
  }
  addClass(cls: string) {
    this.classes.add(cls);
  }
  removeClass(...all: string[]) {
    for (const cls of all) this.classes.delete(cls);
  }
  toggleClass(cls: string, on: boolean) {
    if (on) this.classes.add(cls);
    else this.classes.delete(cls);
  }
}

const names = (items: unknown) =>
  (items as Array<{ file: { path: string } }>).map((item) => item.file.path);
const host = {
  folder: () => null,
  activeFile: () => null,
  onFileOpen: () => () => {},
  open: () => {},
};

describe("ExplorerFolderNotebooks", () => {
  const note = new TFile("Physics/Physics.notebook.md");
  const images = folder("Physics/Images");
  const physics = folder("Physics", [images, note]);

  it("finds a folder's own notebook", () => {
    // The fakes carry only what the code reads.
    const asFolder = (value: unknown) => value as Parameters<typeof notebookOf>[0];
    expect(notebookOf(asFolder(physics))).toBe(note);
    expect(notebookOf(asFolder(images))).toBeNull();
    expect(notebookOf(null)).toBeNull();
  });

  it("hides the notebook inside its own folder, and gives the listing back", () => {
    const view = new Explorer();
    const explorer = new ExplorerFolderNotebooks(host);
    explorer.sync([view], true);
    explorer.sync([view], true);
    expect(names(view.getSortedFolderItems(physics))).toEqual(["Physics/Images"]);
    // A folder that is not a notebook's lists everything.
    const other = folder("Notes", [new TFile("Notes/Physics.notebook.md")]);
    expect(names(view.getSortedFolderItems(other))).toEqual(["Notes/Physics.notebook.md"]);
    expect(view.sorts).toBe(1);
    explorer.sync([view], false);
    expect(Object.prototype.hasOwnProperty.call(view, "getSortedFolderItems")).toBe(false);
    expect(names(view.getSortedFolderItems(physics))).toEqual([
      "Physics/Images",
      "Physics/Physics.notebook.md",
    ]);
    expect(view.sorts).toBe(2);
  });

  it("lists a notebook's folder among the files, in the explorer's order", () => {
    const at = (path: string, mtime: number) => {
      const file = new TFile(path);
      file.stat.mtime = mtime;
      return file;
    };
    const maths = folder("Maths", [at("Maths/Maths.notebook.md", 2)]);
    const work = folder("Work");
    const apple = at("Apple.md", 1);
    const zoo = at("Zoo.md", 3);
    const view = Object.assign(new Explorer(), { sortOrder: "alphabetical" });
    const explorer = new ExplorerFolderNotebooks(host);
    explorer.sync([view], true);
    const byNames = folder("/", [maths, work, apple, zoo]);
    const newestFirst = folder("/", [maths, work, zoo, apple]);
    const asObsidian = ["Maths", "Work", "Apple.md", "Zoo.md"];
    expect(names(view.getSortedFolderItems(byNames))).toEqual([
      "Work",
      "Apple.md",
      "Maths",
      "Zoo.md",
    ]);
    // The order is read at each sort, and the notebook file's time decides.
    view.sortOrder = "byModifiedTime";
    expect(names(view.getSortedFolderItems(newestFirst))).toEqual([
      "Work",
      "Zoo.md",
      "Maths",
      "Apple.md",
    ]);
    // An order Obsidian does not have, and the setting off: its own list.
    view.sortOrder = "manual";
    expect(names(view.getSortedFolderItems(byNames))).toEqual(asObsidian);
    view.sortOrder = "alphabetical";
    explorer.sync([view], false);
    expect(names(view.getSortedFolderItems(byNames))).toEqual(asObsidian);
  });

  it("reveals the folder when the hidden notebook is the active file", () => {
    const revealed: unknown[] = [];
    const scrolledTo: unknown[] = [];
    const row = {};
    const own = {};
    class RevealingExplorer extends Explorer {
      fileItems = { Physics: row };
      activeDom: unknown = own;
      revealInFolder(target: unknown): void {
        revealed.push(target);
      }
      revealActiveFile(): void {
        scrolledTo.push(this.activeDom);
      }
    }
    const hidden = new TFile("Physics/Physics.notebook.md");
    hidden.parent = physics;
    const revealingHost = {
      ...host,
      activeFile: () => hidden as unknown as RealTFile,
    };
    const view = new RevealingExplorer();
    const explorer = new ExplorerFolderNotebooks(revealingHost);
    explorer.sync([view], true);

    // Auto-reveal scrolls to the folder's row and leaves the focus alone.
    view.revealActiveFile();
    expect(scrolledTo).toEqual([row]);
    expect(view.activeDom).toBe(own);
    expect(revealed).toEqual([]);

    // The "Reveal active file" command goes through revealInFolder.
    view.revealInFolder(hidden);
    expect(revealed).toEqual([physics]);

    explorer.sync([view], false);
    expect(Object.prototype.hasOwnProperty.call(view, "revealActiveFile")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(view, "revealInFolder")).toBe(false);
  });

  it("marks the folder row active while its hidden notebook is open", () => {
    const classes = new Set<string>();
    const row = {
      addClass: (cls: string) => classes.add(cls),
      removeClass: (cls: string) => classes.delete(cls),
    };
    let fileOpen: ((file: RealTFile | null) => void) | undefined;
    let stopped = false;
    const markingHost = {
      ...host,
      onFileOpen: (handler: (file: RealTFile | null) => void) => {
        fileOpen = handler;
        return () => {
          stopped = true;
        };
      },
    };
    class MarkingExplorer extends Explorer {
      fileItems = {
        Physics: { selfEl: row as unknown as HTMLElement },
      };
    }
    const hidden = new TFile("Physics/Physics.notebook.md");
    hidden.parent = physics;
    const view = new MarkingExplorer();
    const explorer = new ExplorerFolderNotebooks(markingHost);
    explorer.sync([view], true);

    fileOpen?.(hidden as unknown as RealTFile);
    expect(classes.has("is-active")).toBe(true);

    // Opening anything else hands the mark back.
    fileOpen?.(new TFile("Notes/plain.md") as unknown as RealTFile);
    expect(classes.has("is-active")).toBe(false);

    explorer.sync([view], false);
    expect(stopped).toBe(true);
  });

  it("marks the folder row active on sync when its notebook is already open", () => {
    const classes = new Set<string>();
    const row = {
      addClass: (cls: string) => classes.add(cls),
      removeClass: (cls: string) => classes.delete(cls),
    };
    class MarkingExplorer extends Explorer {
      fileItems = {
        Physics: { selfEl: row as unknown as HTMLElement },
      };
    }
    const hidden = new TFile("Physics/Physics.notebook.md");
    hidden.parent = physics;
    const view = new MarkingExplorer();
    new ExplorerFolderNotebooks({
      ...host,
      activeFile: () => hidden as unknown as RealTFile,
    }).sync([view], true);

    // No file-open event fires when the setting is switched on.
    expect(classes.has("is-active")).toBe(true);
  });

  it("typesets a notebook folder's row as a file row", () => {
    const makeRow = () => {
      const classes = new Set<string>();
      const innerClasses = new Set<string>(["tree-item-inner", "nav-folder-title-content"]);
      const inner = {
        classList: {
          toggle: (cls: string, on: boolean) =>
            on ? innerClasses.add(cls) : innerClasses.delete(cls),
        },
      };
      return {
        classes,
        innerClasses,
        toggleClass: (cls: string, on: boolean) => (on ? classes.add(cls) : classes.delete(cls)),
        querySelector: (sel: string) => (sel.includes("tree-item-inner") ? inner : null),
        createDiv: () => ({ setText: () => {} }),
        insertBefore: () => {},
      };
    };
    const notebookRow = makeRow();
    const plainRow = makeRow();
    class StylingExplorer extends Explorer {
      fileItems: Record<string, { selfEl: HTMLElement }> = {
        Physics: { selfEl: notebookRow as unknown as HTMLElement },
        "Physics/Images": { selfEl: plainRow as unknown as HTMLElement },
      };
      override getSortedFolderItems(dir: { children: Child[] }): unknown {
        return dir.children.map((file) => ({
          file,
          selfEl: this.fileItems[file.path]?.selfEl,
        }));
      }
    }
    const vault = folder("Vault", [physics]);
    const view = new StylingExplorer();
    // Obsidian's global element helper, for the folder-icon path.
    (globalThis as { createDiv?: unknown }).createDiv = () => ({
      dataset: {},
      empty: () => {},
      toggleClass: () => {},
    });
    new ExplorerFolderNotebooks(host).sync([view], true);

    view.getSortedFolderItems(vault);
    // The notebook folder wears the file classes, on the row and inside it.
    expect(notebookRow.classes.has("nav-file-title")).toBe(true);
    expect(notebookRow.classes.has("nav-folder-title")).toBe(false);
    expect(notebookRow.innerClasses.has("nav-file-title-content")).toBe(true);
    expect(notebookRow.innerClasses.has("nav-folder-title-content")).toBe(false);

    // A folder that is not a notebook keeps the folder classes.
    view.getSortedFolderItems(physics);
    expect(plainRow.classes.has("nav-folder-title")).toBe(true);
    expect(plainRow.classes.has("nav-file-title")).toBe(false);
  });

  describe("a tap on the folder's name", () => {
    function tap(event: Partial<PointerEvent>, active: boolean) {
      const opened: boolean[] = [];
      let focused = 0;
      const hidden = new TFile("Physics/Physics.notebook.md");
      const dir = folder("Physics", [hidden]);
      hidden.parent = dir;
      const row = Object.assign(new FakeRow(), { dataset: { path: "Physics" } });
      const listeners = new Map<string, (event: unknown) => void>();
      const view = Object.assign(new Explorer(), {
        fileItems: {},
        leaf: {},
        containerEl: {
          addEventListener: (type: string, run: (event: unknown) => void) =>
            listeners.set(type, run),
          querySelectorAll: () => [],
        },
      });
      const explorer = new ExplorerFolderNotebooks({
        folder: () => dir as never,
        activeFile: () => (active ? (hidden as unknown as RealTFile) : null),
        onFileOpen: () => () => {},
        activateLeaf: () => focused++,
        open: (_file, newTab) => opened.push(newTab),
      });
      explorer.sync([view], true);
      listeners.get("click")?.({ button: 0, target: row, preventDefault: () => {}, ...event });
      return { opened, focused };
    }

    it("opens the notebook, and with a mouse on the open one only moves the focus", () => {
      expect(tap({ pointerType: "mouse" }, false)).toEqual({ opened: [false], focused: 0 });
      expect(tap({ pointerType: "mouse" }, true)).toEqual({ opened: [], focused: 1 });
    });

    it("opens the open one again for a finger or a pen, so the drawer closes", () => {
      for (const pointerType of ["touch", "pen"]) {
        expect(tap({ pointerType }, true)).toEqual({ opened: [false], focused: 0 });
      }
    });

    it("does so on a tablet whose click says it was a mouse's", () => {
      Platform.isMobile = true;
      try {
        expect(tap({ pointerType: "mouse" }, true)).toEqual({ opened: [false], focused: 0 });
      } finally {
        Platform.isMobile = false;
      }
    });

    it("opens the open one in a new tab for a middle click", () => {
      expect(tap({ pointerType: "mouse", button: 1 }, true)).toEqual({
        opened: [true],
        focused: 0,
      });
    });
  });

  it("cleans rows that are out of the document when it is switched off", () => {
    const row = new FakeRow();
    row.classes.add("goodobsidian-folder-notebook").add("nav-file-title");
    const view = Object.assign(new Explorer(), { fileItems: { Physics: { selfEl: row } } });
    const explorer = new ExplorerFolderNotebooks(host);
    explorer.sync([view], true);
    explorer.sync([view], false);
    expect([...row.classes]).toEqual(["nav-folder-title"]);
    expect(row.removed).toBe(1);
  });

  it("leaves an explorer without the methods it relies on alone", () => {
    const odd = { getSortedFolderItems: () => "not a list" };
    new ExplorerFolderNotebooks(host).sync([odd, null, {}], true);
    expect(odd.getSortedFolderItems()).toBe("not a list");
  });
});

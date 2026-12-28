/**
 * The library view's reading of notebooks, without its DOM: a LibraryView
 * built on a vault in memory, its private parts reached through a cast.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TFile as FakeFile } from "./fake-obsidian";

vi.mock("obsidian", () => import("./fake-obsidian"));

const { WorkspaceLeaf } = await import("./fake-obsidian");
const { LibraryView, unstackTabsOf } = await import("../../src/view/library-view");
const { memoryVault } = await import("./memory-vault");

interface Inside {
  watchVault(): void;
  stale: boolean;
  entries(): { kind: string; path: string; title: string }[];
  reads: Map<string, { mtime: number; entry: { pages: number } }>;
  readStale(): Promise<void>;
}

function viewOn(paths: string[]) {
  const vault = memoryVault(paths);
  const leafHandlers: ((leaf: unknown) => void)[] = [];
  const workspace = {
    on: (_name: string, handler: (leaf: unknown) => void) => leafHandlers.push(handler),
    /** The user taps a tab. */
    activate: (leaf: unknown) => leafHandlers.forEach((handler) => handler(leaf)),
  };
  const app = { ...vault.app, workspace, loadLocalStorage: () => null };
  // The plugin's isInkFile, by name only: these fakes have no frontmatter.
  const host = {
    isInkFile: (file: FakeFile) => /.(notebook|page|practice|ink).md$/i.test(file.name),
    flashcards: { filesOf: () => [], subscribe: () => () => {}, load: async () => {} },
  };
  const view = new LibraryView(new WorkspaceLeaf(app) as never, host as never);
  return { vault, app, view, inside: view as unknown as Inside };
}

beforeEach(() => vi.stubGlobal("window", globalThis));
afterEach(() => vi.unstubAllGlobals());

describe("reading notebooks", () => {
  it("reads again what changed while a read was under way, rather than dropping the change", async () => {
    const { app, inside } = viewOn(["A.notebook.md", "B.notebook.md"]);
    const read = app.vault.read;
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    let reachedB = () => {};
    const readingB = new Promise<void>((resolve) => (reachedB = resolve));
    const asked: string[] = [];
    app.vault.read = async (file: FakeFile) => {
      asked.push(file.path);
      if (file.path === "B.notebook.md" && asked.length <= 2) {
        reachedB();
        await held;
      }
      return read(file);
    };
    const first = inside.readStale();
    await readingB;
    expect(asked).toContain("B.notebook.md");
    // A vault event while B is being read: B changed again.
    const b = app.vault.getFileByPath("B.notebook.md")!;
    (b.stat as { mtime: number }).mtime = 50;
    const second = inside.readStale();
    release();
    await Promise.all([first, second]);
    expect(inside.reads.get("B.notebook.md")?.mtime).toBe(50);
    expect(asked.filter((p) => p === "B.notebook.md")).toHaveLength(2);
  });
});

describe("what the library lists", () => {
  it("lists every kind of notebook, and the vault's other files, but not practice sheets or the inbox", () => {
    const { inside } = viewOn([
      "Physics.notebook.md",
      "Sketch.page.md",
      "Old notes.ink.md",
      "Plain note.md",
      "Slides.pdf",
      "FineNotes assets/Handwriting sheets/Handwriting practice 1.practice.md",
      "FineNotes assets/Stickers/star.png",
      "FineNotes inbox/Scan.notebook.md",
      "FineNotes inbox/photo.jpg",
    ]);
    expect(
      inside
        .entries()
        .map((e) => `${e.kind}:${e.title}`)
        .sort(),
    ).toEqual([
      "note:Plain note",
      "notebook:Old notes",
      "notebook:Physics",
      "notebook:Sketch",
      "pdf:Slides",
    ]);
  });

  it("does not list what a notebook's own folder holds for it", () => {
    const { inside } = viewOn([
      "Physics/Physics.notebook.md",
      "Physics/Images/photo.png",
      "Physics/Recordings/lecture.webm",
      "Physics/Syllabus.pdf",
    ]);
    expect(
      inside
        .entries()
        .map((e) => e.path)
        .sort(),
    ).toEqual(["Physics/Physics.notebook.md", "Physics/Syllabus.pdf"]);
  });
});

describe("a Home tab in the background", () => {
  it("reads nothing while hidden, and catches up when it is shown", async () => {
    const { app, vault, view, inside } = viewOn(["A.notebook.md"]);
    await inside.readStale();
    let shown = false;
    Object.assign(view, { containerEl: { isShown: () => shown } });
    inside.watchVault();
    const read = app.vault.read;
    const asked: string[] = [];
    app.vault.read = async (file: FakeFile) => {
      asked.push(file.path);
      return read(file);
    };
    const a = app.vault.getFileByPath("A.notebook.md")!;
    // Written in, a stroke at a time, while the library waits in another tab.
    for (let mtime = 1; mtime <= 3; mtime++) {
      (a.stat as { mtime: number }).mtime = mtime;
      vault.emit("modify", a);
    }
    await new Promise((resolve) => setTimeout(resolve, 450));
    expect(asked).toEqual([]);
    expect(inside.stale).toBe(true);
    shown = true;
    app.workspace.activate(view.leaf);
    await inside.readStale();
    expect(asked).toEqual(["A.notebook.md"]);
    expect(inside.reads.get("A.notebook.md")?.mtime).toBe(3);
    expect(inside.stale).toBe(false);
  });

  it("reads a change at once when it is the tab on screen", async () => {
    const { app, vault, view, inside } = viewOn(["A.notebook.md"]);
    await inside.readStale();
    Object.assign(view, { containerEl: { isShown: () => true } });
    inside.watchVault();
    const a = app.vault.getFileByPath("A.notebook.md")!;
    (a.stat as { mtime: number }).mtime = 7;
    vault.emit("modify", a);
    await new Promise((resolve) => setTimeout(resolve, 450));
    await inside.readStale();
    expect(inside.reads.get("A.notebook.md")?.mtime).toBe(7);
  });
});

describe("opening a notebook from Home", () => {
  it("stops a stacked tab group stacking, so the notebook fills the view", () => {
    const { unstack, leaf } = groupOf(true);
    unstackTabsOf(leaf as never);
    expect(unstack).toHaveBeenCalledWith(false);
  });

  it("leaves a tab group that is not stacked, and a leaf with no group, alone", () => {
    const { unstack, leaf } = groupOf(false);
    unstackTabsOf(leaf as never);
    expect(unstack).not.toHaveBeenCalled();
    expect(() => unstackTabsOf({ parent: null } as never)).not.toThrow();
  });
});

function groupOf(isStacked: boolean) {
  const unstack = vi.fn();
  return { unstack, leaf: { parent: { isStacked, setStacked: unstack } } };
}

describe("Back on Home (discussion #612)", () => {
  /** A Home whose leaf keeps a history the way Obsidian's does. */
  async function home(start = "") {
    const { view } = viewOn(["A/B/C.notebook.md"]);
    const folders = new Set(["A", "A/B"]);
    const { vault } = (view as unknown as { app: { vault: Record<string, unknown> } }).app;
    vault.getFolderByPath = (path: string) => (folders.has(path) ? {} : null);
    const inner = view as unknown as {
      folder: string;
      layout: string;
      leaf: Record<string, unknown>;
      app: { workspace: Record<string, unknown> };
      paintNow(): void;
      clearSearch(): void;
      openFolder(folder: string): void;
    };
    inner.paintNow = () => undefined;
    inner.clearSearch = () => undefined;
    inner.app.workspace.requestSaveLayout = () => undefined;
    type Step = { state: { type: string; state: Record<string, unknown> } };
    const step = (): Step => ({ state: { type: "finenotes-library", state: view.getState() } });
    const history = {
      backHistory: [] as Step[],
      async go(steps: number) {
        let to: Step | undefined;
        for (; steps < 0; steps++) to = history.backHistory.pop();
        if (to) await view.setState(to.state.state, { history: false } as never);
      },
    };
    inner.leaf.history = history;
    inner.leaf.setViewState = async (next: Step["state"]) => {
      const before = step();
      const result = { history: false };
      await view.setState(next.state, result as never);
      if (result.history) history.backHistory.push(before);
    };
    inner.leaf.recordHistory = (added: Step) => history.backHistory.push(added);
    await view.setState({ folder: start, layout: "grid" }, { history: false } as never);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const open = async (folder: string) => {
      inner.openFolder(folder);
      await new Promise((resolve) => setTimeout(resolve, 0));
    };
    return { inner, history, open, folders };
  }

  it("goes back folder by folder, and has nothing left at the top", async () => {
    const { inner, history, open } = await home();
    await open("A");
    await open("A/B");
    await history.go(-1);
    expect(inner.folder).toBe("A");
    await history.go(-1);
    expect(inner.folder).toBe("");
    expect(history.backHistory).toHaveLength(0);
  });

  it("goes up from a folder Home was restored in, then has nothing left", async () => {
    const { inner, history } = await home("A/B");
    await history.go(-1);
    expect(inner.folder).toBe("A");
    await history.go(-1);
    expect(inner.folder).toBe("");
    expect(history.backHistory).toHaveLength(0);
  });

  it("shows the nearest folder left when the one before is gone", async () => {
    const { inner, history, open, folders } = await home();
    await open("A");
    await open("A/B");
    await open("");
    await open("A/B");
    await open("A");
    folders.delete("A/B");
    history.backHistory.push({
      state: { type: "finenotes-library", state: { folder: "A/B" } },
    });
    await history.go(-1);
    expect(inner.folder).toBe("A");
  });

  it("never leads back down after going up", async () => {
    const { inner, history, open } = await home();
    await open("A");
    await open("A/B");
    await open("A");
    expect(history.backHistory).toHaveLength(1);
    await open("A/B");
    await open("");
    expect(inner.folder).toBe("");
    expect(history.backHistory).toHaveLength(0);
  });

  it("goes up where Home did not come from, and keeps the layout chosen since", async () => {
    const { inner, history, open } = await home();
    inner.folder = "A/B";
    await open("A");
    expect(inner.folder).toBe("A");
    expect(history.backHistory).toHaveLength(0);
    await open("A/B");
    inner.layout = "list";
    await history.go(-1);
    expect([inner.folder, inner.layout]).toEqual(["A", "list"]);
  });
});

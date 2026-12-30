/**
 * The plugin entry (`src/main.ts`) as Obsidian sees it: what `onload`
 * registers, which view a file opens in, how saved settings load, and the
 * one-off notices and flows that live there (What's new, the Scribble tip,
 * consent before recognition, OpenRouter's one-click connect, the debug
 * overlay). Obsidian is the stand-in from `fake-obsidian.ts`; the dialogs and
 * the network are replaced where a test needs to answer for the user.
 *
 * Written to pin the behaviour of the entry as it stood at 0.9.0, before it
 * was rewritten, so that the rewrite is held to it.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LibraryHost } from "../../src/view/library-view";
import {
  type FakeCommand,
  MarkdownView,
  Platform,
  TFile,
  TFolder,
  WorkspaceLeaf,
  addedIcons,
  notices,
  resetFakes,
  viewStateCalls,
} from "./fake-obsidian";

const CHANGELOG = [
  "# Changelog",
  "",
  "## [Unreleased]",
  "",
  "- Not out yet.",
  "",
  "## [0.9.0] - 2026-09-25",
  "",
  "- Nine.",
  "",
  "## [0.8.1] - 2026-09-24",
  "",
  "- Eight point one.",
  "",
  "## [0.8.0] - 2026-09-23",
  "",
  "- Eight.",
  "",
].join("\n");

const hooks = vi.hoisted(() => ({
  whatsNew: [] as string[],
  confirmAnswer: true,
  confirms: 0,
  post: null as null | ((url: string, headers: unknown, body: unknown) => Promise<unknown>),
  posts: [] as { url: string; headers: unknown; body: unknown }[],
  imports: [] as {
    folder: string;
    ownFolder: boolean;
    placeFolder?: (folder: string) => string;
  }[],
  welcomes: 0,
}));

vi.mock("obsidian", () => import("./fake-obsidian"));
vi.mock("../../CHANGELOG.md", () => ({ default: CHANGELOG }));
vi.mock("../../src/ui/whats-new-modal", () => ({
  WhatsNewModal: class {
    constructor(
      _app: unknown,
      private readonly markdown: string,
    ) {}
    open(): void {
      hooks.whatsNew.push(this.markdown);
    }
  },
}));
vi.mock("../../src/ui/confirm-modal", () => ({
  ConfirmModal: {
    confirm: (): Promise<boolean> => {
      hooks.confirms++;
      return Promise.resolve(hooks.confirmAnswer);
    },
  },
}));
vi.mock("../../src/view/import-notebook-modal", () => ({
  openImportNotebookModal: (_app: unknown, options: (typeof hooks.imports)[number]) => {
    hooks.imports.push(options);
  },
}));
vi.mock("../../src/view/welcome-modal", () => ({
  WelcomeModal: class {
    open(): void {
      hooks.welcomes++;
    }
  },
}));
vi.mock("../../src/recognition/http", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  postJson: (url: string, headers: unknown, body: unknown): Promise<unknown> => {
    hooks.posts.push({ url, headers, body });
    if (!hooks.post) return Promise.reject(new Error("no network"));
    return hooks.post(url, headers, body);
  },
}));

const { default: GoodObsidianPlugin } = await import("../../src/main");
const { InkView } = await import("../../src/view/ink-view");
const { DEFAULT_SETTINGS } = await import("../../src/settings");
const { codeChallenge } = await import("../../src/recognition/openrouter-auth");
const { DEFAULT_NOTEBOOK_CHOICES } = await import("../../src/model/new-notebook");
const { NewNotebookModal } = await import("../../src/view/new-notebook-modal");

type Plugin = InstanceType<typeof GoodObsidianPlugin>;

/** The plugin as the fake base class exposes it, for reading what it registered. */
interface Registered {
  commands: FakeCommand[];
  views: Map<string, unknown>;
  protocolHandlers: Map<string, (params: Record<string, string>) => unknown>;
  ribbon: { icon: string; title: string; callback: () => unknown; label?: string }[];
  stored: unknown;
  saved: Record<string, unknown>[];
  unload(): void;
}

const INK = "goodobsidian-view";
const VERSION = "0.9.0";

// --- A fake app -----------------------------------------------------------------

interface FakeApp {
  workspace: {
    leaves: WorkspaceLeaf[];
    active: unknown;
    trigger(name: string, ...args: unknown[]): void;
    fireLayoutReady(): void;
  };
  addFile(path: string, frontmatter?: Record<string, unknown>, text?: string): TFile;
  secrets: Map<string, string>;
}

function fakeApp(
  keychain = true,
  local: Record<string, string> = {},
): FakeApp & Record<string, unknown> {
  const files = new Map<string, TFile>();
  const stored = new Map(Object.entries(local));
  const frontmatter = new Map<string, Record<string, unknown>>();
  const handlers = new Map<string, ((...args: unknown[]) => void)[]>();
  const vaultHandlers = new Map<string, ((...args: unknown[]) => void)[]>();
  const ready: (() => void)[] = [];
  const secrets = new Map<string, string>();
  const created: { path: string; content: string }[] = [];
  const texts = new Map<string, string>();
  const workspace = {
    leaves: [] as WorkspaceLeaf[],
    active: null as unknown,
    on(name: string, callback: (...args: unknown[]) => void) {
      handlers.set(name, [...(handlers.get(name) ?? []), callback]);
      return { name, callback };
    },
    offref(ref: { name: string; callback: (...args: unknown[]) => void }) {
      handlers.set(
        ref.name,
        (handlers.get(ref.name) ?? []).filter((cb) => cb !== ref.callback),
      );
    },
    trigger(name: string, ...args: unknown[]) {
      for (const callback of handlers.get(name) ?? []) callback(...args);
    },
    onLayoutReady(callback: () => void) {
      ready.push(callback);
    },
    fireLayoutReady() {
      for (const callback of ready) callback();
    },
    getLeavesOfType(type: string) {
      return workspace.leaves.filter((leaf) => leaf.getViewState().type === type);
    },
    getActiveViewOfType(type: abstract new (...args: never[]) => unknown) {
      return workspace.active instanceof type ? workspace.active : null;
    },
    getActiveFile: () => null,
    iterateAllLeaves(callback: (leaf: WorkspaceLeaf) => void) {
      for (const leaf of [...workspace.leaves]) callback(leaf);
    },
    getLeaf: () => new WorkspaceLeaf(),
    getLeftLeaf: () => new WorkspaceLeaf(),
    getMostRecentLeaf: () => null,
    revealLeaf: () => Promise.resolve(),
    setActiveLeaf: () => {},
  };
  return {
    workspace,
    vault: {
      on(name: string, callback: (...args: unknown[]) => void) {
        vaultHandlers.set(name, [...(vaultHandlers.get(name) ?? []), callback]);
        return { name };
      },
      trigger(name: string, ...args: unknown[]) {
        for (const callback of vaultHandlers.get(name) ?? []) callback(...args);
      },
      getAbstractFileByPath: (path: string) => files.get(path) ?? null,
      getFileByPath: (path: string) => files.get(path) ?? null,
      getMarkdownFiles: () => [...files.values()].filter((file) => file.extension === "md"),
      getFiles: () => [...files.values()],
      getRoot: () => ({
        path: "/",
        children: [...files.values()].filter((f) => !f.path.includes("/")),
      }),
      getFolderByPath: () => null,
      createFolder: () => Promise.resolve(),
      created,
      cachedRead: (file: TFile) => Promise.resolve(texts.get(file.path) ?? ""),
      create(path: string, content: string) {
        created.push({ path, content });
        texts.set(path, content);
        const file = new TFile(path);
        files.set(path, file);
        return Promise.resolve(file);
      },
    },
    metadataCache: {
      getFileCache: (file: TFile) => {
        const fm = frontmatter.get(file.path);
        return fm ? { frontmatter: fm } : null;
      },
    },
    secretStorage: keychain
      ? {
          getSecret: (id: string) => secrets.get(id) ?? null,
          setSecret: (id: string, value: string) => {
            if (value) secrets.set(id, value);
            else secrets.delete(id);
          },
        }
      : undefined,
    secrets,
    loadLocalStorage: (key: string): unknown => stored.get(key) ?? null,
    saveLocalStorage: (key: string, value: string) => stored.set(key, value),
    addFile(path: string, fm?: Record<string, unknown>, text?: string) {
      const file = new TFile(path);
      files.set(path, file);
      if (fm) frontmatter.set(path, fm);
      if (text !== undefined) texts.set(path, text);
      return file;
    },
  };
}

let app: ReturnType<typeof fakeApp>;
let plugin: Plugin;
let registered: Registered;
/** Every plugin a test loaded: a test that loads twice must not leave the first one running. */
const loadedPlugins: Registered[] = [];
let opened: string[];

async function flush(): Promise<void> {
  for (let i = 0; i < 10; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}

async function load(
  stored: unknown = null,
  version = VERSION,
  keychain = true,
  local: Record<string, string> = {},
): Promise<void> {
  app = fakeApp(keychain, local);
  plugin = new GoodObsidianPlugin(
    app as never,
    {
      id: "goodobsidian",
      name: "GoodObsidian",
      version,
    } as never,
  );
  registered = plugin as unknown as Registered;
  loadedPlugins.push(registered);
  registered.stored = stored;
  await plugin.onload();
}

function command(id: string): FakeCommand {
  const found = registered.commands.find((c) => c.id === id);
  if (!found) throw new Error(`no command ${id}`);
  return found;
}

/** Whether a command is offered right now (the palette's "checking" call). */
function offered(id: string): boolean {
  const c = command(id);
  return c.checkCallback ? c.checkCallback(true) === true : true;
}

function run(id: string): void {
  const c = command(id);
  if (c.checkCallback) c.checkCallback(false);
  else c.callback?.();
}

/** An ink view without its DOM: an `InkView` whose members the test sets. */
function inkView(members: Record<string, unknown> = {}): InstanceType<typeof InkView> {
  const view = Object.create(InkView.prototype) as InstanceType<typeof InkView>;
  for (const [key, value] of Object.entries(members)) {
    Object.defineProperty(view, key, { value, writable: true, configurable: true });
  }
  return view;
}

function markdownLeaf(file: TFile | null, extra: Record<string, unknown> = {}): WorkspaceLeaf {
  const leaf = new WorkspaceLeaf(app);
  const view = new MarkdownView(leaf);
  view.file = file;
  leaf.view = view;
  leaf.state = { type: "markdown", state: { file: file?.path, mode: "preview" }, ...extra };
  app.workspace.leaves.push(leaf);
  return leaf;
}

function inkLeaf(file: TFile, members: Record<string, unknown> = {}): WorkspaceLeaf {
  const leaf = new WorkspaceLeaf(app);
  leaf.view = inkView({ file, leaf, ...members });
  leaf.state = { type: INK, state: { file: file.path }, active: true };
  app.workspace.leaves.push(leaf);
  return leaf;
}

const openWindow = vi.fn();

beforeEach(() => {
  resetFakes();
  hooks.whatsNew.length = 0;
  hooks.confirmAnswer = true;
  hooks.confirms = 0;
  hooks.post = null;
  hooks.posts.length = 0;
  hooks.welcomes = 0;
  opened = hooks.whatsNew;
  openWindow.mockReset();
  vi.stubGlobal("window", Object.assign(Object.create(globalThis) as object, { open: openWindow }));
});

afterEach(() => {
  for (const each of loadedPlugins.splice(0)) each.unload();
  vi.unstubAllGlobals();
});

describe("New notebook explorer bar integration", () => {
  it("refreshes on layout ready, layout changes and settings saves, and cleans up on unload", async () => {
    const { FileExplorerNotebookButton } =
      await import("../../src/view/file-explorer-notebook-button");
    const sync = vi.spyOn(FileExplorerNotebookButton.prototype, "sync");
    const destroy = vi.spyOn(FileExplorerNotebookButton.prototype, "destroy");
    try {
      await load();
      sync.mockClear();
      app.workspace.fireLayoutReady();
      // On by default (Joost, 2026-11-02).
      expect(sync).toHaveBeenCalledWith([], true);
      sync.mockClear();
      app.workspace.trigger("layout-change");
      expect(sync).toHaveBeenCalledWith([], true);
      plugin.settings.showNewNotebookInExplorer = false;
      await plugin.saveSettings();
      expect(sync).toHaveBeenLastCalledWith([], false);
      registered.unload();
      expect(destroy).toHaveBeenCalled();
    } finally {
      sync.mockRestore();
      destroy.mockRestore();
    }
  });
});

describe("New notebook context menu", () => {
  function menuFor(file: TFile | TFolder, source = "file-explorer-context-menu") {
    const items: Array<{ title: string; icon: string; section: string; click: () => void }> = [];
    const menu = {
      addItem(build: (item: unknown) => void) {
        const row = { title: "", icon: "", section: "", click: () => {} };
        const item = {
          setTitle(value: string) {
            row.title = value;
            return item;
          },
          setIcon(value: string) {
            row.icon = value;
            return item;
          },
          setSection(value: string) {
            row.section = value;
            return item;
          },
          onClick(value: () => void) {
            row.click = value;
            return item;
          },
        };
        build(item);
        items.push(row);
      },
    };
    app.workspace.trigger("file-menu", menu, file, source);
    return items;
  }
  it.each(["School", "/", ""])("offers the existing dialog in folder %s", async (path) => {
    await load({ newNotebookFolder: "Default" });
    const open = vi.spyOn(plugin, "openNewNotebookDialog").mockImplementation(() => {});
    const items = menuFor(new TFolder(path));
    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({
      title: "New notebook",
      icon: "notebook-pen",
      section: "action-primary",
    });
    items[0].click();
    expect(open).toHaveBeenCalledWith(path === "/" ? "" : path);
  });
  it.each(["School", "/", ""])(
    "offers Import notebook right below it, into folder %s",
    async (path) => {
      await load();
      const importNotebook = vi.spyOn(plugin, "openImportNotebook").mockImplementation(() => {});
      const items = menuFor(new TFolder(path));
      expect(items[1]).toMatchObject({
        title: "Import notebook (beta)…",
        icon: "finenotes-notebook-import",
        section: "action-primary",
      });
      items[1].click();
      expect(importNotebook).toHaveBeenCalledWith(path === "/" ? "" : path);
    },
  );
  it("uses the selected file's parent folder", async () => {
    await load();
    const open = vi.spyOn(plugin, "openNewNotebookDialog").mockImplementation(() => {});
    const file = new TFile("School/Lecture.md");
    file.parent = new TFolder("School");
    menuFor(file)[0].click();
    expect(open).toHaveBeenCalledWith("School");
  });
  it("honours an opt-out immediately and keeps other file menus unchanged", async () => {
    await load({ showNewNotebookInContextMenu: false });
    const folder = new TFolder("School");
    expect(menuFor(folder)).toHaveLength(0);
    plugin.settings.showNewNotebookInContextMenu = true;
    expect(menuFor(folder)).toHaveLength(3);
    expect(menuFor(folder, "link-context-menu")).toHaveLength(0);
    expect(menuFor(folder, "file-explorer")).toHaveLength(0);
    plugin.settings.showNewNotebookInContextMenu = false;
    expect(menuFor(folder)).toHaveLength(0);
  });
});

describe("New notebook, never inside another notebook's own folder (#43)", () => {
  /** A vault: `MVKN90/Course/` is the notebook `Course.notebook.md`'s own folder. */
  function vaultWithNotebookFolder(active: string | null) {
    const folder = (path: string, children: Array<TFile | TFolder>) =>
      Object.assign(new TFolder(path), { name: path.slice(path.lastIndexOf("/") + 1), children });
    const chats = folder("MVKN90/Course/AI chats", [new TFile("MVKN90/Course/AI chats/Q.md")]);
    const own = folder("MVKN90/Course", [new TFile("MVKN90/Course/Course.notebook.md"), chats]);
    const course = folder("MVKN90", [own]);
    const folders = new Map<string, TFolder>([
      ["MVKN90", course],
      ["MVKN90/Course", own],
      ["MVKN90/Course/AI chats", chats],
    ]);
    const vault = app.vault as unknown as {
      getFolderByPath(path: string): TFolder | null;
      createFolder(path: string): Promise<void>;
    };
    vault.getFolderByPath = (path) => folders.get(path) ?? null;
    const made = vi.spyOn(vault, "createFolder");
    if (active) {
      const file = new TFile(active);
      file.parent = folders.get(active.slice(0, active.lastIndexOf("/"))) ?? null;
      (app.workspace as unknown as { getActiveFile: () => TFile }).getActiveFile = () => file;
    }
    return made;
  }
  const inner = () =>
    plugin as unknown as {
      createNotebook(title: string, choices: unknown, folder?: string): Promise<TFile | null>;
    };
  const board = { ...DEFAULT_NOTEBOOK_CHOICES, type: "endless" as const };

  it("with a notebook open, the default folder is the one it lives in", async () => {
    await load();
    const made = vaultWithNotebookFolder("MVKN90/Course/Course.notebook.md");
    const file = await inner().createNotebook("Test2", board);
    expect(file?.path).toBe("MVKN90/Test2/Test2.notebook.md");
    // A board makes its own folder only: no empty AI chats, Exports, …
    expect(made.mock.calls.map(([path]) => path)).toEqual(["MVKN90/Test2"]);
  });

  it("with one of a notebook's own files open (a saved chat), too", async () => {
    await load();
    vaultWithNotebookFolder("MVKN90/Course/AI chats/Q.md");
    const file = await inner().createNotebook("Notes", DEFAULT_NOTEBOOK_CHOICES);
    expect(file?.path).toBe("MVKN90/Notes/Notes.notebook.md");
  });

  it("the dialog's folder chip, given or picked, shows the folder it really goes in", async () => {
    await load();
    vaultWithNotebookFolder("MVKN90/Course/Course.notebook.md");
    const shown: { folder: string; placeFolder?: (folder: string) => string }[] = [];
    const open = vi.spyOn(NewNotebookModal.prototype, "open").mockImplementation(function (
      this: InstanceType<typeof NewNotebookModal>,
    ) {
      const self = this as unknown as {
        folder: string;
        options: { placeFolder?: (folder: string) => string };
      };
      shown.push({ folder: self.folder, placeFolder: self.options.placeFolder });
    });
    plugin.openNewNotebookDialog();
    plugin.openNewNotebookDialog("MVKN90/Course/AI chats");
    expect(shown.map((s) => s.folder)).toEqual(["MVKN90", "MVKN90"]);
    // A folder picked with the chip: a notebook's own folder is stepped out of.
    expect(shown[0].placeFolder?.("MVKN90/Course")).toBe("MVKN90");
    expect(shown[0].placeFolder?.("MVKN90")).toBe("MVKN90");
    expect(shown[0].placeFolder?.("School")).toBe("School");
    open.mockRestore();
  });

  it("the import dialog's folder, given or picked, too", async () => {
    await load();
    vaultWithNotebookFolder(null);
    hooks.imports.length = 0;
    plugin.openImportNotebook("MVKN90/Course");
    expect(hooks.imports[0].folder).toBe("MVKN90");
    expect(hooks.imports[0].placeFolder?.("MVKN90/Course/AI chats")).toBe("MVKN90");
    expect(hooks.imports[0].placeFolder?.("School")).toBe("School");
  });

  it("a folder given as a notebook's own folder is stepped out of too", async () => {
    await load();
    vaultWithNotebookFolder(null);
    const file = await inner().createNotebook("Notes", board, "MVKN90/Course");
    expect(file?.path).toBe("MVKN90/Notes/Notes.notebook.md");
    expect((await inner().createNotebook("Plain", board, "MVKN90"))?.path).toBe(
      "MVKN90/Plain/Plain.notebook.md",
    );
  });
});

/** Home, the sidebar and links, down to the folder something lands in (FineNotes#632). */
describe('"New notebooks go in", from Home', () => {
  const HOME_KINDS = [
    "New notebook",
    "New note",
    "New board",
    "Add image",
    "Import notebook (beta)…",
    "PDF",
  ] as const;

  /** A note in Lectures was open last: Home must not take its folder. */
  function openLast(path: string): void {
    const file = new TFile(path);
    file.parent = new TFolder(path.slice(0, path.lastIndexOf("/")));
    (app.workspace as unknown as { getActiveFile: () => TFile }).getActiveFile = () => file;
  }

  /** The folder each kind goes in, asked for the way Home's New menu asks. */
  async function landsIn(kind: (typeof HOME_KINDS)[number], shown: string): Promise<string> {
    const factory = registered.views.get("finenotes-library") as (leaf: unknown) => unknown;
    const { host } = factory(new WorkspaceLeaf(app)) as { host: LibraryHost };
    const inner = plugin as unknown as {
      createNotebookFromImage(...args: unknown[]): Promise<void>;
      createNotebookFromPdfBytes(...args: unknown[]): Promise<unknown>;
    };
    const dialogs: string[] = [];
    const open = vi.spyOn(NewNotebookModal.prototype, "open").mockImplementation(function (
      this: InstanceType<typeof NewNotebookModal>,
    ) {
      dialogs.push((this as unknown as { folder: string }).folder);
    });
    const pdf = vi.spyOn(inner, "createNotebookFromPdfBytes").mockResolvedValue(null);
    const image = vi.spyOn(inner, "createNotebookFromImage").mockResolvedValue();
    const { created } = app.vault as unknown as { created: { path: string }[] };
    hooks.imports.length = 0;
    try {
      const file = new File([], "Scan");
      if (kind === "New notebook") host.newNotebook(shown);
      else if (kind === "New board") host.newBoard(shown);
      else if (kind === "New note") host.newNote(shown);
      else if (kind === "Add image") host.importImage(file, shown);
      else if (kind === "PDF") host.importPdf({ kind: "file", file }, shown);
      else host.importFromApp(shown);
      await flush();
      if (kind === "New note") return created[0].path.split("/").slice(0, -1).join("/");
      if (kind === "PDF") return pdf.mock.calls[0][2] as string;
      if (kind === "Add image") return image.mock.calls[0][1] as string;
      return kind === "Import notebook (beta)…" ? hooks.imports[0].folder : dialogs[0];
    } finally {
      for (const spy of [open, pdf, image]) spy.mockRestore();
    }
  }

  it.each(HOME_KINDS)("%s at the top of Home goes in the setting's folder", async (kind) => {
    await load({ newNotebookFolder: "School/Notebooks" });
    openLast("Lectures/Week 1.md");
    expect(await landsIn(kind, "")).toBe("School/Notebooks");
  });

  it.each(HOME_KINDS)("%s in a folder on Home stays in that folder", async (kind) => {
    await load({ newNotebookFolder: "School/Notebooks" });
    openLast("Lectures/Week 1.md");
    expect(await landsIn(kind, "Work")).toBe("Work");
  });

  it.each(HOME_KINDS)("%s at the top of Home, setting empty, goes in the root", async (kind) => {
    await load();
    openLast("Lectures/Week 1.md");
    expect(await landsIn(kind, "")).toBe("");
  });

  it("the sidebar's button and a link naming no folder follow the setting too", async () => {
    await load({ newNotebookFolder: "School/Notebooks", lastSeenVersion: VERSION });
    const dialogs: string[] = [];
    const open = vi.spyOn(NewNotebookModal.prototype, "open").mockImplementation(function (
      this: InstanceType<typeof NewNotebookModal>,
    ) {
      dialogs.push((this as unknown as { folder: string }).folder);
    });
    const factory = registered.views.get("finenotes-notebooks") as (leaf: unknown) => unknown;
    const { host } = factory(new WorkspaceLeaf(app)) as { host: { newNotebook(): void } };
    host.newNotebook();
    registered.protocolHandlers.get("finenotes")?.({ action: "finenotes", do: "new" });
    app.workspace.fireLayoutReady();
    await flush();
    open.mockRestore();
    expect(dialogs).toEqual(["School/Notebooks", "School/Notebooks"]);
  });

  it("the root chosen on purpose stays the root", async () => {
    await load({ newNotebookFolder: "School/Notebooks" });
    hooks.imports.length = 0;
    // The file explorer's right-click at the root, or the dialog's folder chip.
    plugin.openImportNotebook("");
    plugin.openImportNotebook();
    expect(hooks.imports.map((i) => i.folder)).toEqual(["", "School/Notebooks"]);
    await plugin.createTextNote("");
    const { created } = app.vault as unknown as { created: { path: string }[] };
    expect(created[0].path).not.toContain("/");
  });
});

// --- What onload registers ----------------------------------------------------------

describe("registration", () => {
  it("keeps PDF choices out of the image menu while retaining photo scanning", async () => {
    await load();
    const { imageMenuEntries } = await import("../../src/view/image-menu");
    const entries = imageMenuEntries();
    expect(entries.map((entry) => entry.id)).toContain("scan");
    expect(entries.some((entry) => /pdf/i.test(entry.id + entry.label))).toBe(false);
  });
  it("keeps every command id users may have bound a hotkey to", async () => {
    await load();
    expect(registered.commands.map((c) => c.id).sort()).toEqual(
      [
        "add-board",
        "clean-eink-screen",
        "convert-to-notebook",
        "copy-highlighted-text",
        "copy-page-link",
        "copy-shape-diagnostics",
        "copy-sync-diagnostics",
        "create-handwriting-note",
        "create-notebook-from-pdf",
        "create-notebook-with-last-settings",
        "create-text-note",
        "customize-toolbar",
        "export-one-file",
        "export-pdf",
        "fit-board-drawing",
        "fit-reset-view",
        "flashcards",
        "go-to-board",
        "handwrite-here",
        "handwrite-here-choose",
        "handwrite-here-paper",
        "import-pdf",
        "import-vault-pdf",
        "insert-new-notebook",
        "learn-handwriting",
        "new-from-template",
        "next-look-palette",
        "next-look-style",
        "open-library",
        "read-handwriting-on-device",
        "recognize-handwriting",
        "recover-local-backup",
        "report-bug",
        "reread-scanned-pages",
        "scan-document",
        "save-as-template",
        "save-page-as-template",
        "share-template",
        "search-notebook",
        "show-keyboard-shortcuts",
        "show-notebooks-sidebar",
        "show-tips",
        "show-whats-new",
        "show-welcome",
        "template-gallery",
        "toggle-canvas-markdown-view",
        "toggle-input-debug-overlay",
        "toggle-only-stylus-mode",
        "toggle-simple-look",
        "toggle-text-layer",
        "transcribe-page",
        "turn-selection-into-text",
        "update-companion-pdf",
        "view-changelog",
        "write-handwriting-practice",
        "write-symbol-practice",
        "zoom-in",
        "zoom-out",
      ].sort(),
    );
    for (const c of registered.commands) expect(c.name.trim()).not.toBe("");
  });

  it("offers Turn selection into text with no default hotkey, for the user to bind (#42)", async () => {
    await load();
    const command = registered.commands.find((c) => c.id === "turn-selection-into-text");
    expect(command?.name).toBe("Turn selection into text");
    expect((command as { hotkeys?: unknown } | undefined)?.hotkeys).toBeUndefined();
  });

  it("registers the notebook view, the ribbon button and the two link handlers", async () => {
    await load();
    expect([...registered.views.keys()]).toEqual([
      INK,
      "finenotes-note",
      "finenotes-library",
      "finenotes-notebooks",
    ]);
    expect(registered.ribbon.map((r) => r.icon)).toEqual(["finenotes-library"]);
    expect(registered.ribbon[0].title).toBe("Notebook library");
    expect(registered.ribbon[0].label).toBe("Notebook library");
    // The import icon is FineNotes' own, so it must be registered before use.
    expect(addedIcons.has("finenotes-notebook-import")).toBe(true);
    expect([...registered.protocolHandlers.keys()]).toEqual([
      "goodobsidian-openrouter",
      "finenotes",
    ]);
  });

  describe("obsidian://finenotes links", () => {
    function link(params: Record<string, string>): Promise<void> {
      const handler = registered.protocolHandlers.get("finenotes");
      if (!handler) throw new Error("no handler");
      handler({ action: "finenotes", ...params });
      return flush();
    }

    it("opens the New notebook window once the workspace is up", async () => {
      await load({ lastSeenVersion: VERSION });
      const dialog = vi.spyOn(plugin, "openNewNotebookDialog").mockImplementation(() => undefined);
      await link({ do: "new", folder: "School" });
      expect(dialog).not.toHaveBeenCalled();
      app.workspace.fireLayoutReady();
      await flush();
      expect(dialog).toHaveBeenCalledWith("School");
    });

    it("makes a notebook with the last choices, skipping the window", async () => {
      await load({ lastSeenVersion: VERSION });
      const created = (app.vault as unknown as { created: { path: string }[] }).created;
      await link({ do: "new", name: "Physics", folder: "School", last: "true" });
      app.workspace.fireLayoutReady();
      await flush();
      expect(created.map((c) => c.path)).toEqual(["School/Physics/Physics.notebook.md"]);
    });

    type Inner = {
      createNotebookFromPdf(f: unknown, open?: boolean): Promise<unknown>;
      createNotebookFromPdfBytes(...args: unknown[]): Promise<unknown>;
      showNotebook(f: unknown): Promise<void>;
    };

    it("makes a notebook from the PDF a bare name points to, and opens it", async () => {
      await load({ lastSeenVersion: VERSION });
      const pdf = app.addFile("School/Lecture 7.pdf");
      const notebook = new TFile("School/Lecture 7.notebook.md");
      const inner = plugin as unknown as Inner;
      const fromPdf = vi.spyOn(inner, "createNotebookFromPdf").mockResolvedValue(notebook);
      const show = vi.spyOn(inner, "showNotebook").mockResolvedValue();
      await link({ do: "pdf", file: "Lecture 7" });
      app.workspace.fireLayoutReady();
      await flush();
      expect(fromPdf).toHaveBeenCalledWith(pdf, false);
      expect(show).toHaveBeenCalledWith(notebook);
    });

    it("makes the inbox folder once the workspace is up", async () => {
      await load({ lastSeenVersion: VERSION });
      const vault = app.vault as unknown as { createFolder(path: string): Promise<void> };
      const made = vi.spyOn(vault, "createFolder");
      app.workspace.fireLayoutReady();
      await flush();
      expect(made).toHaveBeenCalledWith("FineNotes inbox");
    });

    it("turns an inbox PDF a link names into one notebook, moving the PDF out", async () => {
      await load({ lastSeenVersion: VERSION });
      const pdf = app.addFile("FineNotes inbox/Lecture 7.pdf");
      const notebook = new TFile("Notebooks/Lecture 7/Lecture 7.notebook.md");
      const inner = plugin as unknown as Inner;
      const make = vi.spyOn(inner, "createNotebookFromPdfBytes").mockResolvedValue(notebook);
      const show = vi.spyOn(inner, "showNotebook").mockResolvedValue();
      // The watcher finds it on start, and the link names it too: one notebook.
      await link({ do: "pdf", file: "Lecture 7" });
      app.workspace.fireLayoutReady();
      await flush();
      await new Promise((resolve) => setTimeout(resolve, 1600));
      expect(make).toHaveBeenCalledTimes(1);
      expect(make.mock.calls[0][4]).toEqual({ move: pdf });
      expect(make.mock.calls[0][5]).toBe(false);
      expect(show).toHaveBeenCalledWith(notebook);
    });
  });

  it("opens the import dialog on the folder it was asked for", async () => {
    await load();
    hooks.imports.length = 0;
    plugin.openImportNotebook("School");
    expect(hooks.imports).toHaveLength(1);
    expect(hooks.imports[0].folder).toBe("School");
    expect(typeof hooks.imports[0].ownFolder).toBe("boolean");
  });

  it("makes the welcome notebook from the welcome's tour, once, and reopens it after", async () => {
    await load();
    app.workspace.leaves.length = 0;
    await plugin.openWelcomeTour();
    const created = (app.vault as unknown as { created: { path: string; content: string }[] })
      .created;
    expect(created.map((c) => c.path)).toEqual(["Welcome to FineNotes.notebook.md"]);
    expect(created[0].content).toContain("# Welcome to FineNotes");
    expect(viewStateCalls.at(-1)?.state).toMatchObject({
      type: INK,
      state: { file: "Welcome to FineNotes.notebook.md" },
    });
    // Already in the vault: opened again, not made again.
    await plugin.openWelcomeTour();
    expect(created).toHaveLength(1);
    expect(viewStateCalls.at(-1)?.state).toMatchObject({
      state: { file: "Welcome to FineNotes.notebook.md" },
    });
  });

  describe("the Home note", () => {
    const created = () => (app.vault as unknown as { created: { path: string }[] }).created;

    afterEach(() => vi.useRealTimers());
    // The simple look's hint comes up during the wait on a first install.
    beforeEach(() => {
      vi.stubGlobal("createFragment", (build: (fragment: unknown) => void) => {
        build({ createDiv: () => ({}), createEl: () => ({ addEventListener: () => {} }) });
        return "fragment";
      });
    });

    /** Load, lay out, and let the Home note's wait run out; `before` sets the vault up first. */
    async function start(stored: unknown, before: () => void = () => {}): Promise<void> {
      await load(stored);
      before();
      vi.useFakeTimers();
      app.workspace.fireLayoutReady();
      await vi.advanceTimersByTimeAsync(5000);
      vi.useRealTimers();
      await flush();
    }

    it("makes no notebook by itself; a first install in an empty vault gets the Home note", async () => {
      await start(null);
      expect(created().map((c) => c.path)).toEqual(["Home.md"]);
      const text = (app.vault as unknown as { created: { content: string }[] }).created[0].content;
      expect(text).toContain("finenotes-home: true");
    });

    it("is not made on an update", async () => {
      await start({ lastSeenVersion: "0.1.0" });
      expect(created()).toEqual([]);
    });

    it("is not made in a vault that already has notes or notebooks, though the plugin is new there", async () => {
      await start(null, () => app.addFile("Daily/2026-11-03.md"));
      expect(created()).toEqual([]);
      await start(null, () => app.addFile("Physics/Physics.notebook.md"));
      expect(created()).toEqual([]);
    });

    it("is not made when notes sync in while it waits (a second device)", async () => {
      await load(null);
      vi.useFakeTimers();
      app.workspace.fireLayoutReady();
      app.addFile("Lectures/Week 1.md");
      await vi.advanceTimersByTimeAsync(5000);
      vi.useRealTimers();
      await flush();
      expect(created()).toEqual([]);
    });

    it("opens the library in place of FineNotes' own Home note only", async () => {
      const { HOME_FILE_TEXT } = await import("../../src/model/home-file");
      for (const [text, takenOver] of [
        [HOME_FILE_TEXT, true],
        ["# Home\n\nMy own start page.\n", false],
      ] as const) {
        await load();
        const home = app.addFile("Home.md", undefined, text);
        const leaf = markdownLeaf(home);
        // Closed only once the library is open: closing the only tab first leaves nowhere to open it.
        const detach = vi.fn(() =>
          expect(viewStateCalls.some((c) => c.state.type === "finenotes-library")).toBe(true),
        );
        Object.assign(leaf, { detach });
        Object.assign(leaf.view as object, { getViewType: () => "markdown" });
        viewStateCalls.length = 0;
        app.workspace.trigger("file-open", home);
        await flush();
        expect(detach).toHaveBeenCalledTimes(takenOver ? 1 : 0);
        expect(viewStateCalls.some((c) => c.state.type === "finenotes-library")).toBe(takenOver);
      }
    });
  });

  it("keeps the library's stars and folder looks with renames and deletes, Home open or not", async () => {
    await load({
      libraryStars: ["Uni/Physics/Physics.notebook.md", "Uni", "Other.notebook.md"],
      libraryFolders: { Uni: { color: "#4a7df0" }, "Uni/Week 1": { icon: "code" } },
    });
    // No Home tab is open: the plugin itself follows the vault.
    expect(app.workspace.leaves).toEqual([]);
    const vault = app.vault as unknown as { trigger(name: string, ...args: unknown[]): void };
    const settings = () => plugin.settings;

    vault.trigger("rename", Object.assign(new TFolder("School"), { children: [] }), "Uni");
    expect(settings().libraryStars).toEqual([
      "School/Physics/Physics.notebook.md",
      "School",
      "Other.notebook.md",
    ]);
    expect(settings().libraryFolders).toEqual({
      School: { color: "#4a7df0" },
      "School/Week 1": { icon: "code" },
    });

    vault.trigger("delete", new TFolder("School/Physics"));
    expect(settings().libraryStars).toEqual(["School", "Other.notebook.md"]);
    vault.trigger("delete", new TFile("Other.notebook.md"));
    vault.trigger("delete", new TFolder("School"));
    expect(settings().libraryStars).toEqual([]);
    expect(settings().libraryFolders).toEqual({});
    await flush();
    expect(registered.stored).toMatchObject({ libraryStars: [], libraryFolders: {} });
  });

  it("builds an InkView for a leaf", async () => {
    await load();
    const factory = registered.views.get(INK) as (leaf: WorkspaceLeaf) => unknown;
    expect(factory(new WorkspaceLeaf(app))).toBeInstanceOf(InkView);
  });
});

// --- Commands that act on the open notebook -------------------------------------------

describe("notebook commands", () => {
  const simple: [string, string][] = [
    ["scan-document", "scanDocument"],
    ["search-notebook", "openSearch"],
    ["copy-page-link", "copyPageLink"],
    ["export-pdf", "exportPdf"],
    ["toggle-text-layer", "toggleTextPanel"],
    ["fit-reset-view", "resetView"],
    ["zoom-in", "zoomIn"],
    ["zoom-out", "zoomOut"],
  ];

  it.each(simple)("%s is offered only in a notebook, and calls %s", async (id, method) => {
    await load();
    expect(offered(id)).toBe(false);
    app.workspace.active = new MarkdownView();
    expect(offered(id)).toBe(false);
    const spy = vi.fn(() => Promise.resolve());
    app.workspace.active = inkView({ [method]: spy, isBoard: false });
    expect(offered(id)).toBe(true);
    expect(spy).not.toHaveBeenCalled();
    run(id);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it.each([
    "copy-page-link",
    "import-vault-pdf",
    "import-pdf",
    "scan-document",
    "copy-highlighted-text",
    "save-as-template",
    "save-page-as-template",
  ])("%s is not offered on an endless board, which has no pages", async (id) => {
    await load();
    app.workspace.active = inkView({ isSinglePage: true, isBoard: true });
    expect(offered(id)).toBe(false);
    app.workspace.active = inkView({ isSinglePage: false, isBoard: false });
    expect(offered(id)).toBe(true);
  });

  it("the fit command is named for what it does: the page, or a board's drawing", async () => {
    await load();
    app.workspace.active = inkView({ isSinglePage: true, isBoard: true, resetView: vi.fn() });
    expect(offered("fit-reset-view")).toBe(false);
    expect(offered("fit-board-drawing")).toBe(true);
    app.workspace.active = inkView({ isSinglePage: false, isBoard: false, resetView: vi.fn() });
    expect(offered("fit-reset-view")).toBe(true);
    expect(offered("fit-board-drawing")).toBe(false);
  });

  it("pages are never offered to be sent to a board this device has seen", async () => {
    await load();
    app.addFile("Notes/Physics.notebook.md");
    app.addFile("Boards/Map/Map.notebook.md");
    const titles = () => plugin.transferTargets().map((t) => t.path);
    expect(titles()).toContain("Boards/Map/Map.notebook.md");
    plugin.noteBoard("Boards/Map/Map.notebook.md", true);
    expect(titles()).toEqual(["Notes/Physics.notebook.md"]);
    // A board turned back into a notebook is a target again.
    plugin.noteBoard("Boards/Map/Map.notebook.md", false);
    expect(titles()).toContain("Boards/Map/Map.notebook.md");
  });

  it("convert-to-notebook is offered only on a single page", async () => {
    await load();
    const convert = vi.fn();
    app.workspace.active = inkView({ isSinglePage: false, convertToNotebook: convert });
    expect(offered("convert-to-notebook")).toBe(false);
    // A board is a single page that stays a board (FineNotes#46).
    app.workspace.active = inkView({
      isSinglePage: true,
      isBoard: true,
      convertToNotebook: convert,
    });
    expect(offered("convert-to-notebook")).toBe(false);
    app.workspace.active = inkView({
      isSinglePage: true,
      isBoard: false,
      convertToNotebook: convert,
    });
    expect(offered("convert-to-notebook")).toBe(true);
    expect(convert).not.toHaveBeenCalled();
    run("convert-to-notebook");
    expect(convert).toHaveBeenCalledTimes(1);
  });

  it("recognize-handwriting runs the selected provider on the notebook", async () => {
    await load();
    const recognize = vi.fn(() => Promise.resolve());
    app.workspace.active = inkView({ recognize });
    expect(offered("recognize-handwriting")).toBe(true);
    run("recognize-handwriting");
    await flush();
    expect(recognize).toHaveBeenCalledTimes(1);
    const [provider, auto] = recognize.mock.calls[0] as unknown as [{ id: string }, boolean];
    expect(provider.id).toBe("manual");
    expect(auto).toBe(false);
  });

  it("view-changelog opens every released section", async () => {
    await load();
    run("view-changelog");
    expect(opened).toHaveLength(1);
    expect(opened[0]).toContain("Nine.");
    expect(opened[0]).toContain("Eight.");
    expect(opened[0]).not.toContain("Not out yet.");
  });
});

// --- Which view a file opens in -------------------------------------------------------

describe("view routing on open", () => {
  it.each([
    ["Physics.notebook.md"],
    ["Sketch.page.md"],
    ["Old.ink.md"],
    ["Loud.NOTEBOOK.md"],
    ["Folder/Deep/Physics.notebook.md"],
  ])("opens %s in the notebook view", async (path) => {
    await load();
    app.addFile(path);
    const leaf = new WorkspaceLeaf(app);
    const asked = { type: "markdown", state: { file: path, mode: "source" }, active: true };
    const eState = { focus: true };
    await leaf.setViewState(asked, eState);
    expect(viewStateCalls).toHaveLength(1);
    expect(viewStateCalls[0].state).toEqual({ ...asked, type: INK });
    expect(viewStateCalls[0].eState).toBe(eState);
    // The caller's object is left alone.
    expect(asked.type).toBe("markdown");
  });

  it.each([
    [{ goodobsidian: true }, INK],
    [{ inkedmark: true }, INK],
    [{ goodobsidian: "true" }, "markdown"],
    [{ goodobsidian: false }, "markdown"],
    [{ inkedmark: 1 }, "markdown"],
    [{ tags: ["x"] }, "markdown"],
  ])("a plain .md file with frontmatter %j opens as %s", async (fm, type) => {
    await load();
    app.addFile("Note.md", fm);
    await new WorkspaceLeaf(app).setViewState({ type: "markdown", state: { file: "Note.md" } });
    expect(viewStateCalls[0].state.type).toBe(type);
  });

  it("leaves other files, other types and odd states alone", async () => {
    await load();
    app.addFile("Plain.md");
    app.addFile("Drawing.notebook.canvas");
    app.addFile("Physics.notebook.md");
    const states = [
      { type: "markdown", state: { file: "Plain.md" } },
      { type: "markdown", state: { file: "Drawing.notebook.canvas" } },
      { type: "markdown", state: { file: "Missing.notebook.md" } },
      { type: "markdown", state: {} },
      { type: "markdown" },
      { type: "markdown", state: { file: 7 } },
      { type: "pdf", state: { file: "Physics.notebook.md" } },
      { type: INK, state: { file: "Physics.notebook.md" } },
      { type: "empty", state: {} },
    ];
    for (const state of states) await new WorkspaceLeaf(app).setViewState(state);
    expect(viewStateCalls.map((c) => c.state)).toEqual(states);
  });

  it("puts the original setViewState back on unload", async () => {
    const original = WorkspaceLeaf.prototype.setViewState.bind(WorkspaceLeaf.prototype);
    const before = Object.getOwnPropertyDescriptor(WorkspaceLeaf.prototype, "setViewState");
    await load();
    expect(Object.getOwnPropertyDescriptor(WorkspaceLeaf.prototype, "setViewState")).not.toEqual(
      before,
    );
    registered.unload();
    expect(Object.getOwnPropertyDescriptor(WorkspaceLeaf.prototype, "setViewState")).toEqual(
      before,
    );
    app.addFile("Physics.notebook.md");
    await new WorkspaceLeaf(app).setViewState({
      type: "markdown",
      state: { file: "Physics.notebook.md" },
    });
    expect(viewStateCalls[0].state.type).toBe("markdown");
    expect(typeof original).toBe("function");
  });
});

describe("view routing of open leaves", () => {
  it("switches markdown leaves that show ink files when the layout changes", async () => {
    await load();
    const ink = app.addFile("Physics.notebook.md");
    const flagged = app.addFile("Flagged.md", { goodobsidian: true });
    const plain = app.addFile("Plain.md");
    const inkLeafA = markdownLeaf(ink, { active: true, pinned: true });
    const flaggedLeaf = markdownLeaf(flagged);
    markdownLeaf(plain);
    markdownLeaf(null);
    const other = new WorkspaceLeaf(app);
    other.view = {};
    other.state = { type: "markdown", state: { file: ink.path } };
    app.workspace.leaves.push(other);

    app.workspace.trigger("layout-change");
    await flush();

    expect(viewStateCalls.map((c) => c.leaf)).toEqual([inkLeafA, flaggedLeaf]);
    expect(viewStateCalls[0].state).toEqual({
      type: INK,
      state: { file: ink.path, mode: "source" },
      active: true,
      pinned: true,
    });
    expect(viewStateCalls[1].state).toEqual({
      type: INK,
      state: { file: flagged.path, mode: "source" },
    });
  });

  it("does the same once the layout is ready", async () => {
    // An existing install: a first one would also greet the user.
    await load({ lastSeenVersion: VERSION });
    const leaf = markdownLeaf(app.addFile("Physics.notebook.md"));
    app.workspace.fireLayoutReady();
    await flush();
    // The Notebooks view put in the left sidebar on a first start is not routing.
    const routed = viewStateCalls.filter((c) => c.state.type !== "finenotes-notebooks");
    expect(routed.map((c) => c.leaf)).toEqual([leaf]);
    expect(routed[0].state.type).toBe(INK);
  });
});

describe("toggling between the notebook and markdown", () => {
  it("is offered for a notebook, and for markdown showing an ink file", async () => {
    await load();
    expect(offered("toggle-canvas-markdown-view")).toBe(false);
    const file = app.addFile("Physics.notebook.md");
    app.workspace.active = inkView({ file });
    expect(offered("toggle-canvas-markdown-view")).toBe(true);
    app.workspace.active = inkView({ file: null });
    expect(offered("toggle-canvas-markdown-view")).toBe(false);
    const md = new MarkdownView();
    md.file = file;
    app.workspace.active = md;
    expect(offered("toggle-canvas-markdown-view")).toBe(true);
    md.file = app.addFile("Plain.md");
    expect(offered("toggle-canvas-markdown-view")).toBe(false);
    md.file = null;
    expect(offered("toggle-canvas-markdown-view")).toBe(false);
    expect(viewStateCalls).toHaveLength(0);
  });

  it("goes to markdown, stays there, and comes back", async () => {
    await load();
    const file = app.addFile("Physics.notebook.md");
    const leaf = inkLeaf(file);
    leaf.state = { type: INK, state: { file: file.path, scroll: 3 }, active: true };
    app.workspace.active = leaf.view;

    run("toggle-canvas-markdown-view");
    await flush();
    expect(viewStateCalls).toHaveLength(1);
    expect(viewStateCalls[0].leaf).toBe(leaf);
    expect(viewStateCalls[0].state).toEqual({
      type: "markdown",
      state: { file: file.path, scroll: 3, mode: "source" },
      active: true,
    });

    // The layout change that follows does not flip it straight back...
    const md = new MarkdownView(leaf);
    md.file = file;
    leaf.view = md;
    app.workspace.trigger("layout-change");
    await flush();
    expect(viewStateCalls).toHaveLength(1);
    // ...nor does opening the same file elsewhere.
    await new WorkspaceLeaf(app).setViewState({ type: "markdown", state: { file: file.path } });
    expect(viewStateCalls[1].state.type).toBe("markdown");

    // And back.
    app.workspace.active = md;
    run("toggle-canvas-markdown-view");
    await flush();
    expect(viewStateCalls[2].leaf).toBe(leaf);
    expect(viewStateCalls[2].state).toEqual({
      type: INK,
      state: { file: file.path, scroll: 3, mode: "source" },
      active: true,
    });
    // From now on the file opens as a notebook again.
    await new WorkspaceLeaf(app).setViewState({ type: "markdown", state: { file: file.path } });
    expect(viewStateCalls[3].state.type).toBe(INK);
  });
});

// --- Settings --------------------------------------------------------------------------

describe("loading settings", () => {
  it("starts from the defaults when nothing is saved", async () => {
    await load(null);
    expect(plugin.settings).toEqual(DEFAULT_SETTINGS);
    expect(plugin.settings).not.toBe(DEFAULT_SETTINGS);
    plugin.settings.apiKeys.openai = "x";
    expect(DEFAULT_SETTINGS.apiKeys).toEqual({});
  });

  it("lays saved values over the defaults, one level deep", async () => {
    await load({ defaultSize: 8, lassoFilter: { ink: false }, futureSetting: 42 });
    expect(plugin.settings.defaultSize).toBe(8);
    expect(plugin.settings.pressureWidth).toBe(DEFAULT_SETTINGS.pressureWidth);
    expect(plugin.settings.lassoFilter).toEqual({ ink: false });
    expect((plugin.settings as unknown as Record<string, unknown>).futureSetting).toBe(42);
  });

  it("keeps a saved key record, and replaces one that is not a record", async () => {
    await load({ apiKeys: { openai: "sk-1" } }, VERSION, false);
    expect(plugin.settings.apiKeys).toEqual({ openai: "sk-1" });
    expect(plugin.keys.secure).toBe(false);
    expect(plugin.keys.get("openai")).toBe("sk-1");
    registered.unload();
    await load({ apiKeys: "sk-1" }, VERSION, false);
    expect(plugin.settings.apiKeys).toEqual({});
    registered.unload();
    await load({ apiKeys: null }, VERSION, false);
    expect(plugin.settings.apiKeys).toEqual({});
  });

  it("says which page took the app down while it was read on the device, and skips it", async () => {
    const mark = { path: "School/Maths.notebook.md", key: "p3", hash: "h3", page: 3 };
    const reading = JSON.stringify({ version: VERSION, reading: mark, crashed: [] });
    await load({ lastSeenVersion: VERSION }, VERSION, true, {
      "finenotes:device-reading": reading,
    });
    expect(plugin.readingGuard.paused).toBe(true);
    expect(plugin.readingGuard.skipped(mark.path)).toEqual(new Map([["p3", "h3"]]));
    expect(notices).toHaveLength(1);
    expect(notices[0].message).toMatch(/page 3 of "Maths\.notebook\.md"/);
  });

  it("starts quietly after a run whose readings all finished", async () => {
    await load({ lastSeenVersion: VERSION });
    expect(plugin.readingGuard.paused).toBe(false);
    expect(notices).toHaveLength(0);
  });

  it("moves plain-text keys into the keychain, and says so", async () => {
    await load({ apiKeys: { openai: "sk-1" }, lastSeenVersion: VERSION });
    expect(plugin.keys.secure).toBe(true);
    expect(plugin.keys.get("openai")).toBe("sk-1");
    expect(plugin.settings.apiKeys).toEqual({});
    expect(registered.saved.at(-1)?.apiKeys).toEqual({});
    expect(notices).toHaveLength(1);
    expect(notices[0].message).toMatch(/keychain/i);
  });

  it("keeps an unassigned pre-0.5 key working for the selected cloud vendor only", async () => {
    await load({ llmApiKey: "  legacy  ", llmVendor: "anthropic", lastSeenVersion: VERSION });
    // Whether it moved or stayed, the selected vendor reads it and no other does.
    expect(plugin.apiKeyFor("anthropic")).toBe("legacy");
    expect(plugin.apiKeyFor("custom")).toBe("");
  });

  it("keeps the key and model of the AI service left when another is tried", async () => {
    await load({ llmApiKey: "legacy", llmVendor: "anthropic", lastSeenVersion: VERSION });
    plugin.settings.llmModel = "claude-opus-5-5";
    // Wherever the old key was left by loading, a look at OpenAI must not lose it.
    plugin.settings.llmApiKey = "legacy";
    await plugin.switchLlmVendor("openai");
    expect(plugin.apiKeyFor("openai")).toBe("");
    expect(plugin.settings.llmModel).toBe("");
    await plugin.switchLlmVendor("anthropic");
    expect(plugin.apiKeyFor("anthropic")).toBe("legacy");
    expect(plugin.settings.llmModel).toBe("claude-opus-5-5");
  });

  it("lands a removed recognition provider on Manual and drops its settings", async () => {
    await load({
      recognitionProviderId: "trocr-local",
      experimentalTrocr: true,
      trocrModel: "base",
      lastSeenVersion: VERSION,
    });
    expect(plugin.settings.recognitionProviderId).toBe("manual");
    const loaded = plugin.settings as unknown as Record<string, unknown>;
    expect("experimentalTrocr" in loaded).toBe(false);
    expect("trocrModel" in loaded).toBe(false);
    await plugin.saveSettings();
    expect(registered.saved.at(-1)).not.toHaveProperty("trocrModel");
  });

  it("drops the old pressure setting: pressure is the advanced pressureWidth now, off (2026-09-30)", async () => {
    await load({ pressureEnabled: true, lastSeenVersion: VERSION });
    const loaded = plugin.settings as unknown as Record<string, unknown>;
    expect("pressureEnabled" in loaded).toBe(false);
    expect(plugin.settings.pressureWidth).toBe(false);
    await plugin.saveSettings();
    expect(registered.saved.at(-1)).not.toHaveProperty("pressureEnabled");
  });

  it("drops the removed open-page setting: a chat starts with no page picked (2026-11-17)", async () => {
    await load({ askAttachPage: true, lastSeenVersion: VERSION });
    expect(plugin.settings).not.toHaveProperty("askAttachPage");
    expect(plugin.settings.askVaultScope).toBe("folder");
    expect(plugin.settings.askShowCost).toBe(false);
    await plugin.saveSettings();
    expect(registered.saved.at(-1)).not.toHaveProperty("askAttachPage");
  });

  it("carries the old crosshair toggle over to the cursor choice (FineNotes#27)", async () => {
    await load({ penCursor: true, lastSeenVersion: VERSION });
    expect(plugin.settings.penCursor).toBe("ink");
    await load({ penCursor: false, lastSeenVersion: VERSION });
    expect(plugin.settings.penCursor).toBe("arrow");
    await load({ penCursor: "crosshair", lastSeenVersion: VERSION });
    expect(plugin.settings.penCursor).toBe("crosshair");
    await plugin.saveSettings();
    expect(registered.saved.at(-1)?.penCursor).toBe("crosshair");
  });

  it("keeps the cloud AI provider", async () => {
    await load({ recognitionProviderId: "llm-byok" });
    expect(plugin.settings.recognitionProviderId).toBe("llm-byok");
    expect(plugin.activeProvider().id).toBe("llm-byok");
  });
});

describe("settings after a change of plugin id", () => {
  const OLD_FILE = ".obsidian/plugins/goodobsidian/data.json";
  let reads: string[];

  /** Load under `id`, with `oldFile` as the old folder's data.json (null: none). */
  async function loadAs(id: string, oldFile: string | null, own: unknown = null): Promise<void> {
    reads = [];
    app = fakeApp();
    Object.assign(app.vault as object, {
      configDir: ".obsidian",
      adapter: {
        exists: (path: string) => Promise.resolve(path === OLD_FILE && oldFile !== null),
        read: (path: string) => {
          reads.push(path);
          return oldFile === null ? Promise.reject(new Error("missing")) : Promise.resolve(oldFile);
        },
      },
    });
    plugin = new GoodObsidianPlugin(
      app as never,
      { id, name: "Renamed", version: VERSION } as never,
    );
    registered = plugin as unknown as Registered;
    loadedPlugins.push(registered);
    registered.stored = own;
    await plugin.onload();
  }

  it("carries the old id's settings over once, into the new folder", async () => {
    await loadAs("inkbook", JSON.stringify({ defaultSize: 8, lastSeenVersion: VERSION }));
    expect(plugin.settings.defaultSize).toBe(8);
    expect(registered.saved[0]).toMatchObject({ defaultSize: 8 });
    expect(reads).toEqual([OLD_FILE]);
  });

  it("prefers the new folder's own settings", async () => {
    await loadAs("inkbook", JSON.stringify({ defaultSize: 8 }), { defaultSize: 5 });
    expect(plugin.settings.defaultSize).toBe(5);
    expect(reads).toEqual([]);
  });

  it("never looks for itself under the old id", async () => {
    await loadAs("goodobsidian", JSON.stringify({ defaultSize: 8 }));
    expect(plugin.settings.defaultSize).toBe(DEFAULT_SETTINGS.defaultSize);
    expect(reads).toEqual([]);
  });

  it.each([["not json"], ["[1, 2]"], ["null"]])("starts from the defaults on %j", async (text) => {
    await loadAs("inkbook", text);
    expect(plugin.settings.defaultSize).toBe(DEFAULT_SETTINGS.defaultSize);
  });

  it("starts from the defaults when there is no old folder", async () => {
    await loadAs("inkbook", null);
    expect(plugin.settings).toMatchObject({ defaultSize: DEFAULT_SETTINGS.defaultSize });
    expect(reads).toEqual([]);
  });
});

// --- What's new --------------------------------------------------------------------------

describe("The welcome", () => {
  it("greets a first install in a vault with no notebooks", async () => {
    await load(null);
    app.workspace.fireLayoutReady();
    await flush();
    expect(hooks.welcomes).toBe(1);
  });

  it("does not greet a vault that already has FineNotes settings", async () => {
    await load({ lastSeenVersion: VERSION });
    app.workspace.fireLayoutReady();
    await flush();
    expect(hooks.welcomes).toBe(0);
  });

  it("does not greet a vault that already holds a notebook", async () => {
    await load(null);
    app.addFile("School/Biology.notebook.md");
    app.workspace.fireLayoutReady();
    await flush();
    expect(hooks.welcomes).toBe(0);
  });

  it("can be shown again from the command", async () => {
    await load({ lastSeenVersion: VERSION });
    run("show-welcome");
    expect(hooks.welcomes).toBe(1);
  });
});

describe("What's new", () => {
  it("stays silent on a fresh install, and remembers the version", async () => {
    await load(null);
    app.workspace.fireLayoutReady();
    await flush();
    expect(opened).toEqual([]);
    expect(registered.saved.at(-1)?.lastSeenVersion).toBe(VERSION);
    // An announcement follows an update; it does not greet someone new.
    expect(registered.saved.at(-1)?.announcementsClosed).toContain("notesome-beta");
  });

  it("opens nothing after an update, and leaves the news for Home", async () => {
    await load({ lastSeenVersion: "0.8.0" });
    app.workspace.fireLayoutReady();
    await flush();
    expect(opened).toEqual([]);
    expect(registered.saved.at(-1)?.newsSince).toBe("0.8.0");
    expect(registered.saved.at(-1)?.sponsorsSince).toBe("0.8.0");
    expect(registered.saved.at(-1)?.announcementsClosed).toEqual([]);
    expect(registered.saved.at(-1)?.lastSeenVersion).toBe(VERSION);
  });

  it("thanks only the newest update's sponsors while older news waits unread", async () => {
    await load({ lastSeenVersion: "0.8.1", newsSince: "0.8.0" });
    app.workspace.fireLayoutReady();
    await flush();
    expect(registered.saved.at(-1)?.newsSince).toBe("0.8.0");
    expect(registered.saved.at(-1)?.sponsorsSince).toBe("0.8.1");
  });

  it("has no news to count when the last version is unknown", async () => {
    await load({ defaultSize: 3 });
    app.workspace.fireLayoutReady();
    await flush();
    expect(opened).toEqual([]);
    expect(registered.saved.at(-1)?.newsSince).toBe("");
  });

  it("does nothing when the version is the one already seen", async () => {
    await load({ lastSeenVersion: VERSION });
    app.workspace.fireLayoutReady();
    await flush();
    expect(opened).toEqual([]);
    expect(registered.saved).toEqual([]);
  });

  it("records a downgrade without showing anything", async () => {
    await load({ lastSeenVersion: "1.2.0" });
    app.workspace.fireLayoutReady();
    await flush();
    expect(opened).toEqual([]);
    expect(registered.saved.at(-1)?.lastSeenVersion).toBe(VERSION);
  });
});

// --- The Scribble tip ------------------------------------------------------------------

describe("the Scribble notice", () => {
  it("shows once, on an iPad, and stays until dismissed", async () => {
    await load({ lastSeenVersion: VERSION });
    Object.assign(Platform, { isIosApp: true, isTablet: true, isMobile: true });
    await plugin.maybeShowScribbleNotice();
    expect(notices).toHaveLength(1);
    expect(notices[0].timeout).toBe(0);
    expect(notices[0].message).toMatch(/Scribble/);
    expect(plugin.settings.scribbleNoticeShown).toBe(true);
    expect(registered.saved.at(-1)?.scribbleNoticeShown).toBe(true);
    await plugin.maybeShowScribbleNotice();
    expect(notices).toHaveLength(1);
  });

  it("is not shown on an iPhone or a desktop, and not again after a sync", async () => {
    await load({ lastSeenVersion: VERSION });
    Object.assign(Platform, { isIosApp: true, isTablet: false, isPhone: true });
    await plugin.maybeShowScribbleNotice();
    Object.assign(Platform, { isIosApp: false, isTablet: true });
    await plugin.maybeShowScribbleNotice();
    expect(notices).toEqual([]);
    expect(registered.saved).toEqual([]);
    registered.unload();
    await load({ lastSeenVersion: VERSION, scribbleNoticeShown: true });
    Object.assign(Platform, { isIosApp: true, isTablet: true });
    await plugin.maybeShowScribbleNotice();
    expect(notices).toEqual([]);
  });
});

// --- Where Make shapes lives (FineNotes#84) ------------------------------------------------

describe("the Make shapes hint", () => {
  it("says where Make shapes is at the first pen stroke that snaps, once per vault", async () => {
    await load({ lastSeenVersion: VERSION });
    const shown: string[] = [];
    const surface = { showTextHint: (text: string) => shown.push(text) } as never;
    plugin.offerShapeHint(surface);
    plugin.offerShapeHint(surface);
    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatch(/Pen gestures/);
    expect(registered.saved.at(-1)?.shapeHintShown).toBe(true);
    registered.unload();
    await load({ lastSeenVersion: VERSION, shapeHintShown: true });
    plugin.offerShapeHint(surface);
    expect(shown).toHaveLength(1);
  });
});

// --- Consent before recognition -----------------------------------------------------------

describe("transcription's own service, model and waits (FineNotes#265)", () => {
  it("uses the AI service with transcription's own model, and the fallback", async () => {
    await load({
      lastSeenVersion: VERSION,
      llmModel: "claude-opus-5-5",
      llmTranscribeModel: "claude-haiku-4-5",
      llmFallbackModel: "claude-sonnet-5-5",
    });
    expect(plugin.textAiConfig()).toMatchObject({ vendor: "anthropic", model: "claude-opus-5-5" });
    expect(plugin.transcriptionAiConfig()).toMatchObject({
      vendor: "anthropic",
      model: "claude-haiku-4-5",
      fallbackModel: "claude-sonnet-5-5",
    });
  });

  it("uses another service with its own key, without the AI service's fallback", async () => {
    await load({
      lastSeenVersion: VERSION,
      transcribeVendor: "google",
      llmTranscribeModel: "gemini-3.5-flash-lite",
      llmFallbackModel: "claude-sonnet-5-5",
    });
    plugin.storeApiKey("google", "AIza-transcribe");
    plugin.storeApiKey("anthropic", "sk-ant-ask");
    expect(plugin.transcriptionVendor()).toBe("google");
    expect(plugin.transcriptionAiConfig()).toMatchObject({
      vendor: "google",
      model: "gemini-3.5-flash-lite",
      apiKey: "AIza-transcribe",
      fallbackModel: "",
    });
    // Ask keeps the AI service and its key.
    expect(plugin.textAiConfig()).toMatchObject({ vendor: "anthropic", apiKey: "sk-ant-ask" });
    expect(plugin.aiSetup().transcribeVendor).toBe("google");
  });

  it("reads an unknown transcription service as the AI service's", async () => {
    await load({ lastSeenVersion: VERSION, transcribeVendor: "custom" });
    expect(plugin.settings.transcribeVendor).toBe("same");
    expect(plugin.transcriptionVendor()).toBe("anthropic");
  });

  it("waits after automatic failures, says the first, and stops waiting after a success", async () => {
    await load({ lastSeenVersion: VERSION });
    expect(plugin.autoTranscriptionWait()).toBe(0);
    expect(plugin.autoTranscriptionFailed()).toBe(true);
    expect(plugin.autoTranscriptionWait()).toBeGreaterThan(9 * 60_000);
    expect(plugin.autoTranscriptionFailed()).toBe(false);
    plugin.transcriptionWorked();
    expect(plugin.autoTranscriptionWait()).toBe(0);
  });

  it("keeps the pages a closed notebook left waiting, for when it opens again", async () => {
    await load({ lastSeenVersion: VERSION });
    plugin.keepWaitingPages("A.notebook.md", ["p2", "p3"]);
    expect(plugin.takeWaitingPages("B.notebook.md")).toEqual([]);
    expect(plugin.takeWaitingPages("A.notebook.md")).toEqual(["p2", "p3"]);
    expect(plugin.takeWaitingPages("A.notebook.md")).toEqual([]);
    plugin.keepWaitingPages("A.notebook.md", ["p1"]);
    plugin.keepWaitingPages("A.notebook.md", []);
    expect(plugin.takeWaitingPages("A.notebook.md")).toEqual([]);
  });
});

describe("running recognition", () => {
  function target() {
    return { recognize: vi.fn((_provider: unknown, _auto?: boolean) => Promise.resolve()) };
  }

  it("runs Manual straight away, asking nothing", async () => {
    await load({ lastSeenVersion: VERSION });
    const t = target();
    await plugin.runRecognition(t, true);
    expect(hooks.confirms).toBe(0);
    expect(t.recognize).toHaveBeenCalledWith(expect.objectContaining({ id: "manual" }), true);
  });

  it("never asks from a background run, and skips it without consent", async () => {
    await load({ lastSeenVersion: VERSION, recognitionProviderId: "llm-byok" });
    const t = target();
    await plugin.runRecognition(t, true);
    expect(hooks.confirms).toBe(0);
    expect(t.recognize).not.toHaveBeenCalled();
  });

  it("asks once before the first cloud run, and remembers a yes", async () => {
    await load({ lastSeenVersion: VERSION, recognitionProviderId: "llm-byok" });
    const t = target();
    await plugin.runRecognition(t);
    expect(hooks.confirms).toBe(1);
    expect(t.recognize).toHaveBeenCalledWith(expect.objectContaining({ id: "llm-byok" }), false);
    expect(plugin.settings.cloudConsentGiven).toBe(true);
    expect(registered.saved.at(-1)?.cloudConsentGiven).toBe(true);
    await plugin.runRecognition(t, true);
    expect(hooks.confirms).toBe(1);
    expect(t.recognize).toHaveBeenCalledTimes(2);
  });

  it("does nothing on a no", async () => {
    await load({ lastSeenVersion: VERSION, recognitionProviderId: "llm-byok" });
    hooks.confirmAnswer = false;
    const t = target();
    await plugin.runRecognition(t);
    expect(hooks.confirms).toBe(1);
    expect(t.recognize).not.toHaveBeenCalled();
    expect(plugin.settings.cloudConsentGiven).toBe(false);
  });

  it("treats the custom endpoint as a separate destination", async () => {
    await load({
      lastSeenVersion: VERSION,
      recognitionProviderId: "llm-byok",
      llmVendor: "custom",
      cloudConsentGiven: true,
    });
    const t = target();
    await plugin.runRecognition(t, true);
    expect(t.recognize).not.toHaveBeenCalled();
    await plugin.runRecognition(t);
    expect(hooks.confirms).toBe(1);
    expect(plugin.settings.customConsentGiven).toBe(true);
    expect(t.recognize).toHaveBeenCalledTimes(1);
  });
});

// --- OpenRouter's one-click connect ------------------------------------------------------

describe("OpenRouter connect", () => {
  function challengeOf(url: string): string {
    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe("https://openrouter.ai/auth");
    expect(parsed.searchParams.get("callback_url")).toBe("obsidian://goodobsidian-openrouter");
    expect(parsed.searchParams.get("code_challenge_method")).toBe("S256");
    return parsed.searchParams.get("code_challenge") ?? "";
  }

  async function connect(): Promise<string> {
    await plugin.startOpenRouterConnect();
    const url = openWindow.mock.calls.at(-1)?.[0] as string;
    return challengeOf(url);
  }

  function callback(params: Record<string, string>): Promise<void> {
    const handler = registered.protocolHandlers.get("goodobsidian-openrouter");
    if (!handler) throw new Error("no handler");
    handler(params);
    return flush();
  }

  it("reuses the same challenge until it is used or cancelled", async () => {
    await load({ lastSeenVersion: VERSION });
    const first = await connect();
    expect(first).not.toBe("");
    expect(await connect()).toBe(first);
    plugin.cancelOpenRouterConnect();
    expect(await connect()).not.toBe(first);
  });

  it("trades the code for a key, stores it and selects OpenRouter", async () => {
    await load({ lastSeenVersion: VERSION, llmVendor: "anthropic" });
    const challenge = await connect();
    hooks.post = () => Promise.resolve({ status: 200, json: { key: "sk-or-v1-abc" } });
    await callback({ action: "goodobsidian-openrouter", code: "one-time" });

    expect(hooks.posts).toHaveLength(1);
    const sent = hooks.posts[0];
    expect(sent.url).toBe("https://openrouter.ai/api/v1/auth/keys");
    const body = sent.body as Record<string, string>;
    expect(body.code).toBe("one-time");
    expect(body.code_challenge_method).toBe("S256");
    expect(await codeChallenge(body.code_verifier)).toBe(challenge);

    expect(plugin.keys.get("openrouter")).toBe("sk-or-v1-abc");
    expect(plugin.settings.llmVendor).toBe("openrouter");
    expect(registered.saved.at(-1)?.llmVendor).toBe("openrouter");
    expect(notices.at(-1)?.message).toMatch(/connected/i);

    // The verifier is spent: a replayed redirect finds nothing pending.
    await callback({ code: "one-time" });
    expect(hooks.posts).toHaveLength(1);
  });

  it("refreshes the settings tab when it is on screen", async () => {
    await load({ lastSeenVersion: VERSION });
    const tab = (plugin as unknown as { settingTabs: { containerEl: { isConnected: boolean } }[] })
      .settingTabs[0] as { containerEl: { isConnected: boolean }; refresh: () => void };
    const refresh = vi.fn();
    tab.refresh = refresh;
    await connect();
    hooks.post = () => Promise.resolve({ status: 200, json: { key: "k1" } });
    await callback({ code: "c" });
    expect(refresh).not.toHaveBeenCalled();
    tab.containerEl.isConnected = true;
    await connect();
    await callback({ code: "c" });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("gives up with a notice when there is no code or nothing pending", async () => {
    await load({ lastSeenVersion: VERSION });
    await callback({});
    expect(notices).toHaveLength(1);
    await callback({ code: "c" });
    expect(notices).toHaveLength(2);
    expect(hooks.posts).toEqual([]);
    // No code does not spend a pending verifier.
    const challenge = await connect();
    await callback({});
    expect(await connect()).toBe(challenge);
  });

  it.each([
    ["the network fails", () => Promise.reject(new Error("offline"))],
    ["the server refuses", () => Promise.resolve({ status: 401, json: {} })],
    ["no key comes back", () => Promise.resolve({ status: 200, json: { nope: 1 } })],
    ["the body is unreadable", () => Promise.resolve({ status: 200, json: null })],
  ])("stores nothing when %s", async (_what, reply) => {
    await load({ lastSeenVersion: VERSION, llmVendor: "anthropic" });
    await connect();
    hooks.post = reply as never;
    await callback({ code: "c" });
    expect(plugin.keys.get("openrouter")).toBe("");
    expect(plugin.settings.llmVendor).toBe("anthropic");
    expect(notices).toHaveLength(1);
    // The attempt spent the verifier either way.
    await callback({ code: "c" });
    expect(hooks.posts).toHaveLength(1);
  });

  it("says which status the exchange failed with", async () => {
    await load({ lastSeenVersion: VERSION });
    await connect();
    hooks.post = () => Promise.resolve({ status: 503, json: {} });
    await callback({ code: "c" });
    expect(notices[0].message).toContain("503");
  });
});

// --- The debug overlay ---------------------------------------------------------------------

describe("the input debug overlay", () => {
  it("switches every open notebook, saves, and says so from the command", async () => {
    await load({ lastSeenVersion: VERSION });
    const a = vi.fn();
    const b = vi.fn();
    inkLeaf(app.addFile("A.notebook.md"), { setDebug: a });
    inkLeaf(app.addFile("B.notebook.md"), { setDebug: b });
    markdownLeaf(app.addFile("Plain.md"));

    run("toggle-input-debug-overlay");
    await flush();
    expect(plugin.settings.debugHud).toBe(true);
    expect(registered.saved.at(-1)?.debugHud).toBe(true);
    expect(a).toHaveBeenCalledWith(true);
    expect(b).toHaveBeenCalledWith(true);
    expect(notices).toHaveLength(1);

    await plugin.setDebugHud(false);
    expect(a).toHaveBeenLastCalledWith(false);
    expect(plugin.settings.debugHud).toBe(false);
    expect(notices).toHaveLength(1);
  });
});

// --- An item shown nowhere has nothing left on --------------------------------------------

describe("Stylus only shown nowhere", () => {
  it("goes off when its button is turned off, in every open notebook", async () => {
    await load({ lastSeenVersion: VERSION, onlyStylusMode: true });
    const a = vi.fn();
    inkLeaf(app.addFile("A.notebook.md"), { setOnlyStylusMode: a, setToolbarItems: vi.fn() });
    plugin.saveToolbarLayout({
      start: [],
      middle: ["pen", "select", "accessories"],
      end: ["more"],
      off: ["stylus"],
    });
    await flush();
    expect(plugin.settings.onlyStylusMode).toBe(false);
    expect(a).toHaveBeenCalledWith(false);
  });

  it("reads the tool lists of 2.7 and before as the bar they showed, and drops them", async () => {
    await load({
      lastSeenVersion: VERSION,
      toolbarItems: ["pen", "sticky", "select", "ruler"],
      toolbarOff: ["pan", "record"],
      toolbarHome: [],
    } as never);
    expect(plugin.settings.toolbarLayout).toEqual({
      start: ["home", "thumbnails", "search", "ai", "undo", "redo"],
      middle: ["pen", "sticky", "select", "ruler", "accessories"],
      end: ["fullscreen", "addPage", "share", "more", "settings"],
      off: ["pan", "record"],
    });
    const settings = plugin.settings as unknown as Record<string, unknown>;
    expect(settings).not.toHaveProperty("toolbarItems");
    expect(settings).not.toHaveProperty("toolbarOff");
    expect(settings).not.toHaveProperty("toolbarHome");
  });

  it("cannot be turned on by its command while off", async () => {
    await load({ lastSeenVersion: VERSION, toolbarOff: ["stylus"] });
    run("toggle-only-stylus-mode");
    await flush();
    expect(plugin.settings.onlyStylusMode).toBe(false);
  });

  it("is never on at load when its button is off", async () => {
    await load({ lastSeenVersion: VERSION, onlyStylusMode: true, toolbarOff: ["stylus"] });
    expect(plugin.settings.onlyStylusMode).toBe(false);
  });
});

describe("Show me runs a notebook command from Home", () => {
  /** Obsidian 1.15's runner: true whatever the command's own check says. */
  function withCommands(lastOpen: string[] = []): void {
    const workspace = app.workspace as unknown as Record<string, unknown>;
    workspace.setActiveLeaf = (leaf: WorkspaceLeaf) => {
      app.workspace.active = leaf.view;
    };
    workspace.getLastOpenFiles = () => lastOpen;
    (app as Record<string, unknown>).commands = {
      commands: Object.fromEntries(registered.commands.map((c) => [`goodobsidian:${c.id}`, c])),
      executeCommandById: (id: string) => {
        run(id.slice("goodobsidian:".length));
        return true;
      },
    };
  }

  it("brings the open notebook forward, then runs the command", async () => {
    await load({ lastSeenVersion: VERSION });
    withCommands();
    const copyPageLink = vi.fn();
    inkLeaf(app.addFile("A.notebook.md"), { copyPageLink, isBoard: false });
    app.workspace.active = null; // Home is in front
    plugin.featureHost().runCommand("copy-page-link");
    await flush();
    expect(copyPageLink).toHaveBeenCalledTimes(1);
    expect(notices).toHaveLength(0);
  });

  it("says a notebook is needed when none is open or was opened", async () => {
    await load({ lastSeenVersion: VERSION });
    withCommands();
    app.workspace.active = null;
    plugin.featureHost().runCommand("copy-page-link");
    await flush();
    expect(notices.map((n) => n.message)).toEqual(["Open a notebook first."]);
  });

  it("runs at once where the command is available", async () => {
    await load({ lastSeenVersion: VERSION });
    withCommands();
    const copyPageLink = vi.fn();
    const leaf = inkLeaf(app.addFile("A.notebook.md"), { copyPageLink, isBoard: false });
    app.workspace.active = leaf.view;
    plugin.featureHost().runCommand("copy-page-link");
    expect(copyPageLink).toHaveBeenCalledTimes(1);
  });
});

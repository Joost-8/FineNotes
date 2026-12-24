/**
 * Put in order on a vault (library-order-files.ts, put-in-order.ts) and
 * "Suggest name" (import-suggest.ts): what is found, that every change goes
 * through Obsidian's rename, and that Undo brings all of it back.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("obsidian", () => import("./fake-obsidian"));
import type { App } from "obsidian";
import { followPairRename, sharesItsFolder } from "../../src/model/folder-notebook";
import { blankPage, emptyDocument } from "../../src/model/document";
import { buildInkFile, parseInkFile } from "../../src/model/serialize";
import { ImportSuggest } from "../../src/view/import-suggest";
import { OrderFiles } from "../../src/view/library-order-files";
import { PutInOrder } from "../../src/view/put-in-order";
import { TFile, TFolder, type ViewState, notices, resetFakes } from "./fake-obsidian";
import { MemoryFolder, memoryVault } from "./memory-vault";

const isNotebook = (path: string) => /\.(notebook|page|board)\.md$|^Old/.test(path);

interface Options {
  texts?: Record<string, string[]>;
  pairs?: boolean;
  open?: () => string[];
  /** What closing a tab does, and whether its notebook says all is saved. */
  closing?: () => Promise<void>;
  saved?: () => boolean;
}

function setUp(paths: string[], replies: (string | Error)[], options: Options = {}) {
  const { app, trashed } = memoryVault(paths);
  const renames: string[] = [];
  app.vault.on("rename", (item, from) => {
    renames.push(`${String(from)} > ${(item as TFile).path}`);
    // The plugin's own pairing of a notebook and its folder.
    const folder = item instanceof TFolder ? item : (item as { parent?: unknown }).parent;
    if (!options.pairs || !(folder instanceof MemoryFolder)) return;
    const pair = followPairRename(
      String(from),
      (item as TFile).path,
      item instanceof TFolder,
      folder.children.map((child) => ({
        name: child instanceof TFile ? child.path.split("/").pop()! : child.name,
        folder: child instanceof TFolder,
      })),
    );
    if (!pair) return;
    const books = app.vault.getFiles().map((file) => file.path);
    if (item instanceof TFile && sharesItsFolder(item.path, books.filter(isNotebook))) return;
    setTimeout(() => {
      const node = app.vault.getAbstractFileByPath(pair.from);
      if (node && !app.vault.getAbstractFileByPath(pair.to))
        void app.fileManager.renameFile(node, pair.to);
    }, 0);
  });
  const store = new Map<string, unknown>();
  const shown: ViewState[] = [];
  const leaves = (options.open?.() ?? []).map((path) => {
    const leaf = {
      type: "goodobsidian-view",
      view: {
        file: app.vault.getFileByPath(path),
        allSaved: () => Promise.resolve(options.saved?.() ?? true),
      },
      getViewState: () => ({
        type: leaf.type,
        active: true,
        state: { file: leaf.view.file?.path, page: 3 },
      }),
      setViewState: async (state: ViewState) => {
        if (state.type === "empty") await options.closing?.();
        leaf.type = state.type;
        leaf.view.file = app.vault.getFileByPath(String(state.state?.file));
        shown.push(state);
      },
    };
    return leaf;
  });
  Object.assign(app, {
    workspace: { getLeavesOfType: (type: string) => leaves.filter((leaf) => leaf.type === type) },
    loadLocalStorage: (key: string) => store.get(key) ?? null,
    saveLocalStorage: (key: string, value: unknown) => store.set(key, value),
  });
  const vault = app as unknown as App;
  const files = new OrderFiles({
    app: vault,
    isNotebook: (path) => isNotebook(path) && !path.startsWith("FineNotes inbox/"),
    closedFolders: () => ["FineNotes assets", "FineNotes inbox"],
    edited: (path) => paths.indexOf(path),
    paperWidth: () => 800,
    pairs: () => options.pairs === true,
  });
  const questions: string[] = [];
  const ai = {
    ask: (_system: string, question: string): Promise<string> => {
      questions.push(question);
      const reply = replies.shift();
      return reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply ?? "[]");
    },
    offered: () => true,
    target: () => "The service",
    agree: () => Promise.resolve(ai.ask),
  };
  const undos: string[] = [];
  /** The Undo buttons of the notices, in order. */
  const taps: (() => void)[] = [];
  const dropped: string[] = [];
  const order = new PutInOrder(
    files,
    ai,
    () => ({
      pages: (item) =>
        Promise.resolve(
          (options.texts?.[item.file] ?? ["words"]).map((text, i) => ({ id: `p${i + 1}`, text })),
        ),
      dispose: () => undefined,
    }),
    (gone) => dropped.push(...gone),
    (text, undo) => {
      undos.push(text);
      taps.push(undo);
    },
  );
  const all = () =>
    app.vault
      .getAllLoadedFiles()
      .map((node) => (node instanceof TFolder ? `${node.path}/` : node.path))
      .sort();
  return {
    app,
    vault,
    files,
    order,
    ai,
    all,
    renames,
    questions,
    trashed,
    undos,
    taps,
    leaves,
    dropped,
    shown,
  };
}

const PATHS = [
  "Scan 1/Scan 1.notebook.md",
  "Scan 1/Images/a.png",
  "Uni/scan2.notebook.md",
  "Uni/Maths/Calculus.notebook.md",
  "Uni/paper.pdf",
  "FineNotes assets/Templates/T.pdf",
  "FineNotes inbox/New.notebook.md",
  "Pages/abc/x.md",
];

beforeEach(() => {
  resetFakes();
  // The timers the page has; late, so that fake ones are seen.
  vi.stubGlobal("window", {
    setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
  });
});
afterEach(() => void vi.unstubAllGlobals());

describe("what is there", () => {
  it("lists notebooks by name, and only folders of the user's", () => {
    const { files } = setUp(PATHS, []);
    const { items, more, library } = files.find({ folder: "" }, 150);
    expect(items.map(({ path, loose }) => [path, loose])).toEqual([
      ["Scan 1", false],
      ["Uni/Maths/Calculus", true],
      ["Uni/scan2", true],
    ]);
    expect(more).toBe(0);
    expect(library.folders).toEqual(["", "Uni", "Uni/Maths"]);
    expect(library.closed.sort()).toEqual([
      "FineNotes assets",
      "FineNotes inbox",
      "Pages",
      "Uni/paper.pdf",
    ]);
  });

  it("keeps to the folder asked about, and to the last edited", () => {
    const { files } = setUp(PATHS, []);
    const { items, more, library } = files.find({ folder: "Uni" }, 1);
    expect(items.map((item) => item.path)).toEqual(["Uni/Maths/Calculus"]);
    expect(more).toBe(1);
    expect(library).toEqual({
      folders: ["Uni", "Uni/Maths"],
      closed: ["Uni/paper.pdf", "Uni/scan2"],
      within: "Uni",
    });
  });
});

const REPLY = JSON.stringify([
  { notebook: 1, name: "Shortest paths", folder: "Uni/Algorithms" },
  { notebook: 3, name: "Limits", folder: "Uni/Maths" },
]);

async function suggested(paths: string[], reply: string, options: Options = {}) {
  const made = setUp(paths, [reply], options);
  made.order.start({ folder: "" });
  await made.order.suggest();
  return made;
}

describe("the changes", () => {
  for (const pairs of [false, true])
    it(`renames and moves, and Undo brings all of it back${pairs ? " (folders follow by themselves)" : ""}`, async () => {
      const { order, all, renames, trashed, undos, dropped } = await suggested(PATHS, REPLY, {
        pairs,
      });
      const before = all();
      expect(order.stage).toBe("checking");
      expect(order.rows).toHaveLength(4);
      // Nothing before a yes.
      expect(await order.apply()).toBe(false);
      expect(all()).toEqual(before);
      order.yesToTheRest();
      expect(await order.apply()).toBe(true);
      expect(all()).toContain("Uni/Algorithms/Shortest paths/Shortest paths.notebook.md");
      expect(all()).toContain("Uni/Algorithms/Shortest paths/Images/a.png");
      expect(all()).toContain("Uni/Maths/Limits.notebook.md");
      expect(renames).toContain("Uni/scan2.notebook.md > Uni/Limits.notebook.md");
      expect(undos).toEqual(["4 changes made"]);
      expect(order.undoable).toBe(4);
      expect(dropped).toContain("Scan 1/Scan 1.notebook.md");
      // Never a delete: sync sees renames.
      expect(trashed).toEqual([]);
      await order.undo();
      expect(all()).toEqual(before);
      expect(trashed).toEqual(["Uni/Algorithms"]);
      expect(order.undoable).toBe(0);
      expect(notices.at(-1)?.message).toBe("Everything is as it was");
    });

  it("does only what got a yes", async () => {
    const { order, all } = await suggested(PATHS, REPLY);
    order.answer(order.rows[2], true);
    order.answer(order.rows[0], false);
    await order.apply();
    expect(all()).toContain("Uni/Limits.notebook.md");
    expect(all()).toContain("Scan 1/Scan 1.notebook.md");
    expect(all()).not.toContain("Uni/Algorithms/");
  });

  it("leaves a notebook that went while the list was open, and says so", async () => {
    const { app, order, all } = await suggested(PATHS, REPLY);
    await app.fileManager.trashFile(app.vault.getAbstractFileByPath("Uni/scan2.notebook.md")!);
    order.yesToTheRest();
    expect(await order.apply()).toBe(false);
    expect(order.message).toBe("scan2 is not there any more.");
    expect(all()).toContain("Uni/Algorithms/Shortest paths/Shortest paths.notebook.md");
  });

  it("puts an open notebook's tab aside, and opens it where the notebook went", async () => {
    const { order, shown } = await suggested(PATHS, REPLY, {
      open: () => ["Uni/scan2.notebook.md", "Uni/paper.pdf"],
    });
    order.yesToTheRest();
    await order.apply();
    expect(shown).toEqual([
      { type: "empty" },
      {
        type: "goodobsidian-view",
        active: false,
        state: { file: "Uni/Maths/Limits.notebook.md", page: 3 },
      },
    ]);
  });

  it("overwrites nothing that came meanwhile", async () => {
    const { app, order, all } = await suggested(PATHS, REPLY);
    await app.vault.create("Uni/Maths/limits.notebook.md", "mine");
    order.yesToTheRest();
    await order.apply();
    expect(all()).toContain("Uni/Maths/limits.notebook.md");
    expect(all()).toContain("Uni/Maths/Limits 2.notebook.md");
  });

  it("keeps in a folder it made what was put there since", async () => {
    const { app, order, all } = await suggested(PATHS, REPLY);
    order.yesToTheRest();
    await order.apply();
    await app.vault.create("Uni/Algorithms/Mine.md", "mine");
    await order.undo();
    expect(all()).toContain("Uni/Algorithms/Mine.md");
    expect(all()).toContain("Scan 1/Scan 1.notebook.md");
  });

  it("puts the notebook's name back when its folder cannot follow", async () => {
    const { app, order, all } = await suggested(PATHS, '[{"notebook":1,"name":"Paths"}]');
    const before = all();
    const { renameFile } = app.fileManager;
    app.fileManager.renameFile = (node, to) =>
      node instanceof TFolder ? Promise.reject(new Error("locked")) : renameFile(node, to);
    order.yesToTheRest();
    expect(await order.apply()).toBe(false);
    expect(order.message).toBe("locked");
    expect(all()).toEqual(before);
    expect(order.undoable).toBe(0);
  });

  it("keeps an undo that failed for another try", async () => {
    const { app, order, all } = await suggested(PATHS, REPLY);
    const before = all();
    order.yesToTheRest();
    await order.apply();
    const { renameFile } = app.fileManager;
    app.fileManager.renameFile = () => Promise.reject(new Error("busy"));
    await order.undo();
    expect(order.message).toBe("busy");
    expect(order.undoable).toBe(4);
    app.fileManager.renameFile = renameFile;
    await order.undo();
    expect(all()).toEqual(before);
  });
});

describe("what is the user's", () => {
  const rename = (name: string) => JSON.stringify([{ notebook: 1, name }]);
  const tick = () => new Promise((resolve) => setTimeout(resolve, 20));

  it("a folder with more notebooks keeps its name when the one named after it gets another", async () => {
    const paths = ["Math/Math.notebook.md", "Math/B.notebook.md", "Math/paper.pdf"];
    const { order, all } = await suggested(
      paths,
      JSON.stringify([{ notebook: 2, name: "Algebra" }]),
      { pairs: true },
    );
    const before = all();
    order.yesToTheRest();
    expect(await order.apply()).toBe(true);
    await tick();
    expect(all()).toEqual(
      ["Math/", "Math/Algebra.notebook.md", "Math/B.notebook.md", "Math/paper.pdf"].sort(),
    );
    await order.undo();
    await tick();
    expect(all()).toEqual(before);
  });

  it("an older notebook that is a plain .md stays one", async () => {
    const { order, all } = await suggested(["Old notes.md"], rename("Algebra"));
    expect(order.books[0].path).toBe("Old notes");
    order.yesToTheRest();
    await order.apply();
    expect(all()).toEqual(["Algebra.md"]);
    await order.undo();
    expect(all()).toEqual(["Old notes.md"]);
  });

  it("Undo leaves a notebook renamed since, and another one that has its old place", async () => {
    const { app, order, all } = await suggested(["A.notebook.md"], rename("Algebra"));
    order.yesToTheRest();
    await order.apply();
    const file = app.vault.getAbstractFileByPath("Algebra.notebook.md")!;
    await app.fileManager.renameFile(file, "Mine.notebook.md");
    await app.vault.create("Algebra.notebook.md", "another");
    await order.undo();
    expect(all()).toEqual(["Algebra.notebook.md", "Mine.notebook.md"]);
    expect(order.message).toBe("Mine was renamed or moved since, so it stays there.");
    // Trying again would not help.
    expect(order.undoable).toBe(0);
  });

  it("another notebook that took the place of the one looked at is not changed", async () => {
    const { app, order, all } = await suggested(["A.notebook.md"], rename("Algebra"));
    await app.fileManager.trashFile(app.vault.getAbstractFileByPath("A.notebook.md")!);
    await app.vault.create("A.notebook.md", "another");
    order.yesToTheRest();
    expect(await order.apply()).toBe(false);
    expect(all()).toEqual(["A.notebook.md"]);
  });

  it("nothing goes in a closed folder that is not there yet", async () => {
    const { order } = await suggested(
      ["A.notebook.md"],
      '[{"notebook":1,"folder":"fineNotes Inbox/x"}]',
    );
    expect(order.rows).toEqual([]);
  });

  it("a tab the user put something else in is left to it", async () => {
    const { app, order, leaves, shown } = await suggested(PATHS, REPLY, {
      open: () => ["Uni/scan2.notebook.md"],
    });
    const { renameFile } = app.fileManager;
    app.fileManager.renameFile = (node, to) => {
      leaves[0].type = "markdown";
      return renameFile(node, to);
    };
    order.yesToTheRest();
    await order.apply();
    expect(shown).toEqual([{ type: "empty" }]);
  });
});

describe("when something goes wrong", () => {
  it("a tab that cannot close keeps its notebook as it is, and the rest is done", async () => {
    const { order, all } = await suggested(PATHS, REPLY, {
      open: () => ["Uni/scan2.notebook.md"],
      closing: () => Promise.reject(new Error("no")),
    });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    order.yesToTheRest();
    expect(await order.apply()).toBe(false);
    expect(order.stage).toBe("choosing");
    expect(all()).toContain("Uni/scan2.notebook.md");
    expect(all()).toContain("Uni/Algorithms/Shortest paths/Shortest paths.notebook.md");
  });

  it("a rename that fails after the file moved counts as done, and can be undone", async () => {
    const { app, order, all } = await suggested(["A.notebook.md"], '[{"notebook":1,"name":"B"}]');
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { renameFile } = app.fileManager;
    app.fileManager.renameFile = async (node, to) => {
      await renameFile(node, to);
      throw new Error("links not updated");
    };
    order.yesToTheRest();
    expect(await order.apply()).toBe(true);
    expect(all()).toEqual(["B.notebook.md"]);
    await order.undo();
    expect(all()).toEqual(["A.notebook.md"]);
  });

  it("a new folder goes again when no notebook came in it, and older runs stay undoable", async () => {
    const { app, order, all } = setUp(
      ["A.notebook.md", "B.notebook.md"],
      ['[{"notebook":1,"name":"C"}]', '[{"notebook":1,"folder":"New"}]'],
    );
    const go = async () => {
      order.start({ folder: "" });
      await order.suggest();
      order.yesToTheRest();
      return order.apply();
    };
    expect(await go()).toBe(true);
    const { renameFile } = app.fileManager;
    app.fileManager.renameFile = () => Promise.reject(new Error("busy"));
    expect(await go()).toBe(false);
    app.fileManager.renameFile = renameFile;
    expect(all()).toEqual(["B.notebook.md", "C.notebook.md"]);
    expect(order.undoable).toBe(1);
    await order.undo();
    expect(all()).toEqual(["A.notebook.md", "B.notebook.md"]);
  });

  it("a notice undoes its own run, once; one that is gone does not block the others", async () => {
    const { app, order, all, taps } = setUp(
      ["A.notebook.md", "B.notebook.md"],
      ['[{"notebook":1,"name":"A2"}]', '[{"notebook":2,"name":"B2"}]'],
    );
    for (let i = 0; i < 2; i++) {
      order.start({ folder: "" });
      await order.suggest();
      order.yesToTheRest();
      await order.apply();
    }
    taps[0]();
    taps[0]();
    await order.undo(undefined);
    expect(all()).toEqual(["A.notebook.md", "B.notebook.md"]);
    expect(order.undoable).toBe(0);
    // Again, and now the last one's notebook goes.
    for (const [name, to] of [
      ["A", "A3"],
      ["B", "B3"],
    ] as const) {
      await order.applyOne({
        ...(await order.one(`${name}.notebook.md`, () =>
          Promise.resolve(JSON.stringify([{ notebook: 1, name: to }])),
        )),
      });
    }
    await app.fileManager.trashFile(app.vault.getAbstractFileByPath("B3.notebook.md")!);
    await order.undo();
    expect(order.message).toBe("B3 is not there any more.");
    await order.undo();
    expect(all()).toEqual(["A.notebook.md"]);
  });
});

describe("page titles", () => {
  const FILE = "Notes.notebook.md";
  const titlesReply =
    '[{"notebook":1,"titles":[{"page":1,"title":"Graphs"},{"page":2,"title":"Trees"}]}]';
  async function withPages(options: Options = {}) {
    const made = setUp([FILE], [titlesReply], { texts: { [FILE]: ["a", "b"] }, ...options });
    const file = made.app.vault.getFileByPath(FILE)!;
    const doc = emptyDocument();
    doc.pages = ["p1", "p2"].map((id) => ({ ...blankPage(id), id }));
    await made.app.vault.modify(file, buildInkFile("", doc));
    const titles = async () => {
      const parsed = parseInkFile(await made.app.vault.read(file)).doc!;
      return parsed.pages.map((page) => page.title ?? null);
    };
    made.order.start({ notebooks: [FILE] });
    await made.order.suggest();
    made.order.yesToTheRest();
    return { ...made, file, doc, titles };
  }

  it("gives them, and takes back only its own", async () => {
    const { app, order, titles, file } = await withPages();
    expect(await order.apply()).toBe(true);
    expect(await titles()).toEqual(["Graphs", "Trees"]);
    // The user's own title since.
    const { doc } = parseInkFile(await app.vault.read(file));
    doc!.pages[1].title = "Mine";
    await app.vault.modify(file, buildInkFile("", doc!));
    await order.undo();
    expect(await titles()).toEqual([null, "Mine"]);
  });

  it("finds a page that moved since, and leaves one that got a title", async () => {
    const { app, order, titles, file, doc } = await withPages();
    doc.pages.reverse();
    doc.pages[0].title = "Mine";
    await app.vault.modify(file, buildInkFile("", doc));
    await order.apply();
    expect(await titles()).toEqual(["Mine", "Graphs"]);
  });

  it("does not write in an open notebook that cannot save what it holds", async () => {
    const { order, titles, shown } = await withPages({ open: () => [FILE], saved: () => false });
    expect(await order.apply()).toBe(false);
    expect(order.message).toBe(
      "Notes is open and not all of it is saved yet. Try again in a moment.",
    );
    expect(await titles()).toEqual([null, null]);
    expect(shown).toEqual([]);
  });
});

describe("asking", () => {
  const many = Array.from({ length: 30 }, (_, i) => `n${i + 1}.notebook.md`);

  it("asks in parts, and a folder suggested first is there for the next", async () => {
    const { order, questions } = setUp(many, [
      '[{"notebook":1,"folder":"New"}]',
      '[{"notebook":30,"folder":"New"}]',
    ]);
    order.start({ folder: "" });
    expect(order.titles).toBe(false);
    await order.suggest();
    expect(questions).toHaveLength(2);
    expect(questions[0]).not.toContain("- New\n");
    expect(questions[1]).toContain("- New\n");
    expect(order.rows.map(({ row }) => row.book)).toEqual([0, 29]);
  });

  it("keeps what came when a later part fails", async () => {
    const { order } = setUp(many, ['[{"notebook":1,"name":"One"}]', new Error("No connection")]);
    order.start({ folder: "" });
    await order.suggest();
    expect(order.stage).toBe("checking");
    expect(order.message).toBe("No connection");
    // A list not answered yet is not lost to another folder's menu.
    order.start({ notebooks: ["n2.notebook.md"] });
    expect(order.rows).toHaveLength(1);
  });

  it("stops at once, without a word", async () => {
    const { order, ai } = setUp(many, []);
    ai.ask = () => new Promise<string>(() => undefined);
    order.start({ folder: "" });
    const asking = order.suggest();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(order.stage).toBe("asking");
    order.stop();
    await asking;
    expect(order.stage).toBe("choosing");
    expect(order.message).toBeNull();
  });

  it("says so when there is nothing to suggest, or the answer is no list", async () => {
    const { order } = setUp(many.slice(0, 1), ["[]", "Sorry."]);
    order.start({ folder: "" });
    await order.suggest();
    expect(order.message).toBe("Nothing to suggest: this is in order as it is.");
    await order.suggest();
    expect(order.message).toBe("The service gave an answer that could not be read.");
  });
});

describe("Suggest name", () => {
  function withSuggest(paths: string[], replies: (string | Error)[]) {
    const made = setUp(paths, replies);
    const opened: string[][] = [];
    const make = () =>
      new ImportSuggest(
        made.vault,
        made.ai,
        () => made.order,
        (files) => opened.push(files),
      );
    return { ...made, suggest: make(), make, opened };
  }
  const FILE = "scan0012.notebook.md";

  it("suggests, renames and moves, and the offer is gone", async () => {
    vi.stubGlobal("createFragment", () => "undo");
    const { suggest, all, make, order } = withSuggest(
      [FILE, "Uni/"],
      ['[{"notebook":1,"name":"Graphs","folder":"Uni"}]'],
    );
    const before = all();
    suggest.came([FILE]);
    // Kept on this device.
    expect(make().offer(FILE)).toEqual([FILE]);
    await suggest.ask(FILE);
    expect(suggest.stateOf(FILE)).toMatchObject({
      kind: "suggested",
      one: { name: "Graphs", folder: "Uni" },
    });
    expect(all()).toEqual(before);
    await suggest.accept(FILE);
    expect(all()).toEqual(["Uni/", "Uni/Graphs.notebook.md"]);
    expect(make().offer("Uni/Graphs.notebook.md")).toEqual([]);
    await order.undo();
    expect(all()).toEqual(before);
  });

  it("goes once the user opens the notebook, not when the import does", () => {
    const { suggest } = withSuggest([FILE], []);
    vi.useFakeTimers();
    suggest.came([FILE], true);
    suggest.opened(FILE);
    expect(suggest.offer(FILE)).toEqual([FILE]);
    vi.advanceTimersByTime(5000);
    suggest.opened(FILE);
    expect(suggest.offer(FILE)).toEqual([]);
    vi.useRealTimers();
  });

  it("says why it failed, and can be asked again", async () => {
    const { suggest } = withSuggest([FILE], [new Error("No connection"), "[]"]);
    suggest.came([FILE]);
    await suggest.ask(FILE);
    expect(suggest.stateOf(FILE)).toEqual({ kind: "failed", why: "No connection" });
    await suggest.ask(FILE);
    expect(suggest.stateOf(FILE)).toEqual({ kind: "nothing" });
  });

  it("opens Put in order for several at once", async () => {
    const { suggest, opened, questions } = withSuggest(["A.notebook.md", "B.notebook.md"], []);
    suggest.came(["A.notebook.md", "B.notebook.md"]);
    await suggest.ask("A.notebook.md");
    expect(opened).toEqual([["A.notebook.md", "B.notebook.md"]]);
    expect(questions).toEqual([]);
  });
});

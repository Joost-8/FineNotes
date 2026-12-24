/** The cards' store (flashcards.ts) on a vault in memory: which files count, and the answers' logs. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TFile as FakeFile } from "./fake-obsidian";

vi.mock("obsidian", () => import("./fake-obsidian"));

const { notices, resetFakes } = await import("./fake-obsidian");
const { Flashcards } = await import("../../src/view/flashcards");
const { memoryVault } = await import("./memory-vault");

const LOG = "FineNotes assets/Flashcards/ab12cd34.reviews.jsonl";
const TWIN = "FineNotes assets/Flashcards/ab12cd34.reviews.md";
const DECK = "Physics flashcards.md";
const made = (id = "card0001") => `#flashcards/Physics\n\nQ\n?\nA <!--card:${id}-->\n`;
const line = (card: string, at: number, grade = 3) => JSON.stringify({ card, at, grade });

function setUp(files: Record<string, string>) {
  resetFakes();
  const vault = memoryVault(Object.keys(files));
  for (const [path, text] of Object.entries(files)) vault.write(path, text);
  const app = {
    ...vault.app,
    loadLocalStorage: (key: string) => (/device/i.test(key) ? "ab12cd34" : null),
    saveLocalStorage: () => {},
  };
  const plugin = {
    app,
    registerEvent: () => {},
    register: () => {},
    isInkFile: (file: FakeFile) => /\.(notebook|page)\.md$/.test(file.path),
  };
  const store = new Flashcards(plugin as never);
  return { ...vault, app, store };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const settle = () => vi.advanceTimersByTimeAsync(1000);

describe("which files hold flashcards", () => {
  it("leaves a note of the user's own out, and never writes in it", async () => {
    const own = "tags:: #x\nTime:: 10:30\nstd::vector\n";
    const { store, text, app, files } = setUp({ "Physics.notebook.md": "", [DECK]: own });
    await store.load();
    expect(store.decks).toEqual([]);
    expect(store.filesOf(app.vault.getFiles() as never)).toEqual([]);
    expect(await store.add("Physics.notebook.md", [{ front: "Q", back: "A" }])).toBe(false);
    expect(notices.at(-1)?.message).toContain("is a note of your own");
    expect(text(DECK)).toBe(own);
    const note = app.vault.getFileByPath("Physics.notebook.md")!;
    await app.fileManager.renameFile(note, "Forces.notebook.md");
    await settle();
    expect(files()).toEqual(["Forces.notebook.md", DECK]);
  });

  it("follows its notebook when the file is FineNotes' own", async () => {
    const { app, files } = setUp({ "Physics.notebook.md": "", [DECK]: made() });
    const note = app.vault.getFileByPath("Physics.notebook.md")!;
    await app.fileManager.renameFile(note, "Forces.notebook.md");
    await settle();
    expect(files()).toEqual(["Forces flashcards.md", "Forces.notebook.md"]);
  });

  it("follows its notebook when their folder is renamed while the file is read", async () => {
    const { app, files } = setUp({
      "Physics/Physics.notebook.md": "",
      [`Physics/${DECK}`]: made(),
    });
    const read = app.vault.cachedRead.bind(app.vault);
    app.vault.cachedRead = async (file) => {
      const text = await read(file);
      const folder = app.vault.getAbstractFileByPath("Physics");
      if (folder && file.path.endsWith(DECK)) await app.fileManager.renameFile(folder, "Forces");
      return text;
    };
    const note = app.vault.getFileByPath("Physics/Physics.notebook.md")!;
    await app.fileManager.renameFile(note, "Physics/Forces.notebook.md");
    await settle();
    expect(files()).toEqual(["Forces/Forces flashcards.md", "Forces/Forces.notebook.md"]);
  });

  it("tries again when their folder moves under it", async () => {
    const { app, files } = setUp({
      "Physics/Physics.notebook.md": "",
      [`Physics/${DECK}`]: made(),
    });
    const rename = app.fileManager.renameFile;
    app.fileManager.renameFile = async (item, to) => {
      const folder = app.vault.getAbstractFileByPath("Physics");
      // As the notebook's folder, whose own move got there first.
      if (item.path.endsWith(DECK) && folder) await rename(folder, "Forces");
      return rename(item, to);
    };
    const note = app.vault.getFileByPath("Physics/Physics.notebook.md")!;
    await app.fileManager.renameFile(note, "Physics/Forces.notebook.md");
    await settle();
    expect(files()).toEqual(["Forces/Forces flashcards.md", "Forces/Forces.notebook.md"]);
  });

  it("goes along to another folder", async () => {
    const { app, files } = setUp({ "Physics.notebook.md": "", [DECK]: made() });
    await app.vault.createFolder("School");
    await app.fileManager.renameFile(
      app.vault.getFileByPath("Physics.notebook.md")!,
      "School/Physics.notebook.md",
    );
    await settle();
    expect(files()).toEqual([`School/${DECK}`, "School/Physics.notebook.md"]);
  });

  it("asks no cards of a notebook deleted elsewhere, and asks them when it is back", async () => {
    const { store, app, files } = setUp({ "Physics.notebook.md": "", [DECK]: made() });
    const told = vi.fn();
    store.subscribe(told);
    await store.load();
    expect(store.today()).toEqual(["card0001"]);
    told.mockClear();
    await app.fileManager.trashFile(app.vault.getFileByPath("Physics.notebook.md")!);
    await settle();
    expect(store.today()).toEqual([]);
    expect(told).toHaveBeenCalledTimes(1);
    expect(files()).toEqual([DECK]);
    await app.vault.create("Physics.notebook.md", "");
    await settle();
    expect(store.today()).toEqual(["card0001"]);
  });
});

describe("the answers", () => {
  const base = { "Physics.notebook.md": "", [DECK]: made() };

  it("go in the log and in its twin", async () => {
    const { store, text } = setUp(base);
    await store.load();
    const at = store.answer("card0001", 3);
    store.undo("card0001", at);
    await settle();
    expect(text(LOG)?.split("\n")).toHaveLength(3);
    expect(text(TWIN)).toBe(text(LOG));
  });

  it("are read from both kinds of every device, each once", async () => {
    const { store } = setUp({
      ...base,
      "FineNotes assets/Flashcards/other.reviews.md": `${line("card0001", 1000)}\n`,
      "FineNotes assets/Flashcards/other.reviews.jsonl": `${line("card0001", 1000)}\n`,
      "FineNotes assets/Flashcards/third.reviews.md": `${line("card0001", 2000)}\n`,
    });
    await store.load();
    expect(store.reviews.key()).toBe(
      JSON.stringify([
        [
          "card0001",
          [
            { at: 1000, grade: 3 },
            { at: 2000, grade: 3 },
          ],
        ],
      ]),
    );
  });

  it("give a log from before its twin, and mend one that lost lines", async () => {
    const [a, b, c] = [line("card0001", 1), line("card0001", 2), line("card0001", 3)];
    const old = setUp({ ...base, [LOG]: `${a}\n${b}\n` });
    old.store.answer("card0001", 4);
    await settle();
    expect(old.text(TWIN)).toBe(old.text(LOG));
    expect(old.text(TWIN)?.startsWith(`${a}\n${b}\n{`)).toBe(true);

    const torn = setUp({ ...base, [LOG]: `${a}\n${b.slice(0, 12)}`, [TWIN]: `${b}\n${c}\n` });
    torn.store.answer("card0001", 4);
    await settle();
    for (const path of [LOG, TWIN])
      for (const one of [a, b, c]) expect(torn.text(path)?.split("\n")).toContain(one);
  });

  it("are kept when neither file could be written, and written with the next one", async () => {
    const { store, app, text } = setUp(base);
    await store.load();
    const { create } = app.vault;
    app.vault.create = () => Promise.reject(new Error("disk full"));
    store.answer("card0001", 1);
    await settle();
    expect(notices.at(-1)?.message).toContain("disk full");
    app.vault.create = create;
    vi.setSystemTime(Date.now() + 5000);
    store.answer("card0001", 3);
    await settle();
    expect(text(LOG)?.trim().split("\n")).toHaveLength(2);
    expect(text(TWIN)).toBe(text(LOG));
  });

  it("paint nothing again when their own write is reported", async () => {
    const { store, app } = setUp(base);
    const told = vi.fn();
    store.subscribe(told);
    await store.load();
    told.mockClear();
    store.answer("card0001", 3);
    expect(told).toHaveBeenCalledTimes(1);
    await settle();
    expect(told).toHaveBeenCalledTimes(1);
    // Another device's answer does.
    await app.vault.create("FineNotes assets/Flashcards/other.reviews.md", line("card0001", 5));
    await settle();
    expect(told).toHaveBeenCalledTimes(2);
  });
});

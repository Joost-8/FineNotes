/**
 * Taking back "Made the notebook" (ask-made-notebooks.ts, ask-made-state.ts)
 * against a vault in memory: it goes to the trash only while it is exactly as
 * Ask AI left it, but for where it was last scrolled.
 */
import type { App, TFile as ObsidianFile } from "obsidian";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { InkDocument } from "../../src/model/document";
import { devicePagesNotebookText } from "../../src/model/device-pages-writer";
import { DEFAULT_NOTEBOOK_CHOICES, newNoteBody } from "../../src/model/new-notebook";
import { AskDeeds } from "../../src/recognition/ask-deeds";

vi.mock("obsidian", () => import("./fake-obsidian"));

const { AskMadeNotebooks } = await import("../../src/view/ask-made-notebooks");
const { editClosedNotebook, readClosedNotebook } =
  await import("../../src/view/notebook-transaction");
const { writeTextSection } = await import("../../src/recognition/text-layer");
const { memoryVault } = await import("./memory-vault");

const USED = "Can't do this: the notebook is open, or was changed since.";
const isNotebook = (path: string) => /\.notebook\.md$/i.test(path);
let made = 0;

/** A chat that made the notebook "Week 5", in a folder of its own or not. */
async function setUp(own = true, before: Record<string, string> = {}) {
  const vault = memoryVault(["Other/Keep.md", ...Object.keys(before)]);
  for (const [at, text] of Object.entries(before)) vault.write(at, text);
  const open: unknown[] = [];
  const store = new Map<string, unknown>();
  const app = Object.assign(vault.app, {
    workspace: { getLeavesOfType: () => open },
    loadLocalStorage: (key: string) => store.get(key) ?? null,
    saveLocalStorage: (key: string, value: unknown) => void store.set(key, value),
  }) as unknown as App;
  const dir = own ? "Week 5/" : "";
  const path = `${dir}Week 5.notebook.md`;
  const id = `made${String(++made).padStart(4, "0")}`;
  const deeds = new AskDeeds();
  const notebooks = new AskMadeNotebooks(
    {
      app,
      paperWidth: () => 1024,
      isNotebook,
      choices: () => ({ ...DEFAULT_NOTEBOOK_CHOICES }),
      create: async (title, _choices, _folder, build) => {
        const doc = await build(title, undefined, own ? "Week 5" : "");
        if (own) await app.vault.createFolder("Week 5");
        if (own) await app.vault.createFolder("Week 5/Images");
        const body = newNoteBody(title, "2026-12-24T10:00:00Z");
        return app.vault.create(path, devicePagesNotebookText(body, doc, id));
      },
      papers: () => Promise.resolve([]),
      templates: () => new Set(),
      images: () => undefined,
    },
    deeds,
  );
  const out = await notebooks.create({ title: "Week 5", pages: [{ title: "One" }] }, undefined, 1);
  const file = () => app.vault.getFileByPath(path) as ObsidianFile;
  return {
    ...vault,
    app,
    deeds,
    notebooks,
    path,
    open,
    pages: `${dir}Pages/${id}`,
    file,
    change: out.change ?? 0,
    edit: (mutate: (doc: InkDocument) => void) => editClosedNotebook(app, file(), 1024, mutate),
    read: () => readClosedNotebook(app, file(), 1024),
  };
}

type Setup = Awaited<ReturnType<typeof setUp>>;

describe("undo of a notebook Ask AI made", () => {
  let s: Setup;
  beforeEach(async () => void (s = await setUp()));

  it("trashes one nobody touched, and brings it back whole, more than once", async () => {
    const was = s.text(s.path);
    for (let round = 0; round < 2; round++) {
      expect(await s.deeds.toggle(s.change)).toBeNull();
      expect(s.files()).toEqual(["Other/Keep.md"]);
      expect(s.deeds.state(s.change)).toBe("undone");
      expect(await s.deeds.toggle(s.change)).toBeNull();
      expect(s.text(s.path)).toBe(was);
    }
  });

  it("still trashes one that was only opened and scrolled", async () => {
    await s.edit((doc) => void (doc.view.scrollY = 900));
    expect(await s.deeds.toggle(s.change)).toBeNull();
    expect(s.files()).toEqual(["Other/Keep.md"]);
  });

  it("goes by what is in it, not by page files that say the same", async () => {
    const { id } = (await s.read()).pages[0];
    await s.edit((doc) => void (doc.pages[0].title = "Mine"));
    expect(s.files().some((path) => path.startsWith(s.pages))).toBe(true);
    expect(await s.deeds.toggle(s.change)).toBe(USED);
    await s.edit((doc) => void delete doc.pages.find((page) => page.id === id)?.title);
    expect(await s.deeds.toggle(s.change)).toBeNull();
    expect(s.files()).toEqual(["Other/Keep.md"]);
  });

  const changes: [string, (s: Setup) => unknown][] = [
    [
      "ink on a page",
      ({ edit }) =>
        edit((doc) => {
          doc.pages[0].strokes.push({
            id: "s1",
            tool: "pen",
            color: "#000000",
            size: 4,
            pts: [10, 10, 0.5, 20, 20, 0.5],
          });
        }),
    ],
    [
      "a recording",
      ({ edit }) =>
        edit((doc) => {
          doc.recordings = [{ id: "r1", path: "Audio/lecture.m4a", start: 1, duration: 60000 }];
        }),
    ],
    [
      "a PDF beside its notes",
      ({ edit }) =>
        edit((doc) => {
          doc.beside = [{ id: "p1", path: "Slides.pdf", sizes: [[800, 600, 3]], marks: [] }];
        }),
    ],
    ["a setting of the notebook", ({ edit }) => edit((doc) => void (doc.joined = true))],
    [
      "text typed in the note",
      ({ write, text, path }) =>
        write(path, (text(path) ?? "").replace("# Week 5", "# Week 5\n\nMine")),
    ],
    [
      "a property in the note",
      ({ write, text, path }) =>
        write(path, (text(path) ?? "").replace("created:", "tags: exam\ncreated:")),
    ],
    [
      "a transcription in the note",
      ({ write, text, path }) => {
        const [body, block] = (text(path) ?? "").split("%%goodobsidian");
        write(path, `${writeTextSection(body, "typed by hand")}\n%%goodobsidian${block}`);
      },
    ],
    ["a file in its folder", ({ app }) => app.vault.create("Week 5/Summary.md", "mine")],
    ["a picture in its own folder", ({ app }) => app.vault.create("Week 5/Images/a.png", "x")],
    ["an empty folder in its folder", ({ app }) => app.vault.createFolder("Week 5/Drafts")],
    [
      "another notebook in its folder",
      ({ app }) => app.vault.create("Week 5/Extra.notebook.md", "mine"),
    ],
    [
      "a conflict copy of a page",
      async ({ app, edit, pages }) => {
        await edit((doc) => void (doc.view.scrollY = 1));
        if (!app.vault.getAbstractFileByPath(pages)) await app.vault.createFolder(pages);
        await app.vault.create(`${pages}/p1.a1b2c3d4.sync-conflict-20261224-101010-ABC.md`, "x");
      },
    ],
  ];
  it.each(changes)("refuses after %s, and trashes nothing", async (_what, change) => {
    await change(s);
    const before = s.files();
    expect(await s.deeds.toggle(s.change)).toBe(USED);
    expect(s.files()).toEqual(before);
    expect(s.trashed).toEqual([]);
    expect(s.deeds.state(s.change)).toBe("applied");
  });

  it("refuses while it is open", async () => {
    s.open.push({ view: { file: s.file() } });
    expect(await s.deeds.toggle(s.change)).toBe(USED);
    expect(s.trashed).toEqual([]);
  });

  it("trashes nothing when it cannot be read, and says why", async () => {
    vi.spyOn(s.app.vault, "read").mockRejectedValue(new Error("no access"));
    expect(await s.deeds.toggle(s.change)).toBe("Could not undo this: no access");
    expect(s.trashed).toEqual([]);
  });

  it("trashes nothing when a page file is not whole", async () => {
    await s.edit((doc) => void (doc.view.scrollY = 1));
    if (!s.app.vault.getAbstractFileByPath(s.pages)) await s.app.vault.createFolder(s.pages);
    await s.app.vault.create(`${s.pages}/p1.a1b2c3d4.md`, "");
    expect(await s.deeds.toggle(s.change)).toContain("Could not undo this:");
    expect(s.trashed).toEqual([]);
  });

  it("brings back what went when the trash fails half way", async () => {
    const { fileManager } = s.app;
    const trash = fileManager.trashFile.bind(fileManager);
    fileManager.trashFile = async () => {
      await trash(s.file());
      throw new Error("disk full");
    };
    expect(await s.deeds.toggle(s.change)).toBe("Could not undo this: disk full");
    expect(s.files()).toContain(s.path);
    expect(s.deeds.state(s.change)).toBe("applied");
  });

  it("says so when it is gone, or its name is taken again", async () => {
    await s.app.fileManager.trashFile(s.file());
    expect(await s.deeds.toggle(s.change)).toContain("not there any more");
    s = await setUp();
    await s.deeds.toggle(s.change);
    await s.app.vault.create(s.path, "another");
    expect(await s.deeds.toggle(s.change)).toContain("a notebook with that name now");
    expect(s.text(s.path)).toBe("another");
  });
});

describe("a notebook without a folder of its own", () => {
  it("leaves the files beside it out of it", async () => {
    const s = await setUp(false);
    await s.app.vault.create("Beside.md", "mine");
    expect(await s.deeds.toggle(s.change)).toBeNull();
    expect(s.files()).toEqual(["Beside.md", "Other/Keep.md"]);
  });

  it("leaves flashcards that were there before it", async () => {
    const cards = "#flashcards/Week-5\n\nQ\n?\nA <!--card:card0001-->\n";
    const s = await setUp(false, { "Week 5 flashcards.md": cards });
    expect(await s.deeds.toggle(s.change)).toBeNull();
    expect(s.files()).toEqual(["Other/Keep.md", "Week 5 flashcards.md"]);
    expect(await s.deeds.toggle(s.change)).toBeNull();
    expect(s.text("Week 5 flashcards.md")).toBe(cards);
    expect(s.files()).toContain(s.path);
  });

  it("stays when flashcards were made for it, which would go with it", async () => {
    const s = await setUp(false);
    await s.app.vault.create("Week 5 flashcards.md", "mine");
    expect(await s.deeds.toggle(s.change)).toBe(USED);
    expect(s.trashed).toEqual([]);
  });
});

describe("work in a notebook Ask AI made", () => {
  const addPage = {
    tool: "add_pages",
    pages: [{ title: "Two" }],
    notebook: "Week 5",
  } as never;

  it("adds a page and takes it back, then the notebook", async () => {
    const s = await setUp();
    const pages = (await s.read()).pages.length;
    const out = await s.notebooks.run(addPage, 2);
    expect(out.isError).toBeFalsy();
    expect((await s.read()).pages).toHaveLength(pages + 1);
    expect(await s.deeds.toggle(out.change ?? 0)).toBeNull();
    expect((await s.read()).pages).toHaveLength(pages);
    expect(await s.deeds.toggle(s.change)).toBeNull();
    expect(s.files()).toEqual(["Other/Keep.md"]);
  });

  it("leaves it alone once the user recorded in it", async () => {
    const s = await setUp();
    await s.edit((doc) => {
      doc.recordings = [{ id: "r1", path: "a.m4a", start: 1, duration: 5 }];
    });
    const out = await s.notebooks.run(addPage, 2);
    expect(out).toMatchObject({ isError: true });
    expect(out.text).toContain("so it is theirs");
  });
});

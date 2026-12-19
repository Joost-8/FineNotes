/**
 * Page folders in the vault's one folder for pages (discussion #524,
 * src/view/pages-place.ts): where they are made and found, on every device.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { notebookIdOf } from "../../src/model/device-pages";
import { devicePagesNotebookText } from "../../src/model/device-pages-writer";
import { type Stroke, blankPage, emptyDocument } from "../../src/model/document";
import { parseInkFile } from "../../src/model/serialize";

vi.mock("obsidian", () => import("./fake-obsidian"));

const { memoryVault } = await import("./memory-vault");
const { foldersChanged, pagesElsewhere, pagesFolderFor, pagesIdFor, setPagesRoot } =
  await import("../../src/view/pages-place");
const { DevicePagesSession } = await import("../../src/view/device-pages-session");
const { editClosedNotebook, readClosedNotebook } =
  await import("../../src/view/notebook-transaction");
const { LibraryActions } = await import("../../src/view/library-actions");

const WIDTH = 1024;
const isNotebook = (path: string) => path.endsWith(".notebook.md");
const stroke = (id: string): Stroke => ({
  id,
  tool: "pen",
  color: "#000",
  size: 4,
  pts: [10, 10, 0.5, 20, 20, 0.5],
});

/** A vault of notebooks; `device` is who writes. */
function setUp(device = "laptop-1") {
  const vault = memoryVault([]);
  for (const name of ["create", "delete", "rename"]) {
    vault.app.vault.on(name, (file) => foldersChanged(file as never));
  }
  const app = Object.assign(vault.app, {
    loadLocalStorage: () => device,
    workspace: { getLeavesOfType: (): unknown[] => [] },
  });
  const make = async (path: string, id = pagesIdFor(app as never, path)) => {
    const doc = { ...emptyDocument(WIDTH), pages: [blankPage("p1")] };
    return app.vault.create(path, devicePagesNotebookText("# Note", doc, id));
  };
  const draw = (file: unknown, id: string) =>
    editClosedNotebook(app as never, file as never, WIDTH, (doc) => {
      doc.pages[0].strokes.push(stroke(id));
    });
  const strokes = async (path: string) =>
    (
      await readClosedNotebook(app as never, app.vault.getFileByPath(path) as never, WIDTH)
    ).pages[0].strokes.map((s) => s.id);
  return { ...vault, app, make, draw, strokes };
}

beforeEach(() => setPagesRoot(undefined));
afterEach(() => setPagesRoot(undefined));

describe("where a notebook's pages go", () => {
  it("is beside it without the setting, and for a notebook with a folder of its own", async () => {
    const v = setUp();
    await v.draw(await v.make("A.notebook.md", "aa11"), "s1");
    setPagesRoot("Ink/Pages");
    await v.app.vault.createFolder("B");
    await v.draw(
      await v.make("B/B.notebook.md", pagesIdFor(v.app as never, "B/B.notebook.md", "bb22")),
      "s1",
    );
    expect(v.folders()).toEqual(["B", "B/Pages", "B/Pages/bb22", "Pages", "Pages/aa11"]);
  });

  it("is the one folder with it, which another device finds without the setting", async () => {
    const v = setUp();
    setPagesRoot("Ink/Pages");
    const file = await v.make("A.notebook.md", pagesIdFor(v.app as never, "A.notebook.md", "aa11"));
    await v.draw(file, "s1");
    expect(v.folders()).toEqual(["Ink", "Ink/Pages", "Ink/Pages/pages-aa11"]);
    setPagesRoot(undefined);
    expect(await v.strokes("A.notebook.md")).toEqual(["s1"]);
    await v.draw(file, "s2");
    // Moved by hand, and the notebook too: still found.
    await v.app.fileManager.renameFile(v.app.vault.getFolderByPath("Ink")!, "Other");
    await v.app.vault.createFolder("Uni");
    await v.app.fileManager.renameFile(file, "Uni/A.notebook.md");
    expect(await v.strokes("Uni/A.notebook.md")).toEqual(["s1", "s2"]);
    expect(v.folders()).toEqual(["Other", "Other/Pages", "Other/Pages/pages-aa11", "Uni"]);
  });

  it("is in the notebook's own label, which an older FineNotes refuses", () => {
    const v = setUp();
    setPagesRoot("Ink + PDFs/Día 1:2");
    const id = pagesIdFor(v.app as never, "A.notebook.md", "aa11");
    const text = devicePagesNotebookText("", emptyDocument(), id);
    expect(text).toMatch(
      /\nv\d+\+device-pages=aa11\+pages-folder=Ink%20%2B%20PDFs%2FD%C3%ADa%201%3A2:/,
    );
    expect(id).toBe("Ink + PDFs/Día 1:2/pages-aa11");
    expect(notebookIdOf(parseInkFile(text).payload ?? "")).toBe(id);
    expect(notebookIdOf("v2+device-pages=aa11+pages-folder=..%2FOut:x")).toBeNull();
    expect(notebookIdOf("v2+device-pages=aa11+pages-folder:x")).toBeNull();
  });

  it("stays the folder it was made in when the setting changes, or is another on a second device", async () => {
    const v = setUp();
    setPagesRoot("Ink");
    const file = await v.make("A.notebook.md", pagesIdFor(v.app as never, "A.notebook.md", "aa11"));
    // The other device has the notebook before its pages, and another folder set.
    setPagesRoot("Else");
    await v.draw(file, "s1");
    expect(v.folders()).toEqual(["Ink", "Ink/pages-aa11"]);
  });

  it("is spelled as the vault spells it", async () => {
    const v = setUp();
    await v.app.vault.createFolder("Ink");
    setPagesRoot("ink/pages");
    expect(pagesIdFor(v.app as never, "A.notebook.md", "aa11")).toBe("Ink/pages/pages-aa11");
  });
});

describe("the folder moved by hand", () => {
  it("an open notebook follows its folder moved meanwhile", async () => {
    const v = setUp();
    setPagesRoot("Ink");
    const file = await v.make("A.notebook.md", pagesIdFor(v.app as never, "A.notebook.md", "aa11"));
    await v.draw(file, "s1");
    const payload = parseInkFile(v.text("A.notebook.md") ?? "").payload ?? "";
    const folder = pagesFolderFor(v.app as never, "A.notebook.md", "Ink/pages-aa11");
    const session = new DevicePagesSession(
      v.app as never,
      "A.notebook.md",
      payload,
      folder,
      "laptop-1",
    );
    const { doc } = session.load(await session.readFiles(), WIDTH);
    await v.app.fileManager.renameFile(v.app.vault.getFolderByPath("Ink")!, "Moved");
    doc.pages[0].strokes.push(stroke("s2"));
    expect(await session.save(doc)).toBe(true);
    expect(v.folders()).toEqual(["Moved", "Moved/pages-aa11"]);
    expect(await v.strokes("A.notebook.md")).toEqual(["s1", "s2"]);
  });

  it("is not an older backup, and a second place with newer pages is told of, not merged", async () => {
    const v = setUp();
    setPagesRoot("Ink");
    const file = await v.make("A.notebook.md", pagesIdFor(v.app as never, "A.notebook.md", "aa11"));
    await v.draw(file, "s1");
    const { vault, fileManager } = v.app;
    for (const path of v.files().filter((one) => one.startsWith("Ink/"))) {
      const name = path.split("/").pop() ?? "";
      for (const folder of ["Backup", "Backup/pages-aa11"]) {
        if (!vault.getFolderByPath(folder)) await vault.createFolder(folder);
      }
      const copy = await vault.create(`Backup/pages-aa11/${name}`, v.text(path) ?? "");
      (copy as { stat: object }).stat = { mtime: 1, ctime: 1, size: 1 };
    }
    await fileManager.renameFile(vault.getFolderByPath("Ink")!, "Zink");
    for (const path of v.files().filter((one) => one.startsWith("Zink/"))) {
      const live = vault.getFileByPath(path) as unknown as { stat: object };
      live.stat = { mtime: 5, ctime: 1, size: 1 };
    }
    const at = () => pagesFolderFor(v.app as never, "A.notebook.md", "Ink/pages-aa11");
    expect(at()).toBe("Zink/pages-aa11");
    expect(pagesElsewhere(v.app as never, at())).toBeUndefined();
    // Another device, offline since, wrote to the old place.
    for (const folder of ["Ink", "Ink/pages-aa11"]) await vault.createFolder(folder);
    expect(at()).toBe("Zink/pages-aa11");
    const late = await vault.create("Ink/pages-aa11/p1.tablet-2.md", "");
    (late as { stat: object }).stat = { mtime: 9, ctime: 1, size: 1 };
    const before = v.files();
    expect(pagesElsewhere(v.app as never, at())).toBe("Ink/pages-aa11");
    expect(await v.strokes("A.notebook.md")).toEqual(["s1"]);
    expect(v.files()).toEqual(before);
  });
});

describe("Home's Duplicate and Delete", () => {
  it("a copy has pages of its own; deleting a notebook takes its pages and no other's", async () => {
    const v = setUp();
    setPagesRoot("Ink");
    await v.draw(
      await v.make("A.notebook.md", pagesIdFor(v.app as never, "A.notebook.md", "aa11")),
      "s1",
    );
    const actions = new LibraryActions(v.app as never, isNotebook, async () => true);
    const copy = (await actions.duplicate("A.notebook.md")) ?? "";
    await v.draw(v.app.vault.getFileByPath(copy), "s2");
    expect(v.folders().filter((path) => path.startsWith("Ink/")).length).toBe(2);
    expect(await actions.trash([{ path: "A.notebook.md", folder: false }])).toBe(true);
    expect(v.folders()).not.toContain("Ink/pages-aa11");
    expect(await v.strokes(copy)).toEqual(["s1", "s2"]);
    // A copy made by hand reads the same pages: they stay until both are gone.
    await v.app.vault.copy(v.app.vault.getFileByPath(copy) as never, "Hand.notebook.md");
    await actions.trash([{ path: "Hand.notebook.md", folder: false }]);
    expect(await v.strokes(copy)).toEqual(["s1", "s2"]);
    // The folder for pages itself is no notebook's: deleting it from Home leaves the pages.
    await actions.trash([{ path: "Ink", folder: true }]);
    expect(await v.strokes(copy)).toEqual(["s1", "s2"]);
  });

  it("deleting a notebook whose own folder holds the folder for pages leaves the others' pages", async () => {
    const v = setUp();
    setPagesRoot("Ink/Pages");
    await v.draw(
      await v.make("A.notebook.md", pagesIdFor(v.app as never, "A.notebook.md", "aa11")),
      "s1",
    );
    await v.draw(await v.make("Ink/Ink.notebook.md", "bb22"), "s2");
    const actions = new LibraryActions(v.app as never, isNotebook, async () => true);
    await actions.trash([{ path: "Ink/Ink.notebook.md", folder: false }]);
    expect(v.files()).not.toContain("Ink/Ink.notebook.md");
    expect(v.folders()).not.toContain("Ink/Pages/bb22");
    expect(await v.strokes("A.notebook.md")).toEqual(["s1"]);
  });

  it("a file of the user's among the pages stays, and no copy is made while pages are missing", async () => {
    const v = setUp();
    setPagesRoot("Ink");
    await v.draw(
      await v.make("A.notebook.md", pagesIdFor(v.app as never, "A.notebook.md", "aa11")),
      "s1",
    );
    const actions = new LibraryActions(v.app as never, isNotebook, async () => true);
    const page = v.files().find((path) => path.includes("pages-aa11/p1."))!;
    const text = v.text(page) ?? "";
    await v.app.fileManager.trashFile(v.app.vault.getFileByPath(page) as never);
    expect(await actions.duplicate("A.notebook.md")).toBeNull();
    expect(v.files().filter(isNotebook)).toEqual(["A.notebook.md"]);
    await v.app.vault.create(page, text);
    await v.app.vault.create("Ink/pages-aa11/My own.txt", "mine");
    await actions.trash([{ path: "A.notebook.md", folder: false }]);
    expect(v.files()).toEqual(["Ink/pages-aa11/My own.txt"]);
  });
});

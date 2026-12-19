/**
 * Page folders in the vault's one folder for pages (discussion #524,
 * src/view/pages-place.ts, src/view/pages-move.ts): where they are made and
 * found, moving the ones that exist, and no page lost on the way.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { notebookIdOf, notebookIdOfText, withSharedPages } from "../../src/model/device-pages";
import { devicePagesNotebookText, pageFileName } from "../../src/model/device-pages-writer";
import { type Stroke, blankPage, emptyDocument } from "../../src/model/document";
import { parseInkFile } from "../../src/model/serialize";

vi.mock("obsidian", () => import("./fake-obsidian"));

const { memoryVault } = await import("./memory-vault");
const { foldersChanged, gatherPages, pagesFolderFor, pagesIdFor, setPagesRoot } =
  await import("../../src/view/pages-place");
const { moveExistingPages } = await import("../../src/view/pages-move");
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
  const make = async (path: string, id = pagesIdFor(path)) => {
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
    await v.draw(await v.make("B/B.notebook.md", pagesIdFor("B/B.notebook.md", "bb22")), "s1");
    expect(v.folders()).toEqual(["B", "B/Pages", "B/Pages/bb22", "Pages", "Pages/aa11"]);
  });

  it("is the one folder with it, which another device finds without the setting", async () => {
    const v = setUp();
    setPagesRoot("Ink/Pages");
    const file = await v.make("A.notebook.md", pagesIdFor("A.notebook.md", "aa11"));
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

  it("is refused by a FineNotes that does not know of it: the label names the feature", () => {
    setPagesRoot("Ink");
    const text = devicePagesNotebookText("", emptyDocument(), pagesIdFor("A.notebook.md", "aa11"));
    expect(text).toMatch(/\nv\d+\+device-pages=aa11\+pages-folder:/);
    expect(notebookIdOf(parseInkFile(text).payload ?? "")).toBe("pages-aa11");
  });
});

describe("relabelling a notebook's file", () => {
  it("changes its label alone, and twice is once", () => {
    const text = devicePagesNotebookText("# Title\n\nWords", emptyDocument(), "aa11");
    const shared = withSharedPages(text) ?? "";
    expect(shared.replace("+pages-folder", "")).toBe(text);
    expect(notebookIdOfText(shared)).toBe("pages-aa11");
    expect(withSharedPages(shared)).toBe(shared);
    expect(withSharedPages("# A note")).toBeNull();
  });
});

describe("Move existing pages", () => {
  const all = (v: ReturnType<typeof setUp>) =>
    v.app.vault.getMarkdownFiles().filter((f) => isNotebook(f.path)) as never;

  it("moves those beside their notebook, and from a folder set before", async () => {
    const v = setUp();
    await v.draw(await v.make("A.notebook.md", "aa11"), "s1");
    setPagesRoot("Old");
    await v.draw(await v.make("B.notebook.md", pagesIdFor("B.notebook.md", "bb22")), "s2");
    setPagesRoot("Ink");
    expect(await moveExistingPages(v.app as never, all(v))).toEqual({
      moved: 2,
      open: 0,
      failed: 0,
    });
    expect(v.folders()).toEqual(["Ink", "Ink/pages-aa11", "Ink/pages-bb22", "Old"]);
    expect(await v.strokes("A.notebook.md")).toEqual(["s1"]);
    expect(await v.strokes("B.notebook.md")).toEqual(["s2"]);
    expect((await moveExistingPages(v.app as never, all(v))).moved).toBe(0);
  });

  it("leaves an open notebook, and one with a folder of its own", async () => {
    const v = setUp();
    await v.app.vault.createFolder("B");
    await v.draw(await v.make("A.notebook.md", "aa11"), "s1");
    await v.draw(await v.make("B/B.notebook.md", "bb22"), "s1");
    v.app.workspace.getLeavesOfType = () => [{ view: { file: { path: "A.notebook.md" } } }];
    setPagesRoot("Ink");
    expect(await moveExistingPages(v.app as never, all(v))).toEqual({
      moved: 0,
      open: 1,
      failed: 0,
    });
    expect(v.folders()).toEqual(["B", "B/Pages", "B/Pages/bb22", "Pages", "Pages/aa11"]);
  });

  it("never joins a copy made by hand to the notebook it was copied from", async () => {
    const v = setUp();
    await v.app.vault.createFolder("Copy");
    await v.draw(await v.make("A.notebook.md", "aa11"), "s1");
    await v.draw(await v.make("Copy/A.notebook.md", "aa11"), "s2");
    setPagesRoot("Ink");
    expect((await moveExistingPages(v.app as never, all(v))).moved).toBe(1);
    expect(await v.strokes("A.notebook.md")).toEqual(["s1"]);
    expect(await v.strokes("Copy/A.notebook.md")).toEqual(["s2"]);
  });
});

describe("two devices", () => {
  it("what one wrote beside the notebook while the other moved it is joined in", async () => {
    const v = setUp("laptop-1");
    const file = await v.make("A.notebook.md", "aa11");
    await v.draw(file, "s1");
    const name = pageFileName("p1", "laptop-1");
    const meta = v.files().find((path) => path.includes("_meta")) ?? "";
    const before = v.text(`Pages/aa11/${name}`) ?? "";
    const metaBefore = v.text(meta) ?? "";
    await v.draw(file, "s2");
    const after = v.text(`Pages/aa11/${name}`) ?? "";
    const metaText = v.text(meta) ?? "";
    // The other device moved the notebook as it was before the second stroke …
    v.write(`Pages/aa11/${name}`, before);
    v.write(meta, metaBefore);
    setPagesRoot("Ink");
    await moveExistingPages(v.app as never, [file] as never);
    expect(await v.strokes("A.notebook.md")).toEqual(["s1"]);
    // … and the sync brings the newer file back where it was.
    await v.app.vault.createFolder("Pages");
    await v.app.vault.createFolder("Pages/aa11");
    const late = await v.app.vault.create(`Pages/aa11/${name}`, after);
    const lateMeta = await v.app.vault.create(meta, metaText);
    late.stat.mtime += 5000;
    lateMeta.stat.mtime += 5000;
    const ids = await v.strokes("A.notebook.md");
    expect([...ids].sort()).toEqual(["s1", "s2"]);
    expect(v.folders()).toEqual(["Ink", "Ink/pages-aa11"]);
    // Both copies are kept.
    expect(v.files().filter((path) => path.includes("conflicted copy")).length).toBe(2);
  });

  it("an open notebook follows its folder moved meanwhile", async () => {
    const v = setUp();
    setPagesRoot("Ink");
    const file = await v.make("A.notebook.md", pagesIdFor("A.notebook.md", "aa11"));
    await v.draw(file, "s1");
    const payload = parseInkFile(v.text("A.notebook.md") ?? "").payload ?? "";
    const folder = pagesFolderFor(v.app as never, "A.notebook.md", "pages-aa11");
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

  it("two folders for one notebook become one", async () => {
    const v = setUp();
    setPagesRoot("Ink");
    const file = await v.make("A.notebook.md", pagesIdFor("A.notebook.md", "aa11"));
    await v.draw(file, "s1");
    await v.app.vault.createFolder("Else");
    await v.app.vault.createFolder("Else/pages-aa11");
    const [one] = v.files().filter((path) => path.startsWith("Ink/") && !path.includes("_meta"));
    await v.app.vault.create("Else/pages-aa11/p1.tablet-2.md", v.text(one) ?? "");
    await gatherPages(v.app as never, "A.notebook.md", "pages-aa11");
    expect(v.folders()).toEqual(["Else", "Ink", "Ink/pages-aa11"]);
    expect(v.files()).toContain("Ink/pages-aa11/p1.tablet-2.md");
  });
});

describe("Home's Duplicate and Delete", () => {
  it("a copy has pages of its own; deleting a notebook takes its pages and no other's", async () => {
    const v = setUp();
    setPagesRoot("Ink");
    await v.draw(await v.make("A.notebook.md", pagesIdFor("A.notebook.md", "aa11")), "s1");
    const actions = new LibraryActions(v.app as never, isNotebook, async () => true);
    const copy = (await actions.duplicate("A.notebook.md")) ?? "";
    await v.draw(v.app.vault.getFileByPath(copy), "s2");
    expect(v.folders().filter((path) => path.startsWith("Ink/")).length).toBe(2);
    expect(await actions.trash([{ path: "A.notebook.md", folder: false }])).toBe(true);
    expect(v.folders()).not.toContain("Ink/pages-aa11");
    expect(await v.strokes(copy)).toEqual(["s1", "s2"]);
    // The folder for pages itself is no notebook's: deleting it from Home leaves the pages.
    await actions.trash([{ path: "Ink", folder: true }]);
    expect(await v.strokes(copy)).toEqual(["s1", "s2"]);
  });
});

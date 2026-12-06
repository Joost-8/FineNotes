/**
 * One notebook open twice on one device (FineNotes#426): a split pane on
 * the same notebook. Kept as page files (#274), both views write the files
 * that end in this device's id. Each must read what the other wrote, and a
 * view that has not read it yet must not write over it.
 */
import { describe, expect, it, vi } from "vitest";
import { TFile, TFolder } from "./fake-obsidian";
import { type InkDocument, type Stroke, blankPage, emptyDocument } from "../../src/model/document";
import { legacyPayload, pageFileName } from "../../src/model/device-pages-writer";
import { readDevicePagesNotebook } from "../../src/model/device-pages";
import { mintedId } from "../../src/model/dot-ids";

vi.mock("obsidian", () => import("./fake-obsidian"));

const { DevicePagesSession } = await import("../../src/view/device-pages-session");

const DEVICE = "laptop-1";
const WIDTH = 1024;

/** A vault holding files and folders by path, whose writes take a moment. */
function vault() {
  const files = new Map<string, string>();
  const folders = new Set<string>();
  const childrenOf = (path: string) =>
    [...files.keys()]
      .filter((p) => p.startsWith(`${path}/`) && !p.slice(path.length + 1).includes("/"))
      .map((p) => new TFile(p));
  const pause = () => new Promise((r) => setTimeout(r, 1));
  const app = {
    vault: {
      getAbstractFileByPath: (path: string) =>
        files.has(path)
          ? new TFile(path)
          : folders.has(path)
            ? Object.assign(new TFolder(path), { children: childrenOf(path) })
            : null,
      createFolder: async (path: string) => {
        folders.add(path);
      },
      read: async (file: { path: string }) => {
        await pause();
        return files.get(file.path) ?? "";
      },
      modify: async (file: { path: string }, text: string) => {
        await pause();
        files.set(file.path, text);
      },
      create: async (path: string, text: string) => {
        await pause();
        files.set(path, text);
      },
    },
  };
  return { app, files };
}

/** A notebook of two pages, a stroke `s1` on the first, as its payload. */
function payload(id: string): string {
  const doc = emptyDocument(WIDTH);
  doc.pages = [blankPage("p1"), blankPage("p2")];
  doc.pages[0].strokes.push(stroke(doc, "s1"));
  return legacyPayload(doc, id);
}

function stroke(doc: InkDocument, id = mintedId(doc) ?? "no-clock"): Stroke {
  return { id, tool: "pen", color: "#1a1a1a", size: 3, pts: [1, 2, 0.5, 3, 4, 0.5] } as Stroke;
}

/** A view of the notebook: its page files session and the notebook it shows. */
async function open(app: unknown, text: string, folder: string) {
  const session = new DevicePagesSession(app as never, "N.notebook.md", text, folder, DEVICE);
  const view = { session, doc: session.load(await session.readFiles(), WIDTH).doc };
  return view;
}

/** What a view reading the folder afresh would show on page `p1`: its stroke ids. */
function onDisk(files: Map<string, string>, text: string, folder: string): string[] {
  const texts = new Map(
    [...files]
      .filter(([p]) => p.startsWith(`${folder}/`))
      .map(([p, t]) => [p.slice(folder.length + 1), t]),
  );
  const doc = readDevicePagesNotebook(text, texts, WIDTH).doc;
  return doc.pages[0].strokes.map((s) => s.id).sort();
}

const strokeIds = (doc: InkDocument) => doc.pages[0].strokes.map((s) => s.id).sort();

describe("one notebook in two views on one device (#426)", () => {
  it("tells the other view to read again when one writes", async () => {
    const folder = "Pages/a1";
    const { app } = vault();
    const text = payload("a1");
    const left = await open(app, text, folder);
    const right = await open(app, text, folder);
    left.doc.pages[0].strokes.push(stroke(left.doc));
    await left.session.save(left.doc, new Set(["p1"]));

    const file = pageFileName("p1", DEVICE);
    // The writer's own write is not news to it; to the other view it is.
    expect(left.session.isOwn(file)).toBe(true);
    expect(right.session.isOwn(file)).toBe(false);

    right.doc = right.session.load(await right.session.readFiles(), WIDTH).doc;
    expect(strokeIds(right.doc)).toEqual(strokeIds(left.doc));
    // Read: in step again, its own writes are its own.
    expect(right.session.isOwn(file)).toBe(true);
  });

  it("carries a view's unsaved ink onto the other's instead of writing over it", async () => {
    const folder = "Pages/b2";
    const { app, files } = vault();
    const text = payload("b2");
    const left = await open(app, text, folder);
    const right = await open(app, text, folder);
    const mine = stroke(left.doc);
    left.doc.pages[0].strokes.push(mine);
    await left.session.save(left.doc, new Set(["p1"]));
    // The right view writes on the same page before it has read the left's stroke.
    const theirs = stroke(right.doc);
    right.doc.pages[0].strokes.push(theirs);
    await right.session.save(right.doc, new Set(["p1"]));

    expect(onDisk(files, text, folder)).toEqual(["s1", mine.id, theirs.id].sort());
    // And once each has read again, both show both.
    for (const view of [left, right]) {
      view.doc = view.session.load(await view.session.readFiles(), WIDTH).doc;
      expect(strokeIds(view.doc)).toEqual(["s1", mine.id, theirs.id].sort());
    }
  });

  it("keeps an erase made in the view that had not read yet", async () => {
    const folder = "Pages/c3";
    const { app, files } = vault();
    const text = payload("c3");
    const left = await open(app, text, folder);
    const right = await open(app, text, folder);
    const mine = stroke(left.doc);
    left.doc.pages[0].strokes.push(mine);
    await left.session.save(left.doc, new Set(["p1"]));
    right.doc.pages[0].strokes = right.doc.pages[0].strokes.filter((s) => s.id !== "s1");
    await right.session.save(right.doc, new Set(["p1"]));

    expect(onDisk(files, text, folder)).toEqual([mine.id]);
  });

  it("gives the two views' new strokes different ids", async () => {
    const folder = "Pages/d4";
    const { app } = vault();
    const text = payload("d4");
    const left = await open(app, text, folder);
    const right = await open(app, text, folder);
    expect(stroke(left.doc).id).not.toBe(stroke(right.doc).id);
  });

  // Found by the reviewer agent on the first version of the fix: the merge
  // took what the other view's files lacked for a stale copy and kept it.

  it("keeps a page the other view deleted deleted, though this one saves", async () => {
    const folder = "Pages/e5";
    const { app, files } = vault();
    const text = payload("e5");
    const left = await open(app, text, folder);
    const right = await open(app, text, folder);
    left.doc.pages = left.doc.pages.filter((p) => p.id !== "p2");
    await left.session.save(left.doc, null);
    // The right view's read on the left's write saves first, with nothing changed.
    await right.session.save(right.doc, new Set());
    expect(onDiskPages(files, text, folder)).toEqual(["p1"]);
  });

  it("keeps a stroke the other view erased erased, when this one writes on its page", async () => {
    const folder = "Pages/f6";
    const { app, files } = vault();
    const text = payload("f6");
    const left = await open(app, text, folder);
    const right = await open(app, text, folder);
    left.doc.pages[0].strokes = [];
    await left.session.save(left.doc, new Set(["p1"]));
    const theirs = stroke(right.doc);
    right.doc.pages[0].strokes.push(theirs);
    await right.session.save(right.doc, new Set(["p1"]));
    expect(onDisk(files, text, folder)).toEqual([theirs.id]);
    // And when it closes, saving everything.
    await right.session.save(right.doc, null);
    expect(onDisk(files, text, folder)).toEqual([theirs.id]);
  });

  it("lets the other view erase a stroke this one saved since it last read", async () => {
    const folder = "Pages/h8";
    const { app, files } = vault();
    const text = payload("h8");
    const left = await open(app, text, folder);
    const right = await open(app, text, folder);
    const mine = stroke(right.doc);
    right.doc.pages[0].strokes.push(mine);
    await right.session.save(right.doc, new Set(["p1"]));
    left.doc = left.session.load(await left.session.readFiles(), WIDTH).doc;
    left.doc.pages[0].strokes = left.doc.pages[0].strokes.filter((s) => s.id !== mine.id);
    await left.session.save(left.doc, new Set(["p1"]));
    const more = stroke(right.doc);
    right.doc.pages[0].strokes.push(more);
    await right.session.save(right.doc, new Set(["p1"]));
    expect(onDisk(files, text, folder)).toEqual(["s1", more.id].sort());
  });

  it("never reads the other view's write half done", async () => {
    const folder = "Pages/i9";
    const { app } = vault();
    const text = payload("i9");
    const left = await open(app, text, folder);
    const right = await open(app, text, folder);
    const mine = stroke(left.doc);
    left.doc.pages[0].strokes.push(mine);
    const saving = left.session.save(left.doc, new Set(["p1"]));
    // The left's save has begun (counted) but not landed.
    await Promise.resolve();
    await Promise.resolve();
    const reading = right.session.readFiles();
    await saving;
    right.doc = right.session.load(await reading, WIDTH).doc;
    // Either it read the stroke, or it knows it is behind and reads again.
    const read = strokeIds(right.doc).includes(mine.id);
    expect(read || !right.session.isOwn(pageFileName("p1", DEVICE))).toBe(true);
  });
});

/** The pages a view reading the folder afresh would show. */
function onDiskPages(files: Map<string, string>, text: string, folder: string): string[] {
  const texts = new Map(
    [...files]
      .filter(([p]) => p.startsWith(`${folder}/`))
      .map(([p, t]) => [p.slice(folder.length + 1), t]),
  );
  return readDevicePagesNotebook(text, texts, WIDTH).doc.pages.map((p) => p.id);
}

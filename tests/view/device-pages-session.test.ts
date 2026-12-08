/**
 * One notebook open twice on one device (FineNotes#426): a split pane on
 * the same notebook. Kept as page files (#274), both views write the files
 * that end in this device's id. Each must read what the other wrote, and a
 * view that has not read it yet must not write over it.
 */
import { describe, expect, it, vi } from "vitest";
import { TFile, TFolder } from "./fake-obsidian";
import { type InkDocument, type Stroke, blankPage, emptyDocument } from "../../src/model/document";
import {
  DevicePagesWriter,
  legacyPayload,
  pageFileName,
} from "../../src/model/device-pages-writer";
import { readDevicePagesNotebook } from "../../src/model/device-pages";
import { DotClock, attachDotClock, mintedId } from "../../src/model/dot-ids";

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
  /** The page folder moves with its notebook, as Obsidian moves it. */
  const move = (from: string, to: string) => {
    for (const [path, text] of [...files]) {
      if (!path.startsWith(`${from}/`)) continue;
      files.delete(path);
      files.set(to + path.slice(from.length), text);
    }
    folders.delete(from);
    folders.add(to);
  };
  return { app, files, move };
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

  // Found by the reviewer agent's second pass.

  for (const first of ["left", "right"] as const) {
    it(`keeps the left view's stroke when the notebook moves, the ${first} view following first`, async () => {
      const [from, to] = ["X/Pages/j1", "Y/Pages/j1"];
      const { app, files, move } = vault();
      const text = payload("j1");
      const left = await open(app, text, from);
      const right = await open(app, text, from);
      const mine = stroke(left.doc);
      left.doc.pages[0].strokes.push(mine);
      // Each view's followDevicePages: save everything, then a session at the new place.
      const follow = async (view: typeof left) => {
        await view.session.save(view.doc, null);
        const next = new DevicePagesSession(
          app as never,
          "Y/N.notebook.md",
          text,
          to,
          DEVICE,
          view.session,
          view.session.clock,
        );
        next.writer = view.session.writer;
        view.session = next;
      };
      const [a, b] = first === "left" ? [left, right] : [right, left];
      await follow(a);
      await follow(b);
      move(from, to);
      const theirs = stroke(right.doc);
      right.doc.pages[0].strokes.push(theirs);
      await right.session.save(right.doc, new Set(["p1"]));
      expect(onDisk(files, text, to)).toEqual(["s1", mine.id, theirs.id].sort());
    });
  }

  it("lets a view that is still behind undo what it carried onto the other's", async () => {
    const folder = "Pages/k2";
    const { app, files } = vault();
    const text = payload("k2");
    const left = await open(app, text, folder);
    const right = await open(app, text, folder);
    const other = stroke(left.doc);
    left.doc.pages[0].strokes.push(other);
    await left.session.save(left.doc, new Set(["p1"]));
    const mine = stroke(right.doc);
    right.doc.pages[0].strokes.push(mine);
    await right.session.save(right.doc, new Set(["p1"]));
    // Undone before the right view has read again: a second carry.
    right.doc.pages[0].strokes = right.doc.pages[0].strokes.filter((s) => s.id !== mine.id);
    await right.session.save(right.doc, new Set(["p1"]));
    expect(onDisk(files, text, folder)).toEqual(["s1", other.id].sort());
  });

  it("moves, not copies, a stroke a view that is still behind moves after carrying it", async () => {
    const folder = "Pages/l3";
    const { app, files } = vault();
    const text = payload("l3");
    const left = await open(app, text, folder);
    const right = await open(app, text, folder);
    const other = stroke(left.doc);
    left.doc.pages[0].strokes.push(other);
    await left.session.save(left.doc, new Set(["p1"]));
    const mine = stroke(right.doc);
    right.doc.pages[0].strokes.push(mine);
    await right.session.save(right.doc, new Set(["p1"]));
    const at = right.doc.pages[0].strokes.findIndex((s) => s.id === mine.id);
    right.doc.pages[0].strokes[at] = { ...mine, pts: [11, 12, 0.5, 13, 14, 0.5] };
    await right.session.save(right.doc, new Set(["p1"]));
    expect(onDisk(files, text, folder)).toEqual(["s1", mine.id, other.id].sort());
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

describe("a page whose file another device wrote has not arrived (FineNotes#450)", () => {
  /** The iPad adds page p3 with a stroke; everything it wrote reaches the vault but p3's file. */
  async function iPadPageNotArrived(folder: string, id: string) {
    const { app, files } = vault();
    await app.vault.createFolder(folder);
    const text = payload(id);
    const ipadClock = new DotClock("ipad1111");
    const read = readDevicePagesNotebook(text, new Map(), WIDTH);
    attachDotClock(read.doc, ipadClock);
    const ipad = DevicePagesWriter.fromRead(
      "ipad1111",
      ipadClock,
      read.doc,
      read.sources,
      read.union,
    );
    read.doc.pages.push(blankPage("p3"));
    read.doc.pages[2].strokes.push(stroke(read.doc));
    const late = pageFileName("p3", "ipad1111");
    let lateText = "";
    for (const write of ipad.save(read.doc)) {
      if (write.name === late) lateText = write.text;
      else files.set(`${folder}/${write.name}`, write.text);
    }
    return {
      app,
      files,
      text,
      late: `${folder}/${late}`,
      lateText,
      ipadStroke: read.doc.pages[2].strokes[0].id,
    };
  }

  it("opens the notebook editable, marking only that page, and saves on it", async () => {
    const folder = "Pages/z9";
    const { app, files, text, late, lateText, ipadStroke } = await iPadPageNotArrived(folder, "z9");
    const session = new DevicePagesSession(app as never, "N.notebook.md", text, folder, DEVICE);
    const load = session.load(await session.readFiles(), WIDTH);
    expect(load.syncing).toBe(true);
    expect(load.hold).toEqual({ locked: false, arriving: ["p3"] });
    // Before #450 a single page not arrived held the whole notebook: no writer, nothing saved.
    expect(session.writer).not.toBeNull();

    load.doc.pages[2].strokes.push(stroke(load.doc));
    const mine = load.doc.pages[2].strokes[0].id;
    await session.save(load.doc, new Set(["p3"]));
    expect(files.has(`${folder}/${pageFileName("p3", DEVICE)}`)).toBe(true);

    // The iPad's file arrives: the page holds both strokes, and nothing is marked.
    files.set(late, lateText);
    const after = session.load(await session.readFiles(), WIDTH);
    expect(after.hold).toEqual({ locked: false, arriving: [] });
    expect(after.doc.pages.map((p) => p.id)).toEqual(["p1", "p2", "p3"]);
    expect(after.doc.pages[2].strokes.map((s) => s.id).sort()).toEqual([ipadStroke, mine].sort());
  });

  it("still holds the whole notebook for a page file whose meta has not arrived", async () => {
    const folder = "Pages/y8";
    const { app, files, text, late, lateText } = await iPadPageNotArrived(folder, "y8");
    files.set(late, lateText);
    files.delete(`${folder}/_meta.ipad1111.md`);
    const session = new DevicePagesSession(app as never, "N.notebook.md", text, folder, DEVICE);
    const load = session.load(await session.readFiles(), WIDTH);
    expect(load.unlisted).toEqual(["p3"]);
    expect(load.hold.locked).toBe(true);
    expect(session.writer).toBeNull();
  });
});

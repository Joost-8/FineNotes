/**
 * Closing a notebook's view (its tab closes, or a note opens in the same tab)
 * lets Obsidian unload the file, which is what saves it. Without that the last
 * seconds of work were only in the local journal, and a notebook opened again
 * at once was read as it was before them.
 */
import { describe, expect, it, vi } from "vitest";
import { TFile } from "./fake-obsidian";
import { blankPage, emptyDocument } from "../../src/model/document";

vi.mock("obsidian", () => import("./fake-obsidian"));

const { InkView } = await import("../../src/view/ink-view");

const PATH = "Physics.notebook.md";

function openView(inVault = true, more: Record<string, unknown> = {}) {
  vi.stubGlobal("window", globalThis);
  const calls: string[] = [];
  const doc = { ...emptyDocument(), pages: [blankPage("p1")] };
  const file = new TFile(PATH, 100);
  const noted = (name: string) => () => void calls.push(name);
  const view = Object.assign(Object.create(InkView.prototype) as Record<string, unknown>, {
    app: { vault: { getAbstractFileByPath: () => (inVault ? file : null) } },
    plugin: { keepWaitingPages: noted("waiting"), settings: {} },
    file,
    unsaved: true,
    guard: { locked: false },
    devicePages: null,
    loadedPath: PATH,
    doc,
    mounted: true,
    activeTab: "",
    tabSessions: new Map(),
    autoPages: new Set(),
    contentEl: { empty: noted("empty") },
    syncCtrl: { flushJournalNow: noted("journal"), dispose: noted("dispose") },
    companion: { close: () => Promise.resolve() },
    linkUpdates: { lookNow: () => undefined },
    wordCheckWait: { cancel: () => undefined },
    quietWork: { clear: () => undefined },
    saver: { stop: () => undefined },
    calcNotes: { dispose: () => undefined },
    columnNotes: { dispose: () => undefined },
    layersHost: { close: () => undefined },
    // What a surface does when it goes: text still being typed is kept.
    surface: { destroy: noted("surface"), currentPage: 0 },
    recordLastPage: () => undefined,
    clear: noted("clear"),
    saveTabView: () => undefined,
    askReadingNotes: new Map(),
    syncTabMarks: noted("tab marks"),
    saveNow: (clear?: boolean) => {
      calls.push(clear ? "save" : "save later");
      return Promise.resolve();
    },
    ...more,
  });
  const close = () => (view as unknown as { onClose(): Promise<void> }).onClose();
  return { view, calls, close };
}

describe("InkView: closing the view", () => {
  it("saves the notebook before it is closed, after the surface has let go of its edits", async () => {
    const { calls, close, view } = openView();
    await close();
    expect(calls.filter((c) => c === "save")).toHaveLength(1);
    expect(calls.indexOf("save")).toBeGreaterThan(calls.indexOf("surface"));
    expect(view.file).toBeNull();
  });

  it("writes the journal first and keeps it going until the save is done", async () => {
    const { calls, close } = openView();
    await close();
    expect(calls.indexOf("journal")).toBeGreaterThan(-1);
    expect(calls.indexOf("journal")).toBeLessThan(calls.indexOf("surface"));
    expect(calls.indexOf("dispose")).toBeGreaterThan(calls.indexOf("save"));
  });

  it("takes the marks of open PDF tabs before those are let go", async () => {
    const { calls, close } = openView();
    await close();
    expect(calls.indexOf("tab marks")).toBeGreaterThan(-1);
    expect(calls.indexOf("tab marks")).toBeLessThan(calls.indexOf("save"));
  });

  it("writes nothing for a notebook that was deleted", async () => {
    const { calls, close } = openView(false);
    await close();
    expect(calls).not.toContain("save");
    // Nor by a save still waiting on a timer: the view holds the notebook no more.
    expect(calls).toContain("clear");
  });

  it("makes a background save again that was still running, as closing drops it", async () => {
    const saver = { busy: true, stop: () => void (saver.busy = false) };
    const { calls, close } = openView(true, { unsaved: false, saver });
    await close();
    expect(calls).toContain("save");
  });

  it.each([
    ["nothing is unsaved", { unsaved: false }],
    ["the notebook is held", { guard: { locked: true } }],
    ["its pages are held or not read yet", { devicePages: { writer: null } }],
  ])("writes nothing when %s", async (_why, more) => {
    const { calls, close } = openView(true, more);
    await close();
    expect(calls).not.toContain("save");
    expect(calls).not.toContain("clear");
  });
});

describe("InkView: what a save of page files calls saved", () => {
  function saving(writer: object | null, changed: string[], ok = true) {
    const onSaveDone = vi.fn();
    const save = vi.fn(() => Promise.resolve(ok));
    const view = Object.assign(Object.create(InkView.prototype) as Record<string, unknown>, {
      doc: emptyDocument(),
      unsaved: false,
      changedPages: new Set(changed),
      syncCtrl: { onSaveDone },
    });
    const run = () =>
      (
        view as unknown as { saveDevicePages(p: unknown, all: boolean): Promise<boolean> }
      ).saveDevicePages({ path: PATH, writer, save }, true);
    return { view, run, save, onSaveDone };
  }

  it("keeps the journal and the unsaved pages when nothing could be written", async () => {
    const { view, run, onSaveDone } = saving(null, ["p1"]);
    await run();
    expect(onSaveDone).not.toHaveBeenCalled();
    expect(view.changedPages).toEqual(new Set(["p1"]));
  });

  it("looks at every page, but clears the journal of this view's own only", async () => {
    const { run, save, onSaveDone } = saving({}, ["p1"]);
    await run();
    expect(save).toHaveBeenCalledWith(expect.anything(), null);
    expect(onSaveDone).toHaveBeenCalledWith(PATH, new Set(["p1"]), true);
  });

  it("stays unsaved when the write fails", async () => {
    const { view, run } = saving({}, ["p1"], false);
    await run();
    expect(view.unsaved).toBe(true);
    expect(view.changedPages).toEqual(new Set(["p1"]));
  });
});

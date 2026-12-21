/**
 * What the view does with a notebook the local journal had more of: pages that
 * only lost something to another page, or got a text box, count as well as
 * strokes do, and new ink on it still gets this device's own ids.
 */
import { describe, expect, it, vi } from "vitest";
import { type InkDocument, blankPage, emptyDocument } from "../../src/model/document";
import { DotClock, attachDotClock, mintedId } from "../../src/model/dot-ids";

vi.mock("obsidian", () => import("./fake-obsidian"));

const { InkView } = await import("../../src/view/ink-view");

const PATH = "Physics.notebook.md";
const notebook = (): InkDocument => ({ ...emptyDocument(), pages: [blankPage("p1")] });

describe("InkView: a notebook recovered from the local journal", () => {
  it("takes and saves the recovered pages though no stroke came back, and keeps its clock", async () => {
    const clock = new DotClock("laptop01");
    const loaded = notebook();
    attachDotClock(loaded, clock);
    const recovered = notebook();
    const requestSaveOf = vi.fn();
    const view = Object.assign(Object.create(InkView.prototype) as Record<string, unknown>, {
      mounted: false,
      file: { path: PATH },
      doc: notebook(),
      ticksPending: null,
      plugin: { settings: { paperWidth: 800 } },
      guard: { locked: false },
      changedPages: new Set(),
      devicePages: {
        path: PATH,
        clock,
        readFiles: () => Promise.resolve(new Map()),
        load: () => ({ doc: loaded, newer: [], syncing: false }),
      },
      devicePagesRead: 0,
      companion: { changed: () => undefined },
      relinkDoc: () => 0,
      requestSaveOf,
      syncCtrl: {
        editGeneration: 0,
        reconcileReload: () => ({ doc: loaded, dirtyPages: [], merged: false }),
        recoverJournalOnOpen: () =>
          Promise.resolve({ doc: recovered, recoveredStrokes: 0, recoveredPages: ["p1"] }),
        store: { maybeSnapshot: () => Promise.resolve() },
      },
    });
    await (view as unknown as { readDevicePages(): Promise<void> }).readDevicePages();
    expect(view.doc).toBe(recovered);
    expect(requestSaveOf).toHaveBeenCalledWith(["p1"]);
    expect(mintedId(view.doc as InkDocument)).toBe("laptop01.1");
  });
});

/**
 * The lasso's Screenshot puts a PNG on the system clipboard
 * (`writePngToClipboard`, `src/view/picture-clipboard.ts`): it hands the
 * promise of the pixels over at once, and says whether it got there.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { clipboard } from "../../src/view/system-clipboard";

vi.mock("obsidian", () => import("./fake-obsidian"));
vi.mock("../../src/view/image-import", () => ({
  decodeToCanvas: vi.fn(),
  releaseCanvas: vi.fn(),
}));
const { decodeToCanvas } = await import("../../src/view/image-import");
const { writePngToClipboard } = await import("../../src/view/picture-clipboard");
const { InkSurface } = await import("../../src/view/ink-surface");

class FakeClipboardItem {
  constructor(readonly items: Record<string, Promise<Blob>>) {}
}

afterEach(() => {
  clipboard.clear();
  vi.unstubAllGlobals();
});

function copyInk(): void {
  clipboard.put(
    {
      strokes: [{ id: "s1", tool: "pen", color: "#000000", size: 1, pts: [0, 0, 0.5] }],
      images: [],
      textBoxes: [],
    },
    { minX: 0, minY: 0, maxX: 1, maxY: 1 },
  );
  clipboard.noteOwnPng("ink", clipboard.version);
}

describe("writePngToClipboard", () => {
  it.each(["success", "failure", "newer ink"])(
    "copies a screenshot after ink: %s",
    async (outcome) => {
      vi.stubGlobal("ClipboardItem", FakeClipboardItem);
      vi.stubGlobal("navigator", {
        clipboard: {
          write: async () => {
            if (outcome === "failure") throw new Error("refused");
          },
        },
      });
      copyInk();
      const result = writePngToClipboard(
        Promise.resolve(new Blob(["page"], { type: "image/png" })),
      );
      if (outcome === "newer ink") {
        await Promise.resolve();
        copyInk();
      }
      expect(await result).toBe(outcome !== "failure");
      expect(clipboard.canPaste()).toBe(outcome !== "success");
      expect(clipboard.ownPngFingerprint).toBe(outcome === "success" ? null : "ink");
    },
  );

  it("does not deliver an unfinished screenshot after a newer copy", async () => {
    const delivered = vi.fn();
    vi.stubGlobal("ClipboardItem", FakeClipboardItem);
    vi.stubGlobal("navigator", {
      clipboard: {
        write: async ([item]: FakeClipboardItem[]) => delivered(await item.items["image/png"]),
      },
    });
    const result = writePngToClipboard(Promise.resolve(new Blob(["page"])));
    copyInk();
    expect(await result).toBe(false);
    expect(delivered).not.toHaveBeenCalled();
    expect(clipboard.canPaste()).toBe(true);
  });

  it("pastes the screenshot by keyboard and press menu without falling back to ink", async () => {
    const file = new File(["page"], "page.png", { type: "image/png" });
    vi.stubGlobal("window", { clearTimeout });
    vi.stubGlobal("ClipboardItem", FakeClipboardItem);
    vi.stubGlobal("navigator", {
      clipboard: {
        write: async () => undefined,
        read: async () => [{ types: [file.type], getType: async () => file }],
      },
    });

    const onPasteImage = vi.fn();
    const surface = Object.assign(Object.create(InkSurface.prototype) as object, {
      liveSelection: () => ({ strokes: [{ id: "s1" }], images: [], textBoxes: [] }),
      withShapeLabels: (group: unknown) => group,
      groupBounds: () => ({ minX: 0, minY: 0, maxX: 1, maxY: 1 }),
      syncActionBar: () => undefined,
      callbacks: { onPasteImage },
      imagesShown: true,
      practice: null,
      editingTextView: () => false,
      renderer: {},
      doc: { pages: [{ id: "p" }] },
      pageIndex: 0,
      lastPointer: { overPage: () => null },
      visibleRegion: () => ({ minX: 0, minY: 0, maxX: 80, maxY: 40 }),
    }) as unknown as {
      copySelection(system: boolean): boolean;
      handlePaste(event: unknown): boolean;
      pasteHere(id: string, at: { x: number; y: number }): void;
    };
    Object.defineProperty(surface, "unitScale", { value: 2 });
    expect(surface.copySelection(false)).toBe(true);
    expect(clipboard.canPaste()).toBe(true);
    expect(await writePngToClipboard(Promise.resolve(file))).toBe(true);
    const event = (files: File[]) => ({
      preventDefault: vi.fn(),
      clipboardData: { files, items: [], getData: () => "" },
    });
    expect(surface.handlePaste(event([file]))).toBe(true);
    expect(onPasteImage).toHaveBeenCalledExactlyOnceWith(file, {
      pageIndex: 0,
      x: 40,
      y: 20,
      near: 4,
    });
    surface.pasteHere("p", { x: 1, y: 2 });
    await vi.waitFor(() =>
      expect(onPasteImage).toHaveBeenCalledWith(expect.any(File), { pageIndex: 0, x: 1, y: 2 }),
    );
    expect(surface.handlePaste(event([]))).toBe(false);
  });

  it("hands the clipboard an image/png item holding the promise, and reports success", async () => {
    const write = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { clipboard: { write } });
    vi.stubGlobal("ClipboardItem", FakeClipboardItem);
    const png = Promise.resolve(new Blob(["x"], { type: "image/png" }));
    const result = writePngToClipboard(png);
    const [items] = write.mock.calls[0] as unknown as [FakeClipboardItem[]];
    expect(await items[0].items["image/png"]).toBe(await png);
    expect(await result).toBe(true);
  });

  it("reports failure when the platform refuses, or has no clipboard to write to", async () => {
    const png = (): Promise<Blob> => Promise.resolve(new Blob(["x"]));
    vi.stubGlobal("ClipboardItem", FakeClipboardItem);
    vi.stubGlobal("navigator", {
      clipboard: { write: vi.fn(async () => Promise.reject(new Error("no"))) },
    });
    expect(await writePngToClipboard(png())).toBe(false);
    vi.stubGlobal("navigator", {});
    expect(await writePngToClipboard(png())).toBe(false);
    vi.stubGlobal("navigator", { clipboard: { write: vi.fn() } });
    vi.stubGlobal("ClipboardItem", undefined);
    expect(await writePngToClipboard(png())).toBe(false);
  });

  it("never leaves a failed drawing unhandled", async () => {
    vi.stubGlobal("navigator", {});
    const failed = Promise.reject(new Error("nothing to draw"));
    expect(await writePngToClipboard(failed)).toBe(false);
  });
});

describe("editable selection clipboard matching", () => {
  it("matches re-encoded PNG pixels and rejects a different image", async () => {
    const { isOwnClipboardPng, copySelectionPngToSystemClipboard } =
      await import("../../src/view/picture-clipboard");
    const selection = clipboard;
    const original = new Blob(["original"], { type: "image/png" });
    const reencoded = new Blob(["re-encoded with a different byte length"], { type: "image/png" });
    const pixels = new Uint8ClampedArray([40, 80, 120, 255]);
    vi.mocked(decodeToCanvas).mockImplementation(async () => ({
      canvas: {
        width: 1,
        height: 1,
        getContext: () => ({ getImageData: () => ({ data: pixels }) }),
      } as unknown as HTMLCanvasElement,
      naturalWidth: 1,
      naturalHeight: 1,
    }));

    selection.put(
      {
        strokes: [{ id: "s1", tool: "pen", color: "#000000", size: 1, pts: [0, 0, 0.5] }],
        images: [],
        textBoxes: [],
      },
      { minX: 0, minY: 0, maxX: 1, maxY: 1 },
    );
    vi.stubGlobal("ClipboardItem", FakeClipboardItem);
    vi.stubGlobal("navigator", {
      clipboard: {
        write: async ([item]: FakeClipboardItem[]) => {
          await item.items["image/png"];
        },
      },
    });
    copySelectionPngToSystemClipboard(selection, selection.version, async () => original);
    await vi.waitFor(() => expect(selection.ownPngFingerprint).toBeTruthy());
    expect(selection.leftSinceCopy).toBe(false);
    expect(original.size).not.toBe(reencoded.size);
    expect(await isOwnClipboardPng(selection, reencoded, true)).toBe(true);
    pixels[0] = 41;
    expect(await isOwnClipboardPng(selection, reencoded, true)).toBe(false);
  });
});

/**
 * `src/view/embed-inline-editor.ts` (`wireResizeHandle`): dragging the bottom
 * resize handle smoothly updates only the stage container's height per frame
 * and defers the expensive canvas reallocation/re-render until pointer release.
 */

import { describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => import("./fake-obsidian"));
const { EmbedInlineEditor } = await import("../../src/view/embed-inline-editor");

type Handler = (e: Partial<PointerEvent>) => void;

describe("EmbedInlineEditor bottom resize handle", () => {
  it("updates only stageEl height during pointermove and commits refreshInlinePage once on pointerup", () => {
    const listeners = new Map<string, Handler>();
    const rafQueue: Array<() => void> = [];
    const stageStyles: Array<Record<string, string>> = [];
    const classes = new Set<string>();
    const surfaceStyles: Array<Record<string, string>> = [];

    const handle = {
      ownerDocument: {
        defaultView: {
          requestAnimationFrame: (cb: () => void) => {
            rafQueue.push(cb);
            return rafQueue.length;
          },
          cancelAnimationFrame: vi.fn(),
        },
      },
      addEventListener: (type: string, fn: Handler) => listeners.set(type, fn),
      setPointerCapture: vi.fn(),
      hasPointerCapture: vi.fn(() => true),
      releasePointerCapture: vi.fn(),
    };

    const fauxRemove = vi.fn();
    const fauxCanvas = {
      width: 0,
      height: 0,
      setAttribute: vi.fn(),
      setCssStyles: vi.fn(),
      getContext: vi.fn(() => null),
      remove: fauxRemove,
    };

    const stageEl = {
      clientWidth: 600,
      ownerDocument: { defaultView: { innerHeight: 900, devicePixelRatio: 2 } },
      createEl: vi.fn(() => fauxCanvas),
      setCssStyles: vi.fn((s: Record<string, string>) => stageStyles.push(s)),
      addClass: vi.fn((c: string) => classes.add(c)),
      removeClass: vi.fn((c: string) => classes.delete(c)),
      querySelector: vi.fn(() => ({
        setCssStyles: vi.fn((s: Record<string, string>) => surfaceStyles.push(s)),
      })),
    };

    const page = {
      id: "p1",
      geometry: { width: 600, height: 300 },
      backdrop: { kind: "blank", paperColor: "transparent" },
      strokes: [],
      images: [],
      textBoxes: [],
    };
    const refreshInlinePage = vi.fn();
    const scheduleSave = vi.fn();

    const editor = Object.create(EmbedInlineEditor.prototype) as Record<string, unknown>;
    editor.doc = { pages: [page] };
    editor.stageEl = stageEl;
    editor.surface = { refreshInlinePage };
    editor.req = {
      slotEl: {
        clientWidth: 600,
        setCssStyles: vi.fn(),
        toggleClass: vi.fn(),
      },
    };
    editor.closed = false;
    editor.revision = 0;
    editor.scheduleSave = scheduleSave;

    (editor as { wireResizeHandle(h: unknown): void }).wireResizeHandle(handle);

    const preventDefault = vi.fn();
    const stopPropagation = vi.fn();
    listeners.get("pointerdown")?.({ pointerId: 1, clientY: 100, preventDefault, stopPropagation });
    expect(classes.has("is-resizing")).toBe(true);
    expect(
      (editor.req as { slotEl: { setCssStyles: ReturnType<typeof vi.fn> } }).slotEl.setCssStyles,
    ).toHaveBeenCalledWith({ aspectRatio: "" });
    expect(stageEl.createEl).toHaveBeenCalledTimes(1);
    expect(fauxCanvas.setCssStyles).toHaveBeenCalledWith(
      expect.objectContaining({ position: "absolute", top: "300px" }),
    );

    // Drag multiple moves before rAF fires: must coalesce and NEVER re-render canvas mid-drag.
    listeners.get("pointermove")?.({ pointerId: 1, clientY: 140, preventDefault });
    listeners.get("pointermove")?.({ pointerId: 1, clientY: 220, preventDefault });
    expect(rafQueue).toHaveLength(1);
    expect(refreshInlinePage).not.toHaveBeenCalled();
    expect(surfaceStyles).toHaveLength(0);
    expect(page.geometry.height).toBe(300);

    // Flush animation frame: only stageEl height updates.
    rafQueue.shift()?.();
    expect(stageStyles.at(-1)).toEqual({ height: "420px" });
    expect(surfaceStyles).toHaveLength(0);
    expect(refreshInlinePage).not.toHaveBeenCalled();

    // Release pointer: commits height, syncs surfaceEl, and re-renders canvas exactly ONCE.
    listeners.get("pointerup")?.({ pointerId: 1 });
    expect(classes.has("is-resizing")).toBe(false);
    expect(page.geometry.height).toBe(420);
    expect(surfaceStyles).toEqual([{ height: "420px" }]);
    expect(refreshInlinePage).toHaveBeenCalledTimes(1);
    expect(refreshInlinePage).toHaveBeenCalledWith("p1");
    expect(scheduleSave).toHaveBeenCalledTimes(1);
    expect(fauxRemove).toHaveBeenCalledTimes(1);
  });
});

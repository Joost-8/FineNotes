/**
 * An undo or redo names the step in the readout pill, as Procreate's notice
 * does ("Undid: Change shape style"), however it was asked for: the bar's
 * buttons, a shortcut, or a two- or three-finger double tap.
 */

import { describe, expect, it, vi } from "vitest";
import { emptyDocument } from "../../src/model/document";
import { History } from "../../src/model/history";
import { AddStrokeToPage } from "../../src/model/page-commands";
import { StrokeIndex } from "../../src/view/stroke-index";
vi.mock("obsidian", () => import("./fake-obsidian"));
const { InkSurface } = await import("../../src/view/ink-surface");

type Fake = Record<string, unknown> & { flashReadout: ReturnType<typeof vi.fn> };
const run = (obj: Fake, method: string, ...args: unknown[]): unknown =>
  (obj[method] as (...args: unknown[]) => unknown).apply(obj, args);

function surface(undone: { label: string } | null, redone: { label: string } | null): Fake {
  return Object.assign(Object.create(InkSurface.prototype), {
    doc: { pages: [] },
    history: {
      undo: () => undone,
      redo: () => redone,
      canUndo: () => undone !== null,
      canRedo: () => redone !== null,
    },
    callbacks: {},
    strokeIndex: new StrokeIndex(),
    renderer: null,
    endCrop: vi.fn(),
    cancelImageDrag: vi.fn(),
    cancelGroupDrag: vi.fn(),
    readingPlace: vi.fn(),
    dropSelection: vi.fn(),
    layoutStale: () => false,
    renderAll: vi.fn(),
    reportTextEditing: vi.fn(),
    refreshTypedText: vi.fn(),
    changed: vi.fn(),
    revealChange: vi.fn(),
    flashReadout: vi.fn(),
  }) as Fake;
}

describe("the undo notice", () => {
  it("updates pen hits and invalidates the renderer before each redraw", () => {
    const s = surface(null, null);
    const doc = emptyDocument();
    const history = new History();
    const page = doc.pages[0];
    const stroke = { id: "s", tool: "pen" as const, color: "#000", size: 3, pts: [10, 10, 1] };
    history.push(doc, new AddStrokeToPage(page.id, stroke));
    const strokeIndex = new StrokeIndex();
    strokeIndex.rebuild(doc.pages);
    const invalidateAll = vi.fn();
    const renderAll = vi.fn(() => strokeIndex.near(page.id, 10, 10, 1).has(stroke.id));
    Object.assign(s, { doc, history, strokeIndex, renderer: { invalidateAll }, renderAll });
    run(s, "undo");
    run(s, "redo");
    expect(renderAll.mock.results.map((result) => result.value)).toEqual([false, true]);
    expect(invalidateAll).toHaveBeenCalledTimes(2);
    for (const i of [0, 1]) {
      expect(invalidateAll.mock.invocationCallOrder[i]).toBeLessThan(
        renderAll.mock.invocationCallOrder[i],
      );
    }
  });

  it("names the step undone and the step redone", () => {
    const s = surface({ label: "Change shape style" }, { label: "Add page" });
    run(s, "undo");
    expect(s.flashReadout).toHaveBeenLastCalledWith(
      "Undid: Change shape style",
      expect.any(Number),
    );
    run(s, "redo");
    expect(s.flashReadout).toHaveBeenLastCalledWith("Redid: Add page", expect.any(Number));
  });

  it("says nothing when there was nothing to undo", () => {
    const s = surface(null, null);
    run(s, "undo");
    expect(s.flashReadout).not.toHaveBeenCalled();
  });

  it("names the step for a finger double tap too, once", () => {
    const s = surface({ label: "Erase" }, null);
    run(s, "multiTap", 2, 2);
    expect(s.flashReadout).toHaveBeenCalledTimes(1);
    expect(s.flashReadout).toHaveBeenCalledWith("Undid: Erase", expect.any(Number));
    run(s, "multiTap", 3, 2);
    expect(s.flashReadout).toHaveBeenLastCalledWith("Nothing to redo");
  });

  it("a tap set to a tool takes it, names it, and goes back on the next one (#522)", () => {
    const s = surface(null, null);
    const setTool = vi.fn((tool: string) => {
      s.toolBefore = (s.toolState as { tool: string }).tool;
      (s.toolState as { tool: string }).tool = tool;
    });
    let locked = false;
    let off = "";
    Object.assign(s, {
      toolState: { tool: "text" },
      toolBefore: null,
      drawingTool: "pen",
      setTool,
      callbacks: {
        fingerTaps: () => ({ once: "eraser", twice: "undo" }),
        isLocked: () => locked,
        toolOff: (tool: string) => tool === off,
      },
    });
    run(s, "multiTap", 2, 1);
    expect(s.toolState).toEqual({ tool: "eraser" });
    expect(s.flashReadout).toHaveBeenLastCalledWith("Eraser");
    run(s, "multiTap", 2, 1);
    expect(s.toolState).toEqual({ tool: "text" });
    run(s, "multiTap", 2, 2);
    expect(s.flashReadout).toHaveBeenLastCalledWith("Nothing to undo");
    // Not on the bar: it says so. The tool before gone from it: back to the pen.
    off = "eraser";
    run(s, "multiTap", 2, 1);
    expect(s.flashReadout).toHaveBeenLastCalledWith("Eraser is not on the toolbar here");
    expect(setTool).toHaveBeenCalledTimes(2);
    off = "text";
    Object.assign(s, { toolState: { tool: "eraser" }, toolBefore: "text" });
    run(s, "multiTap", 2, 1);
    expect(s.toolState).toEqual({ tool: "pen" });
    locked = true;
    run(s, "multiTap", 2, 1);
    expect(setTool).toHaveBeenCalledTimes(3);
  });

  it("a one-finger double tap does what is chosen, and fits the page unless one is (#522)", () => {
    const s = surface(null, null);
    let action: string | undefined;
    let on: boolean | null = true;
    let pen: number | null = null;
    const zoom = vi.fn();
    Object.assign(s, {
      pageLayout: { boxes: [] },
      zoomOnDoubleTap: zoom,
      lastPen: () => pen,
      lastPenAt: () => pen,
      callbacks: {
        oneFingerDoubleTap: () => action,
        toggleStylusOnly: () => on,
        isLocked: () => true,
      },
    });
    const twice = (): void => {
      s.plainTap = { x: 5, y: 5, t: performance.now() - 200 };
      run(s, "onFingerTap", 10, 10);
      expect(s.plainTap).toBeNull();
    };
    twice();
    expect(zoom).toHaveBeenCalledWith(10, 10);
    // Read-only holds back what changes the notebook, not the mode.
    action = "undo";
    twice();
    expect(s.flashReadout).not.toHaveBeenCalled();
    action = "stylus";
    twice();
    expect(s.flashReadout).toHaveBeenLastCalledWith("Stylus only: on");
    on = false;
    twice();
    expect(s.flashReadout).toHaveBeenLastCalledWith("Stylus only: off");
    on = null;
    twice();
    expect(s.flashReadout).toHaveBeenLastCalledWith("Stylus only is not on the toolbar here");
    // A palm's bump, or the hand settling after the pen, changes nothing.
    s.plainTap = { x: 5, y: 5, t: performance.now() - 200 };
    run(s, "onFingerTap", 10, 10, 120);
    pen = performance.now();
    twice();
    expect(s.flashReadout).toHaveBeenCalledTimes(3);
    expect(zoom).toHaveBeenCalledTimes(1);
  });
});

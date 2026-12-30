/**
 * `src/view/ink-surface.ts` — characterisation of the parts of the surface
 * that can run without a DOM: the keyboard shortcuts, the pointer lines of
 * the diagnostics HUD, stroke ids and the per-page stroke index behind the
 * eraser, and the wait for a pane that has no size yet.
 *
 * There is no DOM in this suite, so each test builds a surface from the
 * class's prototype and gives it only the state the code under test reads;
 * collaborators it would call (undo, the action bar, the scroller…) are
 * recorders. The adapters at the top of each section are the only place
 * that knows how the surface keeps that state.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { BoardLayers } from "../../src/model/board-layers";
import type { PointerDebugRecord } from "../../src/input/pointer-controller";
import { type InkRun, type InkTracer, inkRuns, penOptions } from "../../src/ink/freehand";
import { PenPrediction } from "../../src/ink/predicted-tail";
import { StrokeBuilder } from "../../src/ink/stroke-builder";
import { ALL_INK, eraserFilterOf } from "../../src/ink/stroke-eraser";
import { PairRoom } from "../../src/canvas/page-pairs";
import { WHEEL_PULL_REST, layoutPages } from "../../src/canvas/page-layout";
import { History } from "../../src/model/history";
import { type ShortcutTable, shortcutTable, withShortcut } from "../../src/model/shortcut-bindings";
import {
  type InkDocument,
  type Page,
  type Stroke,
  blankPage,
  strokeBounds,
} from "../../src/model/document";
import { IdSequence, highestIdNumber, strokeIdsOf } from "../../src/view/id-sequence";
import { PointerHud } from "../../src/view/pointer-hud";
import { InkLatency } from "../../src/view/ink-latency";
import { StrokeIndex } from "../../src/view/stroke-index";
import { SizeWait } from "../../src/view/surface-size";
import { ScribblePreviewGate } from "../../src/ink/scribble-preview";
import { CommandKeyWatch } from "../../src/input/command-key";
import { PenKeys } from "../../src/input/pen-keys";
import { makeTable } from "../../src/model/table";
import { type SelectionAction, barItems, menuLayout } from "../../src/view/selection-bar-model";
import { EINK_TRAITS, NORMAL_TRAITS } from "../../src/devices/profile";
import { LassoRejoinGate, REJOIN_MS } from "../../src/input/lasso-rejoin";

/** Notices shown, newest last. */
const notices = vi.hoisted((): string[] => []);

vi.mock("obsidian", () => ({
  Notice: class {
    constructor(message: string) {
      notices.push(message);
    }
  },
  Platform: {},
  setIcon: () => {},
}));

const { InkSurface, shouldSnapStroke } = await import("../../src/view/ink-surface");

/** The number new stroke ids count on from. */
const maxStrokeId = (doc: InkDocument): number => highestIdNumber(strokeIdsOf(doc), "s");

type State = Record<string, unknown>;

describe("freehand snapping modes", () => {
  it("never snaps when disabled", () => {
    expect(shouldSnapStroke("disabled", false)).toBe(false);
    expect(shouldSnapStroke("disabled", true)).toBe(false);
  });

  it("snaps only after a hold in hold mode", () => {
    expect(shouldSnapStroke("hold", false)).toBe(false);
    expect(shouldSnapStroke("hold", true)).toBe(true);
  });

  it("snaps on release and after a hold in automatic mode", () => {
    expect(shouldSnapStroke("auto", false)).toBe(true);
    expect(shouldSnapStroke("auto", true)).toBe(true);
  });
});

/**
 * A surface with the class's methods and only the given state, besides the
 * key watch every surface is made with (no Cmd or Ctrl seen yet).
 */
function surfaceWith(state: State): State {
  const made = {
    pageLayout: layoutPages([]),
    pairRoom: new PairRoom(),
    commandKeys: new CommandKeyWatch(),
    penKeys: new PenKeys(),
    boardLayers: new BoardLayers(),
    comments: { close: () => undefined, moved: () => undefined, sync: () => undefined },
    slideDots: { sync: () => undefined },
    arrivingMarks: { sync: () => undefined },
  };
  return Object.assign(Object.create(InkSurface.prototype) as object, made, state) as State;
}

/** Run one of the surface's own methods (private ones too) on `surface`. */
function run<T = unknown>(surface: State, method: string, ...args: unknown[]): T {
  const fn = (InkSurface.prototype as unknown as Record<string, (...a: unknown[]) => T>)[method];
  return fn.apply(surface, args);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("wheel zoom", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function wheelPane(zoom = 2) {
    vi.useFakeTimers();
    vi.stubGlobal("window", {
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
    });
    const applyZoom = vi.fn((next: number) => {
      surface.userZoom = next;
    });
    const scrollBy = vi.fn();
    const frame = vi.fn();
    const surface = surfaceWith({
      userZoom: zoom,
      minZoom: 0.8,
      cssH: 800,
      wheelZoomTimer: 0,
      surfaceEl: { getBoundingClientRect: vi.fn(() => ({ left: 0, top: 0 })) },
      syncZoomOverlays: vi.fn(),
      direction: "vertical",
      applyZoom,
      scroller: { bounds: { maxY: 200 }, scrollBy },
      wheelPull: WHEEL_PULL_REST,
      flashChrome: vi.fn(),
      requestFrame: frame,
    });
    function wheel(flags: Partial<WheelEvent> = {}) {
      const event = {
        deltaX: 0,
        deltaY: -120,
        deltaMode: 0,
        ctrlKey: true,
        metaKey: false,
        shiftKey: false,
        clientX: 417,
        clientY: 287,
        preventDefault: vi.fn(),
        ...flags,
      };
      run(surface, "onWheel", event);
      return event;
    }
    return { surface, applyZoom, scrollBy, frame, wheel };
  }

  it.each([0, 1, 2])(
    "normalizes delta mode %s before bounding zoom, anchored to the pointer",
    (mode) => {
      const p = wheelPane();
      const event = p.wheel({ deltaMode: mode, deltaY: mode === 0 ? -120 : -3 });
      expect(event.preventDefault).toHaveBeenCalledOnce();
      expect(p.applyZoom).toHaveBeenLastCalledWith(2 * 1.15, 417, 287);
      expect(p.scrollBy).not.toHaveBeenCalled();
      p.wheel({ deltaMode: mode, deltaY: mode === 0 ? 120 : 3 });
      expect(p.surface.userZoom).toBeCloseTo(2, 12);
    },
  );

  it("uses the same gentle step for Cmd and preserves small trackpad deltas", () => {
    const p = wheelPane();
    p.wheel({ ctrlKey: false, metaKey: true });
    expect(p.surface.userZoom).toBeCloseTo(2 * 1.15, 12);
    p.wheel({ deltaY: -2.5 });
    expect(p.surface.userZoom).toBeCloseTo(2 * 1.15 * Math.exp(0.025), 12);
  });

  it("retains the existing minimum and maximum through many wheel steps", () => {
    const p = wheelPane(0.8);
    p.wheel();
    expect(p.surface.userZoom).toBeCloseTo(0.8 * 1.15, 12);
    for (let i = 0; i < 50; i++) p.wheel();
    expect(p.surface.userZoom).toBe(8);
    p.wheel({ deltaY: 120 });
    expect(p.surface.userZoom).toBeCloseTo(8 / 1.15, 12);
    for (let i = 0; i < 50; i++) p.wheel({ deltaY: 120 });
    expect(p.surface.userZoom).toBe(0.8);
  });

  it("waits until 160 ms after the last wheel event before settling detail", () => {
    const p = wheelPane();
    p.wheel();
    vi.advanceTimersByTime(100);
    p.wheel();
    vi.advanceTimersByTime(159);
    expect(p.frame).not.toHaveBeenCalled();
    expect(p.surface.wheelZoomTimer).not.toBe(0);
    expect(p.surface.syncZoomOverlays).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(p.frame).toHaveBeenCalledOnce();
    expect(p.surface.wheelZoomTimer).toBe(0);
    expect(p.surface.syncZoomOverlays).toHaveBeenCalledOnce();
    expect(p.surface.wheelZoomRect).toBeNull();
  });

  it.each([0, 1, 2])("leaves ordinary scrolling unchanged for delta mode %s", (mode) => {
    const p = wheelPane();
    p.wheel({ ctrlKey: false, deltaMode: mode, deltaX: 2, deltaY: 3 });
    const unit = mode === 0 ? 1 : mode === 1 ? 16 : 800;
    expect(p.scrollBy).toHaveBeenCalledWith(2 * unit, 3 * unit);
    expect(p.applyZoom).not.toHaveBeenCalled();
  });
});

// --- Documents -------------------------------------------------------------------

/** A straight stroke from (x0, y) to (x1, y), three samples. */
function line(id: string, x0: number, x1: number, y: number, tool: Stroke["tool"] = "pen"): Stroke {
  const mid = (x0 + x1) / 2;
  return { id, color: "#000000", size: 2, tool, pts: [x0, y, 0.5, mid, y, 0.5, x1, y, 0.5] };
}

function page(id: string, strokes: Stroke[]): Page {
  const p = blankPage(id);
  p.strokes = strokes;
  return p;
}

function documentOf(...pages: Page[]): InkDocument {
  return { version: 3, view: { scrollY: 0, zoom: 1 }, pages } as unknown as InkDocument;
}

/** Where page `index` sits in layout space; only `index` and `id` matter here. */
function boxOf(doc: InkDocument, index: number): State {
  const p = doc.pages[index];
  return {
    index,
    id: p.id,
    x: 0,
    y: index * 2000,
    width: p.geometry.width,
    height: p.geometry.height,
  };
}

// --- Stroke ids ------------------------------------------------------------------

describe("stroke ids", () => {
  it("seeds from the highest s<N> id, not from the number of strokes", () => {
    const doc = documentOf(
      page("p1", [line("s1", 0, 10, 0), line("s10", 0, 10, 20)]),
      page("p2", [line("s4", 0, 10, 0)]),
    );
    expect(maxStrokeId(doc)).toBe(10);
  });

  it("is 0 for a document without strokes", () => {
    expect(maxStrokeId(documentOf(page("p1", [])))).toBe(0);
  });

  it("ignores ids that are not s followed by digits", () => {
    const doc = documentOf(
      page("p1", [
        line("x99", 0, 10, 0),
        line("s", 0, 10, 0),
        line("S50", 0, 10, 0),
        line("s12a", 0, 10, 0),
        line("s-40", 0, 10, 0),
        line("t70", 0, 10, 0),
        line("s3", 0, 10, 0),
      ]),
    );
    expect(maxStrokeId(doc)).toBe(3);
  });

  it("reads leading zeros as the number they spell", () => {
    expect(maxStrokeId(documentOf(page("p1", [line("s007", 0, 10, 0)])))).toBe(7);
  });
});

// --- Keyboard --------------------------------------------------------------------

interface Mods {
  meta?: boolean;
  ctrl?: boolean;
  shift?: boolean;
  alt?: boolean;
}

/** What is on screen when the key goes down. */
interface KeyScene {
  cropping?: boolean;
  editingText?: boolean;
  menuOpen?: boolean;
  imageSelected?: boolean;
  groupSelected?: boolean;
  pressMenu?: boolean;
  /** Pages run across… */
  row?: boolean;
  /** …and the page fits the pane top to bottom. */
  rowFits?: boolean;
  /** Cmd/Ctrl + the key is taken by the clipboard. */
  clipboardTakes?: boolean;
}

interface Pressed {
  taken: boolean;
  prevented: boolean;
  calls: string[];
}

function press(
  key: string,
  mods: Mods = {},
  scene: KeyScene = {},
  target: unknown = null,
): Pressed {
  const calls: string[] = [];
  const record =
    (name: string) =>
    (...args: unknown[]): void => {
      calls.push(args.length > 0 ? `${name}(${args.map(String).join(",")})` : name);
    };
  const surface = surfaceWith({
    toolState: { tool: "pen" },
    cropping: scene.cropping ? {} : null,
    pressMenu: scene.pressMenu ? {} : null,
    direction: scene.row ? "horizontal" : "vertical",
    scroller: { bounds: { minX: 0, minY: 0, maxX: 0, maxY: scene.rowFits ? 0 : 400 } },
    actionBar: { isMenuOpen: scene.menuOpen === true, closeMenu: record("closeMenu") },
    callbacks: { onChange: () => {}, onToolChange: record("onToolChange") },
    editingTextView: () => (scene.editingText ? {} : null),
    clipboardKey: (event: KeyboardEvent) => {
      calls.push(`clipboard(${event.key})`);
      return scene.clipboardTakes === true;
    },
    liveImageSelection: () => (scene.imageSelected ? {} : null),
    liveSelection: () => (scene.groupSelected ? {} : null),
    undo: record("undo"),
    redo: record("redo"),
    endCrop: record("endCrop"),
    deleteSelectedImage: record("deleteSelectedImage"),
    deselectImage: record("deselectImage"),
    deleteSelection: record("deleteSelection"),
    clearSelection: record("clearSelection"),
    nextPage: record("nextPage"),
    previousPage: record("previousPage"),
    scrollStep: record("scrollStep"),
    setTool: record("setTool"),
    setHand: record("setHand"),
  });
  let prevented = false;
  const event = {
    key,
    metaKey: mods.meta === true,
    ctrlKey: mods.ctrl === true,
    shiftKey: mods.shift === true,
    altKey: mods.alt === true,
    target,
    preventDefault: () => {
      prevented = true;
    },
  };
  const taken = run<boolean>(surface, "handleKeyDown", event);
  return { taken, prevented, calls };
}

const TAKEN = { taken: true, prevented: true };
const TAKEN_QUIETLY = { taken: true, prevented: false };
const PASSED = { taken: false, prevented: false, calls: [] };

describe("handleKeyDown", () => {
  it("undoes with Cmd+Z or Ctrl+Z and redoes with Shift added", () => {
    expect(press("z", { meta: true })).toEqual({ ...TAKEN, calls: ["undo"] });
    expect(press("z", { ctrl: true })).toEqual({ ...TAKEN, calls: ["undo"] });
    expect(press("y", { ctrl: true })).toEqual({ ...TAKEN, calls: ["redo"] });
    expect(press("Z", { meta: true, shift: true })).toEqual({ ...TAKEN, calls: ["redo"] });
    expect(press("Z", { ctrl: true, shift: true })).toEqual({ ...TAKEN, calls: ["redo"] });
  });

  it("undoes even with a selection, a menu or a crop open", () => {
    const busy = { cropping: true, menuOpen: true, imageSelected: true, groupSelected: true };
    expect(press("z", { meta: true }, busy)).toEqual({ ...TAKEN, calls: ["undo"] });
  });

  it("leaves every key alone while a field has the focus", () => {
    expect(press("z", { meta: true }, {}, { tagName: "TEXTAREA" })).toEqual(PASSED);
    expect(press("p", {}, {}, { tagName: "INPUT" })).toEqual(PASSED);
    expect(press("Delete", {}, { groupSelected: true }, { tagName: "SELECT" })).toEqual(PASSED);
    expect(press("e", {}, {}, { tagName: "DIV", isContentEditable: true })).toEqual(PASSED);
  });

  it("does not mistake a plain element for a field", () => {
    expect(press("p", {}, {}, { tagName: "DIV", isContentEditable: false })).toEqual({
      ...TAKEN_QUIETLY,
      calls: ["setTool(pen)", "onToolChange(pen)"],
    });
  });

  it("switches tools with their letters, either case", () => {
    const tools: Array<[string, string]> = [
      ["p", "pen"],
      ["h", "highlighter"],
      ["e", "eraser"],
      ["v", "select"],
      ["s", "shape"],
      ["t", "text"],
      ["P", "pen"],
      ["E", "eraser"],
    ];
    for (const [key, tool] of tools) {
      expect(press(key)).toEqual({
        ...TAKEN_QUIETLY,
        calls: [`setTool(${tool})`, `onToolChange(${tool})`],
      });
    }
  });

  it("puts the pen and the highlighter in hand the pen row's way (FineNotes#226)", () => {
    const calls: string[] = [];
    const surface = surfaceWith({
      toolState: { tool: "pen" },
      cropping: null,
      pressMenu: null,
      actionBar: { isMenuOpen: false },
      callbacks: {
        onToolChange: (tool: string) => calls.push(`onToolChange(${tool})`),
        onPenShortcut: (tool: string) => {
          calls.push(`onPenShortcut(${tool})`);
          return true;
        },
      },
      editingTextView: () => null,
      clipboardKey: () => false,
      liveImageSelection: () => null,
      liveSelection: () => null,
      setTool: (tool: string) => calls.push(`setTool(${tool})`),
    });
    const key = (k: string) =>
      run(surface, "handleKeyDown", {
        key: k,
        code: `Key${k.toUpperCase()}`,
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        target: null,
        preventDefault: () => {},
      });
    key("h");
    key("p");
    key("e");
    expect(calls).toEqual([
      "onPenShortcut(highlighter)",
      "onPenShortcut(pen)",
      "setTool(eraser)",
      "onToolChange(eraser)",
    ]);
    // Each press is noted for the diagnostics.
    expect((surface.keyLogged as { report(): unknown }).report()).toEqual({
      seen: 3,
      verdicts: { taken: 3 },
      recent: ["h:taken", "p:taken", "e:taken"],
    });
  });

  it("notes a key typed into a field without naming it (FineNotes#226)", () => {
    const surface = surfaceWith({ callbacks: {} });
    run(surface, "handleKeyDown", { key: "a", code: "KeyA", target: { tagName: "INPUT" } });
    expect((surface.keyLogged as { report(): unknown }).report()).toEqual({
      seen: 1,
      verdicts: { field: 1 },
      recent: [":field"],
    });
  });

  it("ignores tool letters with Alt, and offers them to the clipboard with Cmd", () => {
    expect(press("p", { alt: true })).toEqual(PASSED);
    expect(press("p", { meta: true })).toEqual({
      taken: false,
      prevented: false,
      calls: ["clipboard(p)"],
    });
    expect(press("p", { ctrl: true, alt: true })).toEqual(PASSED);
  });

  it("passes keys it has no use for", () => {
    for (const key of ["x", "Tab", "Enter", "9", "Home", "Escape", "Delete"]) {
      expect(press(key)).toEqual(PASSED);
    }
  });

  it("holds the hand with space, except on a button or in a text box (FineNotes#7)", () => {
    expect(press(" ")).toEqual({ ...TAKEN, calls: ["setHand(true)"] });
    expect(press(" ", {}, { editingText: true })).toEqual(PASSED);
    const button = { closest: (selector: string) => (selector.includes("button") ? {} : null) };
    expect(press(" ", {}, {}, button)).toEqual(PASSED);
  });

  it("lets go of the hand when space comes up, and only then", () => {
    const classes = new Set<string>();
    const scrollEl = {
      toggleClass: (name: string, on: boolean) => (on ? classes.add(name) : classes.delete(name)),
      addClass: (name: string) => classes.add(name),
      removeClass: (name: string) => classes.delete(name),
    };
    const surface = surfaceWith({ handHeld: false, scrollEl });
    run(surface, "setHand", true);
    expect(classes.has("is-hand")).toBe(true);
    run(surface, "handleKeyUp", { key: "x" });
    expect(surface.handHeld).toBe(true);
    classes.add("is-hand-dragging");
    run(surface, "handleKeyUp", { key: " " });
    expect(surface.handHeld).toBe(false);
    expect([...classes]).toEqual([]);
  });

  it("in crop mode: Enter keeps the crop, Escape drops it, Delete does nothing", () => {
    const crop = { cropping: true, imageSelected: true };
    expect(press("Enter", {}, crop)).toEqual({ ...TAKEN, calls: ["endCrop(true)"] });
    expect(press("Escape", {}, crop)).toEqual({ ...TAKEN, calls: ["endCrop(false)"] });
    expect(press("Delete", {}, crop)).toEqual({ ...TAKEN_QUIETLY, calls: [] });
    expect(press("Backspace", {}, crop)).toEqual({ ...TAKEN_QUIETLY, calls: [] });
  });

  it("in crop mode still takes other keys the usual way", () => {
    expect(press("p", {}, { cropping: true })).toEqual({
      ...TAKEN_QUIETLY,
      calls: ["setTool(pen)", "onToolChange(pen)"],
    });
    expect(press("PageDown", {}, { cropping: true })).toEqual({ ...TAKEN, calls: ["nextPage"] });
  });

  it("offers Cmd/Ctrl + a key to the clipboard, unless Alt or Shift is held or text is edited", () => {
    expect(press("c", { meta: true }, { clipboardTakes: true })).toEqual({
      ...TAKEN_QUIETLY,
      calls: ["clipboard(c)"],
    });
    expect(press("v", { ctrl: true }, { clipboardTakes: true })).toEqual({
      ...TAKEN_QUIETLY,
      calls: ["clipboard(v)"],
    });
    expect(press("c", { meta: true, alt: true }, { clipboardTakes: true })).toEqual(PASSED);
    expect(press("c", { meta: true, shift: true }, { clipboardTakes: true })).toEqual(PASSED);
    expect(press("c", { meta: true }, { clipboardTakes: true, editingText: true })).toEqual(PASSED);
  });

  it("goes on past a clipboard that refused the key", () => {
    expect(press("c", { meta: true })).toEqual({
      taken: false,
      prevented: false,
      calls: ["clipboard(c)"],
    });
    expect(press("Delete", { meta: true }, { groupSelected: true })).toEqual({
      ...TAKEN,
      calls: ["clipboard(Delete)", "deleteSelection"],
    });
  });

  it("offers the clipboard its key while a crop is open (the clipboard refuses it there)", () => {
    expect(press("c", { meta: true }, { cropping: true })).toEqual({
      taken: false,
      prevented: false,
      calls: ["clipboard(c)"],
    });
  });

  it("closes the selection's menu with Escape before anything else", () => {
    const scene = { menuOpen: true, imageSelected: true, groupSelected: true, pressMenu: true };
    expect(press("Escape", {}, scene)).toEqual({ ...TAKEN_QUIETLY, calls: ["closeMenu"] });
  });

  it("deletes or lets go of a selected picture", () => {
    const image = { imageSelected: true, groupSelected: true };
    expect(press("Delete", {}, image)).toEqual({ ...TAKEN, calls: ["deleteSelectedImage"] });
    expect(press("Backspace", {}, image)).toEqual({ ...TAKEN, calls: ["deleteSelectedImage"] });
    expect(press("Escape", {}, image)).toEqual({ ...TAKEN_QUIETLY, calls: ["deselectImage"] });
  });

  it("deletes or lets go of a lasso selection", () => {
    const group = { groupSelected: true, pressMenu: true };
    expect(press("Delete", {}, group)).toEqual({ ...TAKEN, calls: ["deleteSelection"] });
    expect(press("Backspace", {}, group)).toEqual({ ...TAKEN, calls: ["deleteSelection"] });
    expect(press("Escape", {}, group)).toEqual({ ...TAKEN_QUIETLY, calls: ["clearSelection"] });
  });

  it("closes a tap-and-hold bar with Escape, and leaves Delete alone there", () => {
    expect(press("Escape", {}, { pressMenu: true })).toEqual({
      ...TAKEN_QUIETLY,
      calls: ["clearSelection"],
    });
    expect(press("Delete", {}, { pressMenu: true })).toEqual(PASSED);
  });

  it("turns pages with Page Down and Page Up, without modifiers", () => {
    expect(press("PageDown")).toEqual({ ...TAKEN, calls: ["nextPage"] });
    expect(press("PageUp")).toEqual({ ...TAKEN, calls: ["previousPage"] });
    expect(press("PageDown", { alt: true })).toEqual(PASSED);
    expect(press("PageUp", { meta: true })).toEqual({
      taken: false,
      prevented: false,
      calls: ["clipboard(PageUp)"],
    });
  });

  it("scrolls a step with the arrow keys", () => {
    expect(press("ArrowDown")).toEqual({ ...TAKEN, calls: ["scrollStep(150)"] });
    expect(press("ArrowUp")).toEqual({ ...TAKEN, calls: ["scrollStep(-150)"] });
    expect(press("ArrowDown", { alt: true })).toEqual(PASSED);
    // A row whose page is taller than the pane still has somewhere to scroll.
    expect(press("ArrowDown", {}, { row: true })).toEqual({ ...TAKEN, calls: ["scrollStep(150)"] });
  });

  it("turns the page with the arrow keys on a row that fits the pane", () => {
    const fits = { row: true, rowFits: true };
    expect(press("ArrowDown", {}, fits)).toEqual({ ...TAKEN, calls: ["nextPage"] });
    expect(press("ArrowUp", {}, fits)).toEqual({ ...TAKEN, calls: ["previousPage"] });
    // A column never turns, whatever its scroll range.
    expect(press("ArrowDown", {}, { rowFits: true })).toEqual({
      ...TAKEN,
      calls: ["scrollStep(150)"],
    });
  });

  it("turns the page with ← and →, in a row or a column (FineNotes#248)", () => {
    for (const scene of [{}, { row: true }, { row: true, rowFits: true }]) {
      expect(press("ArrowRight", {}, scene)).toEqual({ ...TAKEN, calls: ["nextPage"] });
      expect(press("ArrowLeft", {}, scene)).toEqual({ ...TAKEN, calls: ["previousPage"] });
    }
    expect(press("ArrowRight", { alt: true })).toEqual(PASSED);
  });
});

// --- The user's shortcut table ----------------------------------------------------

/** A key press on a surface that reads `table` instead of `keyOutcome`. */
function tablePress(key: string, mods: Mods, table: ShortcutTable) {
  const calls: string[] = [];
  const record =
    (name: string) =>
    (...args: unknown[]): void => {
      calls.push(args.length > 0 ? `${name}(${args.map(String).join(",")})` : name);
    };
  const surface = surfaceWith({
    toolState: { tool: "pen" },
    callbacks: {
      onChange: () => {},
      onToolChange: record("onToolChange"),
      shortcuts: () => table,
      onShortcutAction: record("onShortcutAction"),
    },
    editingTextView: () => null,
    clipboardKey: () => false,
    liveImageSelection: () => null,
    liveSelection: () => null,
    undo: record("undo"),
    redo: record("redo"),
    deleteSelection: record("deleteSelection"),
    nextPage: record("nextPage"),
    previousPage: record("previousPage"),
    zoomIn: record("zoomIn"),
    zoomOut: record("zoomOut"),
    resetView: record("resetView"),
    paste: record("paste"),
    copySelection: record("copySelection"),
    hasSelection: () => true,
    setTool: record("setTool"),
    setHand: record("setHand"),
  });
  let prevented = false;
  const event = {
    key,
    metaKey: mods.meta === true,
    ctrlKey: mods.ctrl === true,
    shiftKey: mods.shift === true,
    altKey: mods.alt === true,
    target: null,
    preventDefault: () => {
      prevented = true;
    },
  };
  const taken = run<boolean>(surface, "handleKeyDown", event);
  return { taken, prevented, calls, surface };
}

const noKeys = { metaKey: false, ctrlKey: false, altKey: false, shiftKey: false };

const keyOf = (value: string, ...mods: Array<"Mod" | "Alt" | "Shift">) => ({
  type: "key" as const,
  key: value,
  mods,
});

describe("the user's shortcut table", () => {
  it("runs a row's action from its recorded key", () => {
    const table = shortcutTable(withShortcut({}, "edit.undo", keyOf("u"), "press"));
    expect(tablePress("u", {}, table)).toMatchObject({
      taken: true,
      prevented: false,
      calls: ["undo"],
    });
    // The key Undo no longer uses is taken away, not handed to the built-in one.
    expect(tablePress("z", { meta: true }, table)).toMatchObject({
      taken: true,
      prevented: true,
      calls: [],
    });
  });

  it("switches a tool from a recorded key, as its letter did", () => {
    const table = shortcutTable(withShortcut({}, "tool.eraser", keyOf("k"), "press"));
    expect(tablePress("k", {}, table)).toMatchObject({
      taken: true,
      prevented: false,
      calls: ["setTool(eraser)", "onToolChange(eraser)"],
    });
    expect(tablePress("e", {}, table)).toMatchObject({ taken: true, prevented: true, calls: [] });
  });

  /**
   * A surface whose `setTool` really puts the tool in hand, so a test reads
   * what a press would then draw with: its gesture and its ink.
   */
  function holding(table: ShortcutTable) {
    const calls: string[] = [];
    const toolState = { tool: "pen", color: "#112233", shapeColor: "#ff0000" };
    const surface = surfaceWith({
      toolState,
      practice: null,
      pressing: false,
      pendingHeldTool: null,
      heldShortcut: null,
      pressTool: null,
      callbacks: {
        onChange: () => {},
        onToolChange: (tool: string) => calls.push(`onToolChange(${tool})`),
        shortcuts: () => table,
      },
      editingTextView: () => null,
      setTool: (tool: string) => {
        calls.push(`setTool(${tool})`);
        toolState.tool = tool;
      },
      setHand: (on: boolean) => calls.push(`setHand(${on})`),
    });
    const key = (type: "keydown" | "keyup", value: string, mods: Mods = {}) => {
      const event = {
        key: value,
        metaKey: mods.meta === true,
        ctrlKey: mods.ctrl === true,
        shiftKey: mods.shift === true,
        altKey: mods.alt === true,
        target: null,
        preventDefault: () => {},
      };
      if (type === "keydown") run(surface, "handleKeyDown", event);
      else run(surface, "handleKeyUp", event);
    };
    return { surface, toolState, calls, key };
  }

  it("holds the highlighter: its gesture and its ink while the key is down, the pen after", () => {
    const { surface, toolState, calls, key } = holding(
      shortcutTable(withShortcut({}, "tool.highlighter", keyOf("r"), "hold")),
    );
    key("keydown", "r");
    expect(toolState.tool).toBe("highlighter");
    expect(run(surface, "gestureTool")).toBe("highlighter");
    // The stroke a press now commits is highlighter ink, not the pen's.
    expect(run<{ tool: string }>(surface, "currentStyle").tool).toBe("highlighter");
    key("keydown", "r"); // the key repeating changes nothing
    key("keyup", "r");
    expect(toolState.tool).toBe("pen");
    expect(run<{ tool: string }>(surface, "currentStyle").tool).toBe("pen");
    expect(calls).toEqual([
      "setTool(highlighter)",
      "onToolChange(highlighter)",
      "setTool(pen)",
      "onToolChange(pen)",
    ]);
  });

  it("holds Space's hand with the Hand off the bar, and not a hidden eraser", () => {
    const table = shortcutTable(withShortcut({}, "tool.eraser", keyOf("r"), "hold"));
    const { surface, toolState, calls, key } = holding(table);
    surface.callbacks = {
      ...(surface.callbacks as object),
      toolOff: (tool: string) => tool === "pan" || tool === "eraser",
    };
    key("keydown", " ");
    expect(calls).toEqual(["setHand(true)"]);
    key("keyup", " ");
    expect(calls.at(-1)).toBe("setHand(false)");
    key("keydown", "r");
    expect(toolState.tool).toBe("pen");
    expect(surface.heldShortcut).toBeNull();
  });

  it("holds Shapes with the Shape tool's own colour", () => {
    const { surface, key } = holding(
      shortcutTable(withShortcut({}, "tool.shape", keyOf("r"), "hold")),
    );
    key("keydown", "r");
    expect(run(surface, "gestureTool")).toBe("shape");
    expect(run(surface, "strokeColor")).toBe("#ff0000");
  });

  it("holds the eraser: a press erases, and the pen comes back on the key-up", () => {
    const { surface, toolState, key } = holding(
      shortcutTable(withShortcut({}, "tool.eraser", keyOf("r"), "hold")),
    );
    key("keydown", "r");
    expect(surface.heldShortcut).toEqual({
      key: "r",
      pointerId: null,
      bit: 0,
      mod: false,
      tool: "eraser",
      back: "pen",
    });
    expect(run(surface, "gestureTool")).toBe("eraser");
    key("keyup", "r");
    expect(surface.heldShortcut).toBeNull();
    expect(toolState.tool).toBe("pen");
  });

  it("waits for the pen to lift before switching either way", () => {
    const { surface, toolState, key } = holding(
      shortcutTable(withShortcut({}, "tool.highlighter", keyOf("r"), "hold")),
    );
    surface.pressing = true;
    key("keydown", "r");
    // The stroke under way stays the pen's to the end.
    expect(toolState.tool).toBe("pen");
    run(surface, "pressEnded");
    expect(toolState.tool).toBe("highlighter");
    surface.pressing = true;
    key("keyup", "r");
    expect(toolState.tool).toBe("highlighter");
    run(surface, "pressEnded");
    expect(toolState.tool).toBe("pen");
  });

  it("lets go of a tool held with Cmd when Cmd comes up, as Apple sends no other key-up", () => {
    const { surface, toolState, key } = holding(
      shortcutTable(withShortcut({}, "tool.select", keyOf("j", "Mod"), "hold")),
    );
    key("keydown", "j", { meta: true });
    expect(toolState.tool).toBe("select");
    key("keyup", "Meta");
    expect(surface.heldShortcut).toBeNull();
    expect(toolState.tool).toBe("pen");
  });

  it("keeps the tool already in hand when its own key is held", () => {
    const { surface, calls, key } = holding(
      shortcutTable(withShortcut({}, "tool.pen", keyOf("r"), "hold")),
    );
    key("keydown", "r");
    key("keyup", "r");
    expect(surface.heldShortcut).toBeNull();
    expect(calls).toEqual([]);
  });

  it("lets go of a held tool when the window loses focus", () => {
    const table = shortcutTable(withShortcut({}, "tool.pan", keyOf("k"), "hold"));
    const pressed = tablePress("k", {}, table);
    expect(pressed.calls).toEqual(["setHand(true)"]);
    run(pressed.surface, "releaseHeldShortcuts");
    expect(pressed.surface.heldShortcut).toBeNull();
    expect(pressed.calls).toEqual(["setHand(true)", "setHand(false)"]);
  });

  it("does nothing at all for two rows that share an input", () => {
    const table = shortcutTable(withShortcut({}, "edit.undo", keyOf("p"), "press"));
    // P is the pen's; W is the pen's other key. Both are paused together.
    expect(tablePress("p", {}, table)).toMatchObject({ taken: true, prevented: true, calls: [] });
    expect(tablePress("w", {}, table)).toMatchObject({ taken: true, prevented: true, calls: [] });
  });

  it("takes away the built-in keys of a row the user cleared", () => {
    const table = shortcutTable(withShortcut({}, "tool.pen", null, "press"));
    expect(tablePress("p", {}, table)).toMatchObject({ taken: true, prevented: true, calls: [] });
    expect(tablePress("w", {}, table)).toMatchObject({ taken: true, prevented: true, calls: [] });
  });

  it("lets a recorded context row act without the screen's Delete, Copy or Paste", () => {
    const table = shortcutTable(withShortcut({}, "edit.copy", keyOf("k", "Mod"), "press"));
    expect(tablePress("k", { meta: true }, table)).toMatchObject({
      taken: true,
      prevented: true,
      calls: ["copySelection"],
    });
  });

  it("leaves the pen's side button to its own setting, lending only what has a gesture", () => {
    const barrel = { pointerType: "pen", button: 2, buttons: 2, ...noKeys };
    const surface = surfaceWith({
      practice: null,
      cellEdit: null,
      editingTextView: () => null,
      heldShortcut: null,
      callbacks: { shortcuts: () => shortcutTable(), barrelAction: () => "lasso" },
    });
    expect(run(surface, "pressOverrideOf", barrel)).toBe("select");
    // Set to move the page, the press route pans it; the stroke path borrows nothing.
    surface.callbacks = { shortcuts: () => shortcutTable(), barrelAction: () => "pan" };
    expect(run(surface, "pressOverrideOf", barrel)).toBeNull();
  });
});

describe("buttons in the user's shortcut table", () => {
  const right = { type: "button" as const, button: 2, mods: [] };
  const side = { ...right, pen: true };

  /** A window that keeps its listeners, so a test can send the pointer's later events. */
  function fakeWindow() {
    const listeners = new Map<string, Set<(event: unknown) => void>>();
    return {
      addEventListener: (type: string, handler: (event: unknown) => void) => {
        const set = listeners.get(type) ?? new Set();
        set.add(handler);
        listeners.set(type, set);
      },
      removeEventListener: (type: string, handler: (event: unknown) => void) => {
        listeners.get(type)?.delete(handler);
      },
      emit: (type: string, event: unknown) => {
        for (const handler of [...(listeners.get(type) ?? [])]) handler(event);
      },
      get listening() {
        return [...listeners.values()].reduce((sum, set) => sum + set.size, 0);
      },
    };
  }

  function buttons(table: ShortcutTable, barrel = "erase") {
    const calls: string[] = [];
    const win = fakeWindow();
    const toolState = { tool: "pen", color: "#112233" };
    const surface = surfaceWith({
      toolState,
      practice: null,
      pressing: false,
      pendingHeldTool: null,
      heldShortcut: null,
      pressTool: null,
      cellEdit: null,
      heldText: null,
      stylusMenuUntil: 0,
      buttonShortcutUntil: 0,
      disposers: [],
      surfaceEl: { ownerDocument: { defaultView: win } },
      callbacks: {
        onChange: () => {},
        onToolChange: (tool: string) => calls.push(`onToolChange(${tool})`),
        onStylusClick: () => calls.push("onStylusClick"),
        stylusClick: () => "pen-menu",
        shortcuts: () => table,
        barrelAction: () => barrel,
      },
      editingTextView: () => null,
      undo: () => calls.push("undo"),
      setTool: (tool: string) => {
        calls.push(`setTool(${tool})`);
        toolState.tool = tool;
      },
      setHand: (on: boolean) => calls.push(`setHand(${on})`),
    });
    const press = (pointerType: string, button: number, held: number, pointerId = 1) => {
      const event = {
        pointerType,
        button,
        buttons: held,
        pointerId,
        ...noKeys,
        prevented: false,
        stopped: false,
        preventDefault() {
          this.prevented = true;
        },
        stopImmediatePropagation() {
          this.stopped = true;
        },
      };
      run(surface, "onButtonPress", event);
      return event;
    };
    return { surface, toolState, calls, win, press };
  }

  it("runs a row from a right click, draws nothing and opens no menu", () => {
    const { surface, calls, press } = buttons(
      shortcutTable(withShortcut({}, "edit.undo", right, "press")),
    );
    const event = press("mouse", 2, 2);
    expect(calls).toEqual(["undo"]);
    expect(event.prevented).toBe(true);
    expect(event.stopped).toBe(true);
    // The page's own right click menu stays shut.
    expect(surface.stylusMenuUntil).toBeGreaterThan(0);
  });

  it("leaves a press with no button bound, a left click or the pen's tip alone", () => {
    const { calls, press } = buttons(shortcutTable(withShortcut({}, "edit.undo", right, "press")));
    for (const event of [press("mouse", 0, 1), press("pen", 0, 1), press("touch", 0, 1)]) {
      expect(event.prevented).toBe(false);
      expect(event.stopped).toBe(false);
    }
    const middle = press("mouse", 1, 4);
    expect(middle.stopped).toBe(false);
    expect(calls).toEqual([]);
  });

  it("holds the highlighter on the side button: the touching pen writes it, the pen after", () => {
    const { surface, toolState, calls, win, press } = buttons(
      shortcutTable(withShortcut({}, "tool.highlighter", side, "hold")),
    );
    // The pen touches down with its side button held (a driver reporting button 0).
    const event = press("pen", 0, 3, 7);
    expect(event.stopped).toBe(false);
    expect(toolState.tool).toBe("highlighter");
    // The side button's own setting (erase) lends nothing over it.
    expect(run(surface, "pressOverrideOf", event)).toBeNull();
    // Still held while the pen moves with the button down; another pointer is no matter.
    win.emit("pointermove", { type: "pointermove", pointerId: 7, buttons: 3 });
    win.emit("pointerup", { type: "pointerup", pointerId: 9, buttons: 0 });
    expect(toolState.tool).toBe("highlighter");
    // Letting the button go gives the pen back, and nothing is left listening.
    win.emit("pointermove", { type: "pointermove", pointerId: 7, buttons: 1 });
    expect(toolState.tool).toBe("pen");
    expect(surface.heldShortcut).toBeNull();
    expect(win.listening).toBe(0);
    expect(calls).toEqual([
      "setTool(highlighter)",
      "onToolChange(highlighter)",
      "setTool(pen)",
      "onToolChange(pen)",
    ]);
  });

  it("lends a held tool on a right button until it comes up", () => {
    const { toolState, win, press } = buttons(
      shortcutTable(withShortcut({}, "tool.eraser", right, "hold")),
    );
    const event = press("mouse", 2, 2, 3);
    expect(event.prevented).toBe(true);
    expect(toolState.tool).toBe("eraser");
    win.emit("pointerup", { type: "pointerup", pointerId: 3, buttons: 0 });
    expect(toolState.tool).toBe("pen");
  });

  it("does nothing for a button two rows share", () => {
    const table = shortcutTable(
      withShortcut(withShortcut({}, "edit.undo", right, "press"), "tool.eraser", side, "press"),
    );
    const { calls, press } = buttons(table);
    const event = press("pen", 2, 2);
    expect(calls).toEqual([]);
    expect(event.stopped).toBe(true);
  });

  it("runs a side button's click in the air instead of the pen menu, once", () => {
    const bound = buttons(shortcutTable(withShortcut({}, "edit.undo", side, "press")));
    run(bound.surface, "stylusClicked", 10, 20);
    expect(bound.calls).toEqual(["undo"]);
    // Its press already ran it: the click that follows is no second run.
    bound.press("pen", 2, 2);
    run(bound.surface, "stylusClicked", 10, 20);
    expect(bound.calls).toEqual(["undo", "undo"]);
    // Nobody recorded it: the pen menu, as before.
    const free = buttons(shortcutTable());
    run(free.surface, "stylusClicked", 10, 20);
    expect(free.calls).toEqual(["onStylusClick"]);
  });

  describe("the click set to the eraser", () => {
    function clicking(off: (tool: string) => boolean = () => false) {
      const { surface, calls } = buttons(shortcutTable());
      const fields = surface as unknown as Record<string, unknown>;
      fields.toolState = { tool: "select" };
      fields.drawingTool = "pen";
      fields.eraserClickBack = null;
      fields.setTool = (tool: string) => {
        (fields.toolState as { tool: string }).tool = tool;
        fields.eraserClickBack = null;
      };
      surface.callbacks = { ...(surface.callbacks as object), toolOff: off };
      return { surface, calls, fields };
    }

    it("switches to the eraser and back to the tool it left", () => {
      const { surface, calls, fields } = clicking();
      run(surface, "stylusEraserClick");
      expect(fields.toolState).toEqual({ tool: "eraser" });
      run(surface, "stylusEraserClick");
      expect(fields.toolState).toEqual({ tool: "select" });
      expect(calls).toEqual(["onToolChange(eraser)", "onToolChange(select)"]);
    });

    it("does nothing when the eraser is switched off", () => {
      const { surface, calls, fields } = clicking((tool) => tool === "eraser");
      run(surface, "stylusEraserClick");
      expect(fields.toolState).toEqual({ tool: "select" });
      expect(calls).toEqual([]);
    });
  });

  it("listens for the side button's click when it is bound, whatever the click setting says", () => {
    const { surface } = buttons(shortcutTable(withShortcut({}, "edit.undo", side, "press")));
    surface.callbacks = { ...(surface.callbacks as object), stylusClick: () => "none" };
    expect(run(surface, "stylusClickWanted")).toBe(true);
    surface.callbacks = { ...(surface.callbacks as object), shortcuts: () => shortcutTable() };
    expect(run(surface, "stylusClickWanted")).toBe(false);
  });
});

// --- Diagnostics HUD -------------------------------------------------------------

/** A down, three moves and an up, as one pen stroke reports them. */
function strokeRecords(t: number): Array<Partial<PointerDebugRecord>> {
  return [
    { type: "down", pressure: 0.3, timeStamp: t },
    { type: "move", pressure: 0.5, coalesced: 3, timeStamp: t + 8 },
    { type: "move", pressure: 0.8, coalesced: 2, timeStamp: t + 24.6 },
    { type: "move", pressure: 0.6, coalesced: 1, timeStamp: t + 30 },
    { type: "up", pressure: 0, timeStamp: t + 40 },
  ];
}

interface Hud {
  record(partial: Partial<PointerDebugRecord>): void;
  mark(label: string): void;
  setDebug(on: boolean): void;
  text(): string;
  hidden(): boolean;
}

function hud(debug = true): Hud {
  let text = "";
  let hidden = !debug;
  const doc = documentOf(page("p1", [line("s1", 0, 10, 0), line("s2", 0, 10, 20)]), page("p2", []));
  const pointerHud = new PointerHud();
  const surface = surfaceWith({
    debug,
    hud: pointerHud,
    inkLatency: new InkLatency(),
    hudFrame: 0,
    hudLastVerdict: "-",
    hudEl: {
      setText: (value: string) => {
        text = value;
      },
      toggleClass: (cls: string, on: boolean) => {
        if (cls === "is-hidden") hidden = on;
      },
    },
    doc,
    pageIndex: 1,
    surfaceEl: {
      ownerDocument: { defaultView: {} },
      addEventListener: () => {},
      removeEventListener: () => {},
    },
    trackPointer: () => {},
    scheduleHud: () => {},
    hudGeometry: () => "GEOMETRY",
  });
  return {
    record: (partial) =>
      run(surface, "onPointerEvent", {
        type: "move",
        pointerType: "pen",
        pointerId: 1,
        pressure: 0,
        coalesced: 0,
        timeStamp: 0,
        ...partial,
      }),
    mark: (label) => pointerHud.mark(label),
    setDebug: (on) => run(surface, "setDebug", on),
    text: () => {
      run(surface, "renderHud");
      return text;
    },
    hidden: () => hidden,
  };
}

describe("the HUD's pointer lines", () => {
  it("starts empty", () => {
    expect(hud().text()).toBe(
      "\ncur mv=0 pts=0 gap=0ms maxP=0.00\nΣ dn=0 up=0 cx=0 commit=2\nshape -\n- p=0.00 page=2\ntilt - src=none\nGEOMETRY",
    );
  });

  it("logs a stroke: its events, its moves and samples, the longest gap and top pressure", () => {
    const h = hud();
    for (const r of strokeRecords(100)) h.record(r);
    expect(h.text()).toBe(
      "dn m·3 up\ncur mv=3 pts=6 gap=17ms maxP=0.80\nΣ dn=1 up=1 cx=0 commit=2\nshape -\npen p=0.00 page=2\ntilt - src=none\nGEOMETRY",
    );
  });

  it("counts the gap from pen-down to the first move", () => {
    const h = hud();
    h.record({ type: "down", timeStamp: 1000 });
    h.record({ type: "move", timeStamp: 1052.4, coalesced: 1, pressure: 0.2 });
    expect(h.text().split("\n")[1]).toBe("cur mv=1 pts=1 gap=52ms maxP=0.20");
  });

  it("starts each stroke's numbers afresh and keeps the totals", () => {
    const h = hud();
    for (const r of strokeRecords(0)) h.record(r);
    h.record({ type: "down", pointerType: "touch", pressure: 0.4, timeStamp: 500 });
    h.record({ type: "move", pointerType: "touch", pressure: 0.1, coalesced: 4, timeStamp: 505 });
    h.record({ type: "cancel", pointerType: "touch", pressure: 0.1, timeStamp: 510 });
    expect(h.text()).toBe(
      "dn m·3 up dn m·1 cx\ncur mv=1 pts=4 gap=5ms maxP=0.10\nΣ dn=2 up=1 cx=1 commit=2\nshape -\ntouch p=0.10 page=2\ntilt - src=none\nGEOMETRY",
    );
  });

  it("keeps the last 30 entries of the log", () => {
    const h = hud();
    for (let i = 0; i < 12; i++) for (const r of strokeRecords(i * 100)) h.record(r);
    const log = h.text().split("\n")[0].split(" ");
    expect(log).toHaveLength(30);
    expect(log.slice(0, 3)).toEqual(["dn", "m·3", "up"]);
    expect(h.text().split("\n")[2]).toBe("Σ dn=12 up=12 cx=0 commit=2");
  });

  it("puts markers in the log, and a move after one starts a new run", () => {
    const h = hud();
    h.record({ type: "down", timeStamp: 0 });
    h.record({ type: "move", timeStamp: 5, coalesced: 1 });
    h.mark("hold");
    h.record({ type: "move", timeStamp: 10, coalesced: 1 });
    h.record({ type: "move", timeStamp: 15, coalesced: 1 });
    h.mark("snap?");
    expect(h.text().split("\n")[0]).toBe("dn m·1 hold m·2 snap?");
  });

  it("switched on, clears the log and the totals but not the stroke's numbers", () => {
    const h = hud();
    for (const r of strokeRecords(0)) h.record(r);
    h.setDebug(true);
    expect(h.hidden()).toBe(false);
    expect(h.text()).toBe(
      "\ncur mv=3 pts=6 gap=17ms maxP=0.80\nΣ dn=0 up=0 cx=0 commit=2\nshape -\npen p=0.00 page=2\ntilt - src=none\nGEOMETRY",
    );
  });

  it("switched off, hides and counts nothing more", () => {
    const h = hud();
    h.setDebug(false);
    expect(h.hidden()).toBe(true);
    for (const r of strokeRecords(0)) h.record(r);
    h.setDebug(true);
    expect(h.text()).toBe(
      "\ncur mv=0 pts=0 gap=0ms maxP=0.00\nΣ dn=0 up=0 cx=0 commit=2\nshape -\n- p=0.00 page=2\ntilt - src=none\nGEOMETRY",
    );
  });
});

// --- The stroke index behind the eraser and taps ----------------------------------

interface Ink {
  doc: InkDocument;
  surface: State;
  changes: string[];
  history: History;
  /** One whole-stroke eraser dab; true when it marked something new. */
  dab(pageIndex: number, x: number, y: number, radius?: number, filter?: string): boolean;
  /** One standard (partial) eraser dab. */
  cut(pageIndex: number, x: number, y: number, radius?: number): boolean;
  /** The eraser lifted on page `pageIndex`. */
  lift(pageIndex: number): void;
  /** Commit a finished stroke on page `pageIndex`. */
  commit(pageIndex: number, stroke: Stroke): void;
  /** The topmost stroke within `tolerance` of a point. */
  strokeAt(pageIndex: number, x: number, y: number, tolerance?: number): Stroke | null;
  clear(pageIndex: number): boolean;
  /** Undo in the model and re-read the document, as the surface's undo does. */
  undo(): void;
  pieces(): Map<string, Stroke[]>;
  marked(): Set<string>;
}

function ink(doc: InkDocument): Ink {
  const changes: string[] = [];
  const history = new History();
  const strokeIndex = new StrokeIndex();
  const strokeIds = new IdSequence("s");
  strokeIds.restart(strokeIdsOf(doc));
  const surface = surfaceWith({
    doc,
    strokeIndex,
    strokeIds,
    eraseIds: new Set(),
    erasePieces: new Map(),
    eraseGrey: false,
    eraseGreyCuts: new Map(),
    eraseDirty: new Set(),
    eraseCuts: new Map(),
    eraseCutSeen: new Set(),
    eraseLast: null,
    erasePreview: new Map(),
    eraseRuled: new Map(),
    eraseMirrors: null,
    eraserCursorEl: { addClass: () => {} },
    activePage: null,
    renderer: null,
    history,
    penDownAt: null,
    pageIndex: 0,
    toolState: { pressureEnabled: true },
    callbacks: {
      onChange: () => changes.push("change"),
      onStatus: () => changes.push("status"),
    },
    clearSelection: () => changes.push("clearSelection"),
  });
  const reread = (): void => {
    strokeIndex.rebuild(doc.pages);
  };
  reread();
  return {
    doc,
    surface,
    changes,
    history,
    dab: (pageIndex, x, y, radius = 4, filter = "all") =>
      run<boolean>(
        surface,
        "eraseWholeAt",
        doc.pages[pageIndex],
        { x, y },
        radius,
        eraserFilterOf(filter),
      ),
    cut: (pageIndex, x, y, radius = 4) =>
      run<boolean>(
        surface,
        "erasePartialAt",
        doc.pages[pageIndex],
        { x, y },
        radius,
        ALL_INK,
        pageIndex,
      ),
    lift: (pageIndex) => {
      surface.activePage = boxOf(doc, pageIndex);
      run(surface, "eraseCommit");
    },
    commit: (pageIndex, stroke) =>
      run(surface, "commitStroke", boxOf(doc, pageIndex), doc.pages[pageIndex], stroke),
    strokeAt: (pageIndex, x, y, tolerance = 2) =>
      run<Stroke | null>(surface, "strokeAt", doc.pages[pageIndex], { x, y }, tolerance),
    clear: (pageIndex) => {
      surface.pageIndex = pageIndex;
      return run<boolean>(surface, "clearStrokes");
    },
    undo: () => {
      history.undo(doc);
      reread();
    },
    pieces: () => surface.erasePieces as Map<string, Stroke[]>,
    marked: () => surface.eraseIds as Set<string>,
  };
}

/** Two pages with strokes at the same page coordinates, and a highlighter. */
function twoPages(): InkDocument {
  return documentOf(
    page("p1", [
      line("s1", 10, 110, 10),
      line("s2", 10, 110, 100),
      line("s3", 10, 110, 200, "highlighter"),
    ]),
    page("p2", [line("s4", 10, 110, 10), line("s5", 10, 110, 100)]),
  );
}

const ids = (p: Page): string[] => p.strokes.map((s) => s.id);

describe("whole-stroke erase", () => {
  it("marks each stroke the eraser touches once, on its own page only", () => {
    const w = ink(twoPages());
    expect(w.dab(0, 50, 11)).toBe(true);
    expect(w.dab(0, 60, 9)).toBe(false);
    expect([...w.marked()]).toEqual(["s1"]);
    expect(w.dab(0, 50, 50)).toBe(false);
  });

  it("takes a snapped text highlight touched anywhere on its band (FineNotes#159)", () => {
    // A highlight snapped to a formula: a band 40 px tall, and one over a
    // glyph so narrow that both its ends are one point.
    const band: Stroke = {
      id: "band",
      color: "#ffd43b",
      size: 40,
      tool: "highlighter",
      shape: "line",
      pts: [100, 300, 0.5, 300, 300, 0.5],
    };
    const dot: Stroke = { ...band, id: "dot", size: 28, pts: [400, 300, 0.5, 400, 300, 0.5] };
    const w = ink(documentOf(page("p1", [band, dot])));
    // 15 px above the band's middle: on its ink, far from its centre line.
    expect(w.dab(0, 200, 285)).toBe(true);
    // Off the band (20 px half height, 4 px eraser).
    expect(w.dab(0, 200, 250)).toBe(false);
    expect(w.dab(0, 410, 292)).toBe(true);
    expect([...w.marked()].sort()).toEqual(["band", "dot"]);
  });

  it("passes over strokes the filter keeps", () => {
    const w = ink(twoPages());
    expect(w.dab(0, 50, 200, 4, "pen")).toBe(false);
    expect(w.dab(0, 50, 10, 4, "highlighter")).toBe(false);
    expect(w.dab(0, 50, 200, 4, "highlighter")).toBe(true);
    expect([...w.marked()]).toEqual(["s3"]);
  });

  it("takes the marked strokes off their page as one undo step, and out of the index", () => {
    const w = ink(twoPages());
    w.dab(0, 50, 10);
    w.dab(0, 50, 100);
    w.lift(0);
    expect(ids(w.doc.pages[0])).toEqual(["s3"]);
    expect(ids(w.doc.pages[1])).toEqual(["s4", "s5"]);
    expect(w.changes).toEqual(["status", "change"]);
    expect(w.marked().size).toBe(0);
    expect(w.dab(0, 50, 10)).toBe(false);
    expect(w.strokeAt(0, 50, 100)).toBeNull();
    // The other page's stroke at the same coordinates is untouched.
    expect(w.dab(1, 50, 10)).toBe(true);
    w.undo();
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2", "s3"]);
  });

  it("removes strokes marked on several pages in one step", () => {
    const w = ink(twoPages());
    (w.surface.eraseIds as Set<string>).add("s2").add("s4");
    w.lift(0);
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s3"]);
    expect(ids(w.doc.pages[1])).toEqual(["s5"]);
    w.undo();
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2", "s3"]);
    expect(ids(w.doc.pages[1])).toEqual(["s4", "s5"]);
  });

  it("re-reads only the pages it erased on, and has them right in the index", () => {
    const w = ink(twoPages());
    const index = w.surface.strokeIndex as StrokeIndex;
    const rebuild = vi.spyOn(index, "rebuild");
    (w.surface.eraseIds as Set<string>).add("s2").add("s4");
    w.lift(0);
    expect(rebuild).not.toHaveBeenCalled();
    expect(w.strokeAt(0, 50, 100)).toBeNull();
    expect(w.strokeAt(1, 50, 10)).toBeNull();
    expect(w.strokeAt(1, 50, 100)?.id).toBe("s5");
    expect(w.strokeAt(0, 50, 10)?.id).toBe("s1");
  });

  it("records nothing when nothing was marked, or only ids no page holds", () => {
    const w = ink(twoPages());
    w.lift(0);
    (w.surface.eraseIds as Set<string>).add("s99");
    w.lift(0);
    expect(w.history.canUndo()).toBe(false);
    expect(w.changes).toEqual([]);
  });
});

describe("ruled erase", () => {
  /** Page 1 ruled wide (rules at 40, 80, 120 …): "dolor," on line 2, "below" on line 3. */
  function ruledInk(kind: "ruled-wide" | "blank" = "ruled-wide", extra: Stroke[] = []) {
    const doc = documentOf(
      page("p1", [
        line("dolor", 100, 160, 115),
        {
          id: "comma",
          color: "#000000",
          size: 2,
          tool: "pen",
          pts: [163, 121, 0.5, 161, 133, 0.5],
        },
        line("below", 100, 160, 155),
        ...extra,
      ]),
    );
    doc.pages[0].backdrop = { kind };
    const w = ink(doc);
    const flashes: string[] = [];
    Object.assign(w.surface, { flashReadout: (t: string) => flashes.push(t) });
    let ruled: unknown = null;
    const start = (x: number, y: number): void => {
      ruled = run(w.surface, "ruledFor", doc.pages[0], { x, y }, ALL_INK, true);
    };
    const dab = (x: number, y: number): boolean =>
      run<boolean>(w.surface, "eraseRuledAt", doc.pages[0], ruled, { x, y }, 4);
    const pass = (): unknown => (w.surface.eraseRuled as Map<string, unknown>).get(doc.pages[0].id);
    return { ...w, flashes, start, dab, pass };
  }

  it("takes the word with its comma, and leaves the next line, in one undo step", () => {
    const w = ruledInk();
    w.start(100, 112);
    for (const x of [100, 130, 160, 165]) w.dab(x, 112);
    expect([...w.marked()].sort()).toEqual(["comma", "dolor"]);
    w.lift(0);
    expect(ids(w.doc.pages[0])).toEqual(["below"]);
    w.undo();
    expect(ids(w.doc.pages[0])).toEqual(["dolor", "comma", "below"]);
  });

  it("cuts a straightened highlight to the erased word, in the same undo step", () => {
    const highlight: Stroke = {
      id: "hl",
      color: "#ffd43b",
      size: 20,
      tool: "highlighter",
      shape: "line",
      pts: [90, 110, 0.5, 400, 110, 0.5],
    };
    const w = ruledInk("ruled-wide", [highlight]);
    w.start(100, 112);
    for (const x of [100, 130, 165]) w.dab(x, 112);
    // The word goes whole; the highlight is not marked, only cut.
    expect([...w.marked()].sort()).toEqual(["comma", "dolor"]);
    const pieces = w.pieces().get("hl") ?? [];
    // What lay under the pass and "dolor," (96..169) goes, and 10 more for
    // the band's round cap.
    expect(pieces.map((p) => [p.pts[0], p.pts[p.pts.length - 3]])).toEqual([[179, 400]]);
    expect(pieces[0].shape).toBe("line");
    w.lift(0);
    expect(ids(w.doc.pages[0])).toEqual(["below", pieces[0].id]);
    w.undo();
    expect(ids(w.doc.pages[0])).toEqual(["dolor", "comma", "below", "hl"]);
  });

  it("on a page without lines, says so and leaves the pass to the standard eraser", () => {
    const w = ruledInk("blank");
    w.start(100, 112);
    expect(w.pass()).toBeNull();
    expect(w.flashes).toEqual(["No lines on this page: erasing normally"]);
  });

  it("forgets the pass when the eraser lifts", () => {
    const w = ruledInk();
    w.start(100, 112);
    expect(w.pass()).not.toBeNull();
    w.lift(0);
    expect(w.pass()).toBeUndefined();
  });

  it("greyed, draws the cut stretch grey beside what survives, and commits only that", () => {
    const highlight: Stroke = {
      id: "hl",
      color: "#ffd43b",
      size: 20,
      tool: "highlighter",
      shape: "line",
      pts: [90, 110, 0.5, 400, 110, 0.5],
    };
    const w = ruledInk("ruled-wide", [highlight]);
    w.surface.eraseGrey = true;
    w.start(100, 112);
    for (const x of [100, 130, 165]) w.dab(x, 112);
    const cuts = w.surface.eraseGreyCuts as Map<string, Stroke[]>;
    const grey = cuts.get("hl") ?? [];
    // The grey stretch is what the cut takes, from the highlight's own end at
    // 90 up to where the survivor's round end begins: 179 less half its width.
    expect(grey.map((p) => [p.id, p.pts[0], p.pts[p.pts.length - 3]])).toEqual([
      ["hl~erasing0", 90, 169],
    ]);
    const survivor = (w.pieces().get("hl") ?? [])[0];

    // What the renderer is handed: the words and the stretch grey, nothing hidden.
    const calls: unknown[][] = [];
    w.surface.renderer = { renderDocument: (...args: unknown[]) => calls.push(args) };
    run(w.surface, "renderDry");
    const [, , hidden, , replaced, , , greyed] = calls[0] as [
      unknown,
      unknown,
      unknown,
      unknown,
      Map<string, Stroke[]>,
      unknown,
      unknown,
      Set<string>,
    ];
    expect(hidden).toBeUndefined();
    expect(replaced.get("hl")?.map((p) => p.id)).toEqual(["hl~erasing0", survivor.id]);
    expect([...greyed].sort()).toEqual(["comma", "dolor", "hl~erasing0"]);

    w.lift(0);
    expect(ids(w.doc.pages[0])).toEqual(["below", survivor.id]);
    expect((w.surface.eraseGreyCuts as Map<string, Stroke[]>).size).toBe(0);
  });

  it("not greyed, hides the words and draws only what survives", () => {
    const w = ruledInk();
    w.start(100, 112);
    for (const x of [100, 130, 165]) w.dab(x, 112);
    const calls: unknown[][] = [];
    w.surface.renderer = { renderDocument: (...args: unknown[]) => calls.push(args) };
    run(w.surface, "renderDry");
    expect([...(calls[0][2] as Set<string>)].sort()).toEqual(["comma", "dolor"]);
    expect(calls[0][7]).toBeUndefined();
  });
});

describe("selecting by line", () => {
  it("takes ink by its line, commas with their words, and pictures and text boxes by their frames", async () => {
    const { writingLines } = await import("../../src/canvas/backdrop");
    const { lineSpan } = await import("../../src/canvas/ruled-ink");
    const p = page("p1", [
      line("before", 20, 80, 115), // line 2, left of the start
      line("dolor", 100, 160, 115), // line 2
      { id: "comma", color: "#000000", size: 2, tool: "pen", pts: [163, 121, 0.5, 161, 133, 0.5] },
      line("whole", 20, 900, 155), // line 3
      line("after", 300, 400, 195), // line 4, past the end
    ]);
    p.backdrop = { kind: "ruled-wide" };
    p.images = [{ id: "i1", path: "a.png", x: 30, y: 168, w: 40, h: 30 }]; // line 4, centre 50
    p.textBoxes = [{ id: "t1", x: 500, y: 92, w: 80, text: "x", color: "#000", fontSize: 16 }];
    const blocks = writingLines(p.backdrop, p.geometry);
    let picked: { strokes: Stroke[]; images: unknown[]; textBoxes: unknown[] } | null = null;
    const surface = surfaceWith({
      toolState: { tool: "select" },
      pageAt: () => p,
      textBoxFrameOf: () => ({ x: 500, y: 92, w: 80, h: 24 }),
      select: (_id: string, els: typeof picked) => (picked = els),
    });
    const span = lineSpan(blocks, { x: 90, y: 112 }, { x: 250, y: 190 });
    run(surface, "selectOnLines", { index: 0 }, blocks, span);
    expect(picked!.strokes.map((s) => s.id)).toEqual(["dolor", "comma", "whole"]);
    expect(picked!.images).toHaveLength(1);
    expect(picked!.textBoxes).toHaveLength(1);
  });
});

describe("a pen press in a protected notebook", () => {
  /** What a press with `tool` comes to: the gestures that began. */
  function press(tool: string, locked: boolean) {
    const began: string[] = [];
    const down = () => void began.push(tool);
    const surface = surfaceWith({
      toolState: { tool },
      pressTool: null,
      callbacks: { isLocked: () => locked },
      doc: documentOf(page("p1", [])),
      pageLayout: { boxes: [{ index: 0, x: 0, y: 0, width: 800, height: 1000 }] },
      clock: () => 0,
      cropping: null,
      heldText: null,
      cellEdit: null,
      flushPendingLasso: () => {},
      dropEmptyLasso: () => {},
      settlePendingReturn: () => {},
      dismissUsedSelection: () => false,
      deselectImage: () => {},
      clearSelection: () => {},
      editingTextView: () => null,
      gestureOf: () => ({ down }),
    });
    run(surface, "penDown", { x: 100, y: 100, pressure: 0.5, tiltX: 0, tiltY: 0 });
    return began;
  }

  it("still selects with the lasso, so that a link can be copied", () => {
    expect(press("select", true)).toEqual(["select"]);
  });

  it("draws and erases nothing", () => {
    expect(press("pen", true)).toEqual([]);
    expect(press("eraser", true)).toEqual([]);
    expect(press("pen", false)).toEqual(["pen"]);
  });
});

describe("insert space from the margin", () => {
  async function marginDrag(dy: number, inkAbove = false, locked = false) {
    const { writingLines } = await import("../../src/canvas/backdrop");
    const p = page("p1", [
      ...(inkAbove ? [line("above", 100, 160, 75)] : []),
      line("at", 100, 160, 115),
      line("below", 100, 160, 195),
    ]);
    p.backdrop = { kind: "ruled-wide" };
    const doc = documentOf(p);
    const applied: unknown[] = [];
    const flashes: string[] = [];
    const surface = surfaceWith({
      doc,
      pressTimer: 0,
      renderer: null,
      activePage: null,
      callbacks: { isLocked: () => locked },
      pageAt: () => p,
      textBoxFrameOf: () => ({ x: 0, y: 0, w: 0, h: 0 }),
      flashReadout: (t: string) => flashes.push(t),
      applyCommand: (c: { apply(d: InkDocument): void }) => {
        applied.push(c);
        c.apply(doc);
      },
    });
    surface.lasso = {
      box: { index: 0 },
      mode: "lines",
      origin: { x: 10, y: 112 },
      to: { x: 10, y: 112 + dy },
      held: false,
      lines: writingLines(p.backdrop, p.geometry),
      space: { target: { block: 0, line: 2 }, count: 0, plan: null, text: "" },
    };
    run(surface, "dragSpace", surface.lasso, (surface.lasso as State).space);
    run(surface, "selectEnd");
    return { p, applied, flashes };
  }

  it("a drag of two lines moves the line and what is below it down by two", async () => {
    const { p, applied, flashes } = await marginDrag(78);
    expect(applied).toHaveLength(1);
    expect(p.strokes.map((s) => s.pts[1])).toEqual([195, 275]);
    expect(flashes.at(-1)).toBe("Insert 2 lines");
  });

  it("a drag up closes the empty lines above, as many as there are", async () => {
    const { p, applied, flashes } = await marginDrag(-120);
    expect(applied).toHaveLength(1);
    expect(p.strokes.map((s) => s.pts[1])).toEqual([35, 115]);
    expect(flashes.at(-1)).toBe("Remove 2 lines");
  });

  it("a drag up right under ink removes nothing, and says so", async () => {
    const { applied, flashes } = await marginDrag(-40, true);
    expect(applied).toHaveLength(0);
    expect(flashes.at(-1)).toBe("No empty lines to remove here");
  });

  it("moves nothing in a protected notebook, where the lasso only selects", async () => {
    const { applied } = await marginDrag(78, false, true);
    expect(applied).toHaveLength(0);
  });

  it("a drag that ends where it began does nothing", async () => {
    const { applied } = await marginDrag(5);
    expect(applied).toHaveLength(0);
  });
});

describe("insert space on a board (discussion #276)", () => {
  /** A drag from (400, 1000) by (dx, dy) on a dotted board, with ink above and below. */
  function boardDrag(
    dx: number,
    dy: number,
    moved = Math.hypot(dx, dy),
    on: { board: boolean; height: number } = { board: true, height: 5600 },
    locked = false,
  ) {
    const p = page("p1", [line("above", 100, 300, 900), line("below", 100, 300, 1200)]);
    p.backdrop = { kind: "dotted" };
    p.geometry = { width: 5600, height: on.height };
    const doc = documentOf(p);
    const applied: unknown[] = [];
    const flashes: string[] = [];
    const taps: string[] = [];
    const surface = surfaceWith({
      doc,
      board: on.board,
      pressTimer: 0,
      renderer: null,
      activePage: null,
      callbacks: { isLocked: () => locked },
      pageAt: () => p,
      textBoxFrameOf: () => ({ x: 0, y: 0, w: 0, h: 0 }),
      flashReadout: (t: string) => flashes.push(t),
      requestZoomPaint: () => {},
      offerStrokeTap: () => false,
      tapSelect: () => taps.push("tap"),
      applyCommand: (c: { apply(d: InkDocument): void }) => {
        applied.push(c);
        c.apply(doc);
      },
    });
    surface.lasso = {
      box: { index: 0 },
      mode: "lines",
      origin: { x: 400, y: 1000 },
      to: { x: 400 + dx, y: 1000 + dy },
      held: false,
      lines: [],
      space: null,
      boardSpace: { axis: null, amount: 0, plan: null, text: "" },
    };
    run(surface, "dragBoardSpace", surface.lasso, (surface.lasso as State).boardSpace, moved);
    const axis = ((surface.lasso as State).boardSpace as State).axis;
    run(surface, "selectEnd");
    return { p, applied, flashes, axis, taps };
  }

  it("a drag down pushes what is below the pen down by whole dots, and says so", () => {
    const { p, applied, flashes, axis } = boardDrag(0, 130);
    expect(axis).toBe("y");
    expect(applied).toHaveLength(1);
    expect(p.strokes.map((s) => s.pts[1])).toEqual([900, 1320]);
    expect(flashes.at(-1)).toBe("Insert space");
  });

  it("moves nothing on a protected board", () => {
    expect(boardDrag(0, 130, undefined, undefined, true).applied).toHaveLength(0);
  });

  it("a drag right pushes what starts right of the pen to the right", () => {
    const p0 = boardDrag(90, 10);
    expect(p0.axis).toBe("x");
    // Both lines start at x = 100, left of the pen: nothing moves.
    expect(p0.applied).toHaveLength(0);
  });

  it("a drag up closes the empty space above, never over ink", () => {
    const { p, flashes } = boardDrag(0, -400);
    // "above" reaches 901: 99 px empty, two dots of 40.
    expect(p.strokes.map((s) => s.pts[1])).toEqual([900, 1120]);
    expect(flashes.at(-1)).toBe("Remove space");
  });

  it("on notebook paper with no lines it inserts space too, but never past the page's edge", () => {
    const notebook = { board: false, height: 1300 };
    const fits = boardDrag(0, 80, undefined, notebook);
    expect(fits.p.strokes.map((s) => s.pts[1])).toEqual([900, 1280]);
    // A push that would run past the edge goes as far as fits (99 px: two dots) …
    expect(boardDrag(0, 130, undefined, notebook).p.strokes[1].pts[1]).toBe(1280);
    // … and none at all where the ink already reaches the edge.
    const full = boardDrag(0, 130, undefined, { board: false, height: 1210 });
    expect(full.applied).toHaveLength(0);
    expect(full.flashes.at(-1)).toBe("No room left on this page");
  });

  it("is free space on a board and on unlined paper, not on lines, a PDF or a cover", () => {
    const at = (kind: string, board = false) =>
      run<boolean>(surfaceWith({ board }), "insertsFreeSpace", {
        ...blankPage("p"),
        backdrop: { kind },
      });
    expect(at("ruled-wide", true)).toBe(true);
    expect(at("dotted")).toBe(true);
    expect(at("squared")).toBe(true);
    expect(at("blank")).toBe(true);
    expect(at("ruled-wide")).toBe(false);
    expect(at("pdf")).toBe(false);
    expect(at("cover-plain")).toBe(false);
  });

  it("a press that never moved past a tap inserts nothing: it is the lasso's tap", () => {
    const { applied, axis, taps } = boardDrag(0, 4);
    expect(axis).toBeNull();
    expect(applied).toHaveLength(0);
    expect(taps).toEqual(["tap"]);
  });
});

describe("spaceReadout", () => {
  it("says what the drag will do", async () => {
    const { spaceReadout } = await import("../../src/view/ink-surface");
    const plan = { command: null, moved: 1, spilled: 0, addedPages: 0 };
    expect(spaceReadout({ ...plan, lines: 1 })).toBe("Insert 1 line");
    expect(spaceReadout({ ...plan, lines: -3 })).toBe("Remove 3 lines");
    expect(spaceReadout({ ...plan, lines: 2, spilled: 2, addedPages: 1 })).toBe(
      "Insert 2 lines · some ink moves to the next page · adds a page",
    );
    expect(spaceReadout({ ...plan, lines: 2, spilled: 2, addedPages: 2 })).toContain("adds pages");
  });
});

describe("Add to contents on a selection", () => {
  it("offers the heading's left and middle to the host, and lets the selection go", () => {
    const p = page("p1", [line("h", 100, 300, 115)]);
    const doc = documentOf(blankPage("p0"), p);
    const added: unknown[] = [];
    let cleared = 0;
    const surface = surfaceWith({
      doc,
      palette: [],
      toolState: {},
      callbacks: { onAddSection: (...args: unknown[]) => added.push(args) },
      groupBounds: () => ({ minX: 100, minY: 105, maxX: 300, maxY: 125 }),
      pasteAction: () => ({ id: "paste", icon: "", label: "Paste", group: "edit" }),
      clearSelection: () => cleared++,
    });
    const sel = { pageId: "p1", strokes: p.strokes, images: [], textBoxes: [] };
    const actions = run<Array<{ id: string; run?: () => void }>>(surface, "groupActions", sel);
    const add = actions.find((a) => a.id === "contents");
    add?.run?.();
    expect(added).toEqual([[1, { x: 100, y: 115 }, ["h"]]]);
    expect(cleared).toBe(1);
  });

  it("takes a typed box with its first line as the title, underlined or not (#633)", () => {
    const box = {
      id: "t1",
      x: 80,
      y: 200,
      w: 300,
      text: "Cells\nmore",
      color: "#000",
      fontSize: 20,
    };
    const p = page("p1", [line("h", 100, 300, 115)]);
    p.textBoxes = [box];
    const added: unknown[] = [];
    const surface = surfaceWith({
      doc: documentOf(p),
      palette: [],
      toolState: {},
      callbacks: { onAddSection: (...args: unknown[]) => added.push(args) },
      groupBounds: () => ({ minX: 80, minY: 200, maxX: 380, maxY: 250 }),
      textBoxCoverOf: () => ({ x: 80, y: 200, w: 300, h: 50 }),
      pasteAction: () => ({ id: "paste", icon: "", label: "Paste", group: "edit" }),
      clearSelection: () => undefined,
    });
    const headingOf = (sel: State) =>
      run<SelectionAction[]>(surface, "groupActions", { pageId: "p1", images: [], ...sel }).find(
        (a) => a.id === "contents",
      );
    const add = headingOf({ strokes: [], textBoxes: [box] });
    expect(add).toMatchObject({ label: "Contents heading", group: "turn" });
    add?.run?.();
    expect(added).toEqual([[0, { x: 80, y: 214.5 }, [], "Cells"]]);
    // With a line drawn under it: still named by the text, at the text.
    headingOf({ strokes: p.strokes, textBoxes: [box] })?.run?.();
    expect(added[1]).toEqual([0, { x: 80, y: 214.5 }, ["h"], "Cells"]);
    // A mix without typed text says no title.
    const rect = { ...line("r", 100, 300, 130), shape: "rect" };
    expect(headingOf({ strokes: [...p.strokes, rect], textBoxes: [] })).toBeUndefined();
    expect(headingOf({ strokes: [], textBoxes: [{ ...box, text: " " }] })).toBeUndefined();
  });

  it("the text pill offers the same for the box it acts on, and lets go of it (#633)", () => {
    const box = { id: "t1", x: 80, y: 200, w: 300, text: "Cells", color: "#000", fontSize: 20 };
    const steps: unknown[] = [];
    let live: typeof box | undefined = box;
    const surface = surfaceWith({
      doc: documentOf(blankPage("p0"), page("p1", [])),
      callbacks: { onAddSection: (...args: unknown[]) => steps.push(args) },
      textTargetView: () => (live ? { pageId: "p1", id: "t1" } : null),
      liveTextBox: () => live,
      textBoxCoverOf: () => ({ x: 80, y: 200, w: 300, h: 25 }),
      letGoOfText: () => steps.push("let go"),
    });
    run(surface, "headEditingTextBox");
    expect(steps).toEqual(["let go", [1, { x: 80, y: 212.5 }, [], "Cells"]]);
    // Nothing typed yet: asked for all the same, with no title.
    live = { ...box, text: "" };
    run(surface, "headEditingTextBox");
    expect(steps[3]).toEqual([1, { x: 80, y: 212.5 }, [], ""]);
    live = undefined;
    run(surface, "headEditingTextBox");
    expect(steps).toHaveLength(4);
  });

  it("sits above Link to under Turn into, with Comment after it; nothing is in both the bar and the menu", () => {
    const p = page("p1", [line("h", 100, 300, 115)]);
    const comments: unknown[] = [];
    const surface = surfaceWith({
      doc: documentOf(p),
      palette: [],
      toolState: {},
      comments: { add: (...args: unknown[]) => comments.push(args) },
      callbacks: {
        onAddSection: () => undefined,
        onLinkStrokes: () => undefined,
        canComment: () => true,
      },
      groupBounds: () => ({ minX: 100, minY: 105, maxX: 300, maxY: 125 }),
      pasteAction: () => ({ id: "paste", icon: "", label: "Paste", group: "edit" }),
      shapeStyleActions: () => [],
      clearSelection: () => undefined,
    });
    const sel = { pageId: "p1", strokes: p.strokes, images: [], textBoxes: [] };
    const actions = run<SelectionAction[]>(surface, "groupActions", sel);
    const { rows } = menuLayout(actions);
    const turn = rows.find((r) => r.kind === "submenu");
    const into = turn?.kind === "submenu" ? turn.actions.map((a) => a.id) : [];
    expect(into.indexOf("contents")).toBeLessThan(into.indexOf("link"));
    expect(into.indexOf("link")).toBeLessThan(into.indexOf("comment"));
    // The flips are one segmented row, the menu's last.
    const flip = rows.find((r) => r.kind === "segments" && r.label === "Flip");
    expect(flip?.kind === "segments" && flip.actions.map((a) => a.id)).toEqual([
      "flip-x",
      "flip-y",
    ]);
    const last = rows[rows.length - 1];
    expect(last).toBe(flip);
    // Delete, Copy and Duplicate are the bar's; Cut, Paste, Screenshot and
    // Copy style are the menu's tiles. No action stands in both.
    const { tiles } = menuLayout(actions);
    const bar = barItems(actions).flatMap((item) =>
      item.kind === "action" ? [item.action.id] : [],
    );
    expect(bar).toEqual(["colour", "copy", "duplicate", "delete", "corners"]);
    expect(tiles.map((a) => a.id)).toEqual(["cut", "paste", "screenshot", "copy-style"]);
    const inMenu = [
      ...tiles.map((a) => a.id),
      ...rows.flatMap((r) => (r.kind === "action" ? [r.action.id] : [])),
    ];
    expect(inMenu.filter((id) => bar.includes(id))).toEqual([]);
    // A comment is pinned at the selection's top-right corner.
    actions.find((a) => a.id === "comment")?.run?.();
    expect(comments).toEqual([["p1", { x: 300, y: 105 }]]);
  });

  it("is not offered when the host takes no sections", () => {
    const p = page("p1", [line("h", 100, 300, 115)]);
    const surface = surfaceWith({
      doc: documentOf(p),
      palette: [],
      toolState: {},
      callbacks: {},
      groupBounds: () => ({ minX: 100, minY: 105, maxX: 300, maxY: 125 }),
      pasteAction: () => ({ id: "paste", icon: "", label: "Paste", group: "edit" }),
    });
    const sel = { pageId: "p1", strokes: p.strokes, images: [], textBoxes: [] };
    const actions = run<Array<{ id: string }>>(surface, "groupActions", sel);
    expect(actions.some((a) => a.id === "contents")).toBe(false);
  });
});

describe("Turn into › Text (FineNotes#42)", () => {
  function menuSurface(callbacks: State, sel: State): SelectionAction[] {
    const surface = surfaceWith({
      doc: documentOf(page("p1", sel.strokes as Stroke[])),
      palette: [],
      toolState: {},
      callbacks,
      groupBounds: () => ({ minX: 100, minY: 105, maxX: 300, maxY: 125 }),
      pasteAction: () => ({ id: "paste", icon: "", label: "Paste", group: "edit" }),
      shapeStyleActions: () => [],
      clearSelection: () => undefined,
    });
    return run<SelectionAction[]>(surface, "groupActions", sel);
  }

  it("is first under Turn into, and hands the ink to the host", () => {
    const asked: unknown[] = [];
    const strokes = [line("a", 100, 300, 115), line("b", 100, 300, 140)];
    const sel = { pageId: "p1", strokes, images: [], textBoxes: [] };
    const actions = menuSurface(
      {
        onTurnIntoText: (...args: unknown[]) => asked.push(args),
        onMakeTask: () => undefined,
        onLinkStrokes: () => undefined,
      },
      sel,
    );
    const turn = menuLayout(actions).rows.find((r) => r.kind === "submenu");
    const into = turn?.kind === "submenu" ? turn.actions : [];
    expect(into[0]).toMatchObject({ id: "to-text", icon: "type", label: "Text" });
    into[0].run?.();
    expect(asked).toEqual([[0, ["a", "b"]]]);
  });

  it("is not offered for a selection without ink", () => {
    const box = { id: "t1", x: 0, y: 0, w: 80, text: "hi", color: "#000", fontSize: 22 };
    const sel = { pageId: "p1", strokes: [], images: [], textBoxes: [box] };
    const actions = menuSurface({ onTurnIntoText: () => undefined }, sel);
    expect(actions.some((a) => a.id === "to-text")).toBe(false);
  });

  it("replaces the ink with a selected box in its colour, and undo brings the ink back", () => {
    const blue = { ...line("a", 100, 300, 115), color: "#1d4ed8" };
    const p = page("p1", [line("k", 0, 50, 10), blue]);
    const doc = documentOf(p);
    const history = new History();
    const selected: unknown[] = [];
    const ids = new IdSequence("t");
    const surface = surfaceWith({
      doc,
      history,
      textBoxIds: ids,
      toolState: { textStyle: { color: "#000000", fontSize: 22 } },
      callbacks: {},
      applyCommand: (command: Parameters<History["push"]>[1]) => history.push(doc, command),
      syncTextBoxes: () => undefined,
      select: (...args: unknown[]) => selected.push(args),
    });
    expect(run(surface, "turnInkIntoText", p, ["a"], "  hello ")).toBe(true);
    expect(p.strokes.map((s) => s.id)).toEqual(["k"]);
    expect(p.textBoxes).toHaveLength(1);
    expect(p.textBoxes[0]).toMatchObject({ text: "hello", color: "#1d4ed8", fit: true });
    expect(selected).toEqual([["p1", { strokes: [], images: [], textBoxes: [p.textBoxes[0]] }]]);
    history.undo(doc);
    expect(p.strokes).toEqual([line("k", 0, 50, 10), blue]);
    expect(p.textBoxes).toEqual([]);
    // Blank text, or ink no longer there, changes nothing.
    expect(run(surface, "turnInkIntoText", p, ["a"], " \n ")).toBe(false);
    expect(run(surface, "turnInkIntoText", p, ["gone"], "x")).toBe(false);
    expect(p.textBoxes).toEqual([]);
  });

  it("finds the lasso's ink for the command, and nothing without ink", () => {
    const p = page("p1", [line("a", 100, 300, 115)]);
    let selection: State | null = { pageId: "p1", strokes: p.strokes, images: [], textBoxes: [] };
    const surface = surfaceWith({
      doc: documentOf(blankPage("p0"), p),
      liveSelection: () => selection,
    });
    expect(run(surface, "selectedInk")).toMatchObject({ index: 1, strokeIds: ["a"] });
    selection = { pageId: "p1", strokes: [], images: [], textBoxes: [] };
    expect(run(surface, "selectedInk")).toBeNull();
    selection = null;
    expect(run(surface, "selectedInk")).toBeNull();
  });
});

describe("handwritten links", () => {
  function linked() {
    const p = page("p1", [line("fir", 100, 200, 115), line("rest", 300, 400, 115)]);
    p.links = [{ id: "l1", strokes: ["fir"], target: "Signals#FIR" }];
    const doc = documentOf(p);
    const asked: unknown[] = [];
    const opened: string[] = [];
    const applied: Array<{ apply(d: InkDocument): void }> = [];
    const offered: unknown[] = [];
    const surface = surfaceWith({
      doc,
      baseScale: 1,
      userZoom: 1,
      linkSuggestions: new Map(),
      wordFlags: new Map(),
      callbacks: {
        onLinkStrokes: (...args: unknown[]) => asked.push(args),
        onOpenLink: (target: string) => opened.push(target),
        onSuggestedLink: (...args: unknown[]) => offered.push(args),
      },
      clearSelection: () => {},
      applyCommand: (c: { apply(d: InkDocument): void }) => {
        applied.push(c);
        c.apply(doc);
      },
    });
    const actions = (ids: string[]) =>
      run<Array<{ id: string; label: string; run?: () => void }>>(
        surface,
        "linkActions",
        {
          pageId: "p1",
          strokes: p.strokes.filter((s) => ids.includes(s.id)),
          images: [],
          textBoxes: [],
        },
        0,
      );
    return { p, doc, surface, asked, opened, applied, offered, actions };
  }

  it("copies a link to what is selected, on a protected notebook too", () => {
    const l = linked();
    const copied: unknown[] = [];
    const bounds = { minX: 1, minY: 2, maxX: 3, maxY: 4 };
    const elements = { strokes: l.p.strokes };
    const spot = { elements, bounds: () => bounds };
    l.surface.callbacks = { isLocked: () => true, onCopyLink: (s: unknown) => copied.push(s) };
    const add = () =>
      run<Array<{ id: string; run: () => void }>>(l.surface, "linkable", [], "p1", spot);
    expect(add().map((a) => a.id)).toEqual(["copy-link"]);
    add()[0].run();
    expect(copied).toEqual([{ index: 0, bounds, elements, text: undefined }]);
    expect(l.applied).toEqual([]);
    // A PDF's own tab has no page a link could name.
    Object.defineProperty(l.surface, "fixedPages", { value: true });
    expect(add()).toEqual([]);
  });

  it("offers Link to… for unlinked ink", () => {
    const l = linked();
    const acts = l.actions(["rest"]);
    expect(acts.map((a) => a.label)).toEqual(["Link to…"]);
    acts[0].run?.();
    expect(l.asked).toEqual([[0, ["rest"], null]]);
  });

  it("offers Change, Open and Remove for linked ink", () => {
    const l = linked();
    const acts = l.actions(["fir"]);
    expect(acts.map((a) => a.label)).toEqual(["Change link", "Open link", "Remove link"]);
    acts[0].run?.();
    expect(l.asked).toEqual([[0, ["fir"], "Signals#FIR"]]);
    acts[1].run?.();
    expect(l.opened).toEqual(["Signals#FIR"]);
    acts[2].run?.();
    expect(l.p.links).toBeUndefined();
  });

  it("removes no link in a protected notebook", () => {
    const l = linked();
    l.surface.callbacks = { ...(l.surface.callbacks as State), isLocked: () => true };
    l.actions(["fir"])
      .find((a) => a.id === "unlink")
      ?.run?.();
    expect(l.applied).toEqual([]);
    expect(l.p.links).toBeDefined();
  });

  it("offers nothing without a host to ask, or without ink", () => {
    const l = linked();
    l.surface.callbacks = {};
    expect(l.actions(["fir"])).toEqual([]);
    const k = linked();
    expect(k.actions([])).toEqual([]);
  });

  it("a finger tap on linked ink, or just under it, opens the link; elsewhere it does not", () => {
    const l = linked();
    const tap = (x: number, y: number) => run<boolean>(l.surface, "openLinkAt", l.p, { x, y }, 6);
    expect(tap(150, 115)).toBe(true);
    expect(tap(150, 125)).toBe(true); // the underline
    expect(tap(350, 115)).toBe(false);
    expect(tap(150, 300)).toBe(false);
    expect(l.opened).toEqual(["Signals#FIR", "Signals#FIR"]);
  });

  it("a finger tap on a [[link]] written by hand offers to link it; linked ink is no longer offered", () => {
    const l = linked();
    run(l.surface, "setLinkSuggestions", "p1", [
      { target: "Systems", strokeIds: ["rest"] },
      { target: "Signals", strokeIds: ["fir"] }, // already linked: not offered
    ]);
    const tap = (x: number, y: number) => run<boolean>(l.surface, "openLinkAt", l.p, { x, y }, 6);
    expect(tap(350, 115)).toBe(true);
    expect(l.offered).toEqual([[0, ["rest"], "Systems"]]);
    expect(tap(150, 115)).toBe(true); // the real link opens, as before
    expect(l.opened).toEqual(["Signals#FIR"]);
    run(l.surface, "setLinkSuggestions", "p1", []);
    expect(tap(350, 115)).toBe(false);
  });
});

describe("erasing a linked word", () => {
  function linkedInk() {
    const doc = twoPages();
    doc.pages[0].links = [{ id: "l1", strokes: ["s1", "s2"], target: "Signals" }];
    return ink(doc);
  }

  it("whole-stroke mode takes every stroke of the link", () => {
    const w = linkedInk();
    expect(w.dab(0, 50, 11)).toBe(true);
    expect([...w.marked()].sort()).toEqual(["s1", "s2"]);
    w.lift(0);
    expect(ids(w.doc.pages[0])).toEqual(["s3"]);
    w.undo();
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2", "s3"]);
  });

  it("standard mode never cuts it: touching it takes all of it", () => {
    const w = linkedInk();
    expect(w.cut(0, 60, 10)).toBe(true);
    expect(w.pieces().size).toBe(0);
    expect([...w.marked()].sort()).toEqual(["s1", "s2"]);
    expect(w.cut(0, 60, 50)).toBe(false); // nowhere near any ink
  });

  it("a pass that cuts plain ink and takes a linked word is one undo step", () => {
    const w = linkedInk();
    w.cut(0, 60, 200); // the highlighter, not linked: cut
    w.cut(0, 60, 10); // the link: taken whole
    expect([...w.pieces().keys()]).toEqual(["s3"]);
    w.lift(0);
    expect(ids(w.doc.pages[0]).filter((id) => ["s1", "s2"].includes(id))).toEqual([]);
    expect(w.history.canUndo()).toBe(true);
    w.undo();
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2", "s3"]);
    expect(w.history.canUndo()).toBe(false);
  });
});

describe("partial erase", () => {
  it("cuts a stroke into pieces with fresh ids above every id in the document", () => {
    const w = ink(twoPages());
    expect(w.cut(0, 60, 10)).toBe(true);
    const pieces = w.pieces().get("s1") ?? [];
    expect(pieces.map((p) => p.id)).toEqual(["s6", "s7"]);
    // The document is untouched until the eraser lifts.
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2", "s3"]);
  });

  it("replaces the originals on lift, and the index then holds the pieces", () => {
    const w = ink(twoPages());
    w.cut(0, 60, 10);
    w.lift(0);
    expect(ids(w.doc.pages[0])).toEqual(["s6", "s7", "s2", "s3"]);
    expect(w.changes).toEqual(["status", "change"]);
    expect(w.strokeAt(0, 20, 10)?.id).toBe("s6");
    expect(w.strokeAt(0, 100, 10)?.id).toBe("s7");
    expect(w.strokeAt(0, 60, 10)).toBeNull();
    w.undo();
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2", "s3"]);
    expect(w.strokeAt(0, 60, 10)?.id).toBe("s1");
  });

  it("paints again round the cut, not the whole stroke, and the whole stroke once as it ends", () => {
    const long = line("long", 10, 900, 10);
    const w = ink(documentOf(page("p1", [long])));
    const renderer = { invalidateArea: vi.fn(), invalidateRegion: vi.fn() };
    w.surface.renderer = renderer;
    w.surface.activePage = boxOf(w.doc, 0);
    w.cut(0, 400, 10, 4);
    w.cut(0, 404, 10, 4);
    run(w.surface, "flushEraseDirty");
    // The two dabs overlap: one area, the radius and 1.5 widths of a size-2
    // stroke, and 6 px, round them both.
    expect(renderer.invalidateArea).toHaveBeenCalledExactlyOnceWith(0, {
      minX: 387,
      minY: -3,
      maxX: 417,
      maxY: 23,
    });
    expect(renderer.invalidateRegion).not.toHaveBeenCalled();
    // As the gesture ends, the stroke is painted from the document again, whole.
    run(w.surface, "eraseReset");
    // The whole stroke with its own width round it (a size-2 line: 2, and 2 for its edge).
    const b = strokeBounds(long)!;
    expect(renderer.invalidateRegion).toHaveBeenCalledExactlyOnceWith(0, {
      minX: b.minX - 4,
      minY: b.minY - 4,
      maxX: b.maxX + 4,
      maxY: b.maxY + 4,
    });
  });
});

describe("committing a stroke", () => {
  it("adds it to its page and to the index at once", () => {
    const w = ink(twoPages());
    w.commit(1, line("s6", 10, 110, 300));
    expect(ids(w.doc.pages[1])).toEqual(["s4", "s5", "s6"]);
    expect(w.changes).toEqual(["status", "change"]);
    expect(w.strokeAt(1, 50, 300)?.id).toBe("s6");
    expect(w.strokeAt(0, 50, 300)).toBeNull();
  });
});

describe("strokeAt", () => {
  it("finds the topmost stroke near a point", () => {
    const doc = twoPages();
    doc.pages[0].strokes.push(line("s9", 40, 80, 10));
    const w = ink(doc);
    expect(w.strokeAt(0, 50, 10)?.id).toBe("s9");
    expect(w.strokeAt(0, 100, 10)?.id).toBe("s1");
    expect(w.strokeAt(0, 50, 30)).toBeNull();
  });

  it("reaches as far as half the stroke's width plus the tolerance", () => {
    const w = ink(twoPages());
    // Size 2: 1 px of ink either side of the centreline, then 2 px of slack.
    expect(w.strokeAt(0, 50, 13)?.id).toBe("s1");
    expect(w.strokeAt(0, 50, 13.5)).toBeNull();
  });
});

describe("clearStrokes", () => {
  it("empties the page being read in one step, and only that page", () => {
    const w = ink(twoPages());
    expect(w.clear(1)).toBe(true);
    expect(ids(w.doc.pages[1])).toEqual([]);
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2", "s3"]);
    expect(w.changes).toEqual(["clearSelection", "status", "change"]);
    expect(w.dab(1, 50, 10)).toBe(false);
    expect(w.dab(0, 50, 10)).toBe(true);
    w.undo();
    expect(ids(w.doc.pages[1])).toEqual(["s4", "s5"]);
  });

  it("does nothing on a page without strokes", () => {
    const w = ink(documentOf(page("p1", []), page("p2", [line("s1", 0, 10, 0)])));
    expect(w.clear(0)).toBe(false);
    expect(w.history.canUndo()).toBe(false);
    expect(w.changes).toEqual([]);
  });
});

describe("clearKinds", () => {
  /** The two pages, with what `applyCommand` asks of a real surface stood in. */
  function setUp(extra: State = {}): {
    w: Ink;
    choice: () => unknown;
    clear: (id: string, ...kinds: string[]) => boolean;
  } {
    const w = ink(twoPages());
    Object.assign(w.surface, {
      dropSelection: () => w.changes.push("drop"),
      applyCommand: (command: Parameters<History["push"]>[1]) => w.history.push(w.doc, command),
      ...extra,
    });
    return {
      w,
      choice: () => run(w.surface, "clearChoice"),
      clear: (id, ...kinds) => run<boolean>(w.surface, "clearKinds", id, new Set(kinds)),
    };
  }

  it("lists the page being read, and clears by page id though another page is read since", () => {
    const { w, choice, clear } = setUp();
    expect(choice()).toEqual({
      pageId: "p1",
      kinds: ["handwriting", "highlighter"],
      locked: false,
    });
    w.surface.pageIndex = 1;
    expect(clear("p1", "highlighter")).toBe(true);
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2"]);
    expect(ids(w.doc.pages[1])).toEqual(["s4", "s5"]);
    w.undo();
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2", "s3"]);
  });

  it("makes no step for a kind that is not there, or a page that is gone", () => {
    const { w, clear } = setUp();
    expect(clear("p1", "tables")).toBe(false);
    expect(clear("p9", "handwriting")).toBe(false);
    expect(w.history.canUndo()).toBe(false);
  });

  it("says when only a board's layer in use is listed, and when that layer is hidden here", () => {
    for (const [hidden, layer] of [
      [["L2"], "shown"],
      [["L1"], "hidden"],
    ] as const) {
      const { choice } = setUp({
        layerRefuses: () => false,
        owns: () => false,
        boardLayers: {
          boardOf: () => ({ id: "p1" }),
          activeOf: () => "L1",
          hiddenOf: () => new Set<string>(hidden),
        },
      });
      expect(choice()).toEqual({ pageId: "p1", kinds: [], locked: false, layer });
    }
  });

  it("offers and clears nothing on a locked layer or in a locked notebook", () => {
    for (const extra of [{ layerRefuses: () => true }, { callbacks: { isLocked: () => true } }]) {
      const { w, choice, clear } = setUp(extra);
      expect(choice()).toBeNull();
      expect(clear("p1", "handwriting")).toBe(false);
      expect(ids(w.doc.pages[0])).toEqual(["s1", "s2", "s3"]);
    }
  });
});

// --- Layout: a pane with no size yet ------------------------------------------------

interface Pane {
  surface: State;
  frames: Array<() => void>;
  resized: Array<[number, number, number]>;
  /** Run queued frames until none is left; how many ran. */
  drain(): number;
}

function pane(width: number, height: number, devicePixelRatio?: number): Pane {
  const frames: Array<() => void> = [];
  const resized: Array<[number, number, number]> = [];
  vi.stubGlobal("window", {
    devicePixelRatio,
    requestAnimationFrame: (fn: () => void) => frames.push(fn),
  });
  vi.stubGlobal("document", { body: { hasClass: () => false } });
  const doc = documentOf(page("p1", []));
  const surface = surfaceWith({
    renderer: {
      setLayout: () => {},
      resize: (w: number, h: number, dpr: number) => resized.push([w, h, dpr]),
    },
    surfaceEl: {
      clientWidth: width,
      clientHeight: height,
      ownerDocument: { visibilityState: "visible" },
    },
    sizeWait: new SizeWait(),
    hudLayouts: 0,
    debug: false,
    callbacks: {},
    reportedSizeScale: null,
    doc,
    direction: "vertical",
    pageIndex: 0,
    pinch: null,
    zoomInitialised: true,
    baseScale: 1,
    userZoom: 1,
    minZoom: 1,
    scroller: { position: { x: 0, y: 0 }, setPosition: () => {} },
    updateZoomFloor: () => {},
    ensurePaperSize: () => {},
    syncViewport: () => {},
    settleIfIdle: () => {},
    renderAll: () => {},
    schedulePrefetch: () => {},
  });
  return {
    surface,
    frames,
    resized,
    drain: () => {
      let ran = 0;
      while (frames.length > 0) {
        frames.shift()?.();
        ran++;
      }
      return ran;
    },
  };
}

describe("layout", () => {
  it("tries again for 60 frames while the pane has no size, then leaves it to the observer", () => {
    const p = pane(0, 0);
    run(p.surface, "layout");
    expect(p.drain()).toBe(60);
    expect(p.resized).toEqual([]);
  });

  it("counts a pane with only one side as having no size", () => {
    const wide = pane(800, 0);
    run(wide.surface, "layout");
    expect(wide.drain()).toBe(60);
    const tall = pane(0, 600);
    run(tall.surface, "layout");
    expect(tall.drain()).toBe(60);
  });

  it("gets its full budget back once the pane has been measured", () => {
    const p = pane(0, 0);
    run(p.surface, "layout");
    for (let i = 0; i < 10; i++) p.frames.shift()?.();
    p.frames.length = 0;
    p.surface.surfaceEl = { clientWidth: 800, clientHeight: 600, ownerDocument: document };
    run(p.surface, "layout");
    expect(p.resized).toHaveLength(1);
    p.surface.surfaceEl = { clientWidth: 0, clientHeight: 0, ownerDocument: document };
    run(p.surface, "layout");
    expect(p.drain()).toBe(60);
  });

  it("does nothing once destroyed", () => {
    const p = pane(0, 0);
    p.surface.renderer = null;
    run(p.surface, "layout");
    expect(p.frames).toHaveLength(0);
  });

  it("backs the canvases at the device pixel ratio, at most 3", () => {
    const cases: Array<[number | undefined, number]> = [
      [1, 1],
      [2, 2],
      [2.5, 2.5],
      [3, 3],
      [4, 3],
      [0, 1],
      [undefined, 1],
    ];
    for (const [dpr, expected] of cases) {
      const p = pane(800, 600, dpr);
      run(p.surface, "layout");
      expect(p.resized).toEqual([[800, 600, expected]]);
    }
  });
});

// --- The wet stroke (2026-09-30) ---------------------------------------------------

describe("the wet stroke", () => {
  /** A surface in the middle of a stroke, and every set of runs it hands the renderer. */
  function writing(pressure: boolean) {
    const drawn: InkRun[][] = [];
    const builder = new StrokeBuilder({ minDistance: 1, pressureEnabled: pressure });
    const surface = surfaceWith({
      options: {},
      wetFrame: 7,
      wetTracer: null,
      wetRevision: -1,
      prediction: new PenPrediction(),
      builder,
      activePage: { index: 0 },
      snap: null,
      doc: { pages: [{ images: [] }] },
      toolState: { tool: "pen", penGestures: { scribbleErase: false } },
      renderer: { renderWetRuns: (_page: number, runs: InkRun[]) => drawn.push(runs) },
      currentStyle: () => ({ color: "#000", size: 3, tool: "pen", usePressure: pressure }),
    });
    const frame = (): InkRun[] => {
      run(surface, "drawWet");
      return drawn[drawn.length - 1];
    };
    return { builder, surface, frame };
  }

  it("draws what the pen kept, and nothing ahead of it", () => {
    const { builder, frame } = writing(false);
    builder.add({ x: 0, y: 0, pressure: 0.5 });
    builder.add({ x: 5, y: 0, pressure: 0.5 });
    // Straight to the pen's last point: the half segment still waits for the next.
    expect(frame()).toEqual([{ width: 3, pts: [0, 0, 2.5, 0, 5, 0] }]);
  });

  it("draws the pen's guesses only as a short tail on the frame, never in the stroke (#287)", () => {
    const { builder, surface, frame } = writing(false);
    Object.assign(surface, {
      toPage: (_box: unknown, s: { x: number; y: number }) => s,
      atFitZoom: (n: number) => n,
    });
    builder.add({ x: 0, y: 0, pressure: 0.5 });
    builder.add({ x: 5, y: 0, pressure: 0.5 });
    const prediction = surface.prediction as PenPrediction;
    prediction.set([{ x: 30, y: 0 }], 0);
    // Cut at PREDICT_MAX_PX (6) past the pen's last point.
    expect(frame()).toEqual([{ width: 3, pts: [0, 0, 2.5, 0, 5, 0, 11, 0] }]);
    expect(builder.points()).toHaveLength(6);
    prediction.clear();
    expect(frame()).toEqual([{ width: 3, pts: [0, 0, 2.5, 0, 5, 0] }]);
  });

  it("tells the renderer nothing about sticky notes: wet and dry ink share one colour mapping", () => {
    const calls: unknown[][] = [];
    const builder = new StrokeBuilder({ minDistance: 1, pressureEnabled: false });
    const note = { id: "n1", path: "", x: 0, y: 0, w: 100, h: 100, sticky: { color: "#fde68a" } };
    const surface = surfaceWith({
      options: {},
      wetFrame: 7,
      wetTracer: null,
      wetRevision: -1,
      prediction: new PenPrediction(),
      builder,
      activePage: { index: 0 },
      snap: null,
      doc: { pages: [{ images: [note] }] },
      toolState: { tool: "pen", penGestures: { scribbleErase: false } },
      renderer: { renderWetRuns: (...args: unknown[]) => calls.push(args) },
      currentStyle: () => ({ color: "#000", size: 3, tool: "pen", usePressure: false }),
    });
    builder.add({ x: 10, y: 10, pressure: 0.5 });
    builder.add({ x: 15, y: 10, pressure: 0.5 });
    run(surface, "drawWet");
    // page, runs, style, and the box that changed since the last frame (none
    // on the first): nothing about the note, which could make its live ink
    // differ from its committed ink.
    const last = calls[calls.length - 1];
    expect(last).toHaveLength(4);
    expect(last[3]).toBeNull();
  });

  it("traces each kept point once, and a finished stroke looks as it did wet", () => {
    const { builder, surface, frame } = writing(true);
    const pts = [0, 0, 0.3, 4, 1, 0.35, 8, 3, 0.45, 12, 2, 0.4, 16, 5, 0.3];
    for (let i = 0; i < pts.length; i += 3) {
      builder.add({ x: pts[i], y: pts[i + 1], pressure: pts[i + 2] });
      frame();
    }
    const tracer = surface.wetTracer as InkTracer;
    expect(tracer.length).toBe(5);
    expect(frame()).toEqual(inkRuns(builder.points(), penOptions(3, true)));
  });

  it("traces the stroke afresh when the first pressure reading rewrites its start", () => {
    const { builder, surface, frame } = writing(true);
    builder.add({ x: 0, y: 0, pressure: 0 }); // no reading yet: the fallback
    frame();
    const first = surface.wetTracer;
    builder.add({ x: 5, y: 0, pressure: 0.2 }); // fills in the point before it
    const runs = frame();
    expect(surface.wetTracer).not.toBe(first);
    expect(runs).toEqual(inkRuns(builder.points(), penOptions(3, true)));
    expect(runs[0].width).toBeCloseTo(2 * 3 * (0.5 - 0.6 * 0.3), 9);
  });
});

describe("Undo after Scribble to erase (#485)", () => {
  it("first Undo brings the ink back with the scribble as ink; the second removes the scribble", () => {
    const a = { id: "a", color: "#000", size: 2, tool: "pen", pts: [0, 0, 0.5, 40, 0, 0.5] };
    const page = { id: "p1", strokes: [a], images: [] };
    const doc = { pages: [page] };
    const history = new History();
    const builder = new StrokeBuilder({ minDistance: 1, pressureEnabled: false });
    for (let x = 0; x <= 40; x += 10) builder.add({ x, y: x % 20 === 0 ? 0 : 6, pressure: 0.5 });
    const synced: string[][] = [];
    const surface = surfaceWith({
      doc,
      history,
      debug: false,
      penDownAt: null,
      strokeIds: { next: () => "s9" },
      strokeIndex: { remove: () => undefined },
      renderer: null,
      callbacks: {},
      owns: () => true,
      inkChanged: () => undefined,
      scribbleTargets: () => new Set(["a"]),
      // Joined pages: the scribble's own step gets its mirrors, so the sync
      // runs while it is on the page, before the erase.
      syncMirrors: () => synced.push(ids()),
      currentStyle: () => ({ color: "#e11d48", size: 3, tool: "pen", usePressure: false }),
    });
    const ids = (): string[] => page.strokes.map((s: { id: string }) => s.id);

    const pts = builder.points();
    expect(run(surface, "scribbleErase", { index: 0 }, page, pts, builder, {})).toBe(true);
    expect(ids()).toEqual([]);
    expect(synced).toEqual([["a", "s9"]]);

    history.undo(doc as never);
    expect(ids()).toEqual(["a", "s9"]);
    expect(page.strokes[1]).toMatchObject({ color: "#e11d48", size: 3, tool: "pen", pts });

    history.undo(doc as never);
    expect(ids()).toEqual(["a"]);
  });
});

describe("show when a scribble will erase", () => {
  /** A surface mid-stroke whose scribble would (or would not) erase, and the colours it draws in. */
  function scribbling(opts: { erases: boolean; color?: string; erase?: boolean }) {
    const colors: string[] = [];
    let checks = 0;
    const builder = new StrokeBuilder({ minDistance: 1, pressureEnabled: false });
    builder.add({ x: 0, y: 0, pressure: 0.5 });
    builder.add({ x: 10, y: 0, pressure: 0.5 });
    const surface = surfaceWith({
      options: {},
      wetFrame: 7,
      wetTracer: null,
      wetRevision: -1,
      wetScribble: new ScribblePreviewGate(),
      prediction: new PenPrediction(),
      builder,
      activePage: { index: 0 },
      snap: null,
      doc: { pages: [{ images: [] }] },
      toolState: {
        tool: "pen",
        penGestures: opts.erase === false ? { scribbleErase: false } : {},
      },
      renderer: {
        renderWetRuns: (_page: number, _runs: InkRun[], style: { color: string }) =>
          colors.push(style.color),
      },
      currentStyle: () => ({
        color: opts.color ?? "#000000",
        size: 3,
        tool: "pen",
        usePressure: false,
      }),
      pageAt: () => ({ id: "p1", strokes: [], images: [] }),
      scribbleTargets: () => {
        checks++;
        return opts.erases ? new Set(["s1"]) : null;
      },
    });
    const frame = (): string => {
      run(surface, "drawWet");
      return colors[colors.length - 1];
    };
    return { surface, frame, checks: () => checks };
  }

  it("turns red once the scribble would erase", () => {
    expect(scribbling({ erases: true }).frame()).toBe("#e53935");
  });

  it("turns blue instead for a red pen", () => {
    expect(scribbling({ erases: true, color: "#d32f2f" }).frame()).toBe("#1e88e5");
  });

  it("keeps the pen's colour while the stroke would erase nothing", () => {
    expect(scribbling({ erases: false }).frame()).toBe("#000000");
  });

  it("shows nothing while Scribble to erase itself is off", () => {
    const s = scribbling({ erases: true, erase: false });
    expect(s.frame()).toBe("#000000");
    expect(s.checks()).toBe(0);
  });

  it("checks a few times a second, not every frame", () => {
    const s = scribbling({ erases: true });
    s.frame();
    s.frame();
    s.frame();
    expect(s.checks()).toBe(1);
  });
});

describe("a stroke's first pressure", () => {
  function opts(pressureEnabled: boolean, penPressure: number | null): Record<string, unknown> {
    const surface = surfaceWith({
      penPressure,
      toolState: { pressureEnabled },
      atFitZoom: (v: number) => v,
    });
    return run(surface, "builderOpts");
  }

  it("is the last stroke's median until the pen reads its own", () => {
    expect(opts(true, 0.23).fallbackPressure).toBe(0.23);
    expect(opts(true, null).fallbackPressure).toBe(0.5);
    expect(opts(false, 0.23).fallbackPressure).toBe(0.5);
  });
});

describe("smoothing a pen whose positions arrive rounded (FineNotes#1)", () => {
  function opts(rounded: boolean, coalesced: boolean): Record<string, unknown> {
    const surface = surfaceWith({
      penPressure: null,
      toolState: { pressureEnabled: false },
      atFitZoom: (v: number) => v,
      pointerInput: { strokeRounded: rounded },
      coalescedInput: coalesced,
    });
    return run(surface, "builderOpts");
  }

  it("smooths from both sides, and keeps densify where samples are sparse", () => {
    expect(opts(true, false)).toMatchObject({ smoothing: "centred", densify: true });
    expect(opts(true, true)).toMatchObject({ smoothing: "centred", densify: false });
  });

  it("leaves a pen with exact positions alone", () => {
    expect(opts(false, false)).toMatchObject({ smoothing: "off", densify: true });
    expect(opts(false, true)).toMatchObject({ smoothing: "off", densify: false });
  });

  it("gives the builder the rounding grid in page px where the pen writes (FineNotes#275)", () => {
    const at = (strokeGrid: number | null, baseScale: number, userZoom: number) =>
      run<Record<string, unknown>>(
        surfaceWith({
          penPressure: null,
          toolState: { pressureEnabled: false },
          atFitZoom: (v: number) => v,
          pointerInput: { strokeRounded: strokeGrid !== null, strokeGrid },
          coalescedInput: false,
          baseScale,
          userZoom,
        }),
        "builderOpts",
      );
    // A practice sheet with the whole page on an iPad: 0.45 CSS px per page px.
    expect(at(1, 0.9, 0.5).grid).toBeCloseTo(1 / 0.45, 12);
    // Device px at a ratio of 2, zoomed in to 2 CSS px per page px.
    expect(at(0.5, 1, 2).grid).toBeCloseTo(0.25, 12);
    expect(at(null, 1, 1)).not.toHaveProperty("grid");
  });
});

// --- A Pencil whose contact flickered (2026-10-01) ---------------------------------

// --- Writing over the join of joined pages (discussion #51) ------------------------

describe("commitStroke with the pages joined", () => {
  function joined() {
    const doc = documentOf(page("p1", []), page("p2", []));
    const w = ink(doc);
    const layout = layoutPages(doc.pages, { joined: true });
    Object.assign(w.surface, {
      joined: true,
      board: false,
      pageLayout: layout,
      mirroredStep: null,
    });
    // As the surface keeps it: mirrors out of the index while joined.
    (w.surface.strokeIndex as StrokeIndex).skip = (s) => s.join !== undefined;
    const commit = (stroke: Stroke): unknown =>
      run(w.surface, "commitStroke", layout.boxes[0], doc.pages[0], stroke);
    return { w, doc, layout, commit };
  }

  it("mirrors a stroke over the join on the next page, in its space, in the same undo step", () => {
    const { w, doc, layout, commit } = joined();
    const height = layout.boxes[0].height;
    // Ids come from the surface's sequence, as a drawn stroke's do.
    const id = (w.surface.strokeIds as IdSequence).next();
    const stroke: Stroke = {
      id,
      color: "#000000",
      size: 2,
      tool: "pen",
      pts: [100, height - 50, 0.5, 120, height + 40, 0.5],
      samples: [1, 2, 3, 4],
    };
    commit(stroke);
    const [own] = doc.pages[0].strokes;
    const [mirror] = doc.pages[1].strokes;
    expect(own.join).toBeUndefined();
    expect(mirror.join).toBe(`p1/${id}`);
    expect(mirror.id).toBe(`p1/${id}@p2`);
    expect(mirror.pts).toEqual([100, -50, 0.5, 120, 40, 0.5]);
    expect(mirror.samples).toBeUndefined();
    // No tool acts on a mirror: the index leaves it out.
    expect(w.strokeAt(1, 120, 40)).toBeNull();
    expect(w.history.canUndo()).toBe(true);
    w.undo();
    expect(w.history.canUndo()).toBe(false);
    expect(doc.pages[0].strokes).toEqual([]);
    expect(doc.pages[1].strokes).toEqual([]);
  });

  it("leaves a stroke inside its page alone, and so does a notebook with its pages apart", () => {
    const { w, doc, commit } = joined();
    commit(line("s1", 10, 110, 100));
    expect(doc.pages[0].strokes[0].join).toBeUndefined();
    expect(doc.pages[1].strokes).toEqual([]);
    w.surface.joined = false;
    commit({ ...line("s2", 10, 110, 100), pts: [100, 1400, 0.5, 100, 1500, 0.5] });
    expect(doc.pages[1].strokes).toEqual([]);
  });

  it("a stroke written on a sticky note stays on the note", () => {
    const { doc, layout, commit } = joined();
    const height = layout.boxes[0].height;
    commit({
      ...line("s1", 0, 0, 0),
      pts: [100, height - 5, 0.5, 100, height + 5, 0.5],
      onSticky: "n1",
    });
    expect(doc.pages[1].strokes).toEqual([]);
  });
});

describe("the eraser and the lasso over a join", () => {
  /** Two joined pages; a line from page 1 over the join, mirrored on page 2. */
  function overJoin() {
    const doc = documentOf(page("p1", []), page("p2", []));
    const w = ink(doc);
    const layout = layoutPages(doc.pages, { joined: true });
    Object.assign(w.surface, {
      joined: true,
      board: false,
      pageLayout: layout,
      mirroredStep: null,
      showEraserCursor: () => {},
    });
    (w.surface.strokeIndex as StrokeIndex).skip = (s) => s.join !== undefined;
    const [a, b] = layout.boxes;
    const id = (w.surface.strokeIds as IdSequence).next();
    const owner: Stroke = {
      id,
      color: "#000000",
      size: 2,
      tool: "pen",
      pts: [100, a.height - 60, 0.5, 100, a.height + 60, 0.5],
    };
    run(w.surface, "commitStroke", a, doc.pages[0], owner);
    return { w, doc, a, b, id };
  }

  it("the whole-stroke eraser on the next page takes the owner, and the mirror goes with it", () => {
    const { w, doc, b } = overJoin();
    expect(doc.pages[1].strokes).toHaveLength(1);
    w.surface.toolState = { tool: "eraser", eraserMode: "stroke" };
    w.surface.activePage = b;
    run(w.surface, "eraseAt", b, { x: 100, y: 30 });
    run(w.surface, "eraseCommit");
    expect(doc.pages[0].strokes).toEqual([]);
    expect(doc.pages[1].strokes).toEqual([]);
    w.undo();
    expect(doc.pages[0].strokes).toHaveLength(1);
    expect(doc.pages[1].strokes).toHaveLength(1);
  });

  it("the standard eraser on the next page cuts the owner, and the mirror follows", () => {
    const { w, doc, b } = overJoin();
    w.surface.toolState = { tool: "eraser", eraserMode: "standard" };
    w.surface.activePage = b;
    run(w.surface, "eraseAt", b, { x: 100, y: 30 });
    run(w.surface, "eraseCommit");
    // Two pieces on page 1, both still reaching over the join (the cut is
    // below it), each mirrored on page 2; the erased stretch is on neither.
    const pieces = doc.pages[0].strokes;
    expect(pieces).toHaveLength(2);
    expect(doc.pages[1].strokes.map((s) => s.join)).toEqual(pieces.map((p) => `p1/${p.id}`));
  });

  /** A surface on which a lasso can select and a selection can move. */
  function selecting(w: ReturnType<typeof ink>) {
    w.surface.toolState = { tool: "select" };
    Object.assign(w.surface, {
      selection: null,
      select: (pageId: string, lists: { strokes: Stroke[] }) => {
        w.surface.selection = { ...lists, pageId };
      },
      deselectImage: () => {},
      textBoxFrameOf: () => ({ x: 0, y: 0, w: 0, h: 0 }),
      tableFrameOf: () => ({ x: 0, y: 0, w: 0, h: 0 }),
      editingTextView: () => null,
      syncTextBoxes: () => {},
      syncSelectionOverlay: () => {},
      renderer: { invalidateAll: () => {}, invalidateRegion: () => {} },
      clearSelection: () => {
        run(w.surface, "dropPickUp");
        w.surface.selection = null;
      },
      renderDry: () => true,
    });
  }

  it("a lasso on the next page selects the owner where it is, and changes nothing", () => {
    const { w, doc, b, id } = overJoin();
    selecting(w);
    const before = structuredClone(doc.pages);
    run(w.surface, "selectInside", b, [50, -100, 150, -100, 150, 100, 50, 100]);
    const sel = w.surface.selection as { pageId: string; strokes: Stroke[] };
    expect(sel.pageId).toBe("p1");
    expect(sel.strokes.map((s) => s.id)).toEqual([id]);
    expect(doc.pages).toEqual(before);
    expect(w.history.latest?.label).toBe("Add stroke");
  });

  /** Joined pages with a line of their own each, both in one lasso. */
  function overBoth() {
    const doc = documentOf(
      page("p1", [line("s1", 10, 110, 1300)]),
      page("p2", [line("s2", 10, 110, 100)]),
    );
    const w = ink(doc);
    const layout = layoutPages(doc.pages, { joined: true });
    Object.assign(w.surface, {
      joined: true,
      board: false,
      pageLayout: layout,
      mirroredStep: null,
    });
    (w.surface.strokeIndex as StrokeIndex).skip = (s) => s.join !== undefined;
    selecting(w);
    const [a] = layout.boxes;
    const below = a.height + 200;
    run(w.surface, "selectInside", a, [0, 1200, 200, 1200, 200, below, 0, below]);
    const owned = (): string[][] =>
      doc.pages.map((p) => p.strokes.filter((s) => !s.join).map((s) => s.id));
    return { w, doc, a, owned };
  }

  it("a lasso over both pages leaves each line on its own page, moved or not", () => {
    const { w, doc, owned } = overBoth();
    const before = structuredClone(doc.pages);
    expect((w.surface.selection as { strokes: Stroke[] }).strokes).toHaveLength(2);
    expect(owned()).toEqual([["s1"], ["s2"]]);
    run(w.surface, "transformSpread", w.surface.selection, { kind: "move", dx: 20, dy: -10 });
    expect(owned()).toEqual([["s1"], ["s2"]]);
    expect(doc.pages[1].strokes.find((s) => s.id === "s2")?.pts.slice(0, 2)).toEqual([30, 90]);
    w.undo();
    expect(doc.pages).toEqual(before);
    expect(w.history.canUndo()).toBe(false);
  });

  it("a line moved over the join belongs to the page it lands on, in the one step", () => {
    const { w, doc, a, owned } = overBoth();
    const before = structuredClone(doc.pages);
    run(w.surface, "transformSpread", w.surface.selection, { kind: "move", dx: 0, dy: 300 });
    expect(owned()).toEqual([[], ["s2", "s1"]]);
    const s1 = doc.pages[1].strokes.find((s) => s.id === "s1");
    expect(s1?.pts[1]).toBeCloseTo(1300 + 300 - a.height);
    expect((w.surface.selection as { strokes: Stroke[] }).strokes).toHaveLength(2);
    w.undo();
    expect(doc.pages).toEqual(before);
    expect(w.history.canUndo()).toBe(false);
  });

  it("is brought onto one page for what needs that, and goes back unused", () => {
    const { w, doc, owned } = overBoth();
    const before = structuredClone(doc.pages);
    const whole = run(w.surface, "onOnePage", w.surface.selection) as { pageId: string };
    expect(whole.pageId).toBe("p1");
    expect(owned()).toEqual([["s1", "s2"], []]);
    run(w.surface, "dropPickUp");
    expect(doc.pages).toEqual(before);
    expect(w.history.canUndo()).toBe(false);
  });

  it("puts what was brought together back before an edit that works page by page", () => {
    const { w, doc, owned } = overBoth();
    const before = structuredClone(doc.pages);
    expect((w.surface as { hasSelectedInk?: boolean }).hasSelectedInk).toBe(true);
    expect(doc.pages).toEqual(before);
    run(w.surface, "onOnePage", w.surface.selection);
    Object.assign(w.surface, { syncActionBar: () => {} });
    run(w.surface, "recolorSelection", "#ff0000");
    expect(owned()).toEqual([["s1"], ["s2"]]);
    expect(doc.pages.map((p) => p.strokes[0].color)).toEqual(["#ff0000", "#ff0000"]);
    w.undo();
    expect(doc.pages).toEqual(before);
  });
});

describe("resumeLifted", () => {
  /** A page with one stroke just committed, lifted at (40, 10) a moment ago. */
  function lifted(liftedMsAgo = 10, style: Partial<Stroke> = {}, liftT = performance.now()) {
    const w = ink(documentOf(page("p1", [line("s1", 10, 110, 100)])));
    const builder = new StrokeBuilder({ minDistance: 1, pressureEnabled: false });
    builder.add({ x: 10, y: 10, pressure: 0 });
    builder.addFinal({ x: 40, y: 10, pressure: 0 });
    const stroke: Stroke = { ...line("s2", 10, 40, 10), ...style };
    const command = run(w.surface, "commitStroke", boxOf(w.doc, 0), w.doc.pages[0], stroke);
    Object.assign(w.surface, {
      lastLift: {
        t: liftT,
        boxIndex: 0,
        pageId: "p1",
        x: 40,
        y: 10,
        builder,
        stroke,
        command,
        penDownAt: 1234,
      },
      // The landing's own time stamp.
      penT: liftT + liftedMsAgo,
      penDownAt: 9999,
      circleLoop: null,
      offPageCommand: null,
      debug: false,
      diagSums: { rejoins: 0 },
      userZoom: 1,
      atFitZoom: (v: number) => v,
      currentStyle: () => ({ color: "#000000", size: 2, tool: "pen" }),
    });
    const resume = (x: number, y: number): StrokeBuilder | null =>
      run(w.surface, "resumeLifted", boxOf(w.doc, 0), { x, y });
    return { w, builder, resume };
  }

  it("takes the piece back off the page and hands on its points", () => {
    const { w, builder, resume } = lifted();
    expect(resume(41, 11)).toBe(builder);
    expect(ids(w.doc.pages[0])).toEqual(["s1"]);
    expect(w.strokeAt(0, 25, 10)).toBeNull();
    // As if the piece had never been a step of its own: undo reaches past it.
    expect(w.history.canRedo()).toBe(false);
    // The whole stroke keeps the time its first piece went down.
    expect(w.surface.penDownAt).toBe(1234);
    expect((w.surface.diagSums as { rejoins: number }).rejoins).toBe(1);
    expect(w.surface.lastLift).toBeNull();
  });

  it("leaves a stroke alone when the pen was off the glass for longer", () => {
    const { w, resume } = lifted(200);
    expect(resume(40, 10)).toBeNull();
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2"]);
  });

  // FineNotes#275: a stall hands over a lift and the next landing back to back.
  it("goes by the pen's times, not by when the page handled the events", () => {
    // Up for 100 ms, both events handled just now: a stroke of its own.
    const quick = lifted(100, {}, performance.now() - 100);
    expect(quick.resume(41, 11)).toBeNull();
    expect(ids(quick.w.doc.pages[0])).toEqual(["s1", "s2"]);
    // A 10 ms flicker the page came to 400 ms later is still a flicker.
    const flicker = lifted(10, {}, performance.now() - 400);
    expect(flicker.resume(41, 11)).toBe(flicker.builder);
  });

  it("takes the pen's time from every press, move and lift", () => {
    const s = surfaceWith({
      callbacks: {},
      prediction: { clear: () => undefined },
      pressOverrideOf: () => null,
      toolState: { tool: "pen" },
      markDrawing: () => undefined,
      penDown: () => undefined,
      penLifted: () => undefined,
      penCancelled: () => undefined,
      pressEnded: () => undefined,
      zoomMarquee: null,
      zoomDrag: null,
      activePage: null,
      penAt: null,
    });
    run(s, "penStart", { x: 0, y: 0, t: 100 }, {});
    expect(s.penT).toBe(100);
    run(s, "penMove", [
      { x: 1, y: 0, t: 104 },
      { x: 2, y: 0, t: 108 },
    ]);
    expect(s.penT).toBe(108);
    run(s, "penEnd", { x: 2, y: 0, t: 112 });
    expect(s.penT).toBe(112);
    // WebKit may stamp a cancel with when it made the event, not the pen's
    // time: the pen was last heard at its last sample.
    run(s, "penCancel");
    expect(s.penT).toBe(112);
  });

  /** Marks of 10 px, `up` ms and 5 px apart, whose events are all handled at once. */
  function handledTogether(marks: number, up: number) {
    const w = ink(documentOf(page("p1", [])));
    const box = boxOf(w.doc, 0);
    Object.assign(w.surface, {
      prediction: { clear: () => undefined },
      pressOverrideOf: () => null,
      toolState: { tool: "pen", penGestures: { scribbleErase: false, scribbleFill: false } },
      markDrawing: () => undefined,
      pressEnded: () => undefined,
      zoomMarquee: null,
      zoomDrag: null,
      holdAnchor: null,
      snap: null,
      debug: false,
      diagSums: { rejoins: 0 },
      circleLoop: null,
      offPageCommand: null,
      userZoom: 1,
      atFitZoom: (v: number) => v,
      currentStyle: () => ({ color: "#000000", size: 2, tool: "pen" }),
      snapMode: () => "off",
      penTapsTape: () => false,
      recordDiagnostic: () => undefined,
      highlightLine: () => null,
      notePracticeInput: () => undefined,
      noteCircleLoop: () => undefined,
      noteOffPage: () => undefined,
      strokeHome: (b: unknown, p: unknown) => ({ box: b, page: p }),
      endWetStroke: () => w.surface.builder,
      penDown: (sample: { x: number; y: number }) => {
        const builder =
          run<StrokeBuilder | null>(w.surface, "resumeLifted", box, sample) ??
          new StrokeBuilder({ minDistance: 1, pressureEnabled: false });
        builder.add({ ...sample, pressure: 0 });
        w.surface.builder = builder;
      },
      penLifted: (sample: unknown) => run(w.surface, "finishStroke", box, sample),
    });
    // Long before the page came to them.
    let t = performance.now() - 5000;
    for (let i = 0; i < marks; i++) {
      run(w.surface, "penStart", { x: 10 + i * 15, y: 10, pressure: 0, t }, {});
      run(w.surface, "penEnd", { x: 20 + i * 15, y: 10, pressure: 0, t: t + 60 });
      t += 60 + up;
    }
    return w.doc.pages[0].strokes;
  }

  it("keeps marks written during a stall apart, and still joins a flicker", () => {
    expect(handledTogether(4, 100)).toHaveLength(4);
    expect(handledTogether(4, 10)).toHaveLength(1);
  });

  it("leaves a stroke alone when the pen lands away from where it lifted", () => {
    const { w, resume } = lifted();
    expect(resume(80, 10)).toBeNull();
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2"]);
  });

  it("leaves a stroke alone when the pen changed in between", () => {
    const { w, resume } = lifted(10, { color: "#ff0000" });
    expect(resume(40, 10)).toBeNull();
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2"]);
  });

  it("leaves a stroke alone once anything else was done after it", () => {
    const { w, resume } = lifted();
    w.commit(0, line("s3", 10, 110, 300));
    expect(resume(40, 10)).toBeNull();
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2", "s3"]);
  });
});

// --- The palm's scroll, undone when the pen lands (2026-09-30) --------------------

describe("undoPalm", () => {
  function scene(undo: State | null, at: { x: number; y: number }, zoom = 1) {
    const calls: string[] = [];
    let position = { ...at };
    const surface = surfaceWith({
      palmUndo: undo,
      userZoom: zoom,
      zoomAnim: { from: 1, to: 2 },
      debug: false,
      diagSums: { palmUndo: 0 },
      scroller: {
        get position() {
          return position;
        },
        setPosition: (x: number, y: number) => {
          position = { x, y };
          calls.push(`setPosition ${x},${y}`);
        },
      },
      applyZoom: (z: number, cx: number, cy: number) => calls.push(`applyZoom ${z} at ${cx},${cy}`),
      syncViewport: () => calls.push("syncViewport"),
    });
    return { surface, calls, position: () => position };
  }

  it("puts the page back where it was when the touch landed", () => {
    const s = scene(
      { t: performance.now(), x: 0, y: 400, zoom: 1, cx: 5, cy: 6 },
      { x: 0, y: 460 },
    );
    run(s.surface, "undoPalm");
    expect(s.calls).toEqual(["setPosition 0,400", "syncViewport"]);
    expect(s.surface.palmUndo).toBeNull();
    expect(s.surface.zoomAnim).toBeNull();
    expect((s.surface.diagSums as { palmUndo: number }).palmUndo).toBe(1);
  });

  it("undoes a palm's pinch too", () => {
    const s = scene(
      { t: performance.now(), x: 0, y: 400, zoom: 1, cx: 5, cy: 6 },
      { x: 0, y: 400 },
      1.3,
    );
    run(s.surface, "undoPalm");
    expect(s.calls).toEqual(["applyZoom 1 at 5,6", "setPosition 0,400", "syncViewport"]);
  });

  it("leaves a long, far scroll alone: that finger was scrolling", () => {
    const s = scene(
      { t: performance.now() - 5000, x: 0, y: 0, zoom: 1, cx: 0, cy: 0 },
      { x: 0, y: 900 },
    );
    run(s.surface, "undoPalm");
    expect(s.calls).toEqual([]);
    expect(s.surface.palmUndo).toBeNull();
  });

  it("does nothing when the page never moved, or there was no gesture", () => {
    const still = scene(
      { t: performance.now(), x: 0, y: 10, zoom: 1, cx: 0, cy: 0 },
      { x: 0, y: 10 },
    );
    run(still.surface, "undoPalm");
    expect(still.calls).toEqual([]);
    const none = scene(null, { x: 0, y: 10 });
    run(none.surface, "undoPalm");
    expect(none.calls).toEqual([]);
  });
});

describe("pens and shortcuts (FineNotes#25)", () => {
  function keySurface(practice: object | null = null) {
    const calls: string[] = [];
    const page = blankPage("p0");
    const surface = surfaceWith({
      toolState: { tool: "pen" },
      practice,
      doc: { pages: [page] },
      pageIndex: 0,
      callbacks: { onSavedPen: (n: number) => calls.push(`savedPen(${n})`) },
      select: (id: string) => calls.push(`select(${id})`),
    });
    return { surface, calls };
  }

  it("hands a number key's saved pen to the host, except in a practice file", () => {
    const { surface, calls } = keySurface();
    run(surface, "runKeyAction", { savedPen: 3 });
    expect(calls).toEqual(["savedPen(3)"]);
    const practice = keySurface({ device: "ipad" });
    run(practice.surface, "runKeyAction", { savedPen: 3 });
    expect(practice.calls).toEqual([]);
  });

  it("selects everything on the page being read with Cmd/Ctrl+A", () => {
    const { surface, calls } = keySurface();
    run(surface, "runKeyAction", "select-all");
    expect(calls).toEqual(["select(p0)"]);
    const practice = keySurface({ device: "ipad" });
    run(practice.surface, "runKeyAction", "select-all");
    expect(practice.calls).toEqual([]);
  });

  function routed(state: State = {}) {
    return surfaceWith({
      surfaceEl: { getBoundingClientRect: () => ({ left: 0, top: 0 }) },
      offsetX: 0,
      viewport: { scrollY: 0 },
      baseScale: 1,
      userZoom: 1,
      pageLayout: { boxes: [], width: 100, height: 100, gap: 0 },
      callbacks: {},
      editingTextView: () => null,
      heldText: null,
      stylusMenuUntil: 0,
      penPanning: false,
      ...state,
    });
  }

  const pen = (over: Record<string, unknown> = {}) => ({
    pointerType: "pen",
    button: 0,
    buttons: 1,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    clientX: 50,
    clientY: 50,
    ...over,
  });

  it("moves the page from beside the pages, and draws on them", () => {
    const margin = routed();
    expect(run(margin, "pressRoute", pen())).toBe("pan");
    expect(margin.penPanning).toBe(true);
    const typing = routed({ editingTextView: () => ({}) });
    expect(run(typing, "pressRoute", pen())).toBe("draw");
  });

  it("moves the page with the hand tool wherever the pen lands; a lent tool still wins", () => {
    const hand = routed({ toolState: { tool: "pan" } });
    expect(run(hand, "pressRoute", pen())).toBe("pan");
    expect(hand.penPanning).toBe(true);
    const lent = routed({ toolState: { tool: "pan" } });
    expect(run(lent, "pressRoute", pen({ shiftKey: true }))).toBe("draw");
  });

  it("ignores a barrel set to nothing pressed while hovering, and keeps its menu away", () => {
    const surface = routed({ callbacks: { barrelAction: () => "none" } });
    expect(run(surface, "pressRoute", pen({ button: 2, buttons: 2 }))).toBe("ignore");
    expect(surface.stylusMenuUntil).toBeGreaterThan(0);
  });

  it("lends the eraser or the lasso for one press, never while typing", () => {
    // Ctrl's key-down was heard by the window (FineNotes#439).
    const ctrlDown = { key: "Control", ctrlKey: true, metaKey: false };
    const surface = routed({ practice: null });
    (surface.commandKeys as CommandKeyWatch).keyDown(ctrlDown);
    expect(run(surface, "pressOverrideOf", pen({ shiftKey: true }))).toBe("eraser");
    expect(run(surface, "pressOverrideOf", pen({ ctrlKey: true }))).toBe("select");
    expect(run(surface, "pressOverrideOf", pen({ altKey: true }))).toBe("zoom");
    expect(run(surface, "pressOverrideOf", pen())).toBeNull();
    const practice = routed({ practice: { device: "ipad" } });
    (practice.commandKeys as CommandKeyWatch).keyDown(ctrlDown);
    expect(run(practice, "pressOverrideOf", pen({ ctrlKey: true }))).toBeNull();
    const typing = routed({ editingTextView: () => ({}) });
    expect(run(typing, "pressOverrideOf", pen({ shiftKey: true }))).toBeNull();
  });

  it("runs a lent tool's gesture and does not count it as a use of the tool in hand", () => {
    const calls: string[] = [];
    const gesture = { up: () => calls.push("up"), cancel: () => calls.push("cancel") };
    const surface = surfaceWith({
      toolState: { tool: "pen" },
      pressTool: "eraser",
      gestureOf: (tool: string) => {
        calls.push(`gesture(${tool})`);
        return gesture;
      },
      deferToolUse: () => calls.push("defer"),
    });
    expect(run(surface, "gestureTool")).toBe("eraser");
    run(surface, "finishToolGesture", {}, { x: 0, y: 0 });
    expect(calls).toEqual(["gesture(eraser)", "up"]);
    expect(surface.pressTool).toBeNull();
    expect(run(surface, "gestureTool")).toBe("pen");
    run(surface, "finishToolGesture", {}, { x: 0, y: 0 });
    expect(calls.slice(2)).toEqual(["gesture(pen)", "up", "defer"]);
  });

  it("zooms with an Alt-drag about where the pen came down, within the limits", () => {
    const applyZoom = vi.fn((zoom: number) => {
      surface.userZoom = zoom;
    });
    const surface = routed({
      minZoom: 0.5,
      zoomAnim: null,
      zoomDrag: null,
      direction: "vertical",
      applyZoom,
      snapRowAfterZoom: false,
      settleRowAfterZoom: vi.fn(),
      requestFrame: vi.fn(),
    });
    run(surface, "startZoomDrag", { x: 40, y: 300 });
    expect(surface.zoomDrag).toEqual({
      from: 1,
      x: 40,
      y: 300,
      moved: false,
      tapZoom: false,
    });
    run(surface, "moveZoomDrag", { x: 40, y: 150 });
    expect(applyZoom).toHaveBeenLastCalledWith(2, 40, 300);
    expect(run(surface, "endZoomDrag")).toBe(true);
    expect(surface.zoomDrag).toBeNull();
    expect(run(surface, "endZoomDrag")).toBe(false);
  });

  it("zooms a step in where the magnifier was tapped, unless the pen moved", () => {
    const applyZoom = vi.fn((zoom: number) => {
      surface.userZoom = zoom;
    });
    const surface = routed({
      minZoom: 0.5,
      zoomAnim: null,
      zoomDrag: null,
      direction: "vertical",
      applyZoom,
      snapRowAfterZoom: false,
      settleRowAfterZoom: vi.fn(),
      requestFrame: vi.fn(),
    });
    run(surface, "startZoomDrag", { x: 40, y: 300 }, true);
    run(surface, "endZoomDrag", { x: 41, y: 301 });
    expect(applyZoom).toHaveBeenLastCalledWith(1.25, 41, 301);

    applyZoom.mockClear();
    run(surface, "startZoomDrag", { x: 40, y: 300 }, true);
    run(surface, "moveZoomDrag", { x: 40, y: 260 });
    run(surface, "endZoomDrag", { x: 40, y: 260 });
    // The drag zoomed; its lift adds no tap step.
    expect(applyZoom).toHaveBeenCalledOnce();
    expect(applyZoom.mock.calls[0][0]).toBeGreaterThan(1.25);
  });

  it("shows the crosshair for the pens only, and only when it is picked", () => {
    const classes = new Map<string, boolean>();
    const surface = surfaceWith({
      toolState: { tool: "pen", penType: "ball", color: "#2563eb", size: 4 },
      doc: { pages: [{ backdrop: { kind: "blank" } }] },
      pageIndex: 0,
      paper: { night: false, paper: "#ffffff" },
      baseScale: 1,
      userZoom: 1,
      pinch: null,
      callbacks: {},
      surfaceEl: {
        toggleClass: (name: string, on: boolean) => classes.set(name, on),
        removeClass: (name: string) => classes.set(name, false),
        setCssProps: () => undefined,
      },
    });
    run(surface, "setPenCursor", "crosshair");
    expect(classes.get("is-pen-cursor")).toBe(true);
    expect(classes.get("is-ink-cursor")).toBe(false);
    (surface.toolState as { tool: string }).tool = "eraser";
    run(surface, "syncPenCursor");
    expect(classes.get("is-pen-cursor")).toBe(false);
    (surface.toolState as { tool: string }).tool = "laser";
    run(surface, "syncPenCursor");
    expect(classes.get("is-laser")).toBe(true);
    run(surface, "setPenCursor", "arrow");
    expect(classes.get("is-pen-cursor")).toBe(false);
    expect(classes.get("is-ink-cursor")).toBe(false);
    expect(classes.get("is-no-cursor")).toBe(false);
    // With None the laser keeps its glowing point; the pens show nothing.
    run(surface, "setPenCursor", "none");
    expect(classes.get("is-no-cursor")).toBe(false);
    expect(classes.get("is-ink-cursor")).toBe(true);
    (surface.toolState as { tool: string }).tool = "pen";
    run(surface, "syncPenCursor");
    expect(classes.get("is-no-cursor")).toBe(true);
    expect(classes.get("is-ink-cursor")).toBe(false);
  });

  describe("the ink cursor (FineNotes#27)", () => {
    function inkSurface(state: State = {}) {
      const classes = new Map<string, boolean>();
      const props: Array<Record<string, string>> = [];
      const surface = surfaceWith({
        toolState: { tool: "pen", penType: "ball", color: "#2563eb", size: 4 },
        doc: { pages: [{ backdrop: { kind: "blank" } }] },
        pageIndex: 0,
        paper: { night: false, paper: "#ffffff" },
        baseScale: 2,
        userZoom: 1,
        pinch: null,
        renderer: { highlighterAlpha: 0.4 },
        callbacks: {},
        surfaceEl: {
          toggleClass: (name: string, on: boolean) => classes.set(name, on),
          removeClass: (name: string) => classes.set(name, false),
          setCssProps: (p: Record<string, string>) => props.push(p),
        },
        ...state,
      });
      return { surface, classes, props };
    }

    it("sets the pen's own cursor and its drawing dot as properties", () => {
      const { surface, classes, props } = inkSurface();
      run(surface, "setPenCursor", "ink");
      expect(classes.get("is-ink-cursor")).toBe(true);
      expect(classes.get("is-pen-cursor")).toBe(false);
      expect(props).toHaveLength(1);
      const hover = props[0]["--goodobsidian-pen-cursor"];
      const down = props[0]["--goodobsidian-pen-cursor-drawing"];
      expect(hover).toMatch(/^url\("data:image\/svg\+xml,.*"\) \d+ \d+, crosshair$/);
      expect(decodeURIComponent(hover)).toContain("fill='#2563eb'");
      expect(decodeURIComponent(down)).toContain("r='1'");
    });

    it("shows the highlighter's tip: a circle, or a bar with the chisel", () => {
      let tip = "round";
      const { surface, props } = inkSurface({
        toolState: { tool: "highlighter", penType: "ball", color: "#facc15", size: 4 },
        callbacks: { highlighterTip: () => tip },
      });
      run(surface, "setPenCursor", "ink");
      tip = "chisel";
      run(surface, "refreshPenCursor");
      expect(props).toHaveLength(2);
      const [round, chisel] = props.map((p) => decodeURIComponent(p["--goodobsidian-pen-cursor"]));
      expect(round).toContain("<circle");
      expect(round).not.toContain("<rect");
      expect(chisel).toContain("<rect");
    });

    it("draws again only when the tool, colour, width or zoom changes it", () => {
      const { surface, props } = inkSurface();
      run(surface, "setPenCursor", "ink");
      run(surface, "refreshPenCursor");
      run(surface, "syncInkCursor");
      expect(props).toHaveLength(1);
      (surface.toolState as { color: string }).color = "#e03131";
      run(surface, "refreshPenCursor");
      expect(props).toHaveLength(2);
      surface.userZoom = 3;
      run(surface, "syncInkCursor");
      expect(props).toHaveLength(3);
      // Not mid-pinch: the cursor is drawn once the pinch ends.
      surface.pinch = { raw: 4, centerX: 0, centerY: 0 };
      surface.userZoom = 4;
      run(surface, "syncInkCursor");
      expect(props).toHaveLength(3);
      surface.pinch = null;
      run(surface, "syncInkCursor");
      expect(props).toHaveLength(4);
      (surface.toolState as { tool: string }).tool = "laser";
      run(surface, "syncPenCursor");
      expect(props).toHaveLength(5);
      expect(decodeURIComponent(props[4]["--goodobsidian-pen-cursor"])).toContain("#ff3b30");
    });

    it("shows the ink as a dark page shows it", () => {
      const { surface, props } = inkSurface({
        toolState: { tool: "pen", penType: "ball", color: "#1a1a1a", size: 4 },
        paper: { night: true, paper: "#383838", keepPdf: false },
      });
      run(surface, "setPenCursor", "ink");
      const svg = decodeURIComponent(props[0]["--goodobsidian-pen-cursor"]);
      expect(svg).not.toContain("fill='#1a1a1a'");
    });

    it("draws nothing for the eraser, nor with another style", () => {
      const eraser = inkSurface({ toolState: { tool: "eraser" } });
      run(eraser.surface, "setPenCursor", "ink");
      expect(eraser.classes.get("is-ink-cursor")).toBe(false);
      expect(eraser.props).toHaveLength(0);
      const crosshair = inkSurface();
      run(crosshair.surface, "setPenCursor", "crosshair");
      expect(crosshair.props).toHaveLength(0);
    });

    it("marks the page while the pen is down, with the ink cursor only", () => {
      const { surface, classes } = inkSurface();
      run(surface, "setPenCursor", "ink");
      run(surface, "markDrawing", true);
      expect(classes.get("is-drawing")).toBe(true);
      run(surface, "markDrawing", false);
      expect(classes.get("is-drawing")).toBe(false);
      run(surface, "markDrawing", true);
      run(surface, "setPenCursor", "arrow");
      expect(classes.get("is-drawing")).toBe(false);
      run(surface, "markDrawing", true);
      expect(classes.get("is-drawing")).toBe(false);
    });
  });
});

describe("ink pressure", () => {
  it("draws the pages' ink by the pressure setting, not by the pen in hand", () => {
    const frames: string[] = [];
    const s = surfaceWith({
      toolState: { pressureEnabled: true },
      inkPressure: true,
      tilesPressure: true,
      requestFrame: () => frames.push("frame"),
    });
    // Picking the ball pen: new strokes record no pressure; the ink already
    // on the page is not redrawn.
    run(s, "setPressure", false);
    expect(s.toolState).toEqual({ pressureEnabled: false });
    expect(s.inkPressure).toBe(true);
    expect(frames).toEqual([]);
    // The setting switched off: every stroke is traced again, evenly.
    run(s, "setInkPressure", false);
    expect(s.inkPressure).toBe(false);
    expect(frames).toEqual(["frame"]);
    run(s, "setInkPressure", false);
    expect(frames).toEqual(["frame"]);
  });
});

describe("size preview scales", () => {
  it("pen widths and the eraser both grow with the zoom: their sizes are the paper's", () => {
    const s = surfaceWith({ baseScale: 0.8, userZoom: 2.5 });
    expect(run(s, "sizePreviewScales")).toMatchObject({ pen: 2, eraser: 2 });
  });

  it("erases the same patch of paper at every zoom", () => {
    const at = (userZoom: number) =>
      run(
        surfaceWith({ baseScale: 0.8, userZoom, toolState: { tool: "eraser", eraserSize: 24 } }),
        "eraserSize",
      );
    expect(at(1)).toBe(at(5));
  });

  it("tells the host once each time they change, so the toolbar's marks follow", () => {
    const told = vi.fn();
    const s = surfaceWith({
      baseScale: 1,
      userZoom: 1,
      reportedSizeScale: null,
      callbacks: { onSizeScale: told },
    });
    run(s, "reportSizeScale");
    run(s, "reportSizeScale");
    expect(told).toHaveBeenCalledTimes(1);
    s.userZoom = 3;
    run(s, "reportSizeScale");
    run(s, "reportSizeScale");
    expect(told).toHaveBeenCalledTimes(2);
    // A pane of another width moves the eraser's scale alone.
    s.baseScale = 1.2;
    run(s, "reportSizeScale");
    expect(told).toHaveBeenCalledTimes(3);
  });
});

describe("the Zoom box auto-advance", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function advanceSurface(on: boolean, box = { x: 100, y: 200, w: 150, h: 80 }) {
    vi.useFakeTimers();
    vi.stubGlobal("window", {
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
    });
    const frame = vi.fn();
    const sync = vi.fn();
    const surface = surfaceWith({
      zoomBox: { pageId: "p1", box, originX: 100 },
      zoomPositionHistory: [],
      pageLayout: {
        boxes: [
          { id: "p1", width: 800, height: 600 },
          { id: "p2", width: 800, height: 600 },
        ],
      },
      zoomStrokeMaxX: box.x + box.w * 0.67,
      callbacks: {
        zoomBoxAutoAdvance: () => on,
        zoomBoxAutoAdvanceThreshold: () => 33,
        zoomBoxLineStep: () => 0,
      },
      boxForPage: () => ({ width: 800, height: 600 }),
      syncZoomTarget: sync,
      ensureZoomTargetVisible: vi.fn(),
      requestFrame: frame,
    });
    return { surface, sync, frame };
  }

  it("does nothing while the toggle is off", () => {
    const { surface } = advanceSurface(false);
    run(surface, "scheduleZoomAdvance");
    expect(surface.zoomAdvanceTimer).toBeNull();
    vi.advanceTimersByTime(1000);
    expect((surface.zoomBox as { box: { x: number } }).box.x).toBe(100);
  });

  it("steps right after the pause when a stroke reached two thirds", () => {
    const { surface, frame } = advanceSurface(true);
    run(surface, "scheduleZoomAdvance");
    expect(surface.zoomAdvanceTimer).not.toBeNull();
    vi.advanceTimersByTime(399);
    expect((surface.zoomBox as { box: { x: number } }).box.x).toBe(100);
    vi.advanceTimersByTime(1);
    expect((surface.zoomBox as { box: { x: number } }).box.x).toBe(198);
    expect(frame).toHaveBeenCalled();
  });

  it("wraps to the next line when the box is already at the right margin", () => {
    const { surface } = advanceSurface(true, { x: 650, y: 200, w: 150, h: 80 });
    run(surface, "scheduleZoomAdvance");
    vi.advanceTimersByTime(400);
    expect((surface.zoomBox as { box: { x: number; y: number } }).box).toMatchObject({
      x: 100,
      y: 280,
    });
  });

  it("lets Back restore the exact position before a forward wrap", () => {
    const { surface } = advanceSurface(true, { x: 650, y: 200, w: 150, h: 80 });
    run(surface, "advanceZoomBox");
    expect((surface.zoomBox as { box: { x: number; y: number } }).box).toMatchObject({
      x: 100,
      y: 280,
    });
    run(surface, "previousZoomBox");
    expect(
      (surface.zoomBox as { box: { x: number; y: number; w: number; h: number } }).box,
    ).toEqual({
      x: 650,
      y: 200,
      w: 150,
      h: 80,
    });
  });

  it("goes on to the next page from the last line, and Back returns to it", () => {
    const { surface } = advanceSurface(true, { x: 650, y: 520, w: 150, h: 80 });
    run(surface, "advanceZoomBox");
    const zoomBox = surface.zoomBox as { pageId: string; box: { x: number; y: number } };
    expect(zoomBox.pageId).toBe("p2");
    expect(zoomBox.box).toMatchObject({ x: 100, y: 0 });
    run(surface, "previousZoomBox");
    expect(zoomBox.pageId).toBe("p1");
    expect(zoomBox.box).toMatchObject({ x: 650, y: 520 });
  });

  it("cancels a pending step when another stroke starts", () => {
    const { surface } = advanceSurface(true);
    run(surface, "scheduleZoomAdvance");
    run(surface, "cancelZoomAdvance");
    vi.advanceTimersByTime(1000);
    expect((surface.zoomBox as { box: { x: number } }).box.x).toBe(100);
  });

  it("asks the host to keep the toggle when the button changes it", () => {
    const changed = vi.fn();
    const surface = surfaceWith({
      callbacks: { onZoomBoxAutoAdvance: changed, zoomBoxAutoAdvance: () => false },
      zoomAutoAdvanceButton: null,
    });
    run(surface, "setZoomAutoAdvance", true);
    expect(changed).toHaveBeenCalledWith(true);
  });
});

describe("the Zoom box target's presses", () => {
  class FakeElement {
    closest(_selector?: string): unknown {
      return null;
    }
  }

  function pressOn(
    kind: "body" | "badge" | "handle",
    pointerType: string,
    tool: string,
    selected = true,
  ) {
    vi.stubGlobal("HTMLElement", FakeElement);
    const capture = vi.fn();
    const handle = Object.assign(new FakeElement(), {
      dataset: { zoomHandle: "se" },
      setPointerCapture: capture,
    });
    const badge = Object.assign(new FakeElement(), { dataset: { zoomMove: "true" } });
    const target = Object.assign(new FakeElement(), {
      closest: (selector: string) =>
        selector === "[data-zoom-handle]"
          ? kind === "handle"
            ? handle
            : null
          : selector === "[data-zoom-move]" && kind === "badge"
            ? badge
            : null,
    });
    const frameCapture = vi.fn();
    const surface = surfaceWith({
      zoomTargetDrag: null,
      zoomBox: { pageId: "p1", box: { x: 10, y: 20, w: 100, h: 80 }, selected },
      toolState: { tool },
      callbacks: { onlyStylusMode: () => true },
      zoomTargetEl: { setPointerCapture: frameCapture },
      boxForPage: () => ({}),
      pagePoint: () => ({ x: 10, y: 20 }),
    });
    const event = {
      target,
      button: 0,
      pointerType,
      pointerId: 7,
      clientX: 0,
      clientY: 0,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    } as unknown as PointerEvent;
    run(surface, "onZoomTargetPointerDown", event);
    return { surface, event, capture, frameCapture };
  }

  it("moves a selected frame with a finger even while a writing tool is chosen", () => {
    const { surface, event, frameCapture } = pressOn("body", "touch", "pen");
    expect((surface.zoomTargetDrag as { handle: string }).handle).toBe("move");
    expect(event.preventDefault).toHaveBeenCalled();
    expect(event.stopPropagation).toHaveBeenCalled();
    expect(frameCapture).toHaveBeenCalledWith(7);
  });

  it("resizes a selected frame from a corner with a finger in Stylus-only mode", () => {
    const { surface, event, capture } = pressOn("handle", "touch", "pen");
    expect((surface.zoomTargetDrag as { handle: string }).handle).toBe("se");
    expect(event.preventDefault).toHaveBeenCalled();
    expect(capture).toHaveBeenCalledWith(7);
  });

  it("resizes a selected frame from an edge with a finger in Stylus-only mode", () => {
    vi.stubGlobal("HTMLElement", FakeElement);
    const capture = vi.fn();
    const handle = Object.assign(new FakeElement(), {
      dataset: { zoomHandle: "e" },
      setPointerCapture: capture,
    });
    const target = Object.assign(new FakeElement(), {
      closest: (selector: string) => (selector === "[data-zoom-handle]" ? handle : null),
    });
    const surface = surfaceWith({
      zoomTargetDrag: null,
      zoomBox: { pageId: "p1", box: { x: 10, y: 20, w: 100, h: 80 }, selected: true },
      callbacks: { onlyStylusMode: () => true },
      zoomTargetEl: { setPointerCapture: vi.fn() },
      boxForPage: () => ({}),
      pagePoint: () => ({ x: 10, y: 20 }),
    });
    const event = {
      target,
      button: 0,
      pointerType: "touch",
      pointerId: 7,
      clientX: 0,
      clientY: 0,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    } as unknown as PointerEvent;
    run(surface, "onZoomTargetPointerDown", event);
    expect((surface.zoomTargetDrag as { handle: string }).handle).toBe("e");
    expect(event.preventDefault).toHaveBeenCalled();
    expect(capture).toHaveBeenCalledWith(7);
  });

  it("moves the frame on the first press, with no tap to select it first", () => {
    const { surface, event } = pressOn("body", "pen", "pen", false);
    expect((surface.zoomTargetDrag as { handle: string }).handle).toBe("move");
    expect(event.preventDefault).toHaveBeenCalled();
    expect(event.stopPropagation).toHaveBeenCalled();
  });

  it("moves a selected body or badge with the pen, whatever the tool", () => {
    expect(
      (pressOn("badge", "pen", "highlighter").surface.zoomTargetDrag as { handle: string }).handle,
    ).toBe("move");
    expect(
      (pressOn("body", "pen", "pen").surface.zoomTargetDrag as { handle: string }).handle,
    ).toBe("move");
  });

  it("resizes a selected frame from a corner handle before considering the tool", () => {
    const { surface, capture } = pressOn("handle", "pen", "pen");
    expect((surface.zoomTargetDrag as { handle: string }).handle).toBe("se");
    expect(capture).toHaveBeenCalledWith(7);
  });

  it("resizes from a handle on the first press", () => {
    const { surface } = pressOn("handle", "pen", "pen", false);
    expect((surface.zoomTargetDrag as { handle: string }).handle).toBe("se");
  });

  it("moves the selected frame body under the Magnifier with a mouse", () => {
    const { surface } = pressOn("body", "mouse", "zoom");
    expect((surface.zoomTargetDrag as { handle: string }).handle).toBe("move");
  });
});

describe("writing in the Zoom box", () => {
  const box = { x: 100, y: 200, w: 100, h: 50 };

  /** A box shown 4x in a 400 x 200 canvas; the page fits at 0.8 CSS px per page px. */
  function boxSurface(extra: State = {}): State {
    return surfaceWith({
      zoomBox: { pageId: "p1", box: { ...box }, originX: box.x },
      prediction: new PenPrediction(),
      zoomCanvas: {
        getBoundingClientRect: () => ({ left: 10, top: 20, width: 400, height: 200 }),
      },
      zoomCanvasRect: null,
      baseScale: 0.8,
      userZoom: 1,
      strokeInBox: false,
      toolState: { tool: "pen" },
      callbacks: {},
      boxForPage: () => ({ x: 40, y: 0, width: 800, height: 1000 }),
      toPage: (b: { x: number; y: number }, at: { x: number; y: number }) => ({
        x: at.x - b.x,
        y: at.y - b.y,
      }),
      ...extra,
    });
  }

  it("measures gesture lengths at the box's magnification while the pen writes there", () => {
    const s = boxSurface();
    // On the page, at fit zoom, a tuned length is itself.
    expect(run(s, "atFitZoom", 8)).toBe(8);
    s.strokeInBox = true;
    // 4 CSS px per page px in the box is a page zoom of 4 / 0.8 = 5.
    expect(run<number>(s, "atFitZoom", 8)).toBeCloseTo(1.6);
    expect(s.gestureScale).toBeCloseTo(4);
  });

  it("maps a point in the box's canvas to its point on the page, in layout space", () => {
    const s = boxSurface();
    // The canvas's top-left (10, 20) is the box's top-left; the page sits at x 40.
    expect(run(s, "zoomClientToLayout", 10, 20)).toEqual({ x: 140, y: 200 });
    expect(run(s, "zoomClientToLayout", 210, 120)).toEqual({ x: 190, y: 225 });
  });

  it("draws with a pen in the box, and ignores its margins and the magnifier", () => {
    const s = boxSurface({
      zoomCanvas: {
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 400 }),
      },
    });
    const pen = (x: number, y: number) =>
      ({ pointerType: "pen", button: 0, buttons: 1, clientX: x, clientY: y }) as PointerEvent;
    expect(run(s, "zoomBoxRoute", pen(200, 200))).toBe("draw");
    // A 2:1 box in a square canvas leaves a margin above and below the content.
    expect(run(s, "zoomBoxRoute", pen(200, 20))).toBe("ignore");
    s.toolState = { tool: "zoom" };
    expect(run(s, "zoomBoxRoute", pen(200, 200))).toBe("ignore");
  });

  it("moves the view, not writes, with Space held", () => {
    const s = boxSurface({
      zoomCanvas: {
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 400 }),
      },
      handHeld: true,
    });
    const pen = { pointerType: "pen", button: 0, buttons: 1, clientX: 200, clientY: 200 };
    expect(run(s, "zoomBoxRoute", pen as PointerEvent)).toBe("ignore");
  });

  it("keeps a tap in the box a dot", () => {
    const penDown = vi.fn();
    const s = boxSurface({
      pressOverrideOf: () => null,
      markDrawing: vi.fn(),
      penDown,
    });
    // In the box every point lies inside the target: still a dot, a full stop.
    const inside = { x: 150, y: 220, pressure: 0, tiltX: 0, tiltY: 0, altitude: Number.NaN };
    run(s, "penStart", inside, { pointerType: "pen", button: 0, buttons: 1 });
    expect(penDown).toHaveBeenCalledWith(inside);
  });

  it("measures auto-advance against the box in page space, not layout space", () => {
    const penEnd = vi.fn();
    const scheduleZoomAdvance = vi.fn();
    const s = boxSurface({
      cancelZoomAdvance: vi.fn(),
      cancelZoomSlide: vi.fn(),
      penStart: vi.fn(),
      penMove: vi.fn(),
      penEnd,
      scheduleZoomAdvance,
    });
    const at = (x: number) => ({ x, y: 220, pressure: 0.4, tiltX: 0, tiltY: 0, altitude: 0 });
    // Layout x 40 + 120: page x 120, a fifth of the way into the box.
    run(s, "zoomStrokeStart", at(160), {});
    expect(s.strokeInBox).toBe(true);
    run(s, "zoomStrokeMove", [at(170), at(165)]);
    run(s, "zoomStrokeEnd", at(150));
    expect(s.zoomStrokeMaxX).toBe(130);
    expect(penEnd).toHaveBeenCalled();
    expect(scheduleZoomAdvance).toHaveBeenCalled();
    // The pen's gesture lengths go back to the page's once it lifts.
    expect(s.strokeInBox).toBe(false);
    expect(s.zoomStroke).toBe(false);
  });

  it("keeps the ink of a held pen that WebKit cancels, as on the page", () => {
    const penCancel = vi.fn();
    const s = boxSurface({ penCancel, scheduleZoomAdvance: vi.fn(), strokeInBox: true });
    run(s, "zoomStrokeCancel");
    expect(penCancel).toHaveBeenCalled();
    expect(s.strokeInBox).toBe(false);
  });
});

describe("an Alt press with the Zoom box on", () => {
  function zoomSurface(tool: string): { s: State; calls: string[] } {
    const calls: string[] = [];
    const s = surfaceWith({
      toolState: { tool, zoomBox: true },
      zoomBox: null,
      prediction: new PenPrediction(),
      callbacks: {},
      pressOverrideOf: (press: { altKey?: boolean }) => (press.altKey ? "zoom" : null),
      startZoomMarquee: () => {
        calls.push("marquee");
        return true;
      },
      startZoomDrag: () => void calls.push("drag"),
      markDrawing: () => undefined,
      penDown: () => void calls.push("draw"),
    });
    return { s, calls };
  }

  it("zooms by dragging under any tool, never draws the box's target", () => {
    const { s, calls } = zoomSurface("pen");
    run(s, "penStart", { x: 10, y: 10 }, { altKey: true });
    expect(calls).toEqual(["drag"]);
  });

  it("leaves the target to the Magnifier in hand", () => {
    const { s, calls } = zoomSurface("zoom");
    run(s, "penStart", { x: 10, y: 10 }, { altKey: false });
    expect(calls).toEqual(["marquee"]);
  });
});

describe("the Zoom box's first-drag catcher", () => {
  function catcherSurface(onlyStylus: boolean): { s: State; hidden: () => boolean } {
    let hidden = true;
    const s = surfaceWith({
      toolState: { tool: "zoom", zoomBox: true },
      zoomBox: null,
      zoomMarqueePointer: null,
      zoomCatcherEl: { toggleClass: (_c: string, on: boolean) => void (hidden = on) },
      callbacks: { onlyStylusMode: () => onlyStylus },
    });
    return { s, hidden: () => hidden };
  }

  it("stays away without Stylus-only mode, so a finger still pans and pinches", () => {
    const { s, hidden } = catcherSurface(false);
    run(s, "syncZoomCatcher");
    expect(hidden()).toBe(true);
  });

  it("covers the page in Stylus-only mode, where a finger draws the target", () => {
    const { s, hidden } = catcherSurface(true);
    run(s, "syncZoomCatcher");
    expect(hidden()).toBe(false);
  });
});

describe("the lasso on a PDF's tab", () => {
  /** A lasso of `mode` lifted over a slide; `onTab` makes it a PDF's tab. */
  function lift(mode: "rect" | "free", onTab: boolean, inkInside: boolean) {
    const calls: string[] = [];
    const loop = [10, 10, 200, 10, 200, 120, 10, 120];
    const surface = surfaceWith({
      lasso: {
        box: { index: 0 },
        mode,
        origin: { x: 10, y: 10 },
        to: { x: 200, y: 120 },
        held: false,
        path: { points: loop },
      },
      activePage: null,
      renderer: null,
      callbacks: onTab ? { onSnippetStart: () => null } : {},
      stopPress: () => undefined,
      endTextSweep: () => undefined,
      lassoLoop: () => loop,
      keepOutline: () => calls.push("outline"),
      selectInside: () => calls.push("select"),
      liveSelection: () => (inkInside && calls.includes("select") ? { pageId: "p1" } : null),
      groupBounds: () => ({ minX: 20, minY: 20, maxX: 60, maxY: 40 }),
      dropSelection: () => calls.push("drop"),
      showEmptyLasso: () => calls.push("area"),
      pageAt: () => ({ id: "p1" }),
      boxForPage: () => null,
      joined: true,
    });
    Object.defineProperty(surface, "fixedPages", { value: onTab });
    Object.defineProperty(surface, "gestureScale", { value: 1 });
    run(surface, "selectEnd");
    return calls;
  }

  for (const mode of ["rect", "free"] as const) {
    it(`keeps the lassoed area (${mode}), with ink in it or not`, () => {
      expect(lift(mode, true, true)).toEqual(["drop", "area"]);
      expect(lift(mode, true, false)).toEqual(["drop", "area"]);
    });
  }

  it("selects the ink inside on the notes, as before", () => {
    expect(lift("rect", false, true)).toEqual(["select"]);
    expect(lift("free", false, true)).toEqual(["select", "outline"]);
    expect(lift("rect", false, false)).toEqual(["select", "area"]);
  });
});

describe("Tidy on a selection", () => {
  /** One written line that climbs: letters as small zigzags, 24 of them in six words. */
  function climbingLine(slope = 0.06): Stroke[] {
    const strokes: Stroke[] = [];
    let x = 40;
    let t0 = 0;
    for (let word = 0; word < 6; word++) {
      for (let letter = 0; letter < 4; letter++) {
        const base = 300 - slope * (x - 40);
        const pts: number[] = [];
        const corners = [
          [0, -12],
          [2.5, 0],
          [5, -12],
          [7.5, 0],
          [10, -12],
        ];
        for (let c = 0; c + 1 < corners.length; c++) {
          for (let k = 0; k < 6; k++) {
            const f = k / 6;
            pts.push(
              Math.round((x + corners[c][0] + f * (corners[c + 1][0] - corners[c][0])) * 100) / 100,
              Math.round((base + corners[c][1] + f * (corners[c + 1][1] - corners[c][1])) * 100) /
                100,
              0.5,
            );
          }
        }
        pts.push(x + 10, Math.round((base - 12) * 100) / 100, 0.5);
        t0 += 300;
        strokes.push({ id: `w${strokes.length}`, color: "#000000", size: 2, tool: "pen", pts, t0 });
        x += 13;
      }
      x += 13;
    }
    return strokes;
  }

  function tidySurface(strokes: Stroke[], locked = false) {
    const p = page("p1", strokes);
    const doc = documentOf(p);
    const history = new History();
    const calls = { invalidated: 0, changed: 0, overlay: 0, indexed: 0 };
    const sel = { pageId: "p1", strokes: p.strokes, images: [], textBoxes: [] };
    const surface = surfaceWith({
      doc,
      history,
      groupDrag: null,
      callbacks: { isLocked: () => locked },
      liveSelection: () => sel,
      boxForPage: () => boxOf(doc, 0),
      groupBounds: () => ({ minX: 0, minY: 0, maxX: 500, maxY: 400 }),
      renderer: { invalidateRegion: () => calls.invalidated++ },
      strokeIndex: { refreshPages: () => calls.indexed++ },
      selectionOutline: null,
      renderDry: () => undefined,
      syncSelectionOverlay: () => calls.overlay++,
      changed: () => calls.changed++,
    });
    return { surface, doc, history, calls, page: p };
  }

  const bottomOf = (s: Stroke): number => Math.max(...s.pts.filter((_, i) => i % 3 === 1));

  it("levels the selected line in one undo step, and keeps the same strokes selected", () => {
    const strokes = climbingLine();
    const before = strokes.map((s) => [...s.pts]);
    const { surface, doc, history, calls, page: p } = tidySurface(strokes);
    run(surface, "tidySelection");
    const spread = (v: number[]): number => Math.max(...v) - Math.min(...v);
    expect(
      spread(before.map((pts) => Math.max(...pts.filter((_, i) => i % 3 === 1)))),
    ).toBeGreaterThan(15);
    expect(spread(p.strokes.map(bottomOf))).toBeLessThan(5);
    // The page holds the same stroke objects, each with as many points as before.
    expect(p.strokes).toHaveLength(before.length);
    p.strokes.forEach((s, i) => {
      expect(s).toBe(strokes[i]);
      expect(s.pts).toHaveLength(before[i].length);
    });
    // The stroke index files the moved strokes again (the reviewer's finding, 24 November).
    expect(calls).toEqual({ invalidated: 1, changed: 1, overlay: 1, indexed: 1 });
    history.undo(doc);
    p.strokes.forEach((s, i) => expect(s.pts).toEqual(before[i]));
  });

  it("does nothing on a locked notebook, and nothing when there is nothing to tidy", () => {
    const strokes = climbingLine();
    const locked = tidySurface(strokes, true);
    run(locked.surface, "tidySelection");
    expect(locked.calls.changed).toBe(0);
    const one = tidySurface([line("only", 100, 140, 200)]);
    notices.length = 0;
    run(one.surface, "tidySelection");
    expect(one.calls.changed).toBe(0);
    expect(one.history.undo(one.doc)).toBeNull();
    // Never silent: the user asked, so a notice says nothing was there to tidy.
    expect(notices).toEqual(["Nothing to beautify: already neat, or not a line of writing."]);
  });

  it("levels a line climbing 16 degrees: steeper than an automatic tidy would", () => {
    const strokes = climbingLine(Math.tan((16 * Math.PI) / 180));
    const { surface, page: p } = tidySurface(strokes);
    notices.length = 0;
    run(surface, "tidySelection");
    const spread = (v: number[]): number => Math.max(...v) - Math.min(...v);
    expect(spread(p.strokes.map(bottomOf))).toBeLessThan(5);
    expect(notices).toEqual([]);
  });

  describe("Beautify (Tidy and Neaten as one action, design rulings 2026-11-24)", () => {
    /** The tidy surface with the writer's callbacks and what selectionFrameEl needs. */
    function beautifySurface(neaten?: () => Promise<{ kind: string }>, can = true) {
      const t = tidySurface(climbingLine());
      const state = t.surface as unknown as Record<string, unknown>;
      const callbacks = state.callbacks as Record<string, unknown>;
      if (neaten) callbacks.onNeaten = neaten;
      callbacks.canNeaten = () => can;
      state.selection = { pageId: "p1", strokes: t.page.strokes, images: [], textBoxes: [] };
      state.selectionFrameEl = { addClass: () => undefined, removeClass: () => undefined };
      return t;
    }
    const spread = (s: Stroke[]): number =>
      Math.max(...s.map(bottomOf)) - Math.min(...s.map(bottomOf));

    it("tidies at once where no writer can be had", async () => {
      const { surface, history, page: p } = beautifySurface(undefined, false);
      await run<Promise<void>>(surface, "beautifySelection");
      expect(spread(p.strokes)).toBeLessThan(5);
      expect(history.canUndo()).toBe(true);
    });

    it("tidies when the writer has nothing to rewrite", async () => {
      let asked = 0;
      const { surface, page: p } = beautifySurface(() => {
        asked++;
        return Promise.resolve({ kind: "tidy" });
      });
      await run<Promise<void>>(surface, "beautifySelection");
      expect(asked).toBe(1);
      expect(spread(p.strokes)).toBeLessThan(5);
    });

    it("changes nothing when the work was stopped (an edit, the selection left)", async () => {
      const {
        surface,
        history,
        page: p,
      } = beautifySurface(() => Promise.resolve({ kind: "stopped" }));
      const before = spread(p.strokes);
      await run<Promise<void>>(surface, "beautifySelection");
      expect(spread(p.strokes)).toBe(before);
      expect(history.canUndo()).toBe(false);
    });
  });

  it("offers Beautify this word on a held word of a 16 degree line, and on a word alone", () => {
    const strokes = climbingLine(Math.tan((16 * Math.PI) / 180));
    const steep = tidySurface(strokes);
    const action = run<SelectionAction | null>(
      steep.surface,
      "beautifyWordAction",
      steep.page,
      strokes[5],
    );
    expect(action?.id).toBe("beautify-word");
    const word = strokes.slice(0, 4);
    const lone = tidySurface(word);
    const alone = run<SelectionAction | null>(
      lone.surface,
      "beautifyWordAction",
      lone.page,
      word[1],
    );
    expect(alone?.id).toBe("beautify-word");
  });
});

const { Platform } = (await import("obsidian")) as unknown as {
  Platform: Record<string, boolean | undefined>;
};

describe("Cmd or Ctrl on a press counts only when its key was seen going down (FineNotes#439)", () => {
  afterEach(() => {
    delete Platform.isIosApp;
  });

  const penDown = (keys: Partial<typeof noKeys> = {}) => ({
    pointerType: "pen",
    button: 0,
    buttons: 1,
    ...noKeys,
    ...keys,
  });

  /** A window or document that keeps its listeners, so a test can send it events. */
  function target(extra: State = {}) {
    const listeners = new Map<string, Set<(event: unknown) => void>>();
    return {
      ...extra,
      addEventListener: (type: string, handler: (event: unknown) => void) => {
        const set = listeners.get(type) ?? new Set();
        set.add(handler);
        listeners.set(type, set);
      },
      removeEventListener: (type: string, handler: (event: unknown) => void) => {
        listeners.get(type)?.delete(handler);
      },
      emit: (type: string, event: unknown = {}) => {
        for (const handler of [...(listeners.get(type) ?? [])]) handler(event);
      },
    };
  }

  /** A surface listening to a window of its own, as `bindWindow` does when it opens. */
  function surface() {
    const win = target();
    const doc = { ...target({ defaultView: win }), visibilityState: "visible" };
    const s = surfaceWith({
      practice: null,
      cellEdit: null,
      editingTextView: () => null,
      heldShortcut: null,
      callbacks: { shortcuts: () => shortcutTable(), barrelAction: () => "erase" },
      commandKeys: new CommandKeyWatch(),
      surfaceEl: { ownerDocument: doc },
      windowListeners: null,
      boundWin: null,
    });
    run(s, "bindWindow");
    const key = (type: "keydown" | "keyup", value: string, keys: Partial<typeof noKeys> = {}) =>
      win.emit(type, { key: value, ...noKeys, ...keys });
    const lends = (keys: Partial<typeof noKeys>) => run(s, "pressOverrideOf", penDown(keys));
    return { s, win, doc, key, lends };
  }

  it("writes with the pen on iPadOS when a press reports Cmd that no key-down showed", () => {
    Platform.isIosApp = true;
    expect(surface().lends({ metaKey: true })).toBeNull();
  });

  it("writes with the pen elsewhere when a press reports Ctrl that no key-down showed", () => {
    expect(surface().lends({ ctrlKey: true })).toBeNull();
  });

  it("lassos while Cmd is held on iPadOS, and writes again from its key-up", () => {
    Platform.isIosApp = true;
    const { key, lends } = surface();
    key("keydown", "Meta", { metaKey: true });
    expect(lends({ metaKey: true })).toBe("select");
    key("keyup", "Meta");
    // WebKit's stale flag after the key-up no longer lends the lasso.
    expect(lends({ metaKey: true })).toBeNull();
  });

  it("forgets Cmd when an app switch takes the focus or hides the page (Cmd+Tab, Split View)", () => {
    Platform.isIosApp = true;
    const { win, doc, key, lends } = surface();
    key("keydown", "Meta", { metaKey: true });
    win.emit("blur");
    expect(lends({ metaKey: true })).toBeNull();

    key("keydown", "Meta", { metaKey: true });
    expect(lends({ metaKey: true })).toBe("select");
    doc.visibilityState = "hidden";
    doc.emit("visibilitychange");
    expect(lends({ metaKey: true })).toBeNull();
  });

  it("lassos with Ctrl held elsewhere, and stops listening when the window is let go", () => {
    const { s, key, lends } = surface();
    key("keydown", "Control", { ctrlKey: true });
    expect(lends({ ctrlKey: true })).toBe("select");
    run(s, "unbindWindow");
    key("keyup", "Control");
    // The key-up went to a window no longer listened to: the key still reads held.
    expect(lends({ ctrlKey: true })).toBe("select");
  });
});

describe("filling in a sparse pen's strokes (input/sample-rate.ts)", () => {
  afterEach(() => {
    delete Platform.isAndroidApp;
  });

  function densify(penSparse: boolean): unknown {
    const surface = surfaceWith({
      penPressure: null,
      toolState: { pressureEnabled: false },
      atFitZoom: (v: number) => v,
      pointerInput: { strokeRounded: false, penSparse },
      coalescedInput: true,
    });
    return run<Record<string, unknown>>(surface, "builderOpts").densify;
  }

  it("fills in an Android pen sampled too seldom, as the AiPaper Mini's", () => {
    Platform.isAndroidApp = true;
    expect(densify(true)).toBe(true);
    expect(densify(false)).toBe(false);
  });

  it("never fills in by rate on the iPad", () => {
    expect(densify(true)).toBe(false);
  });
});

describe("the E-ink screen setting on an open notebook", () => {
  it("holds the view still and keeps the wet layer shown, and lets go again", async () => {
    const { KineticScroller } = await import("../../src/canvas/scroll-physics");
    const scroller = new KineticScroller();
    const shown: boolean[] = [];
    let frames = 0;
    const surface = surfaceWith({
      options: {},
      scroller,
      renderer: { drawForEink: (on: boolean) => shown.push(on) },
      requestFrame: () => frames++,
    });
    run(surface, "setDevice", EINK_TRAITS);
    expect(scroller.still).toBe(true);
    expect(shown).toEqual([true]);
    expect(frames).toBe(1);
    run(surface, "setDevice", NORMAL_TRAITS);
    expect(scroller.still).toBe(false);
    expect(shown).toEqual([true, false]);
  });

  it("lands a zoom at once on e-ink, and eases it elsewhere", () => {
    const zooms: number[] = [];
    const zoomAt = (eink: boolean) => {
      const surface = surfaceWith({
        options: { device: eink ? EINK_TRAITS : NORMAL_TRAITS },
        zoomAnim: { from: 1, to: 2, t0: 0, cx: 0, cy: 0, ms: 300 },
        applyZoom: (zoom: number) => zooms.push(zoom),
        settleRowAfterZoom: () => undefined,
      });
      const more = run<boolean>(surface, "stepZoomAnim", 16);
      return { more, zoom: zooms.at(-1), anim: surface.zoomAnim };
    };
    expect(zoomAt(true)).toEqual({ more: false, zoom: 2, anim: null });
    const eased = zoomAt(false);
    expect(eased.more).toBe(true);
    expect(eased.zoom).toBeGreaterThan(1);
    expect(eased.zoom).toBeLessThan(2);
  });
});

describe("the surface for the extension API", () => {
  const base = () => ({
    surfaceEl: { getBoundingClientRect: () => ({ left: 10, top: 20, width: 300, height: 400 }) },
    baseScale: 2,
    userZoom: 1,
    offsetX: 5,
    viewport: { scrollY: 100 },
    pageLayout: { boxes: [{ index: 0, id: "p", x: 0, y: 0, width: 50, height: 60 }] },
    board: false,
    stickyPlace: null,
    editingTextView: () => null,
    currentStyle: () => ({ tool: "pen", color: "#123456", size: 3, usePressure: true }),
  });

  it("hands over the paper, the pages and the pen a press would write with", () => {
    const surface = surfaceWith({ ...base(), toolState: { tool: "pen" } });
    const api = run<{ view: { scale: number; pane: object }; boxes: unknown[]; pen: unknown }>(
      surface,
      "apiSurface",
    );
    expect(api.view.pane).toEqual({ left: 10, top: 20, width: 300, height: 400 });
    expect(api.view).toMatchObject({ offsetX: 5, scrollY: 100 });
    expect(api.boxes).toHaveLength(1);
    expect(api.pen).toEqual({ tool: "pen", color: "#123456", size: 3 });
  });

  it("has no pen with another tool, a text box open or a sticky note being placed", () => {
    const pen = (extra: object) =>
      run<{ pen: unknown }>(
        surfaceWith({ ...base(), toolState: { tool: "pen" }, ...extra }),
        "apiSurface",
      ).pen;
    expect(pen({ toolState: { tool: "select" } })).toBeNull();
    expect(pen({ editingTextView: () => ({}) })).toBeNull();
    expect(pen({ stickyPlace: () => undefined })).toBeNull();
  });
});

describe("lasso rejoin and frame-coalesced redraw", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function lassoSurface() {
    let nextRaf = 1;
    const rafs = new Map<number, () => void>();
    const renderLasso = vi.fn();
    const clearWet = vi.fn();
    const selectInside = vi.fn();
    const doc = documentOf(page("p1", []));
    const box = { index: 0, id: "p1", x: 0, y: 0, width: 800, height: 1000 };
    const win = {
      requestAnimationFrame: vi.fn((cb: () => void) => {
        const id = nextRaf++;
        rafs.set(id, cb);
        return id;
      }),
      cancelAnimationFrame: vi.fn((id: number) => {
        rafs.delete(id);
      }),
    };
    const surface = surfaceWith({
      doc,
      toolState: { tool: "select", lassoMode: "freehand" },
      lasso: null,
      lassoGate: new LassoRejoinGate(),
      activePage: null,
      pageLayout: { boxes: [box] },
      joined: false,
      board: false,
      debug: false,
      diagSums: { rejoins: 0 },
      renderer: { renderLasso, clearWet },
      atFitZoom: (px: number) => px,
      clearSelection: () => undefined,
      deselectImage: () => undefined,
      startPress: () => undefined,
      stopPress: () => undefined,
      requestZoomPaint: () => undefined,
      endTextSweep: () => undefined,
      offerStrokeTap: () => false,
      tapSelect: () => undefined,
      selectInside,
      liveSelection: () => ({ pageId: "p1" }),
      groupBounds: () => ({ minX: 10, minY: 10, maxX: 120, maxY: 120 }),
      keepOutline: () => undefined,
      dropSelection: () => undefined,
      showEmptyLasso: () => undefined,
    });
    Object.defineProperty(surface, "win", { value: win });
    Object.defineProperty(surface, "snippetsOn", { value: false });
    Object.defineProperty(surface, "gestureScale", { value: 1 });
    const flushRaf = () => {
      const pending = [...rafs.entries()];
      rafs.clear();
      for (const [, cb] of pending) cb();
    };
    return { surface, box, win, rafs, flushRaf, renderLasso, clearWet, selectInside };
  }

  it("coalesces high-rate selectMove calls into one renderLasso per frame and cancels on finish", () => {
    const { surface, box, win, rafs, flushRaf, renderLasso } = lassoSurface();
    run(surface, "selectStart", box, { x: 10, y: 10 }, "mouse");
    run(surface, "selectMove", [{ x: 40, y: 10 }]);
    run(surface, "selectMove", [{ x: 80, y: 10 }]);
    run(surface, "selectMove", [{ x: 100, y: 40 }]);
    expect(win.requestAnimationFrame).toHaveBeenCalledTimes(1);
    expect(renderLasso).not.toHaveBeenCalled();

    flushRaf();
    expect(renderLasso).toHaveBeenCalledTimes(1);

    // Finishing before the queued rAF fires cancels it instead of painting stale wet ink.
    run(surface, "selectMove", [{ x: 100, y: 100 }]);
    expect(rafs.size).toBe(1);
    run(surface, "selectEnd", "mouse");
    expect(rafs.size).toBe(0);
    expect(renderLasso).toHaveBeenCalledTimes(1);
  });

  it("rejoins flickering Apple Pencil lifts within REJOIN_MS and commits full loop after genuine lift", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    vi.stubGlobal("window", globalThis);
    try {
      const { surface, box, flushRaf, renderLasso, clearWet, selectInside } = lassoSurface();

      run(surface, "selectStart", box, { x: 10, y: 10 }, "pen");
      run(surface, "selectMove", [
        { x: 120, y: 10 },
        { x: 120, y: 120 },
      ]);
      flushRaf();
      expect(renderLasso).toHaveBeenCalledTimes(1);

      // Brief contact flicker: pen lifts, then lands nearby 12 ms later.
      run(surface, "selectEnd", "pen");
      expect(selectInside).not.toHaveBeenCalled();
      expect(clearWet).not.toHaveBeenCalled();

      vi.advanceTimersByTime(12);
      run(surface, "selectStart", box, { x: 110, y: 125 }, "pen");
      expect((surface.diagSums as { rejoins: number }).rejoins).toBe(1);
      expect(selectInside).not.toHaveBeenCalled();

      // Continue drawing to close the loop around the area.
      run(surface, "selectMove", [{ x: 10, y: 120 }]);
      flushRaf();
      expect(renderLasso).toHaveBeenCalledTimes(2);

      // Genuine lift: commits once REJOIN_MS passes with the whole rejoined loop intact.
      run(surface, "selectEnd", "pen");
      expect(selectInside).not.toHaveBeenCalled();
      vi.advanceTimersByTime(REJOIN_MS);
      expect(selectInside).toHaveBeenCalledTimes(1);
      const [, loop] = selectInside.mock.calls[0] as [unknown, number[]];
      expect(loop.slice(0, 2)).toEqual([10, 10]);
      expect(loop).toContain(120);
      expect(loop).toContain(125);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("commits mouse lasso lifts immediately without waiting for REJOIN_MS", () => {
    const { surface, box, selectInside, clearWet } = lassoSurface();
    run(surface, "selectStart", box, { x: 10, y: 10 }, "mouse");
    run(surface, "selectMove", [
      { x: 120, y: 10 },
      { x: 120, y: 120 },
      { x: 10, y: 120 },
    ]);
    run(surface, "selectEnd", "mouse");
    expect(clearWet).toHaveBeenCalledTimes(1);
    expect(selectInside).toHaveBeenCalledTimes(1);
  });
});

describe("sticky note text during drag (#531)", () => {
  it("blurs focused/held sticky note text and settles DOM before dragging", () => {
    const blur = vi.fn();
    const settleNoteText = vi.fn();
    const active = {};
    const view = {
      root: { contains: (el: unknown) => el === active },
      input: { blur },
    };
    const p = page("p1", []);
    p.textBoxes.push({
      id: "tb1",
      x: 20,
      y: 20,
      w: 120,
      text: "Hello",
      fontSize: 16,
      color: "#000",
      onSticky: "n1",
    });
    const surface = surfaceWith({
      doc: documentOf(p),
      textBoxInputs: new Map([["p1:tb1", view]]),
      heldText: view,
      surfaceEl: { ownerDocument: { activeElement: active } },
      settleNoteText,
    });
    run(surface, "settleDraggedNoteText", "p1", new Set(["n1"]));
    expect(blur).toHaveBeenCalledTimes(1);
    expect(surface.heldText).toBeNull();
    expect(settleNoteText).toHaveBeenCalledTimes(1);
  });

  it("skips sticky-note text boxes in placeDraggedTextBoxes while still moving standalone boxes", () => {
    const stickyStyle = vi.fn();
    const freeStyle = vi.fn();
    const stickyTb = {
      id: "tb1",
      x: 20,
      y: 20,
      w: 100,
      text: "Note",
      fontSize: 16,
      color: "#000",
      onSticky: "n1",
    };
    const freeTb = {
      id: "tb2",
      x: 50,
      y: 50,
      w: 100,
      text: "Free",
      fontSize: 16,
      color: "#000",
    };
    const surface = surfaceWith({
      baseScale: 1,
      userZoom: 1,
      textBoxInputs: new Map([
        ["p1:tb1", { root: { setCssStyles: stickyStyle } }],
        ["p1:tb2", { root: { setCssStyles: freeStyle } }],
      ]),
      dragShift: () => ({ x: 10, y: 15 }),
      shownTurn: () => 0,
      boxForPage: () => ({ x: 0, y: 0 }),
    });
    const drag = {
      selection: {
        pageId: "p1",
        images: [{ id: "n1", sticky: { color: "#fff59d" }, x: 0, y: 0, w: 200, h: 200 }],
        textBoxes: [stickyTb, freeTb],
      },
      scale: null,
    };
    run(surface, "placeDraggedTextBoxes", drag, { x: 0, y: 0 });
    expect(stickyStyle).not.toHaveBeenCalled();
    expect(freeStyle).toHaveBeenCalledTimes(1);
  });
});

describe("a pen whose side buttons are Page Up and Page Down (discussion #612)", () => {
  const flags = { metaKey: false, ctrlKey: false, altKey: false, shiftKey: false };
  const key = (name: string, over: Record<string, unknown> = {}) => ({
    key: name,
    code: name,
    repeat: false,
    target: null,
    defaultPrevented: false,
    isComposing: false,
    preventDefault: vi.fn(),
    ...flags,
    ...over,
  });
  const pen = { pointerType: "pen", button: 0, buttons: 1, ...flags };

  function penSurface(callbacks: State = {}, state: State = {}) {
    const did: string[] = [];
    const surface = surfaceWith({
      callbacks: {
        penKeys: () => true,
        shortcuts: () => shortcutTable({}),
        onStylusClick: () => did.push("click"),
        ...callbacks,
      },
      practice: null,
      cropping: null,
      cellEdit: null,
      heldText: null,
      pressing: false,
      editingTextView: () => null,
      nextPage: () => did.push("next"),
      previousPage: () => did.push("previous"),
      runShortcut: (row: { action: { id: string } }) => did.push(row.action.id),
      ...state,
    });
    return { surface, did };
  }

  it("clicks the side button instead of turning the page, and erases while held", () => {
    const { surface, did } = penSurface();
    const down = key("PageDown");
    expect(run(surface, "handleKeyDown", down)).toBe(true);
    expect(down.preventDefault).toHaveBeenCalled();
    expect(run(surface, "pressOverrideOf", pen)).toBe("eraser");
    run(surface, "handleKeyUp", key("PageDown"));
    expect(run(surface, "pressOverrideOf", pen)).toBeNull();
    expect(did).toEqual(["click"]);
  });

  it("turns the page as before with the setting off", () => {
    const { surface, did } = penSurface({ penKeys: () => false });
    expect(run(surface, "handleKeyDown", key("PageDown"))).toBe(true);
    run(surface, "handleKeyUp", key("PageDown"));
    expect(did).toEqual(["view.next-page"]);
  });

  it("leaves a key the user recorded for something else to that", () => {
    const freed = withShortcut({}, "view.next-page", null);
    const own = shortcutTable(
      withShortcut(freed, "tool.eraser", { type: "key", key: "PageDown", mods: [] }),
    );
    const { surface, did } = penSurface({ shortcuts: () => own });
    run(surface, "handleKeyDown", key("PageDown"));
    run(surface, "handleKeyUp", key("PageDown"));
    expect(did).toEqual(["tool.eraser"]);
  });

  it("leaves the keys to text being typed, and lets go when the window loses focus", () => {
    const typing = penSurface({}, { editingTextView: () => ({}) });
    expect(run(typing.surface, "penKeyDown", key("PageUp"))).toBe(false);
    const { surface, did } = penSurface();
    run(surface, "handleKeyDown", key("PageUp"));
    run(surface, "releaseHeldShortcuts");
    run(surface, "handleKeyUp", key("PageUp"));
    expect(did).toEqual([]);
  });
});

describe("the table tool on a table that is there (discussion #612)", () => {
  function tableSurface() {
    const doc: InkDocument = { version: 3, pages: [blankPage("p0")] } as unknown as InkDocument;
    const box = { index: 0, id: "p0", x: 0, y: 0, width: 800, height: 1000 };
    const picked: unknown[] = [];
    doc.pages[0].tables = [
      makeTable({
        id: "g1",
        x: 100,
        y: 100,
        w: 300,
        h: 200,
        rows: 2,
        cols: 3,
        color: "#000000",
        textColor: "#000000",
        header: false,
      }),
    ];
    const surface = surfaceWith({
      doc,
      history: new History(),
      toolState: { tool: "shape", shapeMode: "table", color: "#000000", size: 3 },
      joined: false,
      board: null,
      practice: null,
      callbacks: {},
      renderer: null,
      pageLayout: { boxes: [box] },
      baseScale: 1,
      userZoom: 1,
      owns: () => true,
      strokeIndex: { within: () => new Set() },
      tableFrameOf: (t: { x: number; y: number }) => ({ ...t, w: 300, h: 200 }),
      // No canvas to measure on here: the surface's own rough measure.
      measureCtx: false,
      showSnapMarker: () => undefined,
      inkChanged: () => undefined,
      setTool: (tool: string) => Object.assign(surface.toolState as object, { tool }),
      tableStyle: () => ({ color: "#000000" }),
      select: (page: string, lists: { tables: { id: string }[] }) =>
        picked.push([page, lists.tables.map((t) => t.id)]),
    });
    const drag = (from: { x: number; y: number }, to: typeof from | null) => {
      surface.shapeDrag = { preset: "table", origin: from, to: to ?? from, moved: to !== null };
      run(surface, "finishShapeDrag", box);
    };
    return { doc, picked, drag, surface };
  }

  it("picks the table up on a tap, and adds none", () => {
    const { doc, picked, drag, surface } = tableSurface();
    drag({ x: 150, y: 150 }, null);
    expect(picked).toEqual([["p0", ["g1"]]]);
    // The lasso in hand, as after a finger's tap: "Return to pen after use" lets the table be.
    expect(surface.toolState).toMatchObject({ tool: "select" });
    expect(doc.pages[0].tables).toHaveLength(1);
  });

  it("still places one on empty paper, and draws one dragged out beside or from inside", () => {
    const { doc, picked, drag } = tableSurface();
    drag({ x: 150, y: 600 }, null);
    drag({ x: 450, y: 120 }, { x: 700, y: 300 });
    drag({ x: 200, y: 200 }, { x: 420, y: 420 });
    expect(picked).toEqual([]);
    expect(doc.pages[0].tables).toHaveLength(4);
  });
});

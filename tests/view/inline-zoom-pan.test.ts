/**
 * Inline Zoom & Pan toggle (`EmbedInlineEditor` + `InkSurface`):
 * - Defaults to locked width (`inlineZoomPan === false`, `aria-pressed="false"`).
 * - Toggling ON unlocks `InkSurface` (`setInlineWidthLocked(false)`), keeps
 *   inline zero-margin fit-width geometry with no visual jump, captures finger
 *   pan/pinch inside the inline canvas, and lets pen strokes draw accurately at
 *   zoomed coordinates.
 * - Toggling OFF re-locks `setInlineWidthLocked(true)`, resets zoom & scroll to
 *   1x fit-width, and restores outer Markdown finger-scroll passthrough.
 */

import { PairRoom } from "../../src/canvas/page-pairs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { blankPage, type InkDocument } from "../../src/model/document";
import { KineticScroller } from "../../src/canvas/scroll-physics";
import { roleOf } from "../../src/input/palm-rejection";
import { inlineSurfaceOnlyStylus } from "../../src/view/inline-surface-model";
import { SizeWait } from "../../src/view/surface-size";

vi.mock("obsidian", () => import("./fake-obsidian"));
const { EmbedInlineEditor } = await import("../../src/view/embed-inline-editor");
const { InkSurface } = await import("../../src/view/ink-surface");

interface FakeEl {
  classes: Set<string>;
  attrs: Map<string, string>;
  toggleClass: (cls: string, on: boolean) => void;
  setAttr: (name: string, value: string) => void;
}

function fakeEl(): FakeEl {
  const classes = new Set<string>();
  const attrs = new Map<string, string>();
  return {
    classes,
    attrs,
    toggleClass(cls: string, on: boolean) {
      if (on) classes.add(cls);
      else classes.delete(cls);
    },
    setAttr(name: string, value: string) {
      attrs.set(name, value);
    },
  };
}

describe("EmbedInlineEditor Zoom and pan toggle", () => {
  it("toggles inlineWidthLocked, button state, stage class, and finger-scroll passthrough", () => {
    const zoomBtn = fakeEl();
    zoomBtn.setAttr("aria-pressed", "false");
    const stageEl = fakeEl();
    const setInlineWidthLocked = vi.fn();
    const onlyStylusChanged = vi.fn();

    const editor = Object.create(EmbedInlineEditor.prototype) as {
      req: { plugin: { fingerDrawing: boolean } };
      onlyStylus: boolean;
      inlineZoomPan: boolean;
      zoomPanBtn: FakeEl | null;
      stageEl: FakeEl;
      surface: {
        setInlineWidthLocked: typeof setInlineWidthLocked;
        onlyStylusChanged: typeof onlyStylusChanged;
      };
      setInlineZoomPan(enabled: boolean): void;
      syncFingerScroll(): void;
    };
    editor.req = { plugin: { fingerDrawing: false } };
    editor.onlyStylus = false;
    editor.inlineZoomPan = false;
    editor.zoomPanBtn = zoomBtn;
    editor.stageEl = stageEl;
    editor.surface = { setInlineWidthLocked, onlyStylusChanged };

    // Default state: locked, aria-pressed="false", stylus-only finger scroll enabled.
    editor.syncFingerScroll();
    expect(editor.inlineZoomPan).toBe(false);
    expect(zoomBtn.attrs.get("aria-pressed")).toBe("false");
    expect(zoomBtn.classes.has("is-active")).toBe(false);
    expect(stageEl.classes.has("is-zoom-pan")).toBe(false);
    expect(stageEl.classes.has("is-finger-scroll")).toBe(true);

    // Toggle ON: unlocks surface, marks button active, disables host finger-scroll passthrough.
    editor.setInlineZoomPan(true);
    expect(editor.inlineZoomPan).toBe(true);
    expect(setInlineWidthLocked).toHaveBeenLastCalledWith(false);
    expect(onlyStylusChanged).toHaveBeenCalledTimes(1);
    expect(zoomBtn.classes.has("is-active")).toBe(true);
    expect(zoomBtn.attrs.get("aria-pressed")).toBe("true");
    expect(stageEl.classes.has("is-zoom-pan")).toBe(true);
    expect(stageEl.classes.has("is-finger-scroll")).toBe(false);

    // Toggling stylus-only while Zoom and pan is ON must still keep finger-scroll off.
    editor.onlyStylus = true;
    editor.syncFingerScroll();
    expect(stageEl.classes.has("is-finger-scroll")).toBe(false);

    // Toggle OFF: re-locks surface (resetting zoom/scroll), clears active state, restores finger scroll.
    editor.setInlineZoomPan(false);
    expect(editor.inlineZoomPan).toBe(false);
    expect(setInlineWidthLocked).toHaveBeenLastCalledWith(true);
    expect(onlyStylusChanged).toHaveBeenCalledTimes(2);
    expect(zoomBtn.classes.has("is-active")).toBe(false);
    expect(zoomBtn.attrs.get("aria-pressed")).toBe("false");
    expect(stageEl.classes.has("is-zoom-pan")).toBe(false);
    expect(stageEl.classes.has("is-finger-scroll")).toBe(true);
  });

  it("lets fingers pan and pinch-zoom in stylus-only mode while Zoom and pan is ON, preserving palm rejection", () => {
    // Locked (Zoom and pan OFF): stylus-only ignores finger touches so host note scrolls.
    expect(inlineSurfaceOnlyStylus(true, false)).toBe(true);
    expect(roleOf("touch", false, inlineSurfaceOnlyStylus(true, false))).toBe("ignore");

    // Unlocked (Zoom and pan ON): fingers route to "finger" (pan/pinch since fingerDrawing=false) while pen still draws with palm rejection.
    expect(inlineSurfaceOnlyStylus(true, true)).toBe(false);
    expect(roleOf("touch", false, inlineSurfaceOnlyStylus(true, true))).toBe("finger");
    expect(roleOf("pen", false, inlineSurfaceOnlyStylus(true, true))).toBe("draw");
    expect(roleOf("touch", true, inlineSurfaceOnlyStylus(true, true))).toBe("ignore");
  });
});

/** Build a lightweight InkSurface instance backed by a real KineticScroller. */
function makeInlineSurface(cssW = 900, pageW = 600, pageH = 300) {
  const page = blankPage("p1", { width: pageW, height: pageH });
  const doc: InkDocument = {
    version: 3,
    view: { scrollY: 0, width: pageW, scale: 1 },
    pages: [page],
  };
  const cssH = Math.ceil(pageH * (cssW / pageW));
  const scroller = new KineticScroller();
  const surface = Object.create(InkSurface.prototype) as Record<string, unknown>;

  surface.doc = doc;
  surface.scroller = scroller;
  surface.sizeWait = new SizeWait();
  surface.surfaceEl = {
    clientWidth: cssW,
    clientHeight: cssH,
    ownerDocument: {
      body: { hasClass: () => false },
      defaultView: { devicePixelRatio: 1 },
    },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: cssW, height: cssH }),
  };
  surface.scrollEl = {
    addClass: vi.fn(),
    removeClass: vi.fn(),
  };
  surface.paperEl = {
    setCssStyles: vi.fn(),
  };
  surface.indicatorEl = {
    setText: vi.fn(),
    toggleClass: vi.fn(),
  };
  surface.updateScrollThumbs = vi.fn();
  surface.renderer = {
    setLayout: vi.fn(),
    resize: vi.fn(),
    replayWet: vi.fn(),
    setViewport: vi.fn(),
  };
  surface.callbacks = {};
  surface.toolState = { tool: "pen" };
  surface.viewport = { scrollY: 0, width: cssW, height: cssH, scale: 1 };
  surface.offsetX = 0;
  surface.cssW = cssW;
  surface.cssH = cssH;
  surface.baseScale = 1;
  surface.userZoom = 1;
  surface.minZoom = 1;
  surface.zoomInitialised = false;
  surface.board = false;
  surface.joined = false;
  surface.direction = "vertical";
  surface.pageIndex = 0;
  surface.heldPage = null;
  surface.freePageEdges = false;
  surface.inlineEmbedded = false;
  surface.inlineWidthLocked = false;
  surface.holdFitWidth = () => false;
  surface.pinch = null;
  surface.zoomAnim = null;
  surface.rowSettle = null;
  surface.rowTurnRefit = false;
  surface.holdScaleOnResize = false;
  surface.wheelZoomTimer = 0;
  surface.wheelSnapTimer = 0;
  surface.sizeScaleTimer = 0;
  surface.pullGesture = null;
  surface.pullAdd = { hide: vi.fn() };
  surface.fingerTap = null;
  surface.fingerHold = { end: vi.fn() };
  surface.imageDrag = null;
  surface.groupDrag = null;
  surface.pinchOverviewEnabled = false;

  // Stub DOM-only visual sync methods so layout/applyZoom/onWheel run cleanly in Node.
  surface.tellPainterScreen = vi.fn();
  surface.syncInkCursor = vi.fn();
  surface.settleIfIdle = vi.fn();
  surface.renderAll = vi.fn();
  surface.schedulePrefetch = vi.fn();
  surface.reportSizeScale = vi.fn();
  surface.textBoxInputs = new Map();
  surface.syncTextBoxes = vi.fn();
  surface.syncImageOverlay = vi.fn();
  surface.syncSelectionOverlay = vi.fn();
  surface.syncLockBadges = vi.fn();
  surface.syncCommentMarkers = vi.fn();
  surface.syncCalcChip = vi.fn();
  surface.syncSectionRibbons = vi.fn();
  surface.syncSpaceHandles = vi.fn();
  surface.flashChrome = vi.fn();
  surface.requestFrame = vi.fn();
  surface.reportStatus = vi.fn();
  surface.releaseBoardHold = vi.fn();
  surface.endWheelPull = vi.fn();
  surface.feedWheelPull = vi.fn(() => false);
  surface.stopPress = vi.fn();
  surface.startGroupTurn = vi.fn(() => false);
  surface.typingField = vi.fn(() => null);
  surface.topInset = vi.fn(() => 0);
  surface.keyboardHolds = vi.fn(() => false);
  surface.pairRoom = new PairRoom();
  surface.syncThumbs = vi.fn();
  surface.syncPaperTransform = vi.fn();
  surface.syncIndicator = vi.fn();
  surface.syncRuler = vi.fn();
  surface.syncZoomBox = vi.fn();
  surface.syncZoomFrame = vi.fn();
  surface.syncPullAdd = vi.fn();
  surface.syncEmptyHint = vi.fn();

  return { surface, scroller, cssW, cssH, pageW, pageH };
}

describe("InkSurface inline Zoom and pan", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("blocks zoom/wheel/pinch when locked, allows them when unlocked without margin jump, and resets on re-lock", () => {
    vi.stubGlobal("window", {
      setTimeout: () => 0,
      clearTimeout: () => {},
    });
    const { surface, scroller, cssW, pageW } = makeInlineSurface(900, 600, 300);
    const setLocked = (v: boolean) =>
      (surface as { setInlineWidthLocked(b: boolean): void }).setInlineWidthLocked(v);
    const onWheel = (e: Partial<WheelEvent>) =>
      (surface as { onWheel(ev: WheelEvent): void }).onWheel(e as WheelEvent);
    const applyZoom = (zoom: number, cx: number, cy: number) =>
      (surface as { applyZoom(z: number, x: number, y: number): void }).applyZoom(zoom, cx, cy);
    const toLayout = (cx: number, cy: number) =>
      (surface as { toLayout(x: number, y: number): { x: number; y: number } }).toLayout(cx, cy);
    const toPage = (box: { x: number; y: number }, at: { x: number; y: number }) =>
      (
        surface as {
          toPage(
            b: { x: number; y: number },
            p: { x: number; y: number },
          ): { x: number; y: number };
        }
      ).toPage(box, at);

    // 1. Lock inline width (default mount state): zero margins, baseScale = cssW / pageW = 1.5.
    setLocked(true);
    expect(surface.inlineWidthLocked).toBe(true);
    expect(surface.inlineEmbedded).toBe(true);
    expect(surface.baseScale).toBeCloseTo(cssW / pageW, 6);
    expect(surface.userZoom).toBe(1);
    expect(surface.minZoom).toBe(1);
    const lockedBox = (surface.pageLayout as { boxes: Array<{ x: number; y: number }> }).boxes[0];
    expect(lockedBox.x).toBe(0);
    expect(lockedBox.y).toBe(0);

    // Wheel & applyZoom do nothing while locked.
    const lockedPrevent = vi.fn();
    onWheel({
      ctrlKey: true,
      deltaY: -100,
      deltaMode: 0,
      clientX: 450,
      clientY: 225,
      preventDefault: lockedPrevent,
    });
    expect(lockedPrevent).not.toHaveBeenCalled();
    expect(surface.userZoom).toBe(1);
    applyZoom(2, 450, 225);
    expect(surface.userZoom).toBe(1);

    // 2. Unlock Zoom and pan: inline zero-margin fit-width geometry stays identical (no jump!).
    setLocked(false);
    expect(surface.inlineWidthLocked).toBe(false);
    expect(surface.inlineEmbedded).toBe(true);
    expect(surface.baseScale).toBeCloseTo(cssW / pageW, 6);
    expect(surface.minZoom).toBe(1);
    expect(surface.userZoom).toBe(1);
    const unlockedBox = (surface.pageLayout as { boxes: Array<{ x: number; y: number }> }).boxes[0];
    expect(unlockedBox.x).toBe(0);
    expect(unlockedBox.y).toBe(0);

    // Ctrl+wheel zooms in around the cursor anchor.
    const zoomPrevent = vi.fn();
    onWheel({
      ctrlKey: true,
      deltaY: -120,
      deltaMode: 0,
      clientX: 450,
      clientY: 225,
      preventDefault: zoomPrevent,
    });
    expect(zoomPrevent).toHaveBeenCalledTimes(1);
    expect(surface.userZoom as number).toBeGreaterThan(1);

    expect(surface.syncImageOverlay).not.toHaveBeenCalled();
    expect(surface.syncSelectionOverlay).not.toHaveBeenCalled();
    for (const key of ["imageSel", "cropping", "selection"]) {
      surface[key] = {};
      onWheel({
        ctrlKey: true,
        deltaY: -10,
        deltaMode: 0,
        clientX: 450,
        clientY: 225,
        preventDefault: zoomPrevent,
      });
      surface[key] = null;
    }
    expect(surface.syncImageOverlay).toHaveBeenCalledTimes(2);
    expect(surface.syncSelectionOverlay).toHaveBeenCalledOnce();
    expect(surface.syncCommentMarkers).not.toHaveBeenCalled();

    // Pinch zoom path (applyZoom) zooms further.
    const zoomBeforePinch = surface.userZoom as number;
    applyZoom(zoomBeforePinch * 1.5, 450, 225);
    expect(surface.userZoom as number).toBeCloseTo(zoomBeforePinch * 1.5, 5);

    // Plain wheel pans inside the zoomed inline canvas.
    const posBeforePan = { ...scroller.position };
    const panPrevent = vi.fn();
    onWheel({
      ctrlKey: false,
      metaKey: false,
      deltaX: 40,
      deltaY: 30,
      deltaMode: 0,
      clientX: 450,
      clientY: 225,
      preventDefault: panPrevent,
    });
    expect(panPrevent).toHaveBeenCalledTimes(1);
    expect(scroller.position.x).not.toBe(posBeforePan.x);
    expect(scroller.position.y).not.toBe(posBeforePan.y);

    // Pen coordinates map accurately to page coordinates at the zoomed & panned view.
    (surface as { syncViewport(): void }).syncViewport();
    const scale = (surface.baseScale as number) * (surface.userZoom as number);
    const clientX = 300;
    const clientY = 150;
    const pt = toPage(unlockedBox, toLayout(clientX, clientY));
    expect(pt.x).toBeCloseTo((clientX + scroller.position.x) / scale, 5);
    expect(pt.y).toBeCloseTo((clientY + scroller.position.y) / scale, 5);

    // 3. Re-lock: resets zoom to 1x fit-width, scroll to (0, 0), and clears active pinch.
    setLocked(true);
    expect(surface.inlineWidthLocked).toBe(true);
    expect(surface.userZoom).toBe(1);
    expect(surface.pinch).toBeNull();
    expect(scroller.position).toEqual({ x: 0, y: 0 });
  });
});

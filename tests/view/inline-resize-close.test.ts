/**
 * `EmbedInlineEditor` bottom resize drag: the faux extension canvas is freed
 * (and its pixel ratio capped), and closing the block mid-drag keeps the height.
 */

import { describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => import("./fake-obsidian"));
const { EmbedInlineEditor } = await import("../../src/view/embed-inline-editor");

type Handler = (e: Partial<PointerEvent>) => void;

function setup(dpr: number) {
  const listeners = new Map<string, Handler>();
  const handle = {
    ownerDocument: { defaultView: {} },
    addEventListener: (type: string, fn: Handler) => listeners.set(type, fn),
    setPointerCapture: vi.fn(),
    hasPointerCapture: vi.fn(() => true),
    releasePointerCapture: vi.fn(),
  };
  const faux = {
    width: 0,
    height: 0,
    setAttribute: vi.fn(),
    setCssStyles: vi.fn(),
    getContext: vi.fn(() => null),
    remove: vi.fn(),
  };
  const stageEl = {
    clientWidth: 600,
    ownerDocument: { defaultView: { innerHeight: 900, devicePixelRatio: dpr } },
    createEl: vi.fn(() => faux),
    setCssStyles: vi.fn(),
    addClass: vi.fn(),
    removeClass: vi.fn(),
    querySelector: vi.fn(() => ({ setCssStyles: vi.fn() })),
  };
  const page = {
    id: "p1",
    geometry: { width: 600, height: 300 },
    backdrop: { kind: "blank", paperColor: "transparent" },
    strokes: [],
    images: [],
    textBoxes: [],
  };
  const scheduleSave = vi.fn();
  const editor = Object.create(EmbedInlineEditor.prototype) as Record<string, unknown>;
  editor.doc = { pages: [page] };
  editor.stageEl = stageEl;
  editor.surface = { refreshInlinePage: vi.fn() };
  const settings = { handwriteGrows: true };
  editor.req = {
    plugin: { settings },
    slotEl: { clientWidth: 600, setCssStyles: vi.fn(), toggleClass: vi.fn() },
  };
  editor.closed = false;
  editor.revision = 0;
  editor.scheduleSave = scheduleSave;
  (editor as { wireResizeHandle(h: unknown): void }).wireResizeHandle(handle);
  const preventDefault = vi.fn();
  const down = (): void =>
    listeners.get("pointerdown")?.({
      pointerId: 1,
      clientY: 100,
      preventDefault,
      stopPropagation: vi.fn(),
    });
  const move = (y: number): void =>
    listeners.get("pointermove")?.({ pointerId: 1, clientY: y, preventDefault });
  return { editor, faux, page, listeners, down, move, scheduleSave, settings };
}

describe("inline resize drag teardown", () => {
  it("caps the extension canvas's pixel ratio at 3 and frees it on pointerup", () => {
    const { faux, down, listeners } = setup(4);
    down();
    expect(faux.width).toBe(600 * 3);
    listeners.get("pointerup")?.({ pointerId: 1 });
    expect(faux.width).toBe(0);
    expect(faux.height).toBe(0);
    expect(faux.remove).toHaveBeenCalledTimes(1);
  });

  it("frees it on pointercancel too", () => {
    const { faux, down, listeners } = setup(2);
    down();
    listeners.get("pointercancel")?.({ pointerId: 1 });
    expect(faux.width).toBe(0);
    expect(faux.remove).toHaveBeenCalledTimes(1);
  });

  it("commits the pending height when the block closes mid-drag", () => {
    const { editor, faux, page, down, move, scheduleSave, listeners } = setup(2);
    down();
    move(220);
    expect(page.geometry.height).toBe(300);
    (editor as { resizeFinish: ((c: boolean) => void) | null }).resizeFinish?.(true);
    expect(page.geometry.height).toBe(420);
    expect(editor.manualHeight).toBe(420);
    expect(scheduleSave).toHaveBeenCalledTimes(1);
    expect(faux.width).toBe(0);
    expect(faux.remove).toHaveBeenCalledTimes(1);
    // The later pointerup finds nothing open.
    listeners.get("pointerup")?.({ pointerId: 1 });
    expect(scheduleSave).toHaveBeenCalledTimes(1);
  });

  it("dispose frees the canvas without committing", () => {
    const { editor, faux, page, down, move } = setup(2);
    down();
    move(220);
    (editor as { resizeFinish: ((c: boolean) => void) | null }).resizeFinish?.(false);
    expect(page.geometry.height).toBe(300);
    expect(faux.width).toBe(0);
  });
});

describe("a block near its foot", () => {
  it("gets taller while you write, unless it keeps its height (#527)", () => {
    const { editor, page, settings, down, move, listeners } = setup(2);
    const grow = (y: number): boolean =>
      (editor as { maybeGrowHeight(y: number, buffer: number): boolean }).maybeGrowHeight(y, 64);
    settings.handwriteGrows = false;
    expect(grow(290)).toBe(false);
    expect(page.geometry.height).toBe(300);
    // Its bottom edge still sizes it.
    down();
    move(220);
    listeners.get("pointerup")?.({ pointerId: 1 });
    expect(page.geometry.height).toBe(420);
    settings.handwriteGrows = true;
    expect(grow(410)).toBe(true);
    expect(page.geometry.height).toBeGreaterThan(420);
  });
});

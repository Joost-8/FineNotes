import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeEl } from "../fakes/obsidian";

vi.mock("obsidian", () => import("../fakes/obsidian"));

const { bindPenTypeDrag } = await import("../../src/view/pen-type-drag");
const { HOLD_MS } = await import("../../src/view/page-drag-model");

type Listener = (event: unknown) => void;
interface ListenerEntry {
  type: string;
  listener: Listener;
  capture: boolean;
  passive?: boolean;
}

class FakeWindow {
  readonly entries: ListenerEntry[] = [];

  addEventListener(
    type: string,
    listener: Listener,
    options?: boolean | AddEventListenerOptions,
  ): void {
    const capture = typeof options === "boolean" ? options : Boolean(options?.capture);
    const passive = typeof options === "object" ? options?.passive : undefined;
    this.entries.push({ type, listener, capture, passive });
  }

  removeEventListener(
    type: string,
    listener: Listener,
    options?: boolean | EventListenerOptions,
  ): void {
    const capture = typeof options === "boolean" ? options : Boolean(options?.capture);
    const idx = this.entries.findIndex(
      (e) => e.type === type && e.listener === listener && e.capture === capture,
    );
    if (idx >= 0) this.entries.splice(idx, 1);
  }

  dispatch(type: string, init: Record<string, unknown> = {}): Record<string, unknown> {
    const event: Record<string, unknown> = {
      type,
      defaultPrevented: false,
      propagationStopped: false,
      ...init,
    };
    event.preventDefault = () => {
      event.defaultPrevented = true;
    };
    event.stopPropagation = () => {
      event.propagationStopped = true;
    };
    for (const entry of [...this.entries]) {
      if (entry.type === type) entry.listener(event);
    }
    return event;
  }

  count(type: string): number {
    return this.entries.filter((e) => e.type === type).length;
  }

  setTimeout(fn: () => void, ms?: number): number {
    return globalThis.setTimeout(fn, ms) as unknown as number;
  }

  clearTimeout(id: number): void {
    globalThis.clearTimeout(id);
  }
}

class DragEl extends FakeEl {
  ownerDocument: { body: DragEl; defaultView: FakeWindow };
  isConnected = true;
  box = { left: 0, top: 0, right: 0, bottom: 0 };
  readonly listenerOptions: Record<string, Array<boolean | AddEventListenerOptions | undefined>> =
    {};
  clicks = 0;

  constructor(doc: { body: DragEl; defaultView: FakeWindow }, tag = "div", cls?: string) {
    super(tag, cls ? { cls } : undefined);
    this.ownerDocument = doc;
  }

  override createEl(tag: string, info?: string | { cls?: string; text?: string }): DragEl {
    const cls = typeof info === "string" ? info : info?.cls;
    const child = new DragEl(this.ownerDocument, tag, cls);
    if (typeof info === "object" && info?.text !== undefined) child.text = info.text;
    child.parent = this;
    this.children.push(child);
    return child;
  }

  override createDiv(info?: string | { cls?: string; text?: string }): DragEl {
    return this.createEl("div", info);
  }

  override createSpan(info?: string | { cls?: string; text?: string }): DragEl {
    return this.createEl("span", info);
  }

  override addEventListener(
    type: string,
    listener: Listener,
    options?: boolean | AddEventListenerOptions,
  ): void {
    super.addEventListener(type, listener);
    (this.listenerOptions[type] ??= []).push(options);
  }

  override getBoundingClientRect(): { left: number; top: number; right: number; bottom: number } {
    return this.box;
  }

  get lastElementChild(): FakeEl | null {
    return this.children[this.children.length - 1] ?? null;
  }

  appendChild(child: FakeEl): FakeEl {
    const at = this.children.indexOf(child);
    if (at >= 0) this.children.splice(at, 1);
    this.children.push(child);
    child.parent = this;
    return child;
  }

  insertBefore(child: FakeEl, before: FakeEl | null): FakeEl {
    const existing = this.children.indexOf(child);
    if (existing >= 0) this.children.splice(existing, 1);
    const idx = before ? this.children.indexOf(before) : -1;
    if (idx >= 0) this.children.splice(idx, 0, child);
    else this.children.push(child);
    child.parent = this;
    return child;
  }

  click(): void {
    this.clicks++;
    const ev = this.dispatch("click", { stopImmediatePropagation: () => undefined });
    if (ev.defaultPrevented) this.clicks--;
  }
}

function makeHarness() {
  const win = new FakeWindow();
  const doc = { body: null as unknown as DragEl, defaultView: win };
  doc.body = new DragEl(doc, "body");

  const row = doc.body.createDiv({ cls: "goodobsidian-pen-types" });
  const penA = row.createEl("button", { cls: "goodobsidian-pentype" });
  penA.box = { left: 100, top: 100, right: 140, bottom: 140 };
  const penB = row.createEl("button", { cls: "goodobsidian-pentype" });
  penB.box = { left: 150, top: 100, right: 190, bottom: 140 };
  const penC = row.createEl("button", { cls: "goodobsidian-pentype" });
  penC.box = { left: 200, top: 100, right: 240, bottom: 140 };

  const moves: number[] = [];
  const dispose = bindPenTypeDrag(penA as unknown as HTMLElement, {
    row: () => row as unknown as HTMLElement,
    upright: () => false,
    onMove: (gap) => moves.push(gap),
  });

  return { win, doc, row, penA, penB, penC, moves, dispose };
}

describe("bindPenTypeDrag", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("window", {
      setTimeout: (fn: () => void, ms?: number) => globalThis.setTimeout(fn, ms),
      clearTimeout: (id: number) => globalThis.clearTimeout(id),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("starts hold/drag with pointerType 'pen' and drops cleanly into a new gap", () => {
    const { win, doc, penA, moves, dispose } = makeHarness();

    penA.dispatch("pointerdown", {
      pointerType: "pen",
      pointerId: 7,
      button: 0,
      isPrimary: true,
      clientX: 120,
      clientY: 120,
    });
    vi.advanceTimersByTime(HOLD_MS);

    expect(penA.hasClass("is-lifted")).toBe(true);
    expect(doc.body.querySelector(".goodobsidian-edit-ghost")).not.toBeNull();

    win.dispatch("pointermove", {
      pointerType: "pen",
      pointerId: 7,
      clientX: 230,
      clientY: 120,
    });
    win.dispatch("pointerup", {
      pointerType: "pen",
      pointerId: 7,
      clientX: 230,
      clientY: 120,
    });

    expect(moves).toEqual([3]);
    expect(penA.hasClass("is-lifted")).toBe(false);
    expect(doc.body.querySelector(".goodobsidian-edit-ghost")).toBeNull();
    expect(win.count("pointermove")).toBe(0);
    expect(win.count("pointerup")).toBe(0);
    expect(win.count("pointercancel")).toBe(0);
    dispose();
  });

  it("prevents default on stylus touchstart and does not double-start a touch drag", () => {
    const { win, doc, penA, moves, dispose } = makeHarness();

    const touchStartOpts = penA.listenerOptions.touchstart?.[0];
    expect(typeof touchStartOpts === "object" && touchStartOpts?.passive).toBe(false);

    penA.dispatch("pointerdown", {
      pointerType: "pen",
      pointerId: 9,
      button: 0,
      isPrimary: true,
      clientX: 120,
      clientY: 120,
    });
    const touchEv = penA.dispatch("touchstart", {
      touches: [{ identifier: 1, clientX: 120, clientY: 120, touchType: "stylus" }],
      changedTouches: [{ identifier: 1, clientX: 120, clientY: 120, touchType: "stylus" }],
    });

    expect(touchEv.defaultPrevented).toBe(true);

    vi.advanceTimersByTime(HOLD_MS);
    expect(doc.body.querySelectorAll(".goodobsidian-edit-ghost")).toHaveLength(1);

    win.dispatch("pointermove", {
      pointerType: "pen",
      pointerId: 9,
      clientX: 230,
      clientY: 120,
    });
    // A stray touchend for the cancelled stylus touch must not end or double-drop.
    penA.dispatch("touchend", {
      changedTouches: [{ identifier: 1, clientX: 230, clientY: 120, touchType: "stylus" }],
    });
    expect(moves).toEqual([]);

    win.dispatch("pointerup", {
      pointerType: "pen",
      pointerId: 9,
      clientX: 230,
      clientY: 120,
    });
    expect(moves).toEqual([3]);
    dispose();
  });

  it("cleans up ghost, row order, and window listeners on Escape or dispose mid-drag", () => {
    const { win, doc, row, penA, penB, penC, moves, dispose } = makeHarness();

    penA.dispatch("pointerdown", {
      pointerType: "pen",
      pointerId: 2,
      button: 0,
      isPrimary: true,
      clientX: 120,
      clientY: 120,
    });
    vi.advanceTimersByTime(HOLD_MS);
    win.dispatch("pointermove", {
      pointerType: "pen",
      pointerId: 2,
      clientX: 230,
      clientY: 120,
    });
    expect(row.children).toEqual([penB, penC, penA]);

    const keyEv = win.dispatch("keydown", { key: "Escape" });
    expect(keyEv.defaultPrevented).toBe(true);
    expect(doc.body.querySelector(".goodobsidian-edit-ghost")).toBeNull();
    expect(penA.hasClass("is-lifted")).toBe(false);
    expect(row.children).toEqual([penA, penB, penC]);
    expect(win.count("pointermove")).toBe(0);
    expect(win.count("pointerup")).toBe(0);
    expect(win.count("pointercancel")).toBe(0);
    expect(moves).toEqual([]);

    // Also verify dispose mid-drag cleans up everything.
    penA.dispatch("pointerdown", {
      pointerType: "pen",
      pointerId: 3,
      button: 0,
      isPrimary: true,
      clientX: 120,
      clientY: 120,
    });
    vi.advanceTimersByTime(HOLD_MS);
    win.dispatch("pointermove", {
      pointerType: "pen",
      pointerId: 3,
      clientX: 230,
      clientY: 120,
    });
    dispose();

    expect(doc.body.querySelector(".goodobsidian-edit-ghost")).toBeNull();
    expect(row.children).toEqual([penA, penB, penC]);
    expect(win.count("pointermove")).toBe(0);
    expect(win.count("pointerup")).toBe(0);
    expect(win.count("pointercancel")).toBe(0);
    expect(moves).toEqual([]);
  });

  it("ends a touch drag via the window pointerup fallback if touchend never fires", () => {
    const { win, doc, penA, moves, dispose } = makeHarness();

    penA.dispatch("pointerdown", {
      pointerType: "touch",
      pointerId: 12,
      button: 0,
      isPrimary: true,
      clientX: 120,
      clientY: 120,
    });
    penA.dispatch("touchstart", {
      touches: [{ identifier: 5, clientX: 120, clientY: 120 }],
      changedTouches: [{ identifier: 5, clientX: 120, clientY: 120 }],
    });
    vi.advanceTimersByTime(HOLD_MS);
    penA.dispatch("touchmove", {
      changedTouches: [{ identifier: 5, clientX: 230, clientY: 120 }],
    });

    win.dispatch("pointerup", {
      pointerType: "touch",
      pointerId: 12,
      clientX: 230,
      clientY: 120,
    });
    vi.advanceTimersByTime(0);

    expect(moves).toEqual([3]);
    expect(doc.body.querySelector(".goodobsidian-edit-ghost")).toBeNull();
    dispose();
  });

  it("synthesizes a single click on a quick stylus tap after cancelling touchstart", () => {
    const { win, penA, moves, dispose } = makeHarness();

    penA.dispatch("pointerdown", {
      pointerType: "pen",
      pointerId: 11,
      button: 0,
      isPrimary: true,
      clientX: 120,
      clientY: 120,
    });
    const touchEv = penA.dispatch("touchstart", {
      touches: [{ identifier: 2, clientX: 120, clientY: 120, touchType: "stylus" }],
      changedTouches: [{ identifier: 2, clientX: 120, clientY: 120, touchType: "stylus" }],
    });
    expect(touchEv.defaultPrevented).toBe(true);

    win.dispatch("pointerup", {
      pointerType: "pen",
      pointerId: 11,
      clientX: 120,
      clientY: 120,
    });
    expect(penA.clicks).toBe(1);
    expect(moves).toEqual([]);

    penA.click();
    expect(penA.clicks).toBe(1);
    dispose();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeEl } from "../fakes/obsidian";

vi.mock("obsidian", () => import("../fakes/obsidian"));

const { bindPutAwayDrag } = await import("../../src/view/put-away-drag");
const { HOLD_MS } = await import("../../src/view/page-drag-model");
const { Toolbar } = await import("../../src/view/toolbar");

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

  cloneNode(): DragEl {
    const copy = new DragEl(this.ownerDocument, this.tag);
    for (const cls of this.classes) copy.addClass(cls);
    return copy;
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

  const pill = doc.body.createDiv({ cls: "goodobsidian-options" });
  pill.box = { left: 100, top: 100, right: 300, bottom: 150 };

  const row = pill.createDiv({ cls: "goodobsidian-pen-types" });
  const existingA = row.createEl("button", { cls: "goodobsidian-pentype" });
  existingA.box = { left: 110, top: 105, right: 150, bottom: 145 };
  const existingB = row.createEl("button", { cls: "goodobsidian-pentype" });
  existingB.box = { left: 160, top: 105, right: 200, bottom: 145 };

  const pen = doc.body.createEl("button", { cls: "goodobsidian-pentype" });
  pen.box = { left: 20, top: 20, right: 60, bottom: 60 };

  const drops: number[] = [];
  const dispose = bindPutAwayDrag(pen as unknown as HTMLElement, {
    pill: () => pill as unknown as HTMLElement,
    row: () => row as unknown as HTMLElement,
    canDrop: () => true,
    upright: () => false,
    onDrop: (gap) => drops.push(gap),
  });

  return { win, doc, pill, row, pen, drops, dispose };
}

describe("bindPutAwayDrag", () => {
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

  it("starts hold/drag with pointerType 'pen' and drops cleanly onto the row", () => {
    const { win, doc, row, pen, drops, dispose } = makeHarness();

    pen.dispatch("pointerdown", {
      pointerType: "pen",
      pointerId: 7,
      button: 0,
      isPrimary: true,
      clientX: 40,
      clientY: 40,
    });
    vi.advanceTimersByTime(HOLD_MS);

    expect(pen.hasClass("is-lifted")).toBe(true);
    expect(doc.body.querySelector(".goodobsidian-edit-ghost")).not.toBeNull();

    win.dispatch("pointermove", {
      pointerType: "pen",
      pointerId: 7,
      clientX: 155,
      clientY: 125,
    });
    expect(row.children).toHaveLength(3);

    win.dispatch("pointerup", {
      pointerType: "pen",
      pointerId: 7,
      clientX: 155,
      clientY: 125,
    });

    expect(drops).toEqual([1]);
    expect(pen.hasClass("is-lifted")).toBe(false);
    expect(doc.body.querySelector(".goodobsidian-edit-ghost")).toBeNull();
    expect(row.children).toHaveLength(2);
    expect(win.count("pointermove")).toBe(0);
    expect(win.count("pointerup")).toBe(0);
    expect(win.count("pointercancel")).toBe(0);
    dispose();
  });

  it("prevents default on stylus touchstart and does not double-start a touch drag", () => {
    const { win, doc, pen, drops, dispose } = makeHarness();

    // touchstart must be non-passive so preventDefault works on iPadOS WebKit.
    const touchStartOpts = pen.listenerOptions.touchstart?.[0];
    expect(typeof touchStartOpts === "object" && touchStartOpts?.passive).toBe(false);

    pen.dispatch("pointerdown", {
      pointerType: "pen",
      pointerId: 9,
      button: 0,
      isPrimary: true,
      clientX: 40,
      clientY: 40,
    });
    const touchEv = pen.dispatch("touchstart", {
      touches: [{ identifier: 1, clientX: 40, clientY: 40, touchType: "stylus" }],
      changedTouches: [{ identifier: 1, clientX: 40, clientY: 40, touchType: "stylus" }],
    });

    expect(touchEv.defaultPrevented).toBe(true);

    vi.advanceTimersByTime(HOLD_MS);
    expect(doc.body.querySelectorAll(".goodobsidian-edit-ghost")).toHaveLength(1);

    win.dispatch("pointermove", {
      pointerType: "pen",
      pointerId: 9,
      clientX: 155,
      clientY: 125,
    });
    // A stray touchend for the cancelled stylus touch must not end or double-drop.
    pen.dispatch("touchend", {
      changedTouches: [{ identifier: 1, clientX: 155, clientY: 125, touchType: "stylus" }],
    });
    expect(drops).toEqual([]);

    win.dispatch("pointerup", {
      pointerType: "pen",
      pointerId: 9,
      clientX: 155,
      clientY: 125,
    });
    expect(drops).toEqual([1]);
    dispose();
  });

  it("cleans up ghost, stand-in, and window pointer listeners when disposed mid-drag", () => {
    const { win, doc, row, pen, drops, dispose } = makeHarness();

    pen.dispatch("pointerdown", {
      pointerType: "pen",
      pointerId: 3,
      button: 0,
      isPrimary: true,
      clientX: 40,
      clientY: 40,
    });
    vi.advanceTimersByTime(HOLD_MS);
    win.dispatch("pointermove", {
      pointerType: "pen",
      pointerId: 3,
      clientX: 155,
      clientY: 125,
    });

    expect(doc.body.querySelector(".goodobsidian-edit-ghost")).not.toBeNull();
    expect(row.children).toHaveLength(3);
    expect(win.count("pointermove")).toBe(1);

    dispose();

    expect(doc.body.querySelector(".goodobsidian-edit-ghost")).toBeNull();
    expect(row.children).toHaveLength(2);
    expect(pen.hasClass("is-lifted")).toBe(false);
    expect(win.count("pointermove")).toBe(0);
    expect(win.count("pointerup")).toBe(0);
    expect(win.count("pointercancel")).toBe(0);

    win.dispatch("pointerup", {
      pointerType: "pen",
      pointerId: 3,
      clientX: 155,
      clientY: 125,
    });
    expect(drops).toEqual([]);
  });

  it("cleans up ghost, stand-in, and window pointer listeners on Escape mid-drag", () => {
    const { win, doc, row, pen, drops, dispose } = makeHarness();

    pen.dispatch("pointerdown", {
      pointerType: "mouse",
      pointerId: 1,
      button: 0,
      isPrimary: true,
      clientX: 40,
      clientY: 40,
    });
    vi.advanceTimersByTime(HOLD_MS);
    win.dispatch("pointermove", {
      pointerType: "mouse",
      pointerId: 1,
      clientX: 155,
      clientY: 125,
    });

    expect(row.children).toHaveLength(3);
    expect(win.count("pointermove")).toBe(1);

    const keyEv = win.dispatch("keydown", { key: "Escape" });
    expect(keyEv.defaultPrevented).toBe(true);
    expect(doc.body.querySelector(".goodobsidian-edit-ghost")).toBeNull();
    expect(row.children).toHaveLength(2);
    expect(pen.hasClass("is-lifted")).toBe(false);
    expect(win.count("pointermove")).toBe(0);
    expect(win.count("pointerup")).toBe(0);
    expect(win.count("pointercancel")).toBe(0);
    expect(drops).toEqual([]);
    dispose();
  });

  it("ends a touch drag via the window pointerup fallback if touchend never fires", () => {
    const { win, doc, pen, drops, dispose } = makeHarness();

    pen.dispatch("pointerdown", {
      pointerType: "touch",
      pointerId: 12,
      button: 0,
      isPrimary: true,
      clientX: 40,
      clientY: 40,
    });
    pen.dispatch("touchstart", {
      touches: [{ identifier: 5, clientX: 40, clientY: 40 }],
      changedTouches: [{ identifier: 5, clientX: 40, clientY: 40 }],
    });
    vi.advanceTimersByTime(HOLD_MS);
    pen.dispatch("touchmove", {
      changedTouches: [{ identifier: 5, clientX: 155, clientY: 125 }],
    });

    win.dispatch("pointerup", {
      pointerType: "touch",
      pointerId: 12,
      clientX: 155,
      clientY: 125,
    });
    vi.advanceTimersByTime(0);

    expect(drops).toEqual([1]);
    expect(doc.body.querySelector(".goodobsidian-edit-ghost")).toBeNull();
    dispose();
  });

  it("synthesizes a single click on a quick stylus tap after cancelling touchstart", () => {
    const { win, pen, drops, dispose } = makeHarness();

    pen.dispatch("pointerdown", {
      pointerType: "pen",
      pointerId: 11,
      button: 0,
      isPrimary: true,
      clientX: 40,
      clientY: 40,
    });
    const touchEv = pen.dispatch("touchstart", {
      touches: [{ identifier: 2, clientX: 40, clientY: 40, touchType: "stylus" }],
      changedTouches: [{ identifier: 2, clientX: 40, clientY: 40, touchType: "stylus" }],
    });
    expect(touchEv.defaultPrevented).toBe(true);

    win.dispatch("pointerup", {
      pointerType: "pen",
      pointerId: 11,
      clientX: 40,
      clientY: 40,
    });
    expect(pen.clicks).toBe(1);
    expect(drops).toEqual([]);

    // Any browser-synthesized click right after is swallowed.
    pen.click();
    expect(pen.clicks).toBe(1);
    dispose();
  });

  it("chains bindPutAwayDrag cleanup into Toolbar.popoverCleanup", () => {
    const win = new FakeWindow();
    const doc = {
      body: null as unknown as DragEl,
      defaultView: win,
      createElementNS: (_ns: string, tag: string) => new DragEl(doc, tag),
    };
    doc.body = new DragEl(doc, "body");
    vi.stubGlobal("activeDocument", doc);
    const body = doc.body.createDiv();
    const optionsEl = doc.body.createDiv({ cls: "goodobsidian-options" });
    optionsEl.box = { left: 100, top: 100, right: 300, bottom: 150 };
    optionsEl.createDiv({ cls: "goodobsidian-pen-types" });

    const prevCleanup = vi.fn();
    const bar = Object.assign(Object.create(Toolbar.prototype) as object, {
      practice: false,
      state: {
        tool: "pen",
        penType: "fountain",
        color: "#000000",
        penTypesHidden: ["brush"],
        penInks: {},
      },
      optionsEl,
      pillDock: "top",
      popoverCleanup: prevCleanup,
      activePenType: () => ({ id: "fountain", tool: "pen", label: "Fountain" }),
      penSlotOfState: () => null,
      laid: () => ({ start: [], middle: [], end: [], menu: [] }),
      shown: (c: string) => c,
      inkColorOf: () => "#000000",
      penRowShown: () => true,
      penRowOffered: () => ["fountain", "ball", "calligraphy", "highlighter"],
      closePopover: () => undefined,
      choosePenType: () => undefined,
      callbacks: {},
      setPenTypesHidden: () => undefined,
    }) as unknown as {
      renderPutAwayPens: (el: HTMLElement) => void;
      popoverCleanup: (() => void) | null;
    };

    bar.renderPutAwayPens(body as unknown as HTMLElement);
    expect(bar.popoverCleanup).not.toBe(prevCleanup);

    const penBtn = body.querySelector(".goodobsidian-pentype") as DragEl;
    expect(penBtn).not.toBeNull();

    penBtn.dispatch("pointerdown", {
      pointerType: "pen",
      pointerId: 4,
      button: 0,
      isPrimary: true,
      clientX: 40,
      clientY: 40,
    });
    vi.advanceTimersByTime(HOLD_MS);
    expect(doc.body.querySelector(".goodobsidian-edit-ghost")).not.toBeNull();

    bar.popoverCleanup?.();

    expect(prevCleanup).toHaveBeenCalledTimes(1);
    expect(doc.body.querySelector(".goodobsidian-edit-ghost")).toBeNull();
    expect(win.count("pointermove")).toBe(0);
  });
});

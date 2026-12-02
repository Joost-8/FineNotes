/**
 * A press on a selected text box is the box's alone (FineNotes#389): the
 * pure verdict (`held-text-press.ts`), and `InkSurface.pressHeldText`
 * stopping a frame press before the page's finger gesture hears it.
 */

import { describe, expect, it, vi } from "vitest";
import { type HeldPress, heldPress, spotOf } from "../../src/view/held-text-press";

vi.mock("obsidian", () => import("./fake-obsidian"));
const { InkSurface } = await import("../../src/view/ink-surface");

const press = (over: Partial<HeldPress> = {}): HeldPress => ({
  held: true,
  locked: false,
  mouseButton: null,
  spot: "frame",
  ...over,
});

describe("heldPress", () => {
  it("takes a press on the frame of a held box and stops it there", () => {
    expect(heldPress(press())).toEqual({ takes: true, stop: true });
  });

  it("takes a press on the field, which stops it itself", () => {
    expect(heldPress(press({ spot: "field" }))).toEqual({ takes: true, stop: false });
  });

  it("takes a mouse's main button like a finger or a pen", () => {
    expect(heldPress(press({ mouseButton: 0 }))).toEqual({ takes: true, stop: true });
  });

  it("leaves alone a box not held, a locked page, other buttons, handles and links", () => {
    const left = { takes: false, stop: false };
    expect(heldPress(press({ held: false }))).toEqual(left);
    expect(heldPress(press({ locked: true }))).toEqual(left);
    expect(heldPress(press({ mouseButton: 2 }))).toEqual(left);
    expect(heldPress(press({ spot: "handle" }))).toEqual(left);
    expect(heldPress(press({ spot: "link" }))).toEqual(left);
  });
});

/** A fake element: `closest` answers true for the selectors in `matches`. */
const el = (...matches: string[]) => ({
  closest: (selectors: string) =>
    selectors.split(",").some((s) => matches.includes(s.trim())) ? {} : null,
});

describe("spotOf", () => {
  it("names a handle, a link, a checkbox, the field and the frame", () => {
    const field = el();
    expect(spotOf(el(".goodobsidian-page-textbox-handle"), field)).toBe("handle");
    expect(spotOf(el("a"), field)).toBe("link");
    expect(spotOf(el(".goodobsidian-textbox-check"), field)).toBe("link");
    expect(spotOf(field, field)).toBe("field");
    expect(spotOf(el(), field)).toBe("frame");
    expect(spotOf(null, field)).toBe("frame");
  });
});

describe("pressHeldText", () => {
  type Fake = Record<string, unknown>;

  /** A surface holding `view`, with a window that records its listeners. */
  function surface(view: Fake) {
    const win = { addEventListener: vi.fn(), removeEventListener: vi.fn() };
    const s: Fake = Object.assign(Object.create(InkSurface.prototype), {
      heldText: view,
      heldReturnTool: null,
      callbacks: {},
    });
    Object.defineProperty(s, "win", { value: win });
    return { s, win };
  }

  function pointerDown(target: unknown, pointerType = "touch") {
    return {
      target,
      pointerType,
      button: 0,
      pointerId: 1,
      clientX: 100,
      clientY: 100,
      stopPropagation: vi.fn(),
      preventDefault: vi.fn(),
    };
  }

  const run = (s: Fake, ...args: unknown[]) =>
    (s.pressHeldText as (...a: unknown[]) => void).apply(s, args);

  it.each(["touch", "pen"])(
    "keeps a %s press on the box's frame from the page, and follows it",
    (pointerType) => {
      const root = el();
      const view = { root, input: el() };
      const { s, win } = surface(view);
      const event = pointerDown(root, pointerType);
      run(s, view, "p1:t1", event);
      expect(event.stopPropagation).toHaveBeenCalled();
      expect(win.addEventListener).toHaveBeenCalledWith("pointermove", expect.any(Function), true);
    },
  );

  it("leaves a press on the field to the field's own handler", () => {
    const input = el();
    const view = { root: { ...el(), hasClass: () => true }, input };
    const { s, win } = surface(view);
    const event = pointerDown(input);
    run(s, view, "p1:t1", event);
    expect(event.stopPropagation).not.toHaveBeenCalled();
    expect(win.addEventListener).toHaveBeenCalled();
  });

  it("leaves a press on a box that is not held to the page", () => {
    const root = el();
    const view = { root, input: el() };
    const { s, win } = surface(view);
    s.heldText = null;
    const event = pointerDown(root);
    run(s, view, "p1:t1", event);
    expect(event.stopPropagation).not.toHaveBeenCalled();
    expect(win.addEventListener).not.toHaveBeenCalled();
  });
});

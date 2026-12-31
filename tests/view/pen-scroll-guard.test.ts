/**
 * `src/view/pen-scroll-guard.ts`: the listeners that keep a pen from scrolling
 * the note under a Handwrite here block (#644). Node has no DOM tree, so the
 * window and the paper are two event targets, and a press is sent to each one
 * that would hear it.
 */

import { afterEach, describe, expect, it } from "vitest";
import { guardPenScroll } from "../../src/view/pen-scroll-guard";

let release: (() => void) | null = null;
afterEach(() => release?.());

function setUp(active = true) {
  const win = new EventTarget();
  const paper = Object.assign(new EventTarget(), {
    ownerDocument: { defaultView: win },
    contains: (node: unknown) => node === paper,
    closest: () => null,
    tagName: "DIV",
  });
  release = guardPenScroll(paper as unknown as HTMLElement, () => active);
  const atWindow = (type: string, pointerType: string, target: unknown = paper): void => {
    const event = Object.assign(new Event(type), { pointerId: 1, pointerType });
    Object.defineProperty(event, "target", { value: target });
    win.dispatchEvent(event);
  };
  /** Whether the paper cancelled a touch event. */
  const touch = (type: string): boolean => {
    const event = Object.assign(new Event(type, { cancelable: true }), { touches: [{}] });
    paper.dispatchEvent(event);
    return event.defaultPrevented;
  };
  return { atWindow, touch };
}

describe("guardPenScroll", () => {
  it("cancels a pen's touches, though the press itself never reached the paper", () => {
    // A press that closes the bar's popover is stopped between the window and the paper.
    const { atWindow, touch } = setUp();
    atWindow("pointerdown", "pen");
    expect(touch("touchstart")).toBe(true);
    expect(touch("touchmove")).toBe(true);
    atWindow("pointerup", "pen");
    atWindow("pointerdown", "touch");
    expect(touch("touchstart")).toBe(false);
    expect(touch("touchmove")).toBe(false);
  });

  it("does nothing for a pen that landed elsewhere, or while fingers do not scroll the note", () => {
    const elsewhere = setUp();
    elsewhere.atWindow("pointerdown", "pen", {});
    expect(elsewhere.touch("touchmove")).toBe(false);
    release?.();
    const drawing = setUp(false);
    drawing.atWindow("pointerdown", "pen");
    expect(drawing.touch("touchmove")).toBe(false);
  });

  it("stops listening when the block closes", () => {
    const { atWindow, touch } = setUp();
    atWindow("pointerdown", "pen");
    release?.();
    expect(touch("touchmove")).toBe(false);
  });
});

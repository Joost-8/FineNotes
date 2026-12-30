/** `src/input/last-pointer.ts`: which spot a keyboard paste may use (FineNotes#624). */

import { describe, expect, it } from "vitest";
import { LastPointer, type PointerNote, nextPointerSpot } from "../../src/input/last-pointer";

function note(type: string, pointerType: string, over: Partial<PointerNote> = {}): PointerNote {
  return { type, pointerType, clientX: 40, clientY: 50, buttons: 0, relatedTarget: null, ...over };
}
const HERE = { x: 40, y: 50 };
const BEFORE = { x: 1, y: 2 };

describe("nextPointerSpot", () => {
  it("follows a mouse everywhere, pressed or not", () => {
    for (const tablet of [false, true]) {
      expect(nextPointerSpot(null, note("pointermove", "mouse"), tablet)).toEqual(HERE);
      expect(nextPointerSpot(BEFORE, note("pointerdown", "mouse", { buttons: 1 }), tablet)).toEqual(
        HERE,
      );
      expect(nextPointerSpot(null, note("pointerenter", "mouse"), tablet)).toEqual(HERE);
    }
  });

  it("follows a computer's pen in the air and writing", () => {
    expect(nextPointerSpot(null, note("pointermove", "pen"), false)).toEqual(HERE);
    expect(nextPointerSpot(BEFORE, note("pointermove", "pen", { buttons: 1 }), false)).toEqual(
      HERE,
    );
    expect(nextPointerSpot(BEFORE, note("pointerup", "pen"), false)).toEqual(HERE);
  });

  it("keeps the spot of a computer's pen lifted out of range", () => {
    expect(nextPointerSpot(HERE, note("pointerleave", "pen"), false)).toEqual(HERE);
  });

  it("forgets a pointer that moved on to a panel or the tool bar", () => {
    for (const kind of ["mouse", "pen"]) {
      const left = note("pointerleave", kind, { relatedTarget: {} });
      expect(nextPointerSpot(HERE, left, false)).toBeNull();
    }
  });

  it("uses a tablet's pen only while it hovers", () => {
    expect(nextPointerSpot(null, note("pointermove", "pen"), true)).toEqual(HERE);
    for (const event of [
      note("pointerdown", "pen", { buttons: 1 }),
      note("pointermove", "pen", { buttons: 1 }),
      note("pointerup", "pen"),
      note("pointercancel", "pen"),
      note("pointerleave", "pen"),
      note("pointerenter", "pen"),
    ]) {
      expect(nextPointerSpot(BEFORE, event, true)).toBeNull();
    }
  });

  it("takes no finger for a pointer, and forgets the one before it", () => {
    expect(nextPointerSpot(null, note("pointermove", "touch"), false)).toBeNull();
    expect(nextPointerSpot(BEFORE, note("pointerdown", "touch"), false)).toBeNull();
    // A finger lifting after a mouse has moved is not news about the mouse.
    expect(nextPointerSpot(BEFORE, note("pointerleave", "touch"), false)).toEqual(BEFORE);
  });
});

describe("LastPointer", () => {
  function page() {
    const heard = new Map<string, (event: unknown) => void>();
    const options: unknown[] = [];
    const child = { name: "text box" };
    const under: { now: unknown; asked: number[][] } = { now: null, asked: [] };
    const el = {
      addEventListener: (type: string, fn: (event: unknown) => void, how: unknown) => {
        heard.set(type, fn);
        options.push(how);
      },
      removeEventListener: (type: string) => heard.delete(type),
      contains: (other: unknown) => other === el || other === child,
      ownerDocument: {
        elementFromPoint: (x: number, y: number) => {
          under.asked.push([x, y]);
          return under.now;
        },
      },
    };
    under.now = el;
    const send = (event: PointerNote, target: unknown = el): void =>
      heard.get(event.type)?.({ ...event, target });
    return { el: el as unknown as HTMLElement, heard, options, child, under, send };
  }

  it("listens without being able to stop anything, and asks the page nothing on a move", () => {
    const p = page();
    const last = new LastPointer(p.el, false);
    expect(p.options.every((o) => (o as { passive: boolean }).passive)).toBe(true);
    expect(last.overPage()).toBeNull();
    for (let i = 0; i < 20; i++) p.send(note("pointermove", "mouse"));
    expect(p.under.asked).toEqual([]);
    expect(last.overPage()).toEqual(HERE);
    expect(p.under.asked).toEqual([[40, 50]]);
    last.destroy();
    expect(p.heard.size).toBe(0);
  });

  it("gives no spot while something else shows there", () => {
    const p = page();
    const last = new LastPointer(p.el, false);
    p.send(note("pointermove", "mouse"));
    p.under.now = { name: "menu" };
    expect(last.overPage()).toBeNull();
    p.under.now = null; // outside the window
    expect(last.overPage()).toBeNull();
    p.under.now = p.child;
    expect(last.overPage()).toEqual(HERE);
  });

  it("is not told off the page by a child's own leave", () => {
    const p = page();
    const last = new LastPointer(p.el, false);
    p.send(note("pointermove", "mouse"));
    p.send(note("pointerleave", "mouse", { relatedTarget: p.el }), p.child);
    expect(last.overPage()).toEqual(HERE);
    p.send(note("pointerleave", "mouse", { relatedTarget: {} }));
    expect(last.overPage()).toBeNull();
  });
});

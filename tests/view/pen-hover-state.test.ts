/**
 * `src/view/pen-hover-state.ts`: who wears the cursor over the page where the
 * page draws the pen's cursor itself (FineNotes#266, #353, #427).
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  type HoverEventLike,
  PEN_HOVER_START,
  type PenHoverState,
  nextPenHoverState,
} from "../../src/view/pen-hover-state";

const pen = (type: string, buttons = 0): HoverEventLike => ({ type, pointerType: "pen", buttons });
const mouseMove: HoverEventLike = { type: "pointermove", pointerType: "mouse", buttons: 0 };

/** A pen hovering, then writing a stroke of `moves` moves, then hovering again. */
function strokes(count: number, moves = 30): HoverEventLike[] {
  const events: HoverEventLike[] = [];
  for (let s = 0; s < count; s++) {
    for (let i = 0; i < 10; i++) events.push(pen("pointermove"));
    events.push(pen("pointerdown", 1));
    for (let i = 0; i < moves; i++) events.push(pen("pointermove", 1));
    events.push(pen("pointerup"));
  }
  for (let i = 0; i < 10; i++) events.push(pen("pointermove"));
  return events;
}

function run(events: HoverEventLike[], followsPress: boolean): PenHoverState[] {
  const states: PenHoverState[] = [];
  let state = PEN_HOVER_START;
  for (const event of events) {
    state = nextPenHoverState(state, event, followsPress);
    states.push(state);
  }
  return states;
}

/** How often the system cursor would change: each change of `penIsPointer`. */
function systemCursorChanges(states: PenHoverState[]): number {
  let changes = 0;
  let last = PEN_HOVER_START.penIsPointer;
  for (const s of states) {
    if (s.penIsPointer !== last) changes++;
    last = s.penIsPointer;
  }
  return changes;
}

describe("the system cursor under a pen (FineNotes#427)", () => {
  it("changes once when the pen arrives, never during or between strokes", () => {
    for (const followsPress of [true, false]) {
      const states = run(strokes(5), followsPress);
      expect(systemCursorChanges(states)).toBe(1);
      expect(states.every((s) => s.penIsPointer)).toBe(true);
    }
  });

  it("goes back to the CSS cursor when a mouse moves, and only then", () => {
    const states = run([...strokes(2), mouseMove, mouseMove, ...strokes(1)], true);
    expect(systemCursorChanges(states)).toBe(3);
    const atMouse = states[strokes(2).length];
    expect(atMouse).toEqual(PEN_HOVER_START);
  });

  it("is not taken back by a resting palm or a mouse leaving", () => {
    let state = nextPenHoverState(PEN_HOVER_START, pen("pointermove"), true);
    for (const event of [
      { type: "pointermove", pointerType: "touch", buttons: 1 },
      { type: "pointerdown", pointerType: "touch", buttons: 1 },
      { type: "pointerleave", pointerType: "mouse", buttons: 0 },
    ]) {
      const next = nextPenHoverState(state, event, true);
      expect(next).toBe(state);
      state = next;
    }
  });

  it("keeps the CSS rule that holds `none` after the one for a writing pen", () => {
    // Same specificity: the later rule wins, so the pen's stroke never sets
    // the 2 px dot as the system cursor.
    const css = readFileSync("styles.css", "utf8");
    const drawing = css.indexOf(".goodobsidian-surface.is-ink-cursor.is-drawing");
    const penPointer = css.indexOf(".goodobsidian-surface.is-pen-pointer:is(");
    expect(drawing).toBeGreaterThan(0);
    expect(penPointer).toBeGreaterThan(drawing);
    expect(css.slice(penPointer, css.indexOf("}", penPointer))).toMatch(/cursor:\s*none/);
  });
});

describe("the page's own pen cursor", () => {
  it("shows in the air, and under the writing pen on Linux", () => {
    const at = (event: HoverEventLike) => nextPenHoverState(PEN_HOVER_START, event, true).overlay;
    expect(at(pen("pointermove"))).toBe("air");
    // The side button held while hovering is still a hover.
    expect(at(pen("pointermove", 2))).toBe("air");
    expect(at(pen("pointerdown", 1))).toBe("press");
    expect(at(pen("pointermove", 1))).toBe("press");
    expect(at(pen("pointerup"))).toBe("air");
    expect(at(pen("pointercancel"))).toBe("hidden");
    expect(at(pen("pointerleave"))).toBe("hidden");
  });

  it("hides under the iPad's Pencil while it writes, as before", () => {
    const at = (event: HoverEventLike) => nextPenHoverState(PEN_HOVER_START, event, false).overlay;
    expect(at(pen("pointermove"))).toBe("air");
    expect(at(pen("pointerdown", 1))).toBe("hidden");
    expect(at(pen("pointermove", 1))).toBe("hidden");
    expect(at(pen("pointerup"))).toBe("hidden");
  });

  it("leaves other pen events alone", () => {
    const state = nextPenHoverState(PEN_HOVER_START, pen("pointermove"), true);
    expect(nextPenHoverState(state, pen("pointerover"), true)).toBe(state);
  });
});

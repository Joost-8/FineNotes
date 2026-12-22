/**
 * The eraser's ring leaves nothing behind as it moves (FineNotes#570): all it
 * paints lies inside a box of whole px, on a layer of its own.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ERASER_RING_ROOM, eraserRingBox } from "../../src/view/eraser-ring";

const css = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");

/** The declarations of the rule for exactly `selector`. */
function rule(selector: string): string {
  const at = css.indexOf(`\n${selector} {`);
  return at < 0 ? "" : css.slice(at, css.indexOf("}", at));
}

describe("eraserRingBox", () => {
  it("is whole px at any zoom, size and place", () => {
    for (const scale of [0.37, 1, 2.8431, 8, 11.17]) {
      for (const size of [10, 24, 47.3, 48]) {
        const box = eraserRingBox(101.37, 733.91, size, scale);
        for (const v of [box.x, box.y, box.side]) expect(Number.isInteger(v)).toBe(true);
      }
    }
  });

  it("is centred on the pen to half a px, the ring its true size", () => {
    const box = eraserRingBox(100.3, 200.7, 48, 2.83);
    expect(Math.abs(box.x + box.side / 2 - 100.3 * 2.83)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(box.y + box.side / 2 - 200.7 * 2.83)).toBeLessThanOrEqual(0.5);
    expect(box.side - 2 * ERASER_RING_ROOM).toBe(Math.round(48 * 2.83));
  });

  it("never shrinks to nothing", () => {
    expect(eraserRingBox(0, 0, 1, 0.1).side).toBe(4 + 2 * ERASER_RING_ROOM);
  });
});

describe("the eraser ring's style", () => {
  it("moves on a layer of its own, by its transform alone", () => {
    const body = rule(".goodobsidian-eraser-cursor");
    expect(body).toMatch(/will-change:\s*transform/);
    expect(body).not.toMatch(/translate\(/);
  });

  it("paints nothing outside its box", () => {
    expect(rule(".goodobsidian-eraser-cursor")).not.toMatch(/box-shadow|border:|outline/);
    const ring = rule(".goodobsidian-eraser-cursor::before");
    expect(ring).toMatch(new RegExp(`inset:\\s*${ERASER_RING_ROOM}px`));
    const halo = /box-shadow:\s*0 0 0 ([\d.]+)px/.exec(ring);
    expect(Number(halo?.[1])).toBeGreaterThan(0);
    expect(Number(halo?.[1])).toBeLessThan(ERASER_RING_ROOM);
  });
});

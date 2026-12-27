import { describe, expect, it } from "vitest";
import {
  type CardAround,
  type CardSpot,
  followCard,
  inkAbout,
  placeCard,
} from "../../src/model/comment-card";
import type { Bounds, Stroke } from "../../src/model/document";

const SIZE = { w: 280, h: 140 };
const box = (minX: number, minY: number, maxX: number, maxY: number): Bounds => ({
  minX,
  minY,
  maxX,
  maxY,
});
const around = (x: number, y: number, ink: Bounds | null = null): CardAround => ({
  marker: box(x, y, x + 30, y + 30),
  ink,
  room: box(0, 0, 820, 1100),
});
const card = (p: CardSpot): Bounds => box(p.x, p.y, p.x + SIZE.w, p.y + SIZE.h);
const touches = (a: Bounds, b: Bounds): boolean =>
  a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY;
const inside = (a: Bounds, room: Bounds): boolean =>
  a.minX >= room.minX + 8 &&
  a.minY >= room.minY + 8 &&
  a.maxX <= room.maxX - 8 &&
  a.maxY <= room.maxY - 8;

describe("placeCard", () => {
  it("opens to the right where there is room", () => {
    expect(placeCard(SIZE, around(300, 400), null, false)).toEqual({
      x: 340,
      y: 394,
      side: "right",
    });
  });

  it("goes under a line that runs on to the right, and over one at the foot", () => {
    const under = placeCard(SIZE, around(300, 400, box(100, 420, 700, 460)), null, false);
    expect([under.y, under.side]).toEqual([470, "below"]);
    const over = placeCard(SIZE, around(300, 1000, box(100, 1020, 700, 1060)), null, false);
    expect([over.y, over.side]).toEqual([850, "above"]);
  });

  it("is inside the room, off its marker and its ink, wherever the marker is", () => {
    const wrong: string[] = [];
    for (let x = 0; x <= 790; x += 10) {
      for (let y = 0; y <= 1070; y += 10) {
        const ink = box(Math.max(0, x - 300), y + 25, x + 5, y + 65);
        const a = around(x, y, ink);
        const at = card(placeCard(SIZE, a, null, false));
        if (!inside(at, a.room) || touches(at, a.marker) || touches(at, ink))
          wrong.push(`${x} ${y}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("stays on its side while that is clear", () => {
    expect(placeCard(SIZE, around(300, 400), "below", false).side).toBe("below");
    const ink = box(100, 420, 700, 460);
    expect(placeCard(SIZE, around(300, 400, ink), "right", false).side).toBe("below");
  });

  it("stays above the keyboard while it is typed in, also with its marker under it", () => {
    const a = around(300, 900);
    a.room.maxY = 640;
    expect(inside(card(placeCard(SIZE, a, null, true)), a.room)).toBe(true);
    expect(inside(card(followCard(SIZE, a, "below", true)), a.room)).toBe(true);
  });

  it("shows its top left in a room too small for it", () => {
    const a = around(100, 50);
    a.room = box(0, 0, 200, 100);
    expect(placeCard(SIZE, a, null, false)).toMatchObject({ x: 8, y: 8 });
  });
});

describe("followCard", () => {
  it("leaves the screen with its marker, and never jumps", () => {
    let last: CardSpot | null = null;
    for (let step = 0; step < 400; step++) {
      const p = followCard(SIZE, around(300, 600 - 5 * step), "below", false);
      if (last) expect(Math.abs(p.y - last.y)).toBeLessThanOrEqual(5);
      last = p;
    }
    expect((last?.y ?? 0) + SIZE.h).toBeLessThan(0);
  });
});

describe("inkAbout", () => {
  const strokes = (...lines: Array<[number, number, number, number]>): Stroke[] =>
    lines.map(([x0, y0, x1, y1], i) => ({
      id: `s${i}`,
      tool: "pen",
      color: "#000000",
      size: 2,
      pts: [x0, y0, 0.5, x1, y1, 0.5],
    }));

  it("is the written line it points at, not the next column or the line under it", () => {
    const page = strokes(
      [100, 100, 160, 130],
      [180, 102, 240, 128],
      [500, 100, 540, 130],
      [100, 160, 240, 190],
    );
    expect(inkAbout(page, 245, 98)).toEqual(box(100, 100, 240, 130));
    expect(inkAbout(page, 400, 400)).toBeNull();
  });

  it("leaves out a frame round the page, and tape", () => {
    const [frame, tape] = strokes([10, 10, 700, 900], [10, 10, 60, 30]);
    expect(inkAbout([frame, { ...tape, tool: "tape" }], 20, 20)).toBeNull();
  });
});

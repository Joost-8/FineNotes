import { describe, expect, it, vi } from "vitest";
import type { PageBox } from "../../src/canvas/page-layout";

vi.mock("obsidian", () => import("./fake-obsidian"));

const { arrivingSpots } = await import("../../src/view/arriving-marks");

const box = (index: number, y: number): PageBox =>
  ({ index, x: 40, y, width: 600, height: 800 }) as PageBox;

describe("the still-syncing mark's place (#450)", () => {
  const boxes = [box(0, 0), box(1, 820), box(2, 1640)];
  const ids = ["p1", "p2", "p3"];
  const idAt = (i: number) => ids[i] ?? null;

  it("goes inside the top-right corner of each arriving page shown, and no other", () => {
    expect(arrivingSpots(boxes, idAt, new Set(["p3"]), 1)).toEqual([{ left: 618, top: 1662 }]);
    expect(arrivingSpots(boxes, idAt, new Set(["p1", "p3", "gone"]), 1)).toHaveLength(2);
  });

  it("follows the zoom, keeping the same inset on screen", () => {
    expect(arrivingSpots(boxes, idAt, new Set(["p2"]), 2)).toEqual([{ left: 1258, top: 1662 }]);
  });

  it("is nowhere when nothing arrives or nothing is laid out", () => {
    expect(arrivingSpots(boxes, idAt, new Set(), 1)).toEqual([]);
    expect(arrivingSpots(boxes, idAt, new Set(["p1"]), 0)).toEqual([]);
    expect(arrivingSpots([], idAt, new Set(["p1"]), 1)).toEqual([]);
  });
});

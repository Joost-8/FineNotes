import { describe, expect, it } from "vitest";
import { shapeFrameOf } from "../../src/canvas/shape-frame";
import { boundsOfPts } from "../../src/ink/connector-route";
import { presetGeometry } from "../../src/ink/shape-geometry";
import {
  pickShapeSideHandle,
  resizeShapeSide,
  shapeSideHandles,
  sideResizeCursor,
} from "../../src/ink/shape-side-resize";

describe("shapeSideHandles", () => {
  it("places 4 handles on a rectangle's edge midpoints", () => {
    const pts = presetGeometry("rect", { x: 100, y: 100 }, { x: 300, y: 200 }, 0.5);
    const layout = shapeSideHandles("rect", pts, null, 1);
    expect(layout).not.toBeNull();
    expect(layout!.handles).toHaveLength(4);
    const bySide = Object.fromEntries(layout!.handles.map((h) => [h.side, h]));
    expect(bySide.top.at).toEqual({ x: 200, y: 100 });
    expect(bySide.right.at).toEqual({ x: 300, y: 150 });
    expect(bySide.bottom.at).toEqual({ x: 200, y: 200 });
    expect(bySide.left.at).toEqual({ x: 100, y: 150 });
    expect(bySide.top.upright).toBe(false);
    expect(bySide.right.upright).toBe(true);
  });

  it("places 4 handles directly on a circle's outline", () => {
    const pts = presetGeometry("ellipse", { x: 100, y: 100 }, { x: 260, y: 260 }, 0.5);
    const layout = shapeSideHandles("circle", pts, null, 1);
    expect(layout).not.toBeNull();
    expect(layout!.handles).toHaveLength(4);
    const bySide = Object.fromEntries(layout!.handles.map((h) => [h.side, h]));
    expect(bySide.top.at.x).toBeCloseTo(180, 1);
    expect(bySide.top.at.y).toBeCloseTo(100, 1);
    expect(bySide.right.at.x).toBeCloseTo(260, 1);
    expect(bySide.right.at.y).toBeCloseTo(180, 1);
  });

  it("hides side handles on an edge too narrow on screen (keeps tall left/right pills)", () => {
    const pts = presetGeometry("rect", { x: 0, y: 0 }, { x: 30, y: 120 }, 0.5);
    const layout = shapeSideHandles("rect", pts, null, 1);
    expect(layout!.handles.map((h) => h.side)).toEqual(["right", "left"]);
  });

  it("quantizes directional resize cursors for upright and turned shapes", () => {
    expect(sideResizeCursor(0, false)).toBe("ns-resize");
    expect(sideResizeCursor(0, true)).toBe("ew-resize");
    expect(sideResizeCursor(Math.PI / 4, false)).toBe("nesw-resize");
    expect(sideResizeCursor(Math.PI / 4, true)).toBe("nwse-resize");
  });

  it("defers to a closer corner square in pickShapeSideHandle", () => {
    const pts = presetGeometry("rect", { x: 100, y: 100 }, { x: 200, y: 200 }, 0.5);
    const layout = shapeSideHandles("rect", pts, null, 1)!;
    const hit = pickShapeSideHandle(layout.handles, { x: 150, y: 102 }, 20, [{ x: 100, y: 100 }]);
    expect(hit?.side).toBe("top");
    const cornerWins = pickShapeSideHandle(layout.handles, { x: 104, y: 100 }, 60, [
      { x: 100, y: 100 },
    ]);
    expect(cornerWins).toBeNull();
  });
});

describe("resizeShapeSide", () => {
  it("stretches width only from the right handle with the left edge anchored", () => {
    const pts = presetGeometry("rect", { x: 100, y: 100 }, { x: 200, y: 180 }, 0.5);
    const res = resizeShapeSide("rect", pts, "right", { x: 350, y: 140 }, null);
    expect(res).not.toBeNull();
    expect(res!.kind).toBe("rect");
    const b = boundsOfPts(res!.pts)!;
    expect(b.minX).toBeCloseTo(100, 1);
    expect(b.maxX).toBeCloseTo(350, 1);
    expect(b.minY).toBeCloseTo(100, 1);
    expect(b.maxY).toBeCloseTo(180, 1);
  });

  it("promotes a stretched circle to ellipse", () => {
    const pts = presetGeometry("ellipse", { x: 100, y: 100 }, { x: 200, y: 200 }, 0.5);
    const res = resizeShapeSide("circle", pts, "right", { x: 320, y: 150 }, null);
    expect(res!.kind).toBe("ellipse");
    const b = boundsOfPts(res!.pts)!;
    expect(b.maxX - b.minX).toBeCloseTo(220, 1);
    expect(b.maxY - b.minY).toBeCloseTo(100, 1);
  });

  it("preserves angle when stretching a turned rectangle along its own axis", () => {
    const base = presetGeometry("rect", { x: 100, y: 100 }, { x: 240, y: 180 }, 0.5);
    const rad = (25 * Math.PI) / 180;
    const cx = 170;
    const cy = 140;
    const turned: number[] = [];
    for (let i = 0; i + 2 < base.length; i += 3) {
      const dx = base[i] - cx;
      const dy = base[i + 1] - cy;
      turned.push(
        cx + dx * Math.cos(rad) - dy * Math.sin(rad),
        cy + dx * Math.sin(rad) + dy * Math.cos(rad),
        base[i + 2],
      );
    }
    const tilt = shapeFrameOf("rect", turned)!;
    expect(tilt).not.toBeNull();
    const res = resizeShapeSide(
      "rect",
      turned,
      "right",
      { x: cx + 160 * Math.cos(rad), y: cy + 160 * Math.sin(rad) },
      tilt,
    )!;
    const afterTilt = shapeFrameOf("rect", res.pts)!;
    expect(afterTilt.angle).toBeCloseTo(tilt.angle, 2);
    expect(afterTilt.bounds.maxY - afterTilt.bounds.minY).toBeCloseTo(80, 1);
    expect(afterTilt.bounds.maxX - afterTilt.bounds.minX).toBeGreaterThan(200);
  });
});

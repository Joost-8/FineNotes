import { describe, expect, it } from "vitest";
import { connectorRoute } from "../../src/ink/connector-route";
import {
  collectParallelSnapTargets,
  linkedConnectorPills,
  slideLinkedConnectorRun,
} from "../../src/ink/linked-connector-edit";
import { presetGeometry } from "../../src/ink/shape-geometry";

describe("linkedConnectorPills & slideLinkedConnectorRun", () => {
  it("places pills on every run >= 28px and skips short exit stubs", () => {
    // Short 24px exit stub, 120px middle vertical run, 100px horizontal end run:
    const route = [100, 100, 124, 100, 124, 220, 224, 220];
    const pills = linkedConnectorPills(route, 1);
    expect(pills).toEqual([
      { run: 1, at: { x: 124, y: 160 }, upright: true },
      { run: 2, at: { x: 174, y: 220 }, upright: false },
    ]);
  });

  it("slides an interior vertical run left/right and persists interior bends", () => {
    const route = [100, 100, 200, 100, 200, 220, 300, 220];
    const res = slideLinkedConnectorRun(
      route,
      1,
      { x: 250, y: 160 },
      { xs: [], ys: [] },
      7,
      "right",
      "left",
    );
    expect(res).not.toBeNull();
    expect(res!.route).toEqual([100, 100, 250, 100, 250, 220, 300, 220]);
    expect(res!.bends).toEqual([250, 100, 250, 220]);
    expect(res!.snapped).toBeNull();
  });

  it("slides a long end run sideways while keeping a clean perpendicular stub into the target box", () => {
    const a = presetGeometry("rect", { x: 0, y: 60 }, { x: 100, y: 140 }, 0.5);
    const b = presetGeometry("rect", { x: 224, y: 180 }, { x: 324, y: 260 }, 0.5);
    const route = [100, 100, 124, 100, 124, 220, 224, 220];
    const slid = slideLinkedConnectorRun(
      route,
      2,
      { x: 174, y: 170 },
      { xs: [], ys: [] },
      7,
      "right",
      "left",
      24,
    )!;
    expect(slid.bends).toBeDefined();
    // Must end with a clean horizontal run from (200, 220) -> (224, 220) into box B's left side!
    expect(slid.route.slice(-4)).toEqual([200, 220, 224, 220]);
    expect(connectorRoute(a, "right", b, "left", 24, slid.bends)).toEqual(slid.route);
  });

  it("bends a straight 1-run connector with clean outward stubs and preserves orthogonality on reload", () => {
    const a = presetGeometry("rect", { x: 0, y: 60 }, { x: 100, y: 140 }, 0.5);
    const b = presetGeometry("rect", { x: 300, y: 60 }, { x: 400, y: 140 }, 0.5);
    const straight = connectorRoute(a, "right", b, "left", 24)!;
    expect(straight).toEqual([100, 100, 300, 100]);
    expect(linkedConnectorPills(straight, 1)).toEqual([
      { run: 0, at: { x: 200, y: 100 }, upright: false },
    ]);

    const bent = slideLinkedConnectorRun(
      straight,
      0,
      { x: 200, y: 180 },
      { xs: [], ys: [] },
      7,
      "right",
      "left",
      24,
    )!;
    expect(bent.bends).toBeDefined();
    // Re-routing with the stored bends must reproduce the exact orthogonal detour without collapsing.
    const rerouted = connectorRoute(a, "right", b, "left", 24, bent.bends);
    expect(rerouted).toEqual(bent.route);
  });

  it("snaps a slight bend cleanly into one straight line when within threshold", () => {
    const route = [100, 100, 124, 100, 124, 104, 276, 104, 276, 100, 300, 100];
    const res = slideLinkedConnectorRun(
      route,
      2,
      { x: 200, y: 103 },
      { xs: [], ys: [] },
      7,
      "right",
      "left",
    );
    expect(res).not.toBeNull();
    expect(res!.snapped).toEqual({ axis: "y", at: 100 });
    expect(res!.route).toEqual([100, 100, 300, 100]);
    expect(res!.bends).toBeUndefined();
  });

  it("snaps to parallel runs of other connectors on the page", () => {
    const other = [240, 50, 240, 280];
    const targets = collectParallelSnapTargets([other]);
    const route = [100, 100, 200, 100, 200, 220, 300, 220];
    const res = slideLinkedConnectorRun(route, 1, { x: 236, y: 160 }, targets, 7, "right", "left");
    expect(res).not.toBeNull();
    expect(res!.snapped).toEqual({ axis: "x", at: 240 });
    expect(res!.route).toEqual([100, 100, 240, 100, 240, 220, 300, 220]);
  });

  it("adapts stored bends when a connected shape moves and falls back if inverted", () => {
    const a = presetGeometry("rect", { x: 0, y: 80 }, { x: 100, y: 160 }, 0.5);
    const b = presetGeometry("rect", { x: 300, y: 180 }, { x: 400, y: 260 }, 0.5);
    const routed = connectorRoute(a, "right", b, "left", 24, [250, 120, 250, 220]);
    expect(routed).toEqual([100, 120, 250, 120, 250, 220, 300, 220]);

    const bMoved = presetGeometry("rect", { x: 300, y: 220 }, { x: 400, y: 300 }, 0.5);
    const routedMoved = connectorRoute(a, "right", bMoved, "left", 24, [250, 120, 250, 220]);
    expect(routedMoved).toEqual([100, 120, 250, 120, 250, 260, 300, 260]);

    // Move box B to the left of x=250 (inverts left entry normal): falls back cleanly to orthogonal routeElbow.
    const bCrossed = presetGeometry("rect", { x: 140, y: 220 }, { x: 220, y: 300 }, 0.5);
    const fallback = connectorRoute(a, "right", bCrossed, "left", 24, [250, 120, 250, 220])!;
    // Every segment in the fallback route must be strictly orthogonal.
    for (let i = 2; i + 1 < fallback.length; i += 2) {
      const dx = Math.abs(fallback[i] - fallback[i - 2]);
      const dy = Math.abs(fallback[i + 1] - fallback[i - 1]);
      expect(Math.min(dx, dy)).toBeLessThan(0.1);
    }
  });

  it("clamps a 3-run Z-route middle bar clear of both boxes so wet preview matches committed route", () => {
    const topBox = presetGeometry("rect", { x: 100, y: 40 }, { x: 300, y: 100 }, 0.5);
    const bottomBox = presetGeometry("rect", { x: 200, y: 200 }, { x: 400, y: 260 }, 0.5);
    const route = connectorRoute(topBox, "bottom", bottomBox, "top", 24)!;
    // Anchors: (200, 100) bottom -> (300, 200) top; middle horizontal run at stub y=124.
    expect(route).toEqual([200, 100, 200, 124, 300, 124, 300, 200]);

    // Drag middle bar past topBox's bottom edge (y=80) -> clamps to y=104 (does not snap to y=100).
    const pastTop = slideLinkedConnectorRun(
      route,
      1,
      { x: 250, y: 80 },
      { xs: [], ys: [] },
      7,
      "bottom",
      "top",
    )!;
    expect(pastTop.snapped).toBeNull();
    expect(pastTop.route).toEqual([200, 100, 200, 104, 300, 104, 300, 200]);
    expect(connectorRoute(topBox, "bottom", bottomBox, "top", 24, pastTop.bends)).toEqual(
      pastTop.route,
    );

    // Drag middle bar past bottomBox's top edge (y=220) -> clamps to y=196 (does not snap to y=200).
    const pastBottom = slideLinkedConnectorRun(
      route,
      1,
      { x: 250, y: 220 },
      { xs: [], ys: [] },
      7,
      "bottom",
      "top",
    )!;
    expect(pastBottom.snapped).toBeNull();
    expect(pastBottom.route).toEqual([200, 100, 200, 196, 300, 196, 300, 200]);
    expect(connectorRoute(topBox, "bottom", bottomBox, "top", 24, pastBottom.bends)).toEqual(
      pastBottom.route,
    );
  });
});

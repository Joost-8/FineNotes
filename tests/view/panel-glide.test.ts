import { describe, expect, it } from "vitest";
import { layoutNotebook } from "../../src/canvas/page-layout";
import { fitPageZoom } from "../../src/canvas/zoom";
import type { Page } from "../../src/model/document";
import {
  KEEP_SCALE_ZOOM_RATIO,
  type PanelGlideInput,
  planPanelGlide,
  shouldKeepScaleOnResize,
} from "../../src/view/panel-glide";

function makePages(count: number, width = 800, height = 1035): Page[] {
  return Array.from(
    { length: count },
    (_, i) =>
      ({
        id: `p-${i}`,
        geometry: { width, height, template: "blank" },
        strokes: [],
        shapes: [],
        textBoxes: [],
        images: [],
      }) as unknown as Page,
  );
}

function baseInput(overrides: Partial<PanelGlideInput> = {}): PanelGlideInput {
  const pages = makePages(4);
  const layout = layoutNotebook(pages, { direction: "vertical", joined: false });
  const cssW = 768;
  const cssH = 980;
  const baseScale = Math.min(1, cssW / layout.fitWidth);
  const minZoom = fitPageZoom(1035, baseScale, cssH);
  const userZoom = minZoom;
  const scale = baseScale * userZoom;
  const paperW = layout.width * scale;
  const offsetX = paperW <= cssW ? (cssW - paperW) / 2 : 0;
  return {
    action: "open",
    side: "right",
    panelWidth: 320,
    cssW,
    cssH,
    layout,
    pageIndex: 0,
    scale,
    userZoom,
    minZoom,
    zoomInitialised: true,
    atZoomFloor: true,
    offsetX,
    scrollX: 0,
    scrollY: 0,
    trailY: 0,
    inline: false,
    inlineEmbedded: false,
    inlineWidthLocked: false,
    keyboard: false,
    board: false,
    ...overrides,
  };
}

describe("shouldKeepScaleOnResize", () => {
  it("allows refit at fit-to-width or lightly zoomed (<= 15% past fit)", () => {
    expect(shouldKeepScaleOnResize(false, 1, 1)).toBe(false);
    expect(shouldKeepScaleOnResize(true, 1.05, 1)).toBe(false);
    expect(shouldKeepScaleOnResize(true, KEEP_SCALE_ZOOM_RATIO, 1)).toBe(false);
  });

  it("preserves scale once zoomed past 15% above floor", () => {
    expect(shouldKeepScaleOnResize(true, 1.16, 1)).toBe(true);
    expect(shouldKeepScaleOnResize(true, 0.99, 0.85)).toBe(true);
  });
});

describe("planPanelGlide", () => {
  it("chooses flip-open on portrait iPad when page shrinks so height coverage stays 100%", () => {
    const plan = planPanelGlide(baseInput({ action: "open", side: "right" }));
    expect(plan).not.toBeNull();
    expect(plan!.mode).toBe("flip-open");
    expect(plan!.k).toBeLessThan(1);
  });

  it("chooses forward-open on a wide viewport when scale stays at 1:1", () => {
    const pages = makePages(4, 700, 900);
    const layout = layoutNotebook(pages, { direction: "vertical", joined: false });
    const cssW = 1400;
    const cssH = 980;
    const scale = 1;
    const offsetX = (cssW - layout.width) / 2;
    const plan = planPanelGlide(
      baseInput({
        action: "open",
        side: "right",
        panelWidth: 320,
        cssW,
        cssH,
        layout,
        scale,
        userZoom: 1,
        minZoom: 1,
        offsetX,
      }),
    );
    expect(plan).not.toBeNull();
    expect(plan!.mode).toBe("forward-open");
    expect(plan!.k).toBeCloseTo(1, 6);
    expect(plan!.dy).toBeCloseTo(0, 6);
    expect(plan!.dx).toBeCloseTo(-160, 1);
  });

  it("chooses forward-close on portrait iPad when closing grows the page (k > 1)", () => {
    const pages = makePages(4);
    const layout = layoutNotebook(pages, { direction: "vertical", joined: false });
    const cssW = 448;
    const cssH = 980;
    const baseScale = Math.min(1, cssW / layout.fitWidth);
    const minZoom = fitPageZoom(1035, baseScale, cssH);
    const scale = baseScale * minZoom;
    const offsetX = (cssW - layout.width * scale) / 2;
    const plan = planPanelGlide(
      baseInput({
        action: "close",
        side: "left",
        panelWidth: 300,
        cssW,
        cssH,
        layout,
        scale,
        userZoom: minZoom,
        minZoom,
        offsetX,
      }),
    );
    expect(plan).not.toBeNull();
    expect(plan!.mode).toBe("forward-close");
    expect(plan!.k).toBeGreaterThan(1);
    const box = layout.boxes[0];
    const beforeX = offsetX + box.x * scale;
    const beforeY = box.y * scale;
    const landedX = beforeX * plan!.k + plan!.dx;
    const landedY = beforeY * plan!.k + plan!.dy;
    expect(landedX).toBeCloseTo(-300 + plan!.nextOffsetX + box.x * plan!.nextScale, 5);
    expect(landedY).toBeCloseTo(box.y * plan!.nextScale - plan!.nextScrollY, 5);
  });

  it("matches clamped vertical scroll at the bottom of a 4-page notebook with 0 px landing error", () => {
    const pages = makePages(4);
    const layout = layoutNotebook(pages, { direction: "vertical", joined: false });
    const cssW = 448;
    const cssH = 980;
    const baseScale = Math.min(1, cssW / layout.fitWidth);
    const minZoom = fitPageZoom(1035, baseScale, cssH);
    const scale = baseScale * minZoom;
    const offsetX = (cssW - layout.width * scale) / 2;
    const maxScrollAtNarrow = Math.max(0, Math.ceil(layout.height * scale) - cssH);
    const plan = planPanelGlide(
      baseInput({
        action: "close",
        side: "left",
        panelWidth: 300,
        cssW,
        cssH,
        layout,
        pageIndex: 3,
        scale,
        userZoom: minZoom,
        minZoom,
        offsetX,
        scrollY: maxScrollAtNarrow,
      }),
    );
    expect(plan).not.toBeNull();
    expect(plan!.mode).toBe("forward-close");
    const box = layout.boxes[3];
    const beforeY = box.y * scale - maxScrollAtNarrow;
    const landedY = beforeY * plan!.k + plan!.dy;
    const expectedY = box.y * plan!.nextScale - plan!.nextScrollY;
    expect(landedY).toBeCloseTo(expectedY, 5);
  });

  it("matches horizontal scroll clamping when deeply zoomed and panned right", () => {
    const pages = makePages(4);
    const layout = layoutNotebook(pages, { direction: "vertical", joined: false });
    const cssW = 768;
    const cssH = 980;
    const baseScale = Math.min(1, cssW / layout.fitWidth);
    const minZoom = fitPageZoom(1035, baseScale, cssH);
    const userZoom = 2.0;
    const scale = baseScale * userZoom;
    const scrollX = 350;
    const plan = planPanelGlide(
      baseInput({
        action: "open",
        side: "right",
        panelWidth: 320,
        cssW,
        cssH,
        layout,
        pageIndex: 1,
        scale,
        userZoom,
        minZoom,
        atZoomFloor: false,
        offsetX: -scrollX,
        scrollX,
        scrollY: 600,
      }),
    );
    expect(plan).not.toBeNull();
    expect(plan!.mode).toBe("forward-open");
    expect(plan!.k).toBeCloseTo(1, 6);
    expect(plan!.nextScale).toBeCloseTo(scale, 6);
    const box = layout.boxes[1];
    const beforeX = -scrollX + box.x * scale;
    expect(beforeX * plan!.k + plan!.dx).toBeCloseTo(
      plan!.nextOffsetX + box.x * plan!.nextScale,
      5,
    );
  });

  it("refits tall portrait pages when zoom is below the keep-scale threshold", () => {
    const pages = makePages(4, 800, 1200);
    const layout = layoutNotebook(pages, { direction: "vertical", joined: false });
    const cssW = 768;
    const cssH = 900;
    const baseScale = Math.min(1, cssW / layout.fitWidth);
    const minZoom = fitPageZoom(1200, baseScale, cssH);
    const userZoom = minZoom * 1.05;
    const scale = baseScale * userZoom;
    const plan = planPanelGlide(
      baseInput({
        action: "open",
        side: "right",
        panelWidth: 320,
        cssW,
        cssH,
        layout,
        scale,
        userZoom,
        minZoom,
        atZoomFloor: false,
      }),
    );
    expect(plan).not.toBeNull();
    expect(plan!.mode).toBe("flip-open");
    expect(plan!.nextScale).toBeLessThan(scale);
  });

  it("returns null for horizontal row mode and endless boards", () => {
    const pages = makePages(4);
    const rowLayout = layoutNotebook(pages, { direction: "horizontal", joined: false });
    expect(planPanelGlide(baseInput({ layout: rowLayout }))).toBeNull();
    expect(planPanelGlide(baseInput({ board: true }))).toBeNull();
  });
});

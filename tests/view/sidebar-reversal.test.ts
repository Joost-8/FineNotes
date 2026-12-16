import { describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => import("./fake-obsidian"));

const { InkView } = await import("../../src/view/ink-view");
const { InkSurface } = await import("../../src/view/ink-surface");

function movingPage() {
  const bounds = vi.fn(() => ({ left: 250, top: 20, width: 1000 }));
  const animate = vi.fn(() => ({ pause: vi.fn() }));
  const flip = { currentTime: 100, cancel: vi.fn() };
  const stageEl = { getBoundingClientRect: bounds, setCssStyles: vi.fn(), animate };
  const surface = Object.assign(Object.create(InkSurface.prototype) as object, {
    stageEl,
    flip,
    stagePinActive: true,
    cssW: 800,
    baseScale: 1,
    userZoom: 1,
    offsetX: 10,
    viewport: { scrollY: 20 },
    pageIndex: 0,
    pageLayout: { boxes: [{ x: 0, y: 0, width: 780, height: 900 }] },
    pressing: true,
    strokeRect: { left: 0, top: 0 },
    scroller: { stop: vi.fn() },
    surfaceEl: {
      ownerDocument: { defaultView: {} },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 800 }),
      removeClass: vi.fn(),
      addClass: vi.fn(),
    },
    layout: vi.fn(),
    keepScaleOnResize: vi.fn(),
    planPanel: vi.fn(),
  }) as unknown as Record<string, unknown> & {
    toLayout(x: number, y: number): { x: number; y: number };
  };
  const sidebar = {
    isOpen: false,
    waitingToOpen: false,
    el: {
      ownerDocument: {},
      offsetWidth: 250,
      hasClass: () => true,
      removeClass: vi.fn(),
    },
    setOpen: vi.fn(),
    setCurrentPage: vi.fn(),
    setOverview: vi.fn(),
  };
  const view = Object.assign(Object.create(InkView.prototype) as object, {
    surface,
    sidebar,
    syncSidebarInset: vi.fn(),
  }) as unknown as {
    toggleSidebar(): void;
    openOverviewFromPinch(snapshot: null): void;
    relayoutForSearch(mutate: () => void, opts: { closing: boolean }): void;
  };
  return { surface, view, sidebar, flip, animate, bounds, stageEl };
}

describe("input and panel reversals during a page glide", () => {
  it("maps samples through the pinned stage once per frame, ignoring the old stroke bounds", () => {
    const { surface, bounds, flip } = movingPage();
    expect(surface.toLayout(350, 145)).toEqual({ x: 70, y: 120 });
    expect(surface.toLayout(375, 145)).toEqual({ x: 90, y: 120 });
    expect(bounds).toHaveBeenCalledOnce();
    flip.currentTime += 16;
    bounds.mockReturnValue({ left: 200, top: 20, width: 800 });
    expect(surface.toLayout(350, 145)).toEqual({ x: 140, y: 145 });
  });

  it.each(["Pages", "Search"])(
    "reverses %s from the visible page without waiting again",
    (panel) => {
      const { view, surface, flip, animate } = movingPage();
      if (panel === "Pages") view.toggleSidebar();
      else view.relayoutForSearch(vi.fn(), { closing: true });
      expect(flip.cancel).toHaveBeenCalledOnce();
      expect(surface.planPanel).not.toHaveBeenCalled();
      expect(surface.stagePinActive).toBe(false);
      expect(animate).toHaveBeenCalledWith(
        [
          expect.objectContaining({ transform: "translate(250px, 20px) scale(1.25)" }),
          expect.anything(),
        ],
        expect.objectContaining({ fill: "none" }),
      );
    },
  );

  it("closes Pages before first paint without an exit slide", () => {
    const { sidebar, view, animate, surface } = movingPage();
    sidebar.isOpen = sidebar.waitingToOpen = true;
    view.toggleSidebar();
    expect(sidebar.setOpen).toHaveBeenCalledWith(false);
    expect(animate).not.toHaveBeenCalled();
    expect(surface.layout).toHaveBeenCalledOnce();
  });

  it("releases the stage when pinch-to-overview takes over a closing panel", () => {
    const { view, stageEl, surface } = movingPage();
    view.openOverviewFromPinch(null);
    expect(stageEl.setCssStyles).toHaveBeenCalledWith({ left: "", right: "", width: "" });
    expect(surface.stagePinActive).toBe(false);
  });
});

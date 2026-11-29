/**
 * `src/view/motion.ts` & `src/view/search-panel.ts`: shared GPU-composited
 * slide transition for both the page sidebar and the search sidebar.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PANEL_SLIDE_EASING, PANEL_SLIDE_MS, setEinkStill } from "../../src/view/motion";

vi.mock("obsidian", () => import("./fake-obsidian"));
const { SearchPanel } = await import("../../src/view/search-panel");

interface FakeAnim {
  onfinish: (() => void) | null;
  cancel: ReturnType<typeof vi.fn>;
}

describe("sidebar slide motion", () => {
  const prevCreateDiv = (globalThis as { createDiv?: unknown }).createDiv;

  beforeEach(() => {
    setEinkStill(false);
  });

  afterEach(() => {
    setEinkStill(false);
    (globalThis as { createDiv?: unknown }).createDiv = prevCreateDiv;
  });

  it("exposes a decelerating cubic-bezier easing curve for GPU-composited slides", () => {
    expect(PANEL_SLIDE_MS).toBeGreaterThanOrEqual(200);
    expect(PANEL_SLIDE_EASING).toMatch(/^cubic-bezier\(/);
  });

  it("animates SearchPanel open and close with the shared curve and wraps DOM mutation inside onLayout", () => {
    const classes = new Set<string>();
    const animCalls: Array<{ frames: unknown; options: Record<string, unknown>; anim: FakeAnim }> =
      [];
    const events: string[] = [];
    const el: Record<string, unknown> = {
      dataset: {},
      win: { matchMedia: () => ({ matches: false }) },
      setAttribute: vi.fn(),
      addClass: vi.fn((c: string) => {
        classes.add(c);
        events.push(`addClass:${c}`);
      }),
      removeClass: vi.fn((c: string) => {
        classes.delete(c);
        events.push(`removeClass:${c}`);
      }),
      detach: vi.fn(() => events.push("detach")),
      animate: vi.fn((frames: unknown, options: Record<string, unknown>) => {
        const anim: FakeAnim = { onfinish: null, cancel: vi.fn() };
        animCalls.push({ frames, options, anim });
        events.push("animate");
        return anim;
      }),
    };
    const dock = {
      appendChild: vi.fn(() => events.push("appendChild")),
    };
    const host = {
      dock,
      switchToOriginal: vi.fn(),
      goTo: vi.fn(),
      onQuery: vi.fn(),
      onLayout: vi.fn((mutate?: () => void) => {
        events.push("onLayout:before");
        mutate?.();
        events.push("onLayout:after");
      }),
      onClose: vi.fn(),
    };

    const panel = Object.create(SearchPanel.prototype) as {
      el: unknown;
      host: unknown;
      open: boolean;
      slide: unknown;
      keyboard: { end: ReturnType<typeof vi.fn> };
      mount(): void;
      close(): void;
    };
    panel.el = el;
    panel.host = host;
    panel.open = true;
    panel.slide = null;
    panel.keyboard = { end: vi.fn() };

    panel.mount();
    expect(events).toEqual([
      "onLayout:before",
      "removeClass:is-closing",
      "addClass:is-sidebar",
      "appendChild",
      "onLayout:after",
      "animate",
    ]);
    expect(animCalls[0].options).toMatchObject({
      duration: PANEL_SLIDE_MS,
      easing: PANEL_SLIDE_EASING,
    });

    events.length = 0;
    panel.close();
    expect(events).toEqual(["onLayout:before", "addClass:is-closing", "onLayout:after", "animate"]);
    expect(animCalls[1].options).toMatchObject({
      duration: PANEL_SLIDE_MS,
      easing: PANEL_SLIDE_EASING,
      fill: "forwards",
    });

    animCalls[1].anim.onfinish?.();
    expect(classes.has("is-closing")).toBe(false);
    expect(el.detach).toHaveBeenCalledTimes(1);
    expect(animCalls[1].anim.cancel).toHaveBeenCalledTimes(1);
  });

  it("reopens SearchPanel from its current visual transform when reopened mid-exit", () => {
    const animCalls: Array<{ frames: unknown; options: Record<string, unknown>; anim: FakeAnim }> =
      [];
    const el: Record<string, unknown> = {
      win: {
        matchMedia: () => ({ matches: false }),
        getComputedStyle: () => ({ transform: "matrix(1, 0, 0, 1, 110, 0)", opacity: "0.75" }),
      },
      addClass: vi.fn(),
      removeClass: vi.fn(),
      detach: vi.fn(),
      animate: vi.fn((frames: unknown, options: Record<string, unknown>) => {
        const anim: FakeAnim = { onfinish: null, cancel: vi.fn() };
        animCalls.push({ frames, options, anim });
        return anim;
      }),
    };
    const host = {
      dock: { appendChild: vi.fn() },
      switchToOriginal: vi.fn(),
      goTo: vi.fn(),
      onQuery: vi.fn(),
      onLayout: vi.fn((mutate?: () => void) => mutate?.()),
      onClose: vi.fn(),
    };
    const panel = Object.create(SearchPanel.prototype) as {
      el: unknown;
      host: unknown;
      open: boolean;
      slide: FakeAnim | null;
      keyboard: { end: ReturnType<typeof vi.fn> };
      mount(): void;
      close(): void;
    };
    panel.el = el;
    panel.host = host;
    panel.open = true;
    panel.slide = null;
    panel.keyboard = { end: vi.fn() };

    panel.close();
    expect(panel.slide).not.toBeNull();
    // Reopen while the close animation is still active.
    panel.open = true;
    panel.mount();

    expect(animCalls[1].frames).toEqual([
      { transform: "matrix(1, 0, 0, 1, 110, 0)", opacity: 0.75 },
      { transform: "translateX(0)", opacity: 1 },
    ]);
  });
});

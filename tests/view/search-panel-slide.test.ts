/**
 * Search sidebar slide transitions (`src/view/search-panel.ts`, `styles.css`):
 * - Fresh open waits for `afterPainted` before playing (matching PageSidebar / #207).
 * - Focus uses `{ preventScroll: true }` so frame 0 at `translateX(100%)` never scrolls the view.
 * - Close blurs the search field before sliding out so the iPadOS keyboard dismisses immediately.
 * - Mid-open close and mid-exit reopen resume from the current rendered `translateX` without snapping.
 */

import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PANEL_SLIDE_MS, currentTranslateX } from "../../src/view/motion";

vi.mock("obsidian", () => import("./fake-obsidian"));
const { SearchPanel } = await import("../../src/view/search-panel");

const css = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");

interface FakeAnimation {
  keyframes: Keyframe[];
  options: KeyframeAnimationOptions;
  playState: "idle" | "running" | "paused" | "finished";
  pause: ReturnType<typeof vi.fn>;
  play: ReturnType<typeof vi.fn>;
  cancel: ReturnType<typeof vi.fn>;
  onfinish: (() => void) | null;
}

class FakeEl {
  readonly children: FakeEl[] = [];
  readonly classes = new Set<string>();
  readonly attrs = new Map<string, string>();
  readonly dataset: Record<string, string> = {};
  parentElement: FakeEl | null = null;
  value = "";
  focusCalls: Array<FocusOptions | undefined> = [];
  blurCount = 0;
  selectCount = 0;
  computedTransform = "none";
  readonly animations: FakeAnimation[] = [];
  readonly ownerDocument: {
    defaultView: {
      getComputedStyle: (el: FakeEl) => { transform: string };
      requestAnimationFrame: (cb: () => void) => number;
      cancelAnimationFrame: (id: number) => void;
      setTimeout: (cb: () => void, ms?: number) => number;
      clearTimeout: (id: number) => void;
      clearInterval: (id: number) => void;
      matchMedia: () => { matches: boolean };
    };
  };

  constructor(
    readonly tag: string,
    ownerDocument: FakeEl["ownerDocument"],
  ) {
    this.ownerDocument = ownerDocument;
  }

  appendChild(child: FakeEl): FakeEl {
    if (child.parentElement) child.remove();
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  remove(): void {
    if (!this.parentElement) return;
    const idx = this.parentElement.children.indexOf(this);
    if (idx >= 0) this.parentElement.children.splice(idx, 1);
    this.parentElement = null;
  }

  detach(): void {
    this.remove();
  }

  createDiv(opts?: { cls?: string }): FakeEl {
    return this.createEl("div", opts);
  }

  createSpan(opts?: { cls?: string }): FakeEl {
    return this.createEl("span", opts);
  }

  createEl(tag: string, opts?: { cls?: string; attr?: Record<string, string> }): FakeEl {
    const el = new FakeEl(tag, this.ownerDocument);
    if (opts?.cls) {
      for (const c of opts.cls.split(/\s+/).filter(Boolean)) el.classes.add(c);
    }
    if (opts?.attr) {
      for (const [k, v] of Object.entries(opts.attr)) el.attrs.set(k, v);
    }
    return this.appendChild(el);
  }

  addClass(c: string): void {
    this.classes.add(c);
  }

  removeClass(c: string): void {
    this.classes.delete(c);
  }

  toggleClass(c: string, on: boolean): void {
    if (on) this.classes.add(c);
    else this.classes.delete(c);
  }

  setAttribute(k: string, v: string): void {
    this.attrs.set(k, v);
  }

  setText(): void {}

  empty(): void {
    for (const c of this.children) c.parentElement = null;
    this.children.length = 0;
  }

  querySelector(): null {
    return null;
  }

  setCssProps(): void {}

  addEventListener(): void {}

  focus(opts?: FocusOptions): void {
    this.focusCalls.push(opts);
  }

  blur(): void {
    this.blurCount++;
  }

  select(): void {
    this.selectCount++;
  }

  animate(keyframes: Keyframe[], options: KeyframeAnimationOptions): FakeAnimation {
    const anim: FakeAnimation = {
      keyframes,
      options,
      playState: "running",
      pause: vi.fn(() => {
        anim.playState = "paused";
      }),
      play: vi.fn(() => {
        anim.playState = "running";
      }),
      cancel: vi.fn(() => {
        anim.playState = "idle";
      }),
      onfinish: null,
    };
    this.animations.push(anim);
    return anim;
  }
}

function makeHarness(opts?: { reducedMotion?: boolean }) {
  const rafQueue: Array<() => void> = [];
  const doc: FakeEl["ownerDocument"] = {
    defaultView: {
      getComputedStyle: (el: FakeEl) => ({ transform: el.computedTransform }),
      requestAnimationFrame: (cb: () => void) => {
        rafQueue.push(cb);
        return rafQueue.length;
      },
      cancelAnimationFrame: () => undefined,
      setTimeout: () => 1,
      clearTimeout: () => undefined,
      clearInterval: () => undefined,
      matchMedia: () => ({ matches: opts?.reducedMotion ?? false }),
    },
  };
  vi.stubGlobal("createDiv", (opts?: { cls?: string }) => {
    const el = new FakeEl("div", doc);
    if (opts?.cls) {
      for (const c of opts.cls.split(/\s+/).filter(Boolean)) el.classes.add(c);
    }
    return el;
  });
  vi.stubGlobal("window", doc.defaultView);
  vi.stubGlobal("document", { body: { removeClass: () => undefined } });
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "0px" }));

  const dock = new FakeEl("div", doc);
  const events: string[] = [];
  const onClose = vi.fn();
  const panel = new SearchPanel({
    dock: dock as unknown as HTMLElement,
    switchToOriginal: () => undefined,
    goTo: () => undefined,
    onQuery: () => undefined,
    onLayout: (mutate) => {
      events.push("onLayout:before");
      mutate?.();
      events.push("onLayout:after");
    },
    onClose,
  });
  const el = panel.el as unknown as FakeEl;
  const field = (panel as unknown as { field: FakeEl }).field;
  const flushPainted = () => {
    while (rafQueue.length > 0) rafQueue.shift()?.();
  };
  return { panel, dock, el, field, events, onClose, flushPainted };
}

beforeEach(() => {
  vi.restoreAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("currentTranslateX", () => {
  it("reads 2D matrix, 3D matrix3d, and none", () => {
    const { el } = makeHarness();
    expect(currentTranslateX(el as unknown as HTMLElement)).toBe(0);
    el.computedTransform = "matrix(1, 0, 0, 1, 140.5, 0)";
    expect(currentTranslateX(el as unknown as HTMLElement)).toBe(140.5);
    el.computedTransform = "matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 96, 0, 0, 1)";
    expect(currentTranslateX(el as unknown as HTMLElement)).toBe(96);
  });
});

describe("SearchPanel slide transitions", () => {
  it("starts pending work once the panel lands and drops it on early close", () => {
    const { panel, el, flushPainted } = makeHarness();
    const read = vi.fn();
    panel.show([], "");
    panel.afterOpen(read);
    panel.close();
    flushPainted();
    el.animations[0].onfinish?.();
    expect(read).not.toHaveBeenCalled();
    panel.show([], "");
    panel.afterOpen(read);
    flushPainted();
    expect(read).not.toHaveBeenCalled();
    el.animations.at(-1)?.onfinish?.();
    expect(read).toHaveBeenCalledOnce();
  });

  it("starts work immediately with reduced motion", () => {
    const { panel } = makeHarness({ reducedMotion: true });
    const read = vi.fn();
    panel.show([], "");
    panel.afterOpen(read);
    expect(read).toHaveBeenCalledOnce();
  });

  it("waits for afterPainted on fresh open, focuses with preventScroll, and uses PANEL_SLIDE_MS ease", () => {
    const { panel, dock, el, field, events, flushPainted } = makeHarness();
    panel.show([], "");

    expect(panel.isOpen).toBe(true);
    expect(el.parentElement).toBe(dock);
    expect(events).toEqual(["onLayout:before", "onLayout:after"]);
    expect(field.focusCalls).toEqual([{ preventScroll: true }]);
    expect(el.animations).toHaveLength(1);
    const openAnim = el.animations[0];
    expect(openAnim.keyframes).toEqual([
      { transform: "translateX(100%)" },
      { transform: "translateX(0)" },
    ]);
    expect(openAnim.options).toEqual({
      duration: PANEL_SLIDE_MS,
      easing: "ease",
      fill: "backwards",
    });
    expect(openAnim.pause).toHaveBeenCalledTimes(1);
    expect(openAnim.play).not.toHaveBeenCalled();

    flushPainted();
    expect(openAnim.play).toHaveBeenCalledTimes(1);
  });

  it("blurs the search field before starting the close slide and unmounts on finish", () => {
    const { panel, dock, el, field, onClose, flushPainted } = makeHarness();
    panel.show([], "");
    flushPainted();
    el.animations[0].onfinish?.();

    const origAnimate = el.animate.bind(el);
    let blurAtAnimateStart = 0;
    el.animate = (kf, opts) => {
      blurAtAnimateStart = field.blurCount;
      return origAnimate(kf, opts);
    };

    panel.close();
    expect(blurAtAnimateStart).toBe(1);
    expect(panel.isOpen).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(el.classes.has("is-closing")).toBe(true);
    expect(el.parentElement).toBe(dock);
    const closeAnim = el.animations[1];
    expect(closeAnim.keyframes).toEqual([
      { transform: "translateX(0px)" },
      { transform: "translateX(100%)" },
    ]);
    expect(closeAnim.options).toEqual({
      duration: PANEL_SLIDE_MS,
      easing: "ease",
      fill: "forwards",
    });

    closeAnim.onfinish?.();
    expect(el.classes.has("is-closing")).toBe(false);
    expect(el.parentElement).toBeNull();
    // Release fill: "forwards" so it cannot outlive the next opening.
    expect(closeAnim.cancel).toHaveBeenCalledTimes(1);
  });

  it("closes smoothly from current position when closed mid-open without snapping to 0", () => {
    const { panel, el, flushPainted } = makeHarness();
    panel.show([], "");
    flushPainted();
    // Simulate panel halfway open at 140px.
    el.computedTransform = "matrix(1, 0, 0, 1, 140, 0)";
    panel.close();

    expect(el.animations[0].cancel).toHaveBeenCalledTimes(1);
    expect(el.animations[1].keyframes).toEqual([
      { transform: "translateX(140px)" },
      { transform: "translateX(100%)" },
    ]);
  });

  it("unmounts immediately without sliding if closed while still waiting on afterPainted", () => {
    const { panel, el } = makeHarness();
    panel.show([], "");
    expect(el.animations[0].playState).toBe("paused");

    panel.close();
    expect(el.animations[0].cancel).toHaveBeenCalledTimes(1);
    expect(el.animations).toHaveLength(1);
    expect(el.parentElement).toBeNull();
    expect(el.classes.has("is-closing")).toBe(false);
  });

  it("reopens smoothly from current position when reopened mid-exit", () => {
    const { panel, el, flushPainted } = makeHarness();
    panel.show([], "");
    flushPainted();
    el.animations[0].onfinish?.();

    panel.close();
    // Simulate panel 110px into exit slide.
    el.computedTransform = "matrix(1, 0, 0, 1, 110, 0)";
    panel.show([], "");

    expect(panel.isOpen).toBe(true);
    expect(el.classes.has("is-closing")).toBe(false);
    expect(el.animations[1].cancel).toHaveBeenCalledTimes(1);
    const resumeAnim = el.animations[2];
    expect(resumeAnim.keyframes).toEqual([
      { transform: "translateX(110px)" },
      { transform: "translateX(0)" },
    ]);
    // Already painted on screen, so resumes immediately without pausing.
    expect(resumeAnim.pause).not.toHaveBeenCalled();
  });

  it("skips slide animations when prefers-reduced-motion is enabled", () => {
    const { panel, dock, el, onClose } = makeHarness({ reducedMotion: true });
    panel.show([], "");
    expect(panel.isOpen).toBe(true);
    expect(el.parentElement).toBe(dock);
    expect(el.animations).toHaveLength(0);

    panel.close();
    expect(panel.isOpen).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(el.classes.has("is-closing")).toBe(false);
    expect(el.parentElement).toBeNull();
    expect(el.animations).toHaveLength(0);
  });

  it("cleans up cleanly if destroyed while waiting on afterPainted", () => {
    const { panel, el, flushPainted } = makeHarness();
    panel.show([], "");
    const openAnim = el.animations[0];
    expect(openAnim.playState).toBe("paused");

    panel.destroy();
    expect(openAnim.cancel).toHaveBeenCalledTimes(1);
    expect(el.parentElement).toBeNull();
    expect(panel.isOpen).toBe(false);

    flushPainted();
    expect(openAnim.play).not.toHaveBeenCalled();
  });

  it("styles .goodobsidian-searchpanel.is-sidebar.is-closing as right-pinned non-interactive overlay", () => {
    expect(css).toContain(".goodobsidian-searchpanel.is-sidebar.is-closing");
    const block = css.slice(css.indexOf(".goodobsidian-searchpanel.is-sidebar.is-closing"));
    expect(block.slice(0, block.indexOf("}"))).toContain("pointer-events: none;");
  });
});

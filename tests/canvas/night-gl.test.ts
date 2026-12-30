/**
 * `src/canvas/night-gl.ts`: a PDF page's night colours on the graphics card.
 * What the shader paints is seen in the gallery and on the iPad; here, that
 * the pass paints the right part, and that a context that is refused, lost or
 * short of memory is always told to the caller, never painted over the page
 * as a blank (the fault found in #608).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NIGHT_IDLE_MS, NightPdfPass } from "../../src/canvas/night-gl";

interface Fake {
  canvas: HTMLCanvasElement;
  calls: string[];
  /** `isContextLost` answers, one a call; the last one stays. */
  lost: boolean[];
}

function fakeCanvas(options: { lost?: boolean[]; buffer?: number; error?: number } = {}): Fake {
  const calls: string[] = [];
  const lost = options.lost ?? [false];
  const size = { width: 300, height: 150 };
  const given: Record<string, unknown> = {
    MAX_TEXTURE_SIZE: "max",
    NO_ERROR: 0,
    LINK_STATUS: "link",
    getParameter: () => 4096,
    getProgramParameter: () => true,
    getError: () => options.error ?? 0,
    createShader: () => ({}),
    createProgram: () => ({}),
    isContextLost: () => (lost.length > 1 ? lost.shift() : lost[0]),
    getExtension: () => ({ loseContext: () => calls.push("lose") }),
    viewport: (...a: number[]) => calls.push(`viewport ${a.join(",")}`),
    uniform4f: (_at: unknown, ...a: number[]) => calls.push(`part ${a.join(",")}`),
    drawArrays: () => calls.push("draw"),
    get drawingBufferWidth() {
      return options.buffer ?? size.width;
    },
    get drawingBufferHeight() {
      return options.buffer ?? size.height;
    },
  };
  const gl = new Proxy(given, { get: (o, k: string) => (k in o ? o[k] : () => null) });
  const canvas = Object.assign(size, { getContext: () => gl });
  return { canvas: canvas as unknown as HTMLCanvasElement, calls, lost };
}

function page(transform: Partial<DOMMatrix> = {}, side = 512) {
  const drawn: number[][] = [];
  const ctx = {
    canvas: { width: side, height: side },
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, ...transform }),
    setTransform: () => undefined,
    save: () => undefined,
    restore: () => undefined,
    drawImage: (_source: unknown, ...at: number[]) => drawn.push(at),
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, drawn };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.stubGlobal("window", globalThis);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("NightPdfPass", () => {
  it("paints the part of the page that lies on the canvas, where it lies", () => {
    const fake = fakeCanvas();
    const pass = new NightPdfPass(() => fake.canvas);
    const { ctx, drawn } = page({ a: 2, d: 2, e: 100, f: -300 });
    expect(pass.paint(ctx, 600, 800)).toBe("done");
    expect(drawn).toEqual([[0, 0, 412, 512, 100, 0, 412, 512]]);
    expect(fake.calls).toContain(`part ${100 / 512},0,${412 / 512},1`);
  });

  it("follows a page turned a quarter", () => {
    const pass = new NightPdfPass(() => fakeCanvas().canvas);
    const { ctx, drawn } = page({ a: 0, b: 1, c: -1, d: 0, e: 200, f: 10 });
    expect(pass.paint(ctx, 100, 200)).toBe("done");
    expect(drawn).toEqual([[0, 0, 200, 100, 0, 10, 200, 100]]);
  });

  it("leaves a page off the canvas alone", () => {
    const pass = new NightPdfPass(() => fakeCanvas().canvas);
    const { ctx, drawn } = page({ e: 900 });
    expect(pass.paint(ctx, 100, 100)).toBe("done");
    expect(drawn).toEqual([]);
  });

  it("keeps one context from page to page", () => {
    let made = 0;
    const pass = new NightPdfPass(() => {
      made++;
      return fakeCanvas().canvas;
    });
    for (let i = 0; i < 5; i++) expect(pass.paint(page().ctx, 100, 100)).toBe("done");
    expect(made).toBe(1);
  });

  it("says no without WebGL 2, and does not ask at every tile", () => {
    let made = 0;
    const pass = new NightPdfPass(() => {
      made++;
      return { getContext: () => null } as unknown as HTMLCanvasElement;
    });
    const { ctx, drawn } = page();
    expect(pass.paint(ctx, 100, 100)).toBe("no");
    expect(pass.paint(ctx, 100, 100)).toBe("no");
    expect(made).toBe(1);
    expect(drawn).toEqual([]);
  });

  it("says no when the table did not reach the graphics card", () => {
    const pass = new NightPdfPass(() => fakeCanvas({ error: 1285 }).canvas);
    expect(pass.paint(page().ctx, 100, 100)).toBe("no");
  });

  it("says no to a canvas larger than the card can hold", () => {
    const pass = new NightPdfPass(() => fakeCanvas().canvas);
    expect(pass.paint(page({}, 5000).ctx, 100, 100)).toBe("no");
  });

  it("paints nothing of a context lost while drawing, and makes a new one", () => {
    const fakes = [fakeCanvas({ lost: [true] }), fakeCanvas()];
    const pass = new NightPdfPass(() => (fakes.shift() ?? fakeCanvas()).canvas);
    const { ctx, drawn } = page();
    expect(pass.paint(ctx, 100, 100)).toBe("again");
    expect(drawn).toEqual([]);
    expect(pass.paint(ctx, 100, 100)).toBe("done");
  });

  it("asks for the page again when the context went as it was drawn", () => {
    const pass = new NightPdfPass(() => fakeCanvas({ lost: [false, true] }).canvas);
    expect(pass.paint(page().ctx, 100, 100)).toBe("again");
  });

  it("does not paint from a buffer smaller than it asked for", () => {
    const pass = new NightPdfPass(() => fakeCanvas({ buffer: 64 }).canvas);
    const { ctx, drawn } = page();
    expect(pass.paint(ctx, 400, 400)).toBe("again");
    expect(drawn).toEqual([]);
  });

  it("gets over every loss, however often the app is left and come back to", () => {
    const fakes: Fake[] = [];
    const pass = new NightPdfPass(() => {
      const fake = fakeCanvas();
      fakes.push(fake);
      return fake.canvas;
    });
    for (let round = 0; round < 8; round++) {
      for (let tile = 0; tile < 3; tile++) expect(pass.paint(page().ctx, 100, 100)).toBe("done");
      fakes[round].lost[0] = true;
    }
    expect(fakes).toHaveLength(8);
  });

  it("gets a context later when one was refused for want of memory", () => {
    const now = vi.spyOn(performance, "now").mockReturnValue(1000);
    let refuse = true;
    const pass = new NightPdfPass(() =>
      refuse ? ({ getContext: () => null } as unknown as HTMLCanvasElement) : fakeCanvas().canvas,
    );
    expect(pass.paint(page().ctx, 100, 100)).toBe("no");
    refuse = false;
    expect(pass.paint(page().ctx, 100, 100)).toBe("no");
    now.mockReturnValue(40_000);
    expect(pass.paint(page().ctx, 100, 100)).toBe("done");
  });

  it("rests after a few losses in a row, so painting again always ends", () => {
    const pass = new NightPdfPass(() => fakeCanvas({ lost: [true] }).canvas);
    const said = Array.from({ length: 5 }, () => pass.paint(page().ctx, 100, 100));
    expect(said).toEqual(["again", "again", "again", "no", "no"]);
  });

  it("gives a large canvas's memory back, and everything on release", () => {
    const fake = fakeCanvas();
    const pass = new NightPdfPass(() => fake.canvas);
    pass.paint(page({}, 2000).ctx, 2000, 2000);
    expect(fake.canvas.width * fake.canvas.height).toBe(1);
    pass.release();
    expect(fake.calls).toContain("lose");
    pass.release();
  });

  it("gives its context up once it has not been used for a while, and gets another", () => {
    const fakes: Fake[] = [];
    const pass = new NightPdfPass(() => {
      fakes.push(fakeCanvas());
      return fakes[fakes.length - 1].canvas;
    });
    pass.paint(page().ctx, 100, 100);
    vi.advanceTimersByTime(NIGHT_IDLE_MS - 1);
    pass.paint(page().ctx, 100, 100);
    vi.advanceTimersByTime(NIGHT_IDLE_MS - 1);
    expect(fakes[0].calls).not.toContain("lose");
    vi.advanceTimersByTime(1);
    expect(fakes[0].calls).toContain("lose");
    expect(pass.paint(page().ctx, 100, 100)).toBe("done");
    expect(fakes).toHaveLength(2);
  });
});

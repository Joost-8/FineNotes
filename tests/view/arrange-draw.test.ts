/**
 * `pdfPagePicture` renders a PDF page for the arrange editor, applying the
 * page's quarter-turn rotation on top of the PDF page's own rotation.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface ViewportParams {
  scale: number;
  rotation?: number;
}

const pdf = {
  baseRotation: 0,
  viewportCalls: [] as ViewportParams[],
  lastCanvas: null as { width: number; height: number } | null,
};

vi.mock("obsidian", async () => ({
  ...(await import("./fake-obsidian")),
  loadPdfJs: () =>
    Promise.resolve({
      getDocument: () => ({
        promise: Promise.resolve({
          numPages: 3,
          getPage: () =>
            Promise.resolve({
              getViewport: (params: ViewportParams) => {
                pdf.viewportCalls.push(params);
                const rotation = params.rotation ?? pdf.baseRotation;
                const swapped = ((rotation - pdf.baseRotation + 360) % 360) % 180 !== 0;
                return {
                  width: (swapped ? 800 : 600) * params.scale,
                  height: (swapped ? 600 : 800) * params.scale,
                  rotation,
                };
              },
              render: () => ({ promise: Promise.resolve() }),
              cleanup: vi.fn(),
            }),
          destroy: () => Promise.resolve(),
        }),
      }),
    }),
}));

const { pdfPagePicture } = await import("../../src/view/arrange-draw");

const globals = globalThis as Record<string, unknown>;

beforeEach(() => {
  pdf.baseRotation = 0;
  pdf.viewportCalls.length = 0;
  pdf.lastCanvas = null;
  globals.createEl = () => {
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        fillStyle: "",
        fillRect: vi.fn(),
      }),
    };
    pdf.lastCanvas = canvas;
    return canvas;
  };
  vi.stubGlobal("window", { location: { origin: "app://obsidian.md" } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete globals.createEl;
});

describe("pdfPagePicture", () => {
  it("keeps existing viewport params when turn is omitted or 0", async () => {
    const picture = await pdfPagePicture(new ArrayBuffer(8), 0, "Slides.pdf");
    expect(pdf.viewportCalls).toEqual([{ scale: 1 }, { scale: 1400 / 800 }]);
    expect(pdf.lastCanvas?.width).toBe(1050);
    expect(pdf.lastCanvas?.height).toBe(1400);
    picture.dispose();

    pdf.viewportCalls.length = 0;
    const unturned = await pdfPagePicture(new ArrayBuffer(8), 0, "Slides.pdf", 0);
    expect(pdf.viewportCalls).toEqual([{ scale: 1 }, { scale: 1400 / 800 }]);
    unturned.dispose();
  });

  it("applies quarter-turn rotation on top of the PDF page's base rotation", async () => {
    const cases: Array<{ base: number; turn: 1 | 2 | 3; expected: number; w: number; h: number }> =
      [
        { base: 0, turn: 1, expected: 90, w: 1400, h: 1050 },
        { base: 270, turn: 2, expected: 90, w: 1050, h: 1400 },
        { base: 90, turn: 3, expected: 0, w: 1400, h: 1050 },
      ];
    for (const c of cases) {
      pdf.baseRotation = c.base;
      pdf.viewportCalls.length = 0;
      const picture = await pdfPagePicture(new ArrayBuffer(8), 0, "Slides.pdf", c.turn);
      expect(pdf.viewportCalls).toEqual([
        { scale: 1 },
        { scale: 1400 / 800, rotation: c.expected },
      ]);
      expect(pdf.lastCanvas?.width).toBe(c.w);
      expect(pdf.lastCanvas?.height).toBe(c.h);
      picture.dispose();
    }
  });
});

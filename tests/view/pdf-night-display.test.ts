/**
 * A PDF page on dark pages (#608): its night colours are painted over the
 * page just drawn, never asked of the raster cache, and a graphics context
 * that fails leaves a whole page behind, in one form or the other.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { DARK_PAPER, LIGHT_PAPER } from "../../src/canvas/backdrop";
import { type NightPdfResult, nightPdfPass } from "../../src/canvas/night-gl";
import type { PdfBackdropCache } from "../../src/view/pdf-backdrop";
vi.mock("obsidian", () => import("./fake-obsidian"));
const { VaultBackdropRenderer } = await import("../../src/view/backdrop-renderer");

const slide = { kind: "pdf" as const, path: "Slides.pdf", page: 1 };
const geometry = { width: 1400, height: 1000 };

function painted(paper: typeof DARK_PAPER, ...answers: NightPdfResult[]) {
  const steps: string[] = [];
  const pass = vi.spyOn(nightPdfPass, "paint").mockImplementation(() => {
    const said = answers.shift() ?? "done";
    steps.push(said);
    return said;
  });
  const ctx = {
    globalCompositeOperation: "source-over",
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    fillRect() {
      steps.push(`fill ${this.globalCompositeOperation}`);
    },
    drawImage() {
      steps.push(`page ${this.globalCompositeOperation}`);
    },
  };
  const peek = vi.fn(() => ({ ok: true, canvas: { width: 1400, height: 1000 } }));
  const cache = { peek, peekNearest: vi.fn(() => null), request: vi.fn() };
  const painter = new VaultBackdropRenderer(cache as unknown as PdfBackdropCache);
  painter.paint(ctx as unknown as CanvasRenderingContext2D, slide, geometry, 1, {
    deviceScale: 1,
    paper,
  });
  return { steps, pass, peek };
}

const DRAWN = ["fill source-over", "page source-over"];

afterEach(() => vi.restoreAllMocks());

describe("a PDF page on dark pages", () => {
  it("is drawn as it is, then shown in its night colours", () => {
    expect(painted(DARK_PAPER).steps).toEqual([...DRAWN, "done"]);
  });

  it("asks the cache for the very raster a light page does", () => {
    const dark = painted(DARK_PAPER).peek.mock.calls;
    vi.restoreAllMocks();
    expect(dark).toEqual(painted(LIGHT_PAPER).peek.mock.calls);
  });

  it("is left alone on light pages and where PDFs are kept", () => {
    expect(painted(LIGHT_PAPER).steps).toEqual(DRAWN);
    vi.restoreAllMocks();
    expect(painted({ ...DARK_PAPER, keepPdf: true }).steps).toEqual(DRAWN);
  });

  it("is inverted with blend modes where there is no WebGL 2", () => {
    expect(painted(DARK_PAPER, "no").steps).toEqual([
      ...DRAWN,
      "no",
      "fill difference",
      "page hue",
      "fill multiply",
      "fill screen",
    ]);
  });

  it("is drawn afresh when the context failed on the way", () => {
    expect(painted(DARK_PAPER, "again", "done").steps).toEqual([
      ...DRAWN,
      "again",
      ...DRAWN,
      "done",
    ]);
  });
});

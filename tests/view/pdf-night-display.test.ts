/**
 * A PDF page on dark pages (#608, #617): drawn from its image in night
 * colours; where there is none, its night colours are painted over the page
 * just drawn, and a graphics context that fails leaves a whole page behind,
 * in one form or the other.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { DARK_PAPER, LIGHT_PAPER } from "../../src/canvas/backdrop";
import { type NightPdfResult, nightPdfPass } from "../../src/canvas/night-gl";
import type { PdfBackdropCache } from "../../src/view/pdf-backdrop";
vi.mock("obsidian", () => import("./fake-obsidian"));
const { VaultBackdropRenderer } = await import("../../src/view/backdrop-renderer");

const slide = { kind: "pdf" as const, path: "Slides.pdf", page: 1 };
const geometry = { width: 1400, height: 1000 };

const PATCH = { ok: true, box: { x: 0, y: 0, w: 300, h: 300 } };
const image = (name: string) => ({ name, width: 1400, height: 1000 });

interface Held {
  /** The page's image; `null`: not there yet. */
  page?: object | null;
  patches?: object[];
}

function painted(paper: typeof DARK_PAPER, ...answers: NightPdfResult[]) {
  return paintedFrom({}, paper, ...answers);
}

function paintedFrom(held: Held, paper: typeof DARK_PAPER, ...answers: NightPdfResult[]) {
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
    drawImage(source: { name?: string }) {
      steps.push(`${source.name ?? "page"} ${this.globalCompositeOperation}`);
    },
  };
  const page =
    held.page === undefined ? { ok: true, canvas: { width: 1400, height: 1000 } } : held.page;
  const peek = vi.fn(() => page);
  const cache = {
    peek,
    peekNearest: vi.fn(() => null),
    request: vi.fn(),
    detailPatches: () => held.patches ?? [],
    nightOf: (r: { dark?: true; canvas: object; night?: object }) =>
      r.dark ? r.canvas : (r.night ?? null),
  };
  const painter = new VaultBackdropRenderer(cache as unknown as PdfBackdropCache);
  // As in a view zoomed in past what a whole page's image can hold.
  if (held.patches) Object.assign(painter, { level: 8 });
  painter.paint(ctx as unknown as CanvasRenderingContext2D, slide, geometry, 1, {
    deviceScale: 1,
    paper,
    ...(held.patches ? { region: { minX: 0, minY: 0, maxX: 200, maxY: 200 } } : {}),
  });
  return { steps, pass, peek };
}

const DRAWN = ["fill source-over", "page source-over"];

afterEach(() => vi.restoreAllMocks());

describe("a PDF page on dark pages", () => {
  const page = { ok: true, canvas: image("day page"), night: image("night page") };

  it("is drawn from its night image, with no trip to the graphics card", () => {
    expect(paintedFrom({ page }, DARK_PAPER).steps).toEqual([
      "fill source-over",
      "night page source-over",
    ]);
    // The eyedropper reads it on light paper, in its own colours.
    vi.restoreAllMocks();
    expect(paintedFrom({ page }, LIGHT_PAPER).steps).toContain("day page source-over");
  });

  it("is plain dark paper until its image lands", () => {
    expect(paintedFrom({ page: null }, DARK_PAPER).steps).toEqual(["fill source-over"]);
  });

  it("draws a dark patch over it, never on light paper", () => {
    const patches = [{ ...PATCH, dark: true, canvas: image("dark patch") }];
    expect(paintedFrom({ page, patches }, DARK_PAPER).steps).toEqual([
      "fill source-over",
      "night page source-over",
      "dark patch source-over",
    ]);
    vi.restoreAllMocks();
    expect(paintedFrom({ page, patches }, LIGHT_PAPER).steps).toEqual([
      "fill source-over",
      "day page source-over",
    ]);
  });

  it("turns what it painted when a part has no night image, and not what is dark already", () => {
    const patches = [
      { ...PATCH, canvas: image("day patch") },
      { ...PATCH, dark: true, canvas: image("dark patch") },
    ];
    expect(paintedFrom({ page, patches }, DARK_PAPER).steps).toEqual([
      "fill source-over",
      "day page source-over",
      "day patch source-over",
      "done",
      "dark patch source-over",
    ]);
  });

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

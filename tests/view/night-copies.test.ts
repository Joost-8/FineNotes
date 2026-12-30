/** `src/view/night-copies.ts`: which page images are kept in their night colours too. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nightPdfPass } from "../../src/canvas/night-gl";
import { NIGHT_KEEP, NIGHT_KEEP_LOW, NightCopies } from "../../src/view/night-copies";
import type { PdfRaster } from "../../src/view/pdf-backdrop";

/** Sides of an image of 16 MB. */
const SIDE = 2048;
const bitmap = () => ({ width: SIDE, height: SIDE, close: vi.fn() });
const raster = (more: object = {}) =>
  ({ ok: true, canvas: bitmap(), ...more }) as unknown as PdfRaster & {
    night?: { close: ReturnType<typeof vi.fn> };
  };
const globals = globalThis as unknown as { createEl?: unknown };
const real = globals.createEl;
let made: Array<{ width: number; height: number }>;

beforeEach(() => {
  made = [];
  globals.createEl = () => {
    const ctx = { fillRect: vi.fn(), drawImage: vi.fn() };
    const canvas = { width: 0, height: 0, getContext: () => ctx };
    made.push(canvas);
    return canvas;
  };
  vi.spyOn(performance, "now").mockReturnValue(100_000);
});
afterEach(() => {
  globals.createEl = real;
  vi.restoreAllMocks();
});

describe("NightCopies", () => {
  it("makes a copy once, only while the pages are dark, and never touches the page", () => {
    const pass = vi.spyOn(nightPdfPass, "paint").mockReturnValue("done");
    const page = raster();
    const copies = new NightCopies(() => [{ entry: page, lastUsed: 100_000 }]);
    expect(copies.of(page)).toBeNull();
    expect(copies.set(true)).toBe(true);
    expect(copies.set(true)).toBe(false);
    const copy = copies.of(page);
    expect(copy).toBe(made[0]);
    expect(copies.of(page)).toBe(copy);
    expect(pass).toHaveBeenCalledOnce();
    expect(copies.bytes).toBe(16 * 1024 * 1024);
    copies.set(false);
    expect([page.night, made[0].width, page.canvas.width]).toEqual([undefined, 0, SIDE]);
  });

  it("uses what the PDF worker made", () => {
    const pass = vi.spyOn(nightPdfPass, "paint");
    const copies = new NightCopies(() => []);
    copies.set(true);
    const both = raster({ night: bitmap() });
    const patch = raster({ dark: true });
    expect(copies.of(both)).toBe(both.night);
    expect(copies.of(patch)).toBe(patch.canvas);
    expect(pass).not.toHaveBeenCalled();
  });

  it("waits before it tries again when the graphics card fails, and frees the attempt", () => {
    const pass = vi.spyOn(nightPdfPass, "paint").mockReturnValue("again");
    const copies = new NightCopies(() => []);
    copies.set(true);
    const page = raster();
    for (let tile = 0; tile < 20; tile++) expect(copies.of(page)).toBeNull();
    expect(pass).toHaveBeenCalledOnce();
    expect(made[0].width).toBe(0);
    vi.spyOn(performance, "now").mockReturnValue(106_000);
    pass.mockReturnValue("done");
    expect(copies.of(page)).not.toBeNull();
  });

  it("keeps the copies of the pages drawn last, and of all that are on screen", () => {
    const held = [0, 0, 0, 100_000, 100_000].map((lastUsed) => ({
      entry: raster({ night: bitmap() }),
      lastUsed,
    }));
    const copies = new NightCopies(() => held);
    copies.set(true);
    copies.trim();
    expect(held.map((h) => !!h.entry.night)).toEqual([false, false, true, true, true]);
    expect(copies.bytes).toBe(NIGHT_KEEP);
    copies.low();
    expect(held.map((h) => !!h.entry.night)).toEqual([false, false, false, true, true]);
    expect(copies.bytes).toBeGreaterThan(NIGHT_KEEP_LOW);
  });
});

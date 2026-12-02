import { describe, expect, it } from "vitest";
import { DEFAULT_NOTEBOOK_CHOICES } from "../../src/model/new-notebook";
import {
  DEFAULT_SLIDE_LAYOUT,
  SLIDE_LONG_SIDE,
  SLIDE_MAX_PAGES,
  SLIDE_MAX_PIXELS,
  SLIDE_MAX_SCALE,
  SLIDE_WIDTH_MAX,
  SLIDE_WIDTH_MIN,
  buildSlideNotebook,
  clampSlideLayout,
  slideAlignFromPosition,
  slideAssetBaseName,
  slidePlacement,
  slideRasterPlan,
  truncateUtf8,
} from "../../src/model/slide-layout";
import { sizeGeometry } from "../../src/model/templates";
import { DEFAULT_SETTINGS } from "../../src/settings-data";

describe("slide-layout", () => {
  it("keeps pdfSlideImport opt-in and off by default", () => {
    expect(DEFAULT_SETTINGS.pdfSlideImport).toBe(false);
  });

  it("clamps slide layout values into valid bounds", () => {
    expect(clampSlideLayout()).toEqual(DEFAULT_SLIDE_LAYOUT);
    expect(clampSlideLayout({ widthPercent: 10, alignX: -0.5, alignY: -1 })).toEqual({
      widthPercent: SLIDE_WIDTH_MIN,
      alignX: 0,
      alignY: 0,
    });
    expect(clampSlideLayout({ widthPercent: 200, alignX: 2, alignY: 5 })).toEqual({
      widthPercent: SLIDE_WIDTH_MAX,
      alignX: 1,
      alignY: 1,
    });
    expect(
      clampSlideLayout({
        widthPercent: Number.NaN,
        alignX: Number.POSITIVE_INFINITY,
        alignY: Number.NaN,
      }),
    ).toEqual(DEFAULT_SLIDE_LAYOUT);
  });

  it("preserves exact Letter paper geometry and places a 16:9 slide at top-centre by default", () => {
    const letter = sizeGeometry("letter", false);
    const placed = slidePlacement({ width: 1600, height: 900 }, letter);
    expect(placed.geometry).toEqual(letter);
    expect(placed.image.y).toBe(placed.margin);
    expect(placed.image.x).toBe(Math.round((letter.width - placed.image.w) / 2));
    expect(placed.image.y + placed.image.h).toBeLessThan(letter.height * 0.55);
  });

  it("places slides at middle-left and bottom-right cleanly and round-trips align fractions", () => {
    const landscape = sizeGeometry("letter", true);
    const middleLeft = slidePlacement({ width: 1600, height: 900 }, landscape, {
      widthPercent: 55,
      alignX: 0,
      alignY: 0.5,
    });
    expect(middleLeft.image.x).toBe(middleLeft.margin);
    expect(middleLeft.image.y).toBe(Math.round((landscape.height - middleLeft.image.h) / 2));
    expect(slideAlignFromPosition(middleLeft.image.x, middleLeft.image.y, middleLeft)).toEqual({
      alignX: 0,
      alignY: 0.5,
    });

    const bottomRight = slidePlacement({ width: 1600, height: 900 }, landscape, {
      widthPercent: 55,
      alignX: 1,
      alignY: 1,
    });
    expect(bottomRight.image.x + bottomRight.image.w).toBe(landscape.width - bottomRight.margin);
    expect(bottomRight.image.y + bottomRight.image.h).toBe(landscape.height - bottomRight.margin);
  });

  it("handles non-positive and fractional paper dimensions safely", () => {
    const placed = slidePlacement({ width: 0, height: -10 }, { width: 0, height: -5 });
    expect(Number.isFinite(placed.geometry.width)).toBe(true);
    expect(Number.isFinite(placed.geometry.height)).toBe(true);
    expect(placed.image.w).toBeGreaterThan(0);
    expect(placed.image.h).toBeGreaterThan(0);

    const fractional = slidePlacement({ width: 16, height: 9 }, { width: 0.2, height: 0.4 });
    expect(fractional.geometry.width).toBe(1);
    expect(fractional.geometry.height).toBe(1);
    expect(fractional.image.w).toBe(1);
  });

  it("applies chosen alignment and paper orientation consistently across every page in a deck", () => {
    const landscapeLetter = buildSlideNotebook(
      { ...DEFAULT_NOTEBOOK_CHOICES, size: "letter", landscape: true, ruling: "ruled-wide" },
      "Band Structure",
      { images: "Band Structure/Images" },
      [
        { path: "Band Structure/Images/slide 1.png", width: 1920, height: 1080 },
        { path: "Band Structure/Images/slide 2.png", width: 1920, height: 1080 },
      ],
      { widthPercent: 55, alignX: 0, alignY: 0.5 },
    );

    expect(landscapeLetter.pages).toHaveLength(2);
    expect(landscapeLetter.pages[0].geometry).toEqual(sizeGeometry("letter", true));
    expect(landscapeLetter.pages[0].images[0].x).toBe(24);
    expect(landscapeLetter.pages[1].images[0].x).toBe(24);
    expect(landscapeLetter.pages[1].images[0].y).toBe(landscapeLetter.pages[0].images[0].y);
    expect(landscapeLetter.pages.map((p) => p.images[0].id)).toEqual(["i1", "i2"]);
  });

  it("bounds rasterization scale on oversized PDFs without a lower floor and caps pixel area", () => {
    const poster = slideRasterPlan(12000, 9000);
    expect(Math.max(poster.width, poster.height)).toBeLessThanOrEqual(SLIDE_LONG_SIDE);
    expect(poster.width * poster.height).toBeLessThanOrEqual(SLIDE_MAX_PIXELS);
    expect(poster.scale).toBeLessThan(0.5);

    const tiny = slideRasterPlan(100, 50);
    expect(tiny.scale).toBe(SLIDE_MAX_SCALE);
    expect(tiny.width).toBe(400);
    expect(tiny.height).toBe(200);

    const invalid = slideRasterPlan(0, Number.NaN);
    expect(invalid.width).toBeGreaterThanOrEqual(1);
    expect(invalid.height).toBeGreaterThanOrEqual(1);
  });

  it("truncates multi-byte and long ASCII slide filenames within UTF-8 and UTF-16 limits", () => {
    const cjk = "講義スライド".repeat(30);
    const name = slideAssetBaseName(cjk, 128);
    expect(new TextEncoder().encode(name).byteLength).toBeLessThanOrEqual(120);
    expect(name.length).toBeLessThanOrEqual(80);
    expect(name.endsWith(" page 128")).toBe(true);

    const longAscii = "CS101_Spring_Lecture_Slides_".repeat(4);
    const asciiName = slideAssetBaseName(longAscii, 42);
    expect(asciiName.length).toBeLessThanOrEqual(80);
    expect(asciiName.endsWith(" page 42")).toBe(true);

    expect(truncateUtf8("🎓".repeat(20), 10)).toBe("🎓🎓");
    expect(SLIDE_MAX_PAGES).toBe(150);
  });

  it("preserves each page's own aspect ratio and shared alignment on mixed-aspect PDFs (e.g. book cover + body)", () => {
    const paper = sizeGeometry("a4", true);
    const doc = buildSlideNotebook(
      { ...DEFAULT_NOTEBOOK_CHOICES, size: "a4", landscape: true, ruling: "dotted" },
      "Mixed Book",
      { images: "Mixed Book/Images" },
      [
        // Narrow portrait cover (e.g. 600 × 1200, ratio 0.5)
        { path: "Mixed Book/Images/page 1.jpg", width: 600, height: 1200 },
        // Standard Letter body page (e.g. 1545 × 2000, ratio ~0.7725)
        { path: "Mixed Book/Images/page 2.jpg", width: 1545, height: 2000 },
        // Wide landscape figure/slide (e.g. 2000 × 1125, ratio 16/9)
        { path: "Mixed Book/Images/page 3.jpg", width: 2000, height: 1125 },
      ],
      { widthPercent: 94, alignX: 0, alignY: 0.5 },
    );

    expect(doc.pages).toHaveLength(3);
    expect(doc.pages.map((p) => p.images[0].id)).toEqual(["i1", "i2", "i3"]);

    const expectedRatios = [600 / 1200, 1545 / 2000, 2000 / 1125];
    doc.pages.forEach((page, i) => {
      expect(page.geometry).toEqual(paper);
      const img = page.images[0];
      // Every page stays anchored to the left margin and vertically centred.
      expect(img.x).toBe(24);
      expect(img.y).toBe(Math.round((paper.height - img.h) / 2));
      expect(img.x + img.w).toBeLessThanOrEqual(paper.width - 24);
      expect(img.y + img.h).toBeLessThanOrEqual(paper.height - 24);
      // True aspect ratio is preserved (within 1 px rounding).
      expect(img.w / img.h).toBeCloseTo(expectedRatios[i], 2);
    });
  });

  it("falls back from cover rulings to blank paper and handles empty slide decks", () => {
    const doc = buildSlideNotebook(
      { ...DEFAULT_NOTEBOOK_CHOICES, ruling: "cover-gradient" },
      "Cover Fallback",
      undefined,
      [{ path: "slide-1.png", width: 1600, height: 900 }],
    );
    expect(doc.pages[0].backdrop.kind).toBe("blank");

    const empty = buildSlideNotebook(DEFAULT_NOTEBOOK_CHOICES, "Empty", undefined, []);
    expect(empty.pages).toHaveLength(1);
    expect(empty.pages[0].images).toHaveLength(0);
  });
});

import { describe, expect, it } from "vitest";
import {
  downsampleSteps,
  isThumbnailJob,
  orderVisibleThumbnails,
  shouldCancelThumbnail,
  thumbnailPdfScale,
} from "../../src/canvas/thumbnail-raster";

const quantise = (scale: number): number => Math.round(scale * 4) / 4;

describe("thumbnailPdfScale", () => {
  it("keeps an explicitly configured higher scale instead of dropping to the canvas density", () => {
    // Sidebar thumbnail canvas on iPad dpr=2: 120 * 2 / 1024 ≈ 0.234 → quantises to 0.25,
    // while thumbnailRasterScale(2) ≈ 0.469 → configuredScale = 0.5.
    expect(thumbnailPdfScale(0.5, (120 / 1024) * 2, quantise)).toBe(0.5);
  });

  it("raises to targetScale when targetScale is sharper than configuredScale", () => {
    expect(thumbnailPdfScale(0.5, 1.4, quantise)).toBe(1.5);
  });

  it("falls back to quantise(targetScale) when no scale was explicitly configured", () => {
    expect(thumbnailPdfScale(null, (120 / 1024) * 2, quantise)).toBe(0.25);
    expect(thumbnailPdfScale(null, undefined, quantise)).toBe(1);
  });
});

describe("thumbnail job cancellation", () => {
  it("recognises thumbnail jobs even when VaultBackdropRenderer supplies a page geometry area", () => {
    expect(
      isThumbnailJob({
        background: true,
        area: { geometry: { width: 1024, height: 1448 } },
        thumbnail: true,
      }),
    ).toBe(true);
    expect(isThumbnailJob({ background: true })).toBe(true);
  });

  it("never treats main-view or foreground awaited jobs as cancellable thumbnails", () => {
    expect(
      isThumbnailJob({
        background: true,
        area: { geometry: { width: 1024, height: 1448 } },
      }),
    ).toBe(false);
    expect(
      isThumbnailJob({
        background: false,
        thumbnail: true,
        area: { geometry: { width: 1024, height: 1448 } },
      }),
    ).toBe(false);
  });

  it("cancels only thumbnail jobs whose path:page is no longer visible", () => {
    const visible = new Set(["a.pdf:3", "a.pdf:4"]);
    expect(
      shouldCancelThumbnail(
        {
          path: "a.pdf",
          page: 1,
          background: true,
          area: { geometry: { width: 1024, height: 1448 } },
          thumbnail: true,
        },
        visible,
      ),
    ).toBe(true);
    expect(
      shouldCancelThumbnail(
        {
          path: "a.pdf",
          page: 3,
          background: true,
          area: { geometry: { width: 1024, height: 1448 } },
          thumbnail: true,
        },
        visible,
      ),
    ).toBe(false);
    expect(
      shouldCancelThumbnail(
        {
          path: "a.pdf",
          page: 1,
          background: true,
          area: { geometry: { width: 1024, height: 1448 } },
        },
        visible,
      ),
    ).toBe(false);
  });
});

describe("downsampleSteps", () => {
  it("returns no intermediate steps when shrinking at most 1.6x or on invalid sizes", () => {
    expect(downsampleSteps(512, 725, 480, 679)).toEqual([]);
    expect(downsampleSteps(320, 450, 240, 340)).toEqual([]);
    expect(downsampleSteps(0, 725, 240, 340)).toEqual([]);
    expect(downsampleSteps(Number.NaN, 725, 240, 340)).toEqual([]);
  });

  it("emits progressive halving steps until the final draw is within 2x", () => {
    expect(downsampleSteps(512, 725, 240, 340)).toEqual([{ width: 256, height: 363 }]);
    expect(downsampleSteps(1696, 2400, 240, 340)).toEqual([
      { width: 848, height: 1200 },
      { width: 424, height: 600 },
    ]);
  });
});

describe("orderVisibleThumbnails", () => {
  it("places in-viewport items ahead of margin items ordered by distance", () => {
    const ordered = orderVisibleThumbnails([
      { item: "above-far", inViewport: false, distance: 180 },
      { item: "above-near", inViewport: false, distance: 40 },
      { item: "screen-1", inViewport: true, distance: 0 },
      { item: "screen-2", inViewport: true, distance: 0 },
      { item: "below-near", inViewport: false, distance: 25 },
      { item: "below-far", inViewport: false, distance: 160 },
    ]);
    expect(ordered).toEqual([
      "screen-1",
      "screen-2",
      "below-near",
      "above-near",
      "below-far",
      "above-far",
    ]);
  });
});

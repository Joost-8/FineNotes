/**
 * A cover's picture is painted by the backdrop painter, over the cover's
 * design (`model/cover-picture.ts`): the design is what shows while the
 * picture decodes or when its file is missing.
 */

import { describe, expect, it, vi } from "vitest";
import type { Backdrop } from "../../src/model/document";
import { asCanvasContext, fakeContext } from "../canvas/fake-canvas";

vi.mock("obsidian", () => import("./fake-obsidian"));
const { VaultBackdropRenderer } = await import("../../src/view/backdrop-renderer");

const geometry = { width: 600, height: 800 };

function painterWithPictures() {
  const calls: Array<{ path: string; w: number; h: number; scale: number; opsBefore: number }> = [];
  const ctx = fakeContext();
  const painter = new VaultBackdropRenderer(null);
  painter.pictures = {
    paintCover: (_ctx, path, w, h, scale) => {
      calls.push({ path, w, h, scale, opsBefore: ctx.ops.length });
      return true;
    },
  };
  return { painter, ctx, calls };
}

describe("cover pictures in the backdrop painter", () => {
  it("paints the picture over the cover's design, at the page's size and device scale", () => {
    const { painter, ctx, calls } = painterWithPictures();
    const cover: Backdrop = {
      kind: "cover-gradient",
      paperColor: "#1f3a5f",
      coverImage: "Covers/sea.jpg",
    };
    painter.paint(asCanvasContext(ctx), cover, geometry, 1, { deviceScale: 2 });
    expect(calls).toEqual([
      { path: "Covers/sea.jpg", w: 600, h: 800, scale: 2, opsBefore: expect.any(Number) },
    ]);
    // The design was drawn first: the picture lies on it.
    expect(calls[0]?.opsBefore).toBeGreaterThan(0);
  });

  it("paints no picture for a cover without one, or for paper", () => {
    const { painter, ctx, calls } = painterWithPictures();
    painter.paint(asCanvasContext(ctx), { kind: "cover-plain", paperColor: "#333" }, geometry);
    // A stray field on writing paper is not a cover picture.
    const paper = { kind: "lined", coverImage: "x.jpg" } as unknown as Backdrop;
    painter.paint(asCanvasContext(ctx), paper, geometry);
    expect(calls).toHaveLength(0);
  });

  it("draws the design alone when no picture painter is set", () => {
    const ctx = fakeContext();
    const painter = new VaultBackdropRenderer(null);
    const cover: Backdrop = { kind: "cover-plain", paperColor: "#333", coverImage: "a.jpg" };
    expect(() => painter.paint(asCanvasContext(ctx), cover, geometry)).not.toThrow();
    expect(ctx.ops.length).toBeGreaterThan(0);
  });
});

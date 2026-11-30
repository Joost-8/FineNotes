import { describe, expect, it } from "vitest";
import type { SyntheticBackdrop } from "../../src/model/document";
import { extendsSeamlessly, extensionBackdrop } from "../../src/canvas/paper-extension";

const geom = { width: 600, height: 800 };

describe("paper extension past a page's bottom edge", () => {
  it("keeps phased rulings, which continue at the seam", () => {
    for (const kind of [
      "squared",
      "grid",
      "dotted",
      "ruled-narrow",
      "ruled-wide",
      "lined",
    ] as const) {
      const backdrop: SyntheticBackdrop = { kind, paperColor: "#fffbe6" };
      expect(extendsSeamlessly(backdrop, geom)).toBe(true);
      expect(extensionBackdrop(backdrop, geom)).toBe(backdrop);
    }
  });

  it("keeps blank paper", () => {
    expect(extendsSeamlessly({ kind: "blank" }, geom)).toBe(true);
  });

  it("falls back to plain paper for layouts drawn from an edge", () => {
    const backdrop: SyntheticBackdrop = { kind: "cornell", paperColor: "#eef" };
    expect(extendsSeamlessly(backdrop, geom)).toBe(false);
    expect(extensionBackdrop(backdrop, geom)).toEqual({ kind: "blank", paperColor: "#eef" });
  });

  it("falls back to plain paper for a top margin or a blank band", () => {
    expect(extendsSeamlessly({ kind: "ruled-narrow", margins: { top: 80 } }, geom)).toBe(false);
    expect(extendsSeamlessly({ kind: "grid", blankZone: { side: "top", size: 120 } }, geom)).toBe(
      false,
    );
  });

  it("falls back to plain paper for printed items, texture and a framed margin", () => {
    const printed = [{ text: "Title", x: 20, y: 40, size: 24 }] as SyntheticBackdrop["printed"];
    expect(extendsSeamlessly({ kind: "lined", printed }, geom)).toBe(false);
    expect(extendsSeamlessly({ kind: "lined", texture: "fine" }, geom)).toBe(false);
    expect(extendsSeamlessly({ kind: "lined", texture: "heavy" }, geom)).toBe(false);
    expect(
      extendsSeamlessly(
        { kind: "lined", frame: { x: 0, y: 0, width: 600, height: 800 } } as SyntheticBackdrop,
        geom,
      ),
    ).toBe(false);
  });

  it("the plain fallback carries only the paper colour", () => {
    const plain = extensionBackdrop(
      { kind: "lined", texture: "fine", color: "#123", paperColor: "#fdf6e3" },
      geom,
    );
    expect(plain).toEqual({ kind: "blank", paperColor: "#fdf6e3" });
    expect(extensionBackdrop({ kind: "lined", texture: "fine" }, geom)).toEqual({ kind: "blank" });
  });
});

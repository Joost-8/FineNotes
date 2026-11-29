import { describe, expect, it } from "vitest";
import { companionOptionsKey } from "../../src/model/companion-options";

const paper = { paper: "#fff", rule: "#ccc", edge: "#ddd", shadow: "none", marker: "#999" };

describe("companionOptionsKey", () => {
  it("ignores the caches and readers, which hold the app and cannot be written as JSON", () => {
    const app: Record<string, unknown> = {};
    app.workspace = { app };
    const sources = {
      pdf: { app },
      images: { app },
      readPdf: async () => new ArrayBuffer(0),
      furniture: () => ({}),
      paper,
      usePressure: true,
      highlighterAlpha: 0.4,
    };
    expect(() => companionOptionsKey(sources)).not.toThrow();
    expect(companionOptionsKey(sources)).toBe(
      companionOptionsKey({ paper, usePressure: true, highlighterAlpha: 0.4 }),
    );
  });

  it("changes with every switch that changes the PDF", () => {
    const base = { paper, usePressure: true, highlighterAlpha: 0.4, margins: "all" };
    const key = companionOptionsKey(base);
    for (const change of [
      { usePressure: false },
      { highlighterAlpha: 0.5 },
      { plainPaper: true },
      { withoutTapes: true },
      { margins: "none" },
      { vectorInk: false },
      { jpegQuality: 0.8 },
      { maxPixelScale: 1 },
      { paper: { ...paper, paper: "#000" } },
    ]) {
      expect(companionOptionsKey({ ...base, ...change }), JSON.stringify(change)).not.toBe(key);
    }
  });

  it("is the same whatever order the paper's colours are in", () => {
    const reordered = { marker: "#999", shadow: "none", edge: "#ddd", rule: "#ccc", paper: "#fff" };
    expect(companionOptionsKey({ paper: reordered })).toBe(companionOptionsKey({ paper }));
  });
});

/** `src/model/saved-pens.ts` — saved pens and the pen last written with (FineNotes#24, #25). */

import { describe, expect, it, vi } from "vitest";
import { FINE_PEN_MIN, MAX_PEN_WIDTH } from "../../src/model/pen-widths";
import {
  DEFAULT_SAVED_PENS,
  HIGHLIGHTER_MIN_WIDTH,
  MAX_SAVED_PENS,
  SAMPLE_MAX_THICKNESS,
  SAVED_PEN_NAMES,
  SAVED_PEN_SCALE,
  penWidthNumber,
  SAVED_PEN_TYPES,
  type SavedPen,
  addSavedPen,
  isPenId,
  penIdFor,
  savedPenById,
  withPenIds,
  defaultSavedPens,
  duplicateIndex,
  editSavedPen,
  isPenWidth,
  laidWidth,
  moveSavedPen,
  newPenDraft,
  openingTool,
  putSavedPen,
  removeSavedPen,
  samePen,
  sampleThickness,
  savedPenIndex,
  savedPenLabel,
  savedPenOf,
  savedPensOf,
  withPenType,
} from "../../src/model/saved-pens";

// Only to read the toolbar's pen types, which the multipliers here must match.
vi.mock("obsidian", () => import("../view/fake-obsidian"));

const blue: SavedPen = { type: "ball", color: "#1971c2", size: 2 };
const red: SavedPen = { type: "fountain", color: "#e03131", size: 3 };
const marker: SavedPen = { type: "highlighter", color: "#fab005", size: 5 };

describe("the default saved pens", () => {
  it("are the issue's: 1 blue, 2 red, 3 green, 4 a broader blue, 8 a highlighter", () => {
    expect(DEFAULT_SAVED_PENS).toHaveLength(MAX_SAVED_PENS);
    expect(DEFAULT_SAVED_PENS[0].color).toBe("#1971c2");
    expect(DEFAULT_SAVED_PENS[1].color).toBe("#e03131");
    expect(DEFAULT_SAVED_PENS[2].color).toBe("#2f9e44");
    expect(DEFAULT_SAVED_PENS[3].color).toBe("#1971c2");
    expect(DEFAULT_SAVED_PENS[3].size).toBeGreaterThan(DEFAULT_SAVED_PENS[0].size);
    expect(DEFAULT_SAVED_PENS[7].type).toBe("highlighter");
  });

  it("are all valid pens, and every copy is a fresh one", () => {
    for (const pen of DEFAULT_SAVED_PENS) expect(savedPenOf(pen)).toEqual(pen);
    const copy = defaultSavedPens();
    expect(copy).toEqual(DEFAULT_SAVED_PENS);
    expect(copy[0]).not.toBe(DEFAULT_SAVED_PENS[0]);
  });
});

describe("savedPenOf", () => {
  it("reads a pen, its colour as #rrggbb", () => {
    expect(savedPenOf({ type: "brush", color: "#ABC", size: 4 })).toEqual({
      type: "brush",
      color: "#aabbcc",
      size: 4,
    });
  });

  it("refuses what is not a pen", () => {
    for (const value of [
      null,
      undefined,
      7,
      "pen",
      { type: "laser", color: "#000000", size: 2 },
      { type: "ball", color: "blue", size: 2 },
      { type: "ball", color: 3, size: 2 },
      { type: "ball", color: "#000000", size: "2" },
      { type: "ball", color: "#000000", size: Number.NaN },
      { type: "ball", color: "#000000", size: 0.5 },
      { type: "ball", color: "#000000", size: MAX_PEN_WIDTH + 1 },
    ]) {
      expect(savedPenOf(value)).toBeNull();
    }
  });
});

describe("savedPensOf", () => {
  it("gives the defaults for a vault from before saved pens", () => {
    expect(savedPensOf(undefined)).toEqual(DEFAULT_SAVED_PENS);
    expect(savedPensOf({})).toEqual(DEFAULT_SAVED_PENS);
  });

  it("keeps an empty list empty: the user deleted them", () => {
    expect(savedPensOf([])).toEqual([]);
  });

  it("leaves out what is not a pen, and stops at eight", () => {
    expect(savedPensOf([blue, "x", red])).toEqual([blue, red]);
    const many = Array.from({ length: 12 }, () => blue);
    expect(savedPensOf(many)).toHaveLength(MAX_SAVED_PENS);
  });
});

describe("editing the list", () => {
  it("adds a pen at the end, unless it is saved already or the list is full", () => {
    expect(addSavedPen([blue], red)).toEqual([blue, red]);
    expect(addSavedPen([blue], { ...blue, color: "#1971C2" })).toEqual([blue]);
    const full = Array.from({ length: MAX_SAVED_PENS }, (_, i) => ({ ...blue, size: 2 + i }));
    expect(addSavedPen(full, red)).toEqual(full);
  });

  it("removes, and moves up and down within the list", () => {
    expect(removeSavedPen([blue, red, marker], 1)).toEqual([blue, marker]);
    expect(moveSavedPen([blue, red, marker], 2, -1)).toEqual([blue, marker, red]);
    expect(moveSavedPen([blue, red, marker], 0, 1)).toEqual([red, blue, marker]);
    expect(moveSavedPen([blue, red], 0, -1)).toEqual([blue, red]);
    expect(moveSavedPen([blue, red], 1, 1)).toEqual([blue, red]);
    expect(moveSavedPen([blue, red], 5, -1)).toEqual([blue, red]);
  });

  it("edits one pen, as far as the edit makes a pen", () => {
    expect(editSavedPen([blue, red], 1, { color: "#000" })).toEqual([
      blue,
      { ...red, color: "#000000" },
    ]);
    expect(editSavedPen([blue], 0, { size: 0.01 })).toEqual([blue]);
  });

  it("finds a saved pen by what it draws", () => {
    expect(samePen(blue, { ...blue, size: 2.001 })).toBe(true);
    expect(samePen(blue, { ...blue, type: "fountain" })).toBe(false);
    expect(savedPenIndex([red, blue], { ...blue })).toBe(1);
    expect(savedPenIndex([red], blue)).toBe(-1);
  });
});

describe("a pen named by its width", () => {
  it("shows the number of its own type, whatever the ink multiplies it by", () => {
    expect(savedPenLabel(blue)).toBe("Ball pen, width\u00a04");
    expect(savedPenLabel(red)).toBe("Fountain pen, width\u00a06");
    expect(savedPenLabel({ ...red, type: "brush" })).toBe("Brush pen, width\u00a06");
    expect(savedPenLabel(marker)).toBe("Highlighter, width\u00a06");
    expect(savedPenLabel({ ...blue, size: 2.2 })).toBe("Ball pen, width\u00a04.4");
  });

  it("takes a tool too, and never shows a highlighter thinner than it draws", () => {
    expect(penWidthNumber("pen", 3)).toBe("6");
    expect(penWidthNumber("eraser", 3)).toBe("6");
    expect(penWidthNumber("highlighter", 3)).toBe("3");
    expect(penWidthNumber("highlighter", 1)).toBe("1");
  });

  it("takes the thinnest and the widest width", () => {
    expect(isPenWidth(FINE_PEN_MIN)).toBe(true);
    expect(isPenWidth(MAX_PEN_WIDTH)).toBe(true);
  });
});

describe("openingTool", () => {
  it("opens with whichever of pen and highlighter was put down last", () => {
    expect(openingTool("pen", marker)).toBe("highlighter");
    expect(openingTool("highlighter", blue)).toBe("pen");
    expect(openingTool("pen", null)).toBe("pen");
  });

  it("keeps any other default tool", () => {
    expect(openingTool("eraser", marker)).toBe("eraser");
    expect(openingTool("select", blue)).toBe("select");
  });
});

describe("a pen's width on the page and in its sample (the settings' pen rows)", () => {
  it("names and scales each type as the toolbar's pen menu does", async () => {
    const { PEN_TYPES, strokeWidthFor } = await import("../../src/view/toolbar");
    expect(PEN_TYPES.map((spec) => spec.id)).toEqual([...SAVED_PEN_TYPES]);
    for (const spec of PEN_TYPES) {
      expect(SAVED_PEN_NAMES[spec.id]).toBe(spec.label);
      expect(SAVED_PEN_SCALE[spec.id]).toBe(spec.sizeScale);
      for (const size of [FINE_PEN_MIN, 1.22, 2, 5, 12, MAX_PEN_WIDTH]) {
        const tool = spec.id === "highlighter" ? "highlighter" : "pen";
        const state = { tool, penType: spec.id, size, color: "#000000" } as never;
        expect(laidWidth({ type: spec.id, color: "#000000", size })).toBeCloseTo(
          strokeWidthFor(state),
          9,
        );
      }
    }
    // Loading the whole toolbar can pass the default 5 s on a busy machine.
  }, 30_000);

  it("lays a highlighter down at least at its thinnest preset, times four", () => {
    expect(laidWidth({ ...marker, size: 1 })).toBe(HIGHLIGHTER_MIN_WIDTH * 4);
    expect(laidWidth(marker)).toBe(20);
    expect(laidWidth(blue)).toBe(2);
    expect(laidWidth({ ...blue, type: "calligraphy" })).toBeCloseTo(5.2, 9);
  });

  it("draws every sample at one scale, the widest pen filling the strip", () => {
    const widest: SavedPen = { type: "ball", color: "#000000", size: MAX_PEN_WIDTH };
    expect(sampleThickness(widest)).toBe(SAMPLE_MAX_THICKNESS);
    // A pen twice as wide draws twice as thick.
    expect(sampleThickness({ ...blue, size: 4 })).toBeCloseTo(2 * sampleThickness(blue), 1);
    expect(sampleThickness(red)).toBeGreaterThan(sampleThickness(blue));
    expect(sampleThickness(marker)).toBeGreaterThan(sampleThickness({ ...marker, type: "ball" }));
  });

  it("never draws a sample under 1 px, nor past the strip", () => {
    expect(sampleThickness({ ...blue, size: FINE_PEN_MIN })).toBe(1);
    expect(sampleThickness({ ...marker, size: MAX_PEN_WIDTH })).toBe(SAMPLE_MAX_THICKNESS);
  });
});

describe("making and changing a saved pen (the pen dialog)", () => {
  it("raises a pen turned into a highlighter to the highlighter's thinnest width", () => {
    expect(withPenType({ ...blue, size: 1 }, "highlighter")).toEqual({
      type: "highlighter",
      color: blue.color,
      size: HIGHLIGHTER_MIN_WIDTH,
    });
    expect(withPenType({ ...marker, size: 8 }, "highlighter").size).toBe(8);
    expect(withPenType({ ...blue, size: 1 }, "fountain")).toEqual({
      ...blue,
      size: 1,
      type: "fountain",
    });
  });

  it("finds another saved pen that draws the same, but not the one being changed", () => {
    const pens = [blue, red, marker];
    expect(duplicateIndex(pens, { ...red, color: "#E03131" }, -1)).toBe(1);
    expect(duplicateIndex(pens, red, 1)).toBe(-1);
    expect(duplicateIndex(pens, { ...red, size: 4 }, -1)).toBe(-1);
  });

  it("adds a new pen at the end, unless the list is full or it is saved already", () => {
    expect(putSavedPen([blue], red, null)).toEqual([blue, red]);
    expect(putSavedPen([blue, red], { ...red }, null)).toBeNull();
    expect(putSavedPen(defaultSavedPens(), { ...red, size: 4 }, null)).toBeNull();
  });

  it("puts a changed pen in its own place", () => {
    const pens = [blue, red, marker];
    const changed = putSavedPen(pens, { ...red, color: "#2F9E44" }, 1);
    expect(changed).toEqual([blue, { ...red, color: "#2f9e44" }, marker]);
    // Unchanged is fine; turning it into another saved pen is not.
    expect(putSavedPen(pens, red, 1)).toEqual(pens);
    expect(putSavedPen(pens, blue, 1)).toBeNull();
  });

  it("refuses a place that holds no pen, and what is not a pen", () => {
    expect(putSavedPen([blue], red, 1)).toBeNull();
    expect(putSavedPen([blue], red, -1)).toBeNull();
    expect(putSavedPen([blue], { ...red, size: 999 }, null)).toBeNull();
    expect(putSavedPen([blue], { ...red, color: "red" }, 0)).toBeNull();
  });

  it("starts a new pen as the pen last written with, or a black ball pen", () => {
    expect(newPenDraft(red)).toEqual(red);
    expect(newPenDraft(undefined)).toEqual({ type: "ball", color: "#1a1a1a", size: 2 });
    expect(newPenDraft({ type: "quill" })).toEqual({ type: "ball", color: "#1a1a1a", size: 2 });
  });
});

describe("saved pens' ids (FineNotes#211)", () => {
  it("are kept when valid, and left out when not", () => {
    expect(savedPenOf({ type: "ball", color: "#123456", size: 2, id: "abc1" })?.id).toBe("abc1");
    expect(
      savedPenOf({ type: "ball", color: "#123456", size: 2, id: "no way" }),
    ).not.toHaveProperty("id");
    expect(isPenId("p0z9")).toBe(true);
    expect(isPenId("")).toBe(false);
    expect(isPenId(7)).toBe(false);
  });

  it("are given to pens without one, the same on every device", () => {
    const pens: SavedPen[] = [
      { type: "ball", color: "#123456", size: 2 },
      { type: "ball", color: "#123456", size: 2, id: "mine" },
    ];
    const a = withPenIds(pens);
    const b = withPenIds(pens);
    expect(a[0].id).toBeDefined();
    expect(a[0].id).toBe(b[0].id);
    expect(a[1].id).toBe("mine");
    expect(a[0]).not.toBe(pens[0]);
    expect(pens[0]).not.toHaveProperty("id");
  });

  it("are never shared: a repeated or clashing id is replaced", () => {
    const first = { type: "ball" as const, color: "#123456", size: 2 };
    const clash = penIdFor(first, 0);
    const pens = withPenIds([
      first,
      { ...first, color: "#654321", id: clash },
      { ...first, id: clash },
    ]);
    expect(new Set(pens.map((pen) => pen.id)).size).toBe(3);
  });

  it("follow a pen through an edit and a reorder", () => {
    const pens = withPenIds(DEFAULT_SAVED_PENS);
    const edited = putSavedPen(pens, { type: "brush", color: "#000000", size: 3 }, 2);
    expect(edited?.[2].id).toBe(pens[2].id);
    expect(savedPenById(pens, pens[5].id ?? "")).toEqual(pens[5]);
    expect(savedPenById(pens, "nope")).toBeNull();
  });

  it("are on the default pens already", () => {
    expect(DEFAULT_SAVED_PENS.map((pen) => pen.id)).toEqual([
      "pen1",
      "pen2",
      "pen3",
      "pen4",
      "pen5",
      "pen6",
      "pen7",
      "pen8",
    ]);
  });
});

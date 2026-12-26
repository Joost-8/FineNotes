/**
 * Dashed and dotted pens beyond the drawing (discussion #604): on disk, kept
 * per pen type, in a saved pen, and carried by the format painter.
 */

import { describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => import("../fakes/obsidian"));

import { type InkDocument, type Stroke, emptyDocument } from "../../src/model/document";
import { decodeDocument, encodeDocument } from "../../src/model/serialize";
import { inflateFromBase64 } from "../../src/model/compress";
import { PaintStyle, dominantInkStyle, inkStyleOf } from "../../src/model/format-painter";
import { penDashOf, penInkFor, penInksOf, switchPenInk } from "../../src/model/pen-inks";
import {
  type SavedPen,
  addSavedPen,
  penIdFor,
  samePen,
  savedPenLabel,
  savedPenOf,
  withPenType,
} from "../../src/model/saved-pens";
import { vectorInk } from "../../src/export/vector-ink";
import { inkDashOf } from "../../src/ink/dash";
import { ScaleElements } from "../../src/model/selection-commands";
import { neatenCommandFor } from "../../src/model/neaten-commands";
import { eraseCircleFromStroke } from "../../src/ink/stroke-eraser";

function line(extra: Partial<Stroke> = {}): Stroke {
  return {
    id: "s1",
    color: "#1a1a1a",
    size: 2,
    tool: "pen",
    pts: [10, 10, 0.5, 40, 12, 0.5, 90, 15, 0.5, 140, 15, 0.5],
    ...extra,
  };
}

function docWith(...strokes: Stroke[]): InkDocument {
  const doc = emptyDocument(1024);
  doc.pages[0].strokes.push(...strokes);
  return doc;
}

const roundTrip = (...strokes: Stroke[]): Stroke[] =>
  decodeDocument(encodeDocument(docWith(...strokes))).pages[0].strokes;

describe("on disk", () => {
  it("keeps the dashes and where a cut piece starts in them", () => {
    const [a, b] = roundTrip(
      line({ dash: "dash" }),
      line({ id: "s2", dash: "dot", dashFrom: 1.3 }),
    );
    expect(a.dash).toBe("dash");
    expect(a).not.toHaveProperty("dashFrom");
    expect(b).toMatchObject({ dash: "dot", dashFrom: 1.3 });
  });

  it("adds nothing to a solid stroke, and drops a start without dashes or on a shape", () => {
    const payload = encodeDocument(docWith(line()));
    const text = inflateFromBase64(payload.slice(payload.indexOf(":") + 1));
    expect(text).not.toContain("dash");
    const [a, b] = roundTrip(
      line({ dashFrom: 2 }),
      line({ shape: "line", dash: "dash", dashFrom: 2 }),
    );
    expect(a).not.toHaveProperty("dashFrom");
    expect(b).not.toHaveProperty("dashFrom");
  });

  it("is read by every FineNotes: the notebook asks for no newer one", () => {
    expect(encodeDocument(docWith(line({ dash: "dot" }))).split(":")[0]).toBe(
      encodeDocument(docWith(line())).split(":")[0],
    );
  });

  it("brings an erased piece back as it was drawn", () => {
    const piece = eraseCircleFromStroke(line({ dash: "dash" }), 60, 13, 10, () => "p")![1];
    expect(piece.dashFrom).toBeGreaterThan(0);
    expect(roundTrip(piece)[0].dashFrom).toBeCloseTo(piece.dashFrom!, 2);
  });
});

describe("resized", () => {
  it("grows an erased piece's dashes with it, each where it was", () => {
    const piece = eraseCircleFromStroke(line({ dash: "dash" }), 60, 13, 10, () => "p")![1];
    const doc = docWith(piece);
    const before = inkDashOf(piece)!;
    const grow = new ScaleElements(
      doc.pages[0].id,
      { strokes: [piece], images: [], textBoxes: [] },
      0,
      0,
      3,
    );
    grow.apply(doc);
    const after = inkDashOf(piece)!;
    expect(after.pattern[0]).toBeCloseTo(before.pattern[0] * 3);
    expect(after.offset).toBeCloseTo(before.offset * 3);
    grow.invert(doc);
    expect(inkDashOf(piece)).toEqual(before);
  });
});

describe("in an exported PDF", () => {
  const options = { usePressure: true, highlighterAlpha: 0.3, shade: "day" as const };

  it("writes the pattern and its start with each run, then a solid line again", () => {
    const ops = vectorInk([line({ dash: "dash", dashFrom: 1 }), line({ id: "s2" })], options).ops;
    const out = ops.split("\n");
    expect(out).toContain("[4 6] 2 d");
    expect(out.indexOf("[] 0 d")).toBe(out.indexOf("S") + 1);
    expect(out.filter((op) => op.endsWith(" d"))).toHaveLength(2);
  });

  it("writes a tap as a dot, with no pattern", () => {
    const { ops } = vectorInk([line({ dash: "dot", pts: [5, 5, 0.5] })], options);
    expect(ops).toContain("5 5 l");
    expect(ops).not.toContain(" d");
  });
});

describe("each pen type's own line", () => {
  it("comes back with the pen, and a pen never used is solid", () => {
    const step = switchPenInk({}, "ball", "brush", { color: "#1a1a1a", size: 2, dash: "dot" });
    expect(step.ink.dash).toBeUndefined();
    expect(penInkFor(step.inks, "ball", step.ink).dash).toBe("dot");
    expect(penDashOf(step.inks, "ball")).toBe("dot");
    expect(penDashOf(undefined, "ball")).toBeUndefined();
  });

  it("is read from the settings with care, and never for the highlighter", () => {
    const inks = penInksOf({
      ball: { color: "#000000", dash: "dash" },
      brush: { color: "#000000", dash: "wavy" },
      highlighter: { color: "#fab005", dash: "dot" },
    });
    expect(inks.ball?.dash).toBe("dash");
    expect(inks.brush).not.toHaveProperty("dash");
    expect(inks.highlighter).not.toHaveProperty("dash");
    expect(
      penDashOf({ highlighter: { color: "#fab005", dash: "dot" } }, "highlighter"),
    ).toBeUndefined();
  });
});

describe("a saved pen", () => {
  const solid: SavedPen = { type: "ball", color: "#1971c2", size: 2 };
  const dashed: SavedPen = { ...solid, dash: "dash" };

  it("keeps its line, and says so in its name", () => {
    expect(savedPenOf(dashed)).toEqual(dashed);
    expect(savedPenOf({ ...solid, dash: "wavy" })).toEqual(solid);
    expect(savedPenOf({ ...dashed, type: "highlighter", size: 5 })).not.toHaveProperty("dash");
    expect(savedPenLabel(dashed)).toBe(`${savedPenLabel(solid)}, Dashed line`);
    expect(savedPenLabel({ ...solid, dash: "dot" })).toBe(`${savedPenLabel(solid)}, Dotted line`);
  });

  it("is another pen than the solid one of the same ink", () => {
    expect(samePen(solid, dashed)).toBe(false);
    expect(addSavedPen([solid], dashed)).toHaveLength(2);
    expect(penIdFor(solid, 0)).not.toBe(penIdFor(dashed, 0));
  });

  it("loses its line as a highlighter or a laser, and keeps it as another pen", () => {
    expect(withPenType(dashed, "brush").dash).toBe("dash");
    expect(withPenType(dashed, "highlighter")).not.toHaveProperty("dash");
    expect(withPenType(dashed, "laser")).not.toHaveProperty("dash");
  });
});

describe("Beautify", () => {
  it("starts each stroke it writes with ink, whatever piece it took the pen from", () => {
    const pen = line({ dash: "dash", dashFrom: 3.5 });
    const doc = docWith(pen);
    const written = { removed: ["s1"], added: [{ pts: [5, 5, 0.5], line: 0 }], moved: new Map() };
    neatenCommandFor(doc.pages[0].id, [pen], written, [pen], () => "new1")!.apply(doc);
    expect(doc.pages[0].strokes).toHaveLength(1);
    expect(doc.pages[0].strokes[0].dash).toBe("dash");
    expect(doc.pages[0].strokes[0]).not.toHaveProperty("dashFrom");
  });
});

describe("the format painter", () => {
  it("lays a dashed line on solid handwriting and takes it back whole", () => {
    const target = line({ id: "t", dash: "dot", dashFrom: 0.7 });
    const doc = docWith(target);
    const before = JSON.stringify(doc);
    const style = dominantInkStyle([line({ dash: "dash" })])!;
    expect(style.dash).toBe("dash");
    const sweep = new PaintStyle(style);
    expect(sweep.paint(doc, doc.pages[0].id, target)).toBe(true);
    expect(target.dash).toBe("dash");
    expect(target).not.toHaveProperty("dashFrom");
    sweep.invert(doc);
    expect(JSON.parse(JSON.stringify(doc))).toEqual(JSON.parse(before));
  });

  it("makes dashed handwriting solid, and leaves its line alone when painted from a shape", () => {
    const target = line({ dash: "dash" });
    const doc = docWith(target);
    new PaintStyle(inkStyleOf(line({ shape: "line", dash: "dot" }))).paint(
      doc,
      doc.pages[0].id,
      target,
    );
    expect(target.dash).toBe("dash");
    new PaintStyle(inkStyleOf(line({ color: "#ff0000" }))).paint(doc, doc.pages[0].id, target);
    expect(target).not.toHaveProperty("dash");
  });
});

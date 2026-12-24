import { describe, expect, it } from "vitest";
import { DotClock, attachDotClock } from "../../src/model/dot-ids";
import type { Area } from "../../src/recognition/ask-sight";
import {
  type PlacedSpot,
  commentPlace,
  markStroke,
  pointOutCommands,
} from "../../src/recognition/ask-point";
import { docOf, pageOf } from "./ask-page-fixtures";

const area: Area = [100, 100, 160, 130];

describe("marks", () => {
  it("draws a line under it, a highlight over it and a shape round it", () => {
    const under = markStroke("s9", "underline", area, 1000);
    expect(under).toMatchObject({ id: "s9", tool: "pen", shape: "line" });
    expect(under.pts).toEqual([100, 134, 0.5, 160, 134, 0.5]);
    // Never off the foot of the page.
    expect(markStroke("s9", "underline", [0, 980, 10, 1000], 1000).pts[1]).toBe(1000);
    const over = markStroke("s9", "highlight", area, 1000);
    expect(over).toMatchObject({ tool: "highlighter", size: 30 });
    const xs = markStroke("s9", "circle", area, 1000).pts.filter((_, i) => i % 3 === 0);
    expect(Math.min(...xs)).toBeLessThan(90);
    expect(Math.max(...xs)).toBeGreaterThan(170);
    expect(markStroke("s9", "box", area, 1000).shape).toBe("rect");
  });

  it("boxes a long line rather than circling far past its ends", () => {
    expect(markStroke("s9", "circle", [0, 0, 100, 20], 1000).shape).toBe("ellipse");
    expect(markStroke("s9", "circle", [0, 0, 101, 20], 1000).shape).toBe("rect");
  });
});

describe("where a comment goes", () => {
  it("is beside the word when nothing is there, else clear of the writing", () => {
    expect(commentPlace(area, [area], 800, 1000)).toEqual({ x: 166, y: 134 });
    const next: Area = [170, 100, 300, 130];
    const { x, y } = commentPlace(area, [area, next], 800, 1000);
    const marker: Area = [x, y - 38, x + 38, y];
    for (const word of [area, next]) {
      const apart =
        marker[2] <= word[0] ||
        marker[0] >= word[2] ||
        marker[3] <= word[1] ||
        marker[1] >= word[3];
      expect(apart).toBe(true);
    }
  });

  it("stays on the page at its right edge and its top", () => {
    const { x, y } = commentPlace([780, 0, 800, 20], [[0, 0, 800, 1000]], 800, 1000);
    expect(x).toBe(762);
    expect(y).toBe(38);
  });
});

describe("pointing out", () => {
  const spots: PlacedSpot[] = [
    { area, mark: "underline", comment: "Sign" },
    { area: [100, 300, 160, 330], mark: "none", comment: "Unit" },
    { area: [100, 500, 160, 530], mark: "box", comment: "" },
  ];

  it("makes each mark and comment with an id of its own, and takes them back", () => {
    for (const dots of [false, true]) {
      const doc = docOf(pageOf([]));
      if (dots) attachDotClock(doc, new DotClock("abcdefgh"));
      const [page] = doc.pages;
      let n = 0;
      const parts = pointOutCommands(doc, page, spots, [], () => `s${++n}`, 5);
      parts.forEach((part) => part.apply(doc));
      expect(page.strokes.map((s) => s.id)).toEqual(["s1", "s2"]);
      const comments = page.comments ?? [];
      expect(comments.map((c) => [c.text, c.author, c.created])).toEqual([
        ["Sign", "ai", 5],
        ["Unit", "ai", 5],
      ]);
      expect(new Set(comments.map((c) => c.id)).size).toBe(2);
      [...parts].reverse().forEach((part) => part.invert(doc));
      expect(page.strokes).toEqual([]);
      expect(page.comments ?? []).toEqual([]);
    }
  });

  it("puts two comments on one spot beside each other", () => {
    const doc = docOf(pageOf([]));
    const same = [spots[0], { ...spots[0], comment: "Also" }];
    for (const part of pointOutCommands(doc, doc.pages[0], same, [], () => "s1", 5))
      part.apply(doc);
    const [a, b] = doc.pages[0].comments ?? [];
    expect([a.x, a.y]).not.toEqual([b.x, b.y]);
  });
});

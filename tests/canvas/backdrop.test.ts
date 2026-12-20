/**
 * `src/canvas/backdrop.ts` — the ruling table and spacing resolution
 * (contracts/api.md §1 "Ruling specifications" and §4).
 *
 * Every pitch asserted here is read straight out of the contract's table, so
 * this file doubles as a check that code and contract still agree. Drawing is
 * captured with a recording stub (`./fake-canvas`) rather than a real canvas:
 * the thing worth asserting is "rules every 28px", not a bitmap.
 */

import { describe, expect, it } from "vitest";
import {
  DARK_PAPER,
  DEFAULT_SPACING,
  DESK_MIN_CONTRAST,
  deskFor,
  LIGHT_DESK,
  LIGHT_PAPER,
  PAPER_PRESETS,
  RULINGS,
  SyntheticBackdropRenderer,
  drawMissingSource,
  drawSynthetic,
  drawSyntheticRules,
  fillPaper,
  inkShade,
  isDarkPageSurface,
  pageLook,
  paperTheme,
  resolveSpacing,
  swatchesNight,
  withDesk,
} from "../../src/canvas/backdrop";
import { contrastRatio } from "../../src/model/cover";
import type { PageGeometry, Ruling, SyntheticBackdrop } from "../../src/model/document";
import { RULINGS as MODEL_RULINGS } from "../../src/model/document";
import {
  type Op,
  asCanvasContext,
  fakeContext,
  horizontalYs,
  pitches,
  segments,
  verticalXs,
} from "./fake-canvas";
import { COVER_RULINGS, isCoverRuling } from "../../src/model/document";
import { coverLayout, coverPalette, isClassicCover } from "../../src/model/cover";
import { COVER_COLORS } from "../../src/model/templates";
import { FLIP_POINT, lightnessOf, nightColor, nightRule, oklchOf } from "../../src/canvas/night";

const A4: PageGeometry = { width: 1024, height: 1448 };

function draw(backdrop: SyntheticBackdrop, geometry: PageGeometry = A4) {
  const ctx = fakeContext();
  drawSynthetic(asCanvasContext(ctx), backdrop, geometry, LIGHT_PAPER);
  return ctx;
}

describe("paper themes", () => {
  it("the default paper is white regardless of the Obsidian theme", () => {
    // CLAUDE.md: once the page stopped following the theme, every
    // theme-derived default became a potential invisible-ink bug. The page is
    // paper, and paper is white unless the notebook says otherwise.
    expect(LIGHT_PAPER.paper).toBe("#ffffff");
    expect(paperTheme(false)).toBe(LIGHT_PAPER);
    expect(paperTheme(true)).toBe(DARK_PAPER);
  });

  it("the dark override is a real dark paper, not an inverted white one", () => {
    expect(DARK_PAPER.paper).not.toBe(LIGHT_PAPER.paper);
    expect(DARK_PAPER.rule).not.toBe(LIGHT_PAPER.rule);
  });

  it("exposes the three paper-colour presets the contract names", () => {
    expect(PAPER_PRESETS).toEqual({ white: "#ffffff", cream: "#fbf8ed", yellow: "#fdf6d8" });
  });
});

describe("fillPaper", () => {
  it("fills exactly the page geometry, from the origin", () => {
    const ctx = fakeContext();
    fillPaper(asCanvasContext(ctx), A4, LIGHT_PAPER);
    expect(ctx.ops).toContainEqual({
      op: "fillRect",
      x: 0,
      y: 0,
      w: 1024,
      h: 1448,
      fillStyle: "#ffffff",
    });
  });

  it("a document's paperColor wins over the theme", () => {
    const ctx = fakeContext();
    fillPaper(asCanvasContext(ctx), A4, LIGHT_PAPER, PAPER_PRESETS.yellow);
    expect(ctx.ops[1]).toMatchObject({ op: "fillRect", fillStyle: "#fdf6d8" });
  });

  it("balances save/restore so it cannot leak state into the ink pass", () => {
    const ctx = fakeContext();
    fillPaper(asCanvasContext(ctx), A4, DARK_PAPER);
    expect(ctx.depth).toBe(0);
  });
});

describe("resolveSpacing", () => {
  it("defaults per ruling, exactly as the contract's table says", () => {
    expect(resolveSpacing(undefined, "ruled-narrow")).toBe(28);
    expect(resolveSpacing(undefined, "ruled-wide")).toBe(40);
    expect(resolveSpacing(undefined, "lined")).toBe(40);
    expect(resolveSpacing(undefined, "squared")).toBe(28);
    expect(resolveSpacing(undefined, "grid")).toBe(28);
    expect(resolveSpacing(undefined, "dotted")).toBe(40);
    expect(resolveSpacing(undefined, "cornell")).toBe(40);
    expect(resolveSpacing(undefined, "legal")).toBe(40);
    expect(resolveSpacing(undefined, "single-column")).toBe(40);
    expect(resolveSpacing(undefined, "three-column")).toBe(40);
  });

  it("falls back to DEFAULT_SPACING for a ruling it does not know", () => {
    expect(resolveSpacing(undefined, "planner" as Ruling)).toBe(DEFAULT_SPACING);
    expect(resolveSpacing(undefined)).toBe(DEFAULT_SPACING);
  });

  it("honours a document-supplied spacing", () => {
    expect(resolveSpacing(60, "ruled-wide")).toBe(60);
    expect(resolveSpacing(12.5, "squared")).toBe(12.5);
  });

  it("clamps a spacing a corrupt document could use to hang the paint loop", () => {
    // Anything at or below the floor becomes the floor; nothing loops forever.
    expect(resolveSpacing(0, "ruled-wide")).toBe(4);
    expect(resolveSpacing(-100, "ruled-wide")).toBe(4);
    expect(resolveSpacing(1e-9, "ruled-wide")).toBe(4);
  });

  it("treats a non-number or non-finite spacing as absent", () => {
    expect(resolveSpacing(NaN, "ruled-narrow")).toBe(28);
    expect(resolveSpacing(Infinity, "ruled-narrow")).toBe(28);
    expect(resolveSpacing("40" as unknown as number, "ruled-narrow")).toBe(28);
  });

  it("a tiny spacing draws a bounded number of rules and returns", () => {
    const ctx = draw({ kind: "ruled-wide", spacing: 0.0001 }, { width: 200, height: 400 });
    const ys = horizontalYs(ctx.ops);
    expect(ys.length).toBe(Math.ceil(400 / 4) - 1);
  });
});

describe("the ruling table covers the thirty-one papers, eleven covers and two aliases", () => {
  it("has an entry for every Ruling the model allows", () => {
    expect(Object.keys(RULINGS).sort()).toEqual([...MODEL_RULINGS].sort());
    expect(MODEL_RULINGS).toHaveLength(44);
  });

  it("the aliases draw the same thing as what they alias", () => {
    expect(RULINGS.lined.spacing).toBe(RULINGS["ruled-wide"].spacing);
    expect(RULINGS.lined.draw).toBe(RULINGS["ruled-wide"].draw);
    expect(RULINGS.grid.spacing).toBe(RULINGS.squared.spacing);
    expect(RULINGS.grid.draw).toBe(RULINGS.squared.draw);
  });
});

describe("each ruling draws what contracts/api.md §1 specifies", () => {
  it("blank draws nothing on top of the paper", () => {
    const ctx = draw({ kind: "blank" });
    expect(horizontalYs(ctx.ops)).toEqual([]);
    expect(verticalXs(ctx.ops)).toEqual([]);
    expect(ctx.ops.filter((o) => o.op === "arc")).toEqual([]);
    // The paper itself is still painted.
    expect(ctx.ops.some((o) => o.op === "fillRect")).toBe(true);
  });

  it("dotted: dots on a 40px square lattice", () => {
    const ctx = draw({ kind: "dotted" }, { width: 200, height: 160 });
    const dots = ctx.ops.filter((o) => o.op === "arc") as Array<{
      x: number;
      y: number;
      r: number;
    }>;
    // 4 columns (40..160 < 200) x 3 rows (40..120 < 160).
    expect(dots).toHaveLength(12);
    expect([...new Set(dots.map((d) => d.r))]).toEqual([1.5]);
    expect([...new Set(dots.map((d) => d.x))]).toEqual([40, 80, 120, 160]);
    expect([...new Set(dots.map((d) => d.y))]).toEqual([40, 80, 120]);
    // Dots paint themselves; the caller must not also stroke the path.
    expect(ctx.ops.some((o) => o.op === "fill")).toBe(true);
    expect(ctx.ops.some((o) => o.op === "stroke")).toBe(false);
  });

  it("ruled-narrow: horizontal rules every 28px, full width", () => {
    const ctx = draw({ kind: "ruled-narrow" });
    expect(pitches(horizontalYs(ctx.ops))).toEqual([28]);
    expect(verticalXs(ctx.ops)).toEqual([]);
  });

  it("ruled-wide and its alias: horizontal rules every 40px", () => {
    expect(pitches(horizontalYs(draw({ kind: "ruled-wide" }).ops))).toEqual([40]);
    expect(pitches(horizontalYs(draw({ kind: "lined" }).ops))).toEqual([40]);
    expect(verticalXs(draw({ kind: "ruled-wide" }).ops)).toEqual([]);
  });

  it("squared and its alias: a square grid at 28px, 1px wide", () => {
    for (const kind of ["squared", "grid"] as const) {
      const ctx = draw({ kind });
      expect(pitches(horizontalYs(ctx.ops))).toEqual([28]);
      expect(pitches(verticalXs(ctx.ops))).toEqual([28]);
      expect(ctx.lineWidth).toBe(1);
    }
  });

  it("cornell: ruled-wide, a cue line at 25% width, a summary line 20% up", () => {
    const ctx = draw({ kind: "cornell" });
    const summaryY = Math.round(1448 * 0.8) + 0.5;
    const cueX = Math.round(1024 * 0.25) + 0.5;
    expect(horizontalYs(ctx.ops)).toContain(summaryY);
    expect(verticalXs(ctx.ops)).toEqual([cueX]);
    // The rules under it are still ruled-wide pitch.
    const rules = horizontalYs(ctx.ops).filter((y) => y !== summaryY);
    expect(pitches(rules)).toEqual([40]);
    // The cue line stops at the summary line rather than running to the foot.
    const cue = ctx.ops.findIndex((o) => o.op === "moveTo" && o.x === cueX && o.y === 0);
    expect(ctx.ops[cue + 1]).toEqual({ op: "lineTo", x: cueX, y: summaryY });
  });

  it("legal: ruled-wide, plus a double margin rule near the left edge", () => {
    const ctx = draw({ kind: "legal" });
    const xs = verticalXs(ctx.ops);
    expect(xs).toHaveLength(2);
    expect(xs[1] - xs[0]).toBe(6);
    expect(xs[0]).toBeLessThan(1024 * 0.15);
    expect(pitches(horizontalYs(ctx.ops))).toEqual([40]);
  });

  it("single-column: one inset column, ruled inside, with a rule on each side", () => {
    const ctx = draw({ kind: "single-column" });
    const inset = 1024 * 0.18;
    const xs = verticalXs(ctx.ops);
    expect(xs).toHaveLength(2);
    expect(xs[0]).toBeCloseTo(Math.round(inset) + 0.5);
    expect(xs[1]).toBeCloseTo(Math.round(1024 - inset) + 0.5);
    // Rules run only inside the column.
    const rules = ctx.ops.filter((o) => o.op === "moveTo" && o.x === inset);
    expect(rules.length).toBeGreaterThan(0);
  });

  it("three-column: three equal ruled columns separated by two vertical rules", () => {
    const ctx = draw({ kind: "three-column" }, { width: 900, height: 400 });
    const xs = verticalXs(ctx.ops);
    expect(xs).toEqual([300.5, 600.5]);
    // Each column is ruled over its own span, so every y appears three times.
    const ys = horizontalYs(ctx.ops);
    const counts = new Map<number, number>();
    for (const y of ys) counts.set(y, (counts.get(y) ?? 0) + 1);
    expect([...new Set(counts.values())]).toEqual([3]);
  });

  it("never draws a rule at y=0 or past the bottom edge", () => {
    // Paper only: a cover's shapes may meet the page edge (a corner, a stripe).
    for (const kind of MODEL_RULINGS.filter((k) => !isCoverRuling(k))) {
      const ctx = draw({ kind }, { width: 300, height: 300 });
      for (const y of horizontalYs(ctx.ops)) {
        expect(y, kind).toBeGreaterThan(0);
        expect(y, kind).toBeLessThan(301);
      }
    }
  });

  it("scales its rules to the page it is given, not to a fixed page size", () => {
    const small = draw({ kind: "ruled-wide" }, { width: 200, height: 200 });
    const large = draw({ kind: "ruled-wide" }, { width: 200, height: 800 });
    expect(horizontalYs(large.ops).length).toBeGreaterThan(horizontalYs(small.ops).length);
    expect(pitches(horizontalYs(large.ops))).toEqual([40]);
  });

  it("a page smaller than one rule pitch draws no rules at all", () => {
    expect(horizontalYs(draw({ kind: "ruled-wide" }, { width: 30, height: 30 }).ops)).toEqual([]);
  });
});

describe("drawSyntheticRules", () => {
  it("uses the document's rule colour when it has one, else the theme's", () => {
    const withColour = fakeContext();
    drawSyntheticRules(
      asCanvasContext(withColour),
      { kind: "lined", color: "#ff0000" },
      A4,
      LIGHT_PAPER,
    );
    expect(withColour.strokeStyle).toBe("#ff0000");

    const withoutColour = fakeContext();
    drawSyntheticRules(asCanvasContext(withoutColour), { kind: "lined" }, A4, LIGHT_PAPER);
    expect(withoutColour.strokeStyle).toBe(LIGHT_PAPER.rule);
  });

  it("issues one beginPath/stroke pair for the whole page", () => {
    // A ruled A4 page carries ~35 rules and this runs on every scroll frame.
    const ctx = fakeContext();
    drawSyntheticRules(asCanvasContext(ctx), { kind: "squared" }, A4, LIGHT_PAPER);
    expect(ctx.ops.filter((o) => o.op === "beginPath")).toHaveLength(1);
    expect(ctx.ops.filter((o) => o.op === "stroke")).toHaveLength(1);
  });

  it("leaves the context balanced", () => {
    const ctx = fakeContext();
    drawSyntheticRules(asCanvasContext(ctx), { kind: "cornell" }, A4, LIGHT_PAPER);
    expect(ctx.depth).toBe(0);
  });

  it("does not paint the paper — that is fillPaper's job", () => {
    const ctx = fakeContext();
    drawSyntheticRules(asCanvasContext(ctx), { kind: "lined" }, A4, LIGHT_PAPER);
    expect(ctx.ops.some((o) => o.op === "fillRect")).toBe(false);
  });

  it("an unknown ruling from a newer document falls back to plain rules, not an error", () => {
    const ctx = fakeContext();
    drawSyntheticRules(
      asCanvasContext(ctx),
      { kind: "planner" as Ruling },
      { width: 200, height: 400 },
      LIGHT_PAPER,
    );
    expect(pitches(horizontalYs(ctx.ops))).toEqual([DEFAULT_SPACING]);
  });
});

describe("drawSynthetic", () => {
  it("paints the paper first, then the rules on top", () => {
    const ctx = draw({ kind: "lined" });
    const paperAt = ctx.ops.findIndex((o) => o.op === "fillRect");
    const firstRuleAt = ctx.ops.findIndex((o) => o.op === "lineTo");
    expect(paperAt).toBeGreaterThanOrEqual(0);
    expect(firstRuleAt).toBeGreaterThan(paperAt);
  });

  it("paper colour and rule colour are independent axes, as GoodNotes has them", () => {
    const ctx = fakeContext();
    drawSynthetic(
      asCanvasContext(ctx),
      { kind: "squared", paperColor: PAPER_PRESETS.cream, color: "#123456" },
      A4,
      LIGHT_PAPER,
    );
    expect(ctx.ops.find((o) => o.op === "fillRect")).toMatchObject({ fillStyle: "#fbf8ed" });
    expect(ctx.strokeStyle).toBe("#123456");
  });
});

describe("drawMissingSource", () => {
  it("draws a page with a marker and keeps the page a page", () => {
    const ctx = fakeContext();
    drawMissingSource(asCanvasContext(ctx), A4, LIGHT_PAPER, "PDF backdrop unavailable — a.pdf");
    expect(ctx.ops.some((o) => o.op === "fillRect")).toBe(true);
    expect(ctx.ops).toContainEqual(
      expect.objectContaining({ op: "fillText", text: "PDF backdrop unavailable — a.pdf" }),
    );
    expect(ctx.depth).toBe(0);
  });

  it("wraps a long vault path inside its box, and stops a very long one", () => {
    const texts = (label: string) => {
      const ctx = fakeContext();
      drawMissingSource(asCanvasContext(ctx), A4, LIGHT_PAPER, label);
      const box = ctx.ops.find((o) => o.op === "strokeRect") as {
        x: number;
        w: number;
        y: number;
        h: number;
      };
      const size = parseFloat(ctx.font);
      const lines = ctx.ops.filter((o) => o.op === "fillText") as Array<{
        text: string;
        x: number;
        y: number;
      }>;
      for (const line of lines) {
        // Centred: half its width either side of x.
        const half = line.text.length * size * 0.25;
        expect(line.x - half).toBeGreaterThanOrEqual(box.x);
        expect(line.x + half).toBeLessThanOrEqual(box.x + box.w);
        expect(line.y).toBeLessThan(box.y + box.h);
      }
      return lines.map((line) => line.text);
    };
    const path = "University/Second year/Algorithms and data structures/W3 Hashing.pdf";
    const wrapped = texts(`Missing PDF — ${path}`);
    expect(wrapped.length).toBeGreaterThan(1);
    expect(wrapped.join(" ")).toBe(`Missing PDF — ${path}`);
    const long = texts(`Missing PDF — ${"folder/".repeat(200)} W3 Hashing.pdf`);
    expect(long.length).toBe(5);
    expect(long.at(-1)).toContain("Hashing.pdf");
  });

  it("is large enough to read with the whole page in view, on slides and paper alike", () => {
    for (const geometry of [A4, { width: 1820, height: 1024 }]) {
      const ctx = fakeContext();
      drawMissingSource(asCanvasContext(ctx), geometry, LIGHT_PAPER, "missing");
      // On an iPad a page's width is about 800 px.
      expect((parseFloat(ctx.font) * 800) / geometry.width).toBeGreaterThanOrEqual(16);
    }
  });

  it("keeps the marker box inside a narrow page", () => {
    const ctx = fakeContext();
    drawMissingSource(asCanvasContext(ctx), { width: 300, height: 400 }, LIGHT_PAPER, "missing");
    const box = ctx.ops.find((o) => o.op === "strokeRect") as { x: number; w: number };
    expect(box.x + box.w).toBeLessThanOrEqual(300);
  });

  it("resets the dash pattern it set, so the ink pass is not dashed", () => {
    const ctx = fakeContext();
    drawMissingSource(asCanvasContext(ctx), A4, LIGHT_PAPER, "missing");
    const dashes = ctx.ops.filter((o) => o.op === "setLineDash") as Array<{ segments: number[] }>;
    expect(dashes.at(-1)?.segments).toEqual([]);
  });

  it("names a real font family — a canvas font string cannot resolve var(--…)", () => {
    // CLAUDE.md: `ctx.font` is a CSS shorthand *string*; a custom property in
    // it is silently invalid and the text renders in the default font.
    const ctx = fakeContext();
    drawMissingSource(asCanvasContext(ctx), A4, LIGHT_PAPER, "missing");
    expect(ctx.font).not.toContain("var(");
    expect(ctx.font).toMatch(/\d+px .+/);
  });
});

describe("SyntheticBackdropRenderer", () => {
  it("draws synthetic paper directly", async () => {
    const ctx = fakeContext();
    const renderer = new SyntheticBackdropRenderer();
    await renderer.draw(asCanvasContext(ctx), { kind: "ruled-narrow" }, A4);
    expect(pitches(horizontalYs(ctx.ops))).toEqual([28]);
  });

  it("degrades a PDF backdrop to the missing-source placeholder, naming the path", () => {
    // contracts/api.md §4: never drop annotations because a backdrop failed.
    const ctx = fakeContext();
    const renderer = new SyntheticBackdropRenderer();
    return renderer
      .draw(asCanvasContext(ctx), { kind: "pdf", path: "Slides/week1.pdf", page: 2 }, A4)
      .then(() => {
        const label = ctx.ops.filter((o) => o.op === "fillText") as Array<{ text: string }>;
        expect(label.map((line) => line.text).join(" ")).toContain("Slides/week1.pdf");
        // The paper is still painted, so ink drawn after this is visible.
        expect(ctx.ops.some((o) => o.op === "fillRect")).toBe(true);
      });
  });

  it("returns a promise, so the caller can await a future async renderer", () => {
    const ctx = fakeContext();
    expect(
      new SyntheticBackdropRenderer().draw(asCanvasContext(ctx), { kind: "blank" }, A4),
    ).toBeInstanceOf(Promise);
  });

  it("setTheme switches the paper for subsequent draws", async () => {
    const renderer = new SyntheticBackdropRenderer();
    const light = fakeContext();
    await renderer.draw(asCanvasContext(light), { kind: "blank" }, A4);
    expect(light.ops.find((o) => o.op === "fillRect")).toMatchObject({
      fillStyle: LIGHT_PAPER.paper,
    });

    renderer.setTheme(DARK_PAPER);
    const dark = fakeContext();
    await renderer.draw(asCanvasContext(dark), { kind: "blank" }, A4);
    expect(dark.ops.find((o) => o.op === "fillRect")).toMatchObject({
      fillStyle: DARK_PAPER.paper,
    });
  });

  it("on dark pages a document paperColor keeps its hue, darkened; a dark one is kept", async () => {
    const renderer = new SyntheticBackdropRenderer(DARK_PAPER);
    const cream = fakeContext();
    await renderer.draw(
      asCanvasContext(cream),
      { kind: "blank", paperColor: PAPER_PRESETS.cream },
      A4,
    );
    expect(cream.ops.find((o) => o.op === "fillRect")).toMatchObject({
      fillStyle: nightColor(PAPER_PRESETS.cream),
    });
    const navy = fakeContext();
    await renderer.draw(asCanvasContext(navy), { kind: "blank", paperColor: "#1f3a5f" }, A4);
    expect(navy.ops.find((o) => o.op === "fillRect")).toMatchObject({ fillStyle: "#1f3a5f" });
  });
});

describe("dark pages: pageLook and the paper it paints", () => {
  const cream = { kind: "blank", paperColor: PAPER_PRESETS.cream } as const;
  const pdf = { kind: "pdf", path: "slides.pdf", page: 0 } as const;

  it("by day shows every page as stored", () => {
    expect(pageLook({ kind: "blank" }, LIGHT_PAPER)).toEqual({
      paper: "#ffffff",
      night: false,
      theme: LIGHT_PAPER,
    });
    expect(pageLook(cream, LIGHT_PAPER).paper).toBe(PAPER_PRESETS.cream);
    expect(pageLook(pdf, LIGHT_PAPER).night).toBe(false);
  });

  it("shows ink as stored on dark paper, but marks it dark for the highlighter", () => {
    const black = { kind: "blank", paperColor: "#111111" } as const;
    expect(inkShade(pageLook({ kind: "blank" }, LIGHT_PAPER))).toBe("day");
    expect(inkShade(pageLook(cream, LIGHT_PAPER))).toBe("day");
    expect(inkShade(pageLook(pdf, LIGHT_PAPER))).toBe("day");
    expect(inkShade(pageLook(black, LIGHT_PAPER))).toBe("dark");
    expect(inkShade(pageLook(black, DARK_PAPER))).toBe("dark");
    expect(inkShade(pageLook(cream, DARK_PAPER))).toBe("night");
  });

  it("inverts light pages, darkens coloured ones and keeps dark ones", () => {
    expect(pageLook({ kind: "blank" }, DARK_PAPER)).toEqual({
      paper: DARK_PAPER.paper,
      night: true,
      theme: DARK_PAPER,
    });
    expect(pageLook({ kind: "blank", paperColor: "#ffffff" }, DARK_PAPER).paper).toBe(
      DARK_PAPER.paper,
    );
    expect(pageLook(cream, DARK_PAPER)).toMatchObject({
      paper: nightColor(PAPER_PRESETS.cream),
      night: true,
    });
    expect(pageLook({ kind: "blank", paperColor: "#1f3a5f" }, DARK_PAPER)).toEqual({
      paper: "#1f3a5f",
      night: false,
      theme: LIGHT_PAPER,
    });
  });

  it("inverts PDF pages, unless the theme keeps them", () => {
    expect(pageLook(pdf, DARK_PAPER).night).toBe(true);
    const keep = paperTheme(true, true);
    expect(keep.keepPdf).toBe(true);
    expect(keep.night).toBe(true);
    expect(pageLook(pdf, keep)).toEqual({ paper: "#ffffff", night: false, theme: LIGHT_PAPER });
    // Keeping PDFs changes nothing else.
    expect(pageLook(cream, keep)).toMatchObject({
      paper: pageLook(cream, DARK_PAPER).paper,
      night: true,
    });
    expect(paperTheme(false, true)).toBe(LIGHT_PAPER);
  });

  it("rules, printed text and a template's own rule colour follow the page", () => {
    const ctx = fakeContext();
    drawSynthetic(
      asCanvasContext(ctx),
      {
        kind: "ruled-wide",
        color: "#99aabb",
        printed: [{ text: "Title", x: 10, y: 30, size: 20 }],
      },
      A4,
      DARK_PAPER,
    );
    expect(ctx.ops.find((o) => o.op === "stroke")).toMatchObject({
      strokeStyle: nightRule("#99aabb"),
    });
    const plain = fakeContext();
    drawSynthetic(asCanvasContext(plain), { kind: "ruled-wide" }, A4, DARK_PAPER);
    expect(plain.ops.find((o) => o.op === "stroke")).toMatchObject({
      strokeStyle: DARK_PAPER.rule,
    });
    expect(DARK_PAPER.rule).toBe(nightRule(LIGHT_PAPER.rule));
    const printed = ctx.ops.findIndex((o) => o.op === "fillText");
    expect(printed).toBeGreaterThan(-1);
  });

  it("a dark cover keeps its own cloth and the light theme's rules", () => {
    const ctx = fakeContext();
    drawSynthetic(
      asCanvasContext(ctx),
      { kind: "ruled-wide", paperColor: "#1f3a5f" },
      A4,
      DARK_PAPER,
    );
    expect(ctx.ops.find((o) => o.op === "fillRect")).toMatchObject({ fillStyle: "#1f3a5f" });
    expect(ctx.ops.find((o) => o.op === "stroke")).toMatchObject({
      strokeStyle: LIGHT_PAPER.rule,
    });
  });

  it("darkens light cloth, keeping its hue, and keeps dark cloth as it is", () => {
    for (const { id, color } of COVER_COLORS) {
      const look = pageLook({ kind: "cover-plain", paperColor: color }, DARK_PAPER);
      if (!look.night) {
        // Already darker than where the map meets the identity: a night cover.
        expect(look.paper, id).toBe(color);
        expect(lightnessOf(color) ?? 1, id).toBeLessThan(FLIP_POINT);
        continue;
      }
      expect(lightnessOf(look.paper) ?? 1, id).toBeLessThan(lightnessOf(color) ?? 0);
      const hue = (c: string): number => oklchOf(c)?.h ?? 0;
      const gap = Math.abs(hue(look.paper) - hue(color)) % (2 * Math.PI);
      expect(Math.min(gap, 2 * Math.PI - gap), id).toBeLessThan(0.25);
    }
  });
});

describe("planner and music templates", () => {
  const texts = (kind: Ruling) =>
    draw({ kind }).ops.flatMap((o) => (o.op === "fillText" ? [o.text] : []));

  it("todos: one checkbox per ruled row below the header", () => {
    const ops = draw({ kind: "todos" }).ops;
    const boxes = ops.filter((o) => o.op === "rect").length;
    const rows = horizontalYs(ops).length;
    // Every rule but the header's closes a row with a checkbox.
    expect(boxes).toBe(rows - 1);
    expect(boxes).toBeGreaterThan(20);
  });

  it("weekly-planner: seven labelled days", () => {
    expect(texts("weekly-planner")).toEqual(["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"]);
  });

  it("monthly-planner: a seven-column grid under a weekday header", () => {
    const ctx = draw({ kind: "monthly-planner" });
    expect(texts("monthly-planner")).toHaveLength(7);
    expect(new Set(verticalXs(ctx.ops)).size).toBe(8);
    // Title rule, header rule, and six week rows.
    expect(new Set(horizontalYs(ctx.ops)).size).toBe(8);
  });

  it("music: staves of five lines, 12px apart", () => {
    const ys = horizontalYs(draw({ kind: "music" }).ops);
    expect(ys.length % 5).toBe(0);
    expect(ys.length / 5).toBeGreaterThan(5);
    expect(ys[1] - ys[0]).toBe(12);
  });

  it("guitar-tab: staves of six lines, each marked TAB", () => {
    const ctx = draw({ kind: "guitar-tab" });
    const staffCount = horizontalYs(ctx.ops).length / 6;
    expect(Number.isInteger(staffCount)).toBe(true);
    expect(texts("guitar-tab")).toHaveLength(staffCount * 3);
  });

  it("accounting: five ledger columns", () => {
    expect(new Set(verticalXs(draw({ kind: "accounting" }).ops)).size).toBe(6);
  });

  it("title-date: Title and Date labels over their writing rules, then ruled-wide", () => {
    const ctx = draw({ kind: "title-date" });
    expect(texts("title-date")).toEqual(["Title", "Date"]);
    const labels = ctx.ops.filter((o) => o.op === "fillText") as Array<{ x: number; y: number }>;
    // Date sits right of Title, on the same line.
    expect(labels[1].x).toBeGreaterThan(1024 / 2);
    expect(labels[1].y).toBe(labels[0].y);
    const rules = segments(ctx.ops).filter((s) => s.y0 === s.y1);
    const writing = rules.filter((s) => s.y0 === Math.round(80) + 0.5);
    expect(writing).toHaveLength(2);
    const [title, date] = [...writing].sort((a, b) => a.x0 - b.x0);
    // Each rule starts after its label, and the date field is the narrower.
    expect(title.x0).toBeGreaterThan(labels[0].x);
    expect(date.x0).toBeGreaterThan(labels[1].x);
    expect(date.x1 - date.x0).toBeLessThan(title.x1 - title.x0);
    expect(title.x1).toBeLessThan(date.x0);
    // A rule under the header, then the body at the ruled-wide pitch.
    const body = horizontalYs(ctx.ops)
      .filter((y) => y > 80.5)
      .sort((a, b) => a - b);
    expect(pitches(body)).toEqual([40]);
    // The header rule is drawn heavier than the body's.
    expect(ctx.lineWidth).toBe(2);
  });

  it("every template stays inside the page at any paper size", () => {
    const sizes: PageGeometry[] = [
      { width: 1024, height: 1448 },
      { width: 1448, height: 1024 },
      { width: 300, height: 420 },
    ];
    for (const kind of MODEL_RULINGS) {
      for (const g of sizes) {
        const ctx = draw({ kind }, g);
        for (const op of ctx.ops) {
          if (op.op !== "moveTo" && op.op !== "lineTo") continue;
          expect(op.x, kind).toBeGreaterThanOrEqual(0);
          expect(op.x, kind).toBeLessThanOrEqual(g.width + 1);
          expect(op.y, kind).toBeGreaterThanOrEqual(0);
          expect(op.y, kind).toBeLessThanOrEqual(g.height + 1);
        }
        expect(ctx.depth, kind).toBe(0);
      }
    }
  });
});

describe("covers", () => {
  const navy = COVER_COLORS[0].color;
  const strokes = (ops: readonly Op[]) =>
    ops.flatMap((o) => (o.op === "stroke" ? [o.strokeStyle] : []));
  const fullWidthRules = (ops: readonly Op[], width: number) =>
    segments(ops).filter((s) => s.y0 === s.y1 && s.x0 <= 1 && s.x1 >= width - 1);

  it("fill the page with the cover colour, as any paper colour is filled", () => {
    for (const kind of COVER_RULINGS) {
      const ctx = draw({ kind, paperColor: navy });
      expect(
        ctx.ops.find((o) => o.op === "fillRect"),
        kind,
      ).toMatchObject({
        x: 0,
        y: 0,
        w: 1024,
        h: 1448,
        fillStyle: navy,
      });
    }
  });

  it("draw no ruling and no printed labels: a cover is not paper", () => {
    for (const kind of COVER_RULINGS) {
      for (const { color } of COVER_COLORS) {
        const ctx = draw({ kind, paperColor: color });
        expect(
          ctx.ops.some((o) => o.op === "fillText"),
          kind,
        ).toBe(false);
        // Nothing is stroked in the paper theme's rule colour.
        expect(strokes(ctx.ops), kind).not.toContain(LIGHT_PAPER.rule);
        // Only the woven texture runs threads edge to edge.
        if (kind !== "cover-linen") {
          expect(fullWidthRules(ctx.ops, 1024), kind).toEqual([]);
        }
        expect(ctx.depth, kind).toBe(0);
      }
    }
  });

  it("paint every colour from the cover's own palette", () => {
    for (const kind of COVER_RULINGS) {
      const palette = coverPalette(navy);
      const allowed = new Set(Object.values(palette));
      for (const style of strokes(draw({ kind, paperColor: navy }).ops)) {
        expect(allowed.has(style), `${kind}: ${style}`).toBe(true);
      }
    }
  });

  it("classic designs darken toward the edges with a radial vignette from clear to the shade", () => {
    for (const kind of COVER_RULINGS.filter(isClassicCover)) {
      const ctx = draw({ kind, paperColor: navy });
      const gradient = ctx.ops.find((o) => o.op === "gradient") as {
        kind: string;
        stops: Array<{ at: number; color: string }>;
      };
      expect(gradient.kind, kind).toBe("radial");
      expect(gradient.stops[0].color).toMatch(/, 0\)$/);
      expect(gradient.stops.at(-1)?.color).toMatch(/, 0\.32\)$/);
    }
  });

  it("plain: an inset hairline edge and nothing else", () => {
    const ctx = draw({ kind: "cover-plain", paperColor: navy });
    const rects = ctx.ops.filter((o) => o.op === "rect") as Array<{ x: number; w: number }>;
    expect(rects).toHaveLength(1);
    expect(rects[0].x).toBeGreaterThan(0);
    expect(rects[0].x + rects[0].w).toBeLessThan(1024);
    expect(ctx.ops.some((o) => o.op === "arcTo")).toBe(false);
  });

  it("label: a lighter rounded plate in the upper middle, about 60% wide", () => {
    const ctx = draw({ kind: "cover-label", paperColor: navy });
    const plate = coverLayout("cover-label", A4).plate;
    expect(plate).not.toBeNull();
    if (!plate) return;
    expect(plate.w / 1024).toBeCloseTo(0.6);
    expect(plate.y + plate.h / 2).toBeLessThan(1448 / 2);
    const start = ctx.ops.find((o) => o.op === "moveTo" && o.y === plate.y);
    expect(start).toBeDefined();
    expect(ctx.ops.filter((o) => o.op === "arcTo").length).toBe(8);
    expect(ctx.ops).toContainEqual({ op: "fill", fillStyle: coverPalette(navy).label });
  });

  it("band: a darker spine down the left edge with a dashed stitch, dash reset after", () => {
    const ctx = draw({ kind: "cover-band", paperColor: navy });
    const { band } = coverLayout("cover-band", A4);
    expect(band).toBeGreaterThan(0);
    expect(ctx.ops).toContainEqual({
      op: "fillRect",
      x: 0,
      y: 0,
      w: band,
      h: 1448,
      fillStyle: coverPalette(navy).band,
    });
    const dashes = ctx.ops.filter((o) => o.op === "setLineDash") as Array<{ segments: number[] }>;
    expect(dashes[0].segments.length).toBe(2);
    expect(dashes.at(-1)?.segments).toEqual([]);
    const stitch = verticalXs(ctx.ops).filter((x) => x < band);
    expect(stitch).toHaveLength(1);
  });

  it("linen: fine low-contrast threads both ways, identical on every repaint", () => {
    const a = draw({ kind: "cover-linen", paperColor: navy });
    const b = draw({ kind: "cover-linen", paperColor: navy });
    expect(a.ops).toEqual(b.ops);
    expect(verticalXs(a.ops).length).toBeGreaterThan(100);
    expect(horizontalYs(a.ops).length).toBeGreaterThan(100);
    const palette = coverPalette(navy);
    expect(strokes(a.ops)).toEqual([palette.threadLight, palette.threadDark]);
  });

  it("linen threads spread out in a small preview instead of merging into a tint", () => {
    const page = fakeContext();
    drawSynthetic(
      asCanvasContext(page),
      { kind: "cover-linen", paperColor: navy },
      A4,
      LIGHT_PAPER,
    );
    const preview = fakeContext();
    drawSynthetic(
      asCanvasContext(preview),
      { kind: "cover-linen", paperColor: navy },
      A4,
      LIGHT_PAPER,
      8,
    );
    expect(verticalXs(preview.ops).length).toBeLessThan(verticalXs(page.ops).length / 3);
  });

  it("a cover without a readable colour still paints, on the theme's paper", () => {
    for (const kind of COVER_RULINGS) {
      const ctx = draw({ kind });
      expect(ctx.ops.find((o) => o.op === "fillRect")).toMatchObject({ fillStyle: "#ffffff" });
      expect(ctx.depth).toBe(0);
    }
  });
});

describe("deskFor", () => {
  it("keeps the theme's desk while every page stands apart from it", () => {
    expect(deskFor(LIGHT_PAPER, ["#ffffff", "#fbf8ed"])).toBe(LIGHT_PAPER.desk);
    expect(deskFor(LIGHT_PAPER, [])).toBe(LIGHT_PAPER.desk);
    expect(deskFor(DARK_PAPER, [DARK_PAPER.paper])).toBe(DARK_PAPER.desk);
  });

  it("keeps the Light desk under white pages, and under PDFs dark pages keep as they are", () => {
    const light = withDesk(LIGHT_PAPER, LIGHT_DESK);
    expect(deskFor(light, ["#ffffff"])).toBe(LIGHT_DESK);
    const keep = withDesk(paperTheme(true, true), LIGHT_DESK);
    expect(deskFor(keep, ["#ffffff", DARK_PAPER.paper])).toBe(LIGHT_DESK);
    // A page the desk's own colour still moves it, so its edge shows.
    expect(deskFor(light, [LIGHT_DESK])).not.toBe(LIGHT_DESK);
    // The same pair is the same theme; its own desk is the theme itself.
    expect(withDesk(LIGHT_PAPER, LIGHT_DESK)).toBe(light);
    expect(withDesk(LIGHT_PAPER, LIGHT_PAPER.desk)).toBe(LIGHT_PAPER);
    expect(withDesk(LIGHT_PAPER, null)).toBe(LIGHT_PAPER);
  });

  it.each(["#3b3e45", "#26272b", "#45484f", "#0e0f11", "#6b6f79", "#a3a7b0", "#808080"])(
    "moves off a page painted %s, to a desk that shows its edge",
    (paper) => {
      const desk = deskFor(LIGHT_PAPER, [paper]);
      expect(contrastRatio(desk, paper)).toBeGreaterThanOrEqual(DESK_MIN_CONTRAST);
      // Dark pages hold every page as far from the desk as their own paper.
      const floor = contrastRatio(DARK_PAPER.paper, DARK_PAPER.desk);
      expect(contrastRatio(deskFor(DARK_PAPER, [paper]), paper)).toBeGreaterThanOrEqual(floor);
    },
  );

  it("takes the smallest step: a dark page gets a mid-grey desk, not a pale one", () => {
    expect(deskFor(LIGHT_PAPER, ["#26272b"])).toBe("#6b6f79");
    expect(deskFor(LIGHT_PAPER, ["#3b3e45"])).toBe("#0e0f11");
  });

  it("sets apart every page on screen, white and grey together", () => {
    const desk = deskFor(LIGHT_PAPER, ["#ffffff", "#3b3e45"]);
    expect(contrastRatio(desk, "#ffffff")).toBeGreaterThanOrEqual(DESK_MIN_CONTRAST);
    expect(contrastRatio(desk, "#3b3e45")).toBeGreaterThanOrEqual(DESK_MIN_CONTRAST);
  });
});

describe("swatchesNight", () => {
  const dotted = (paperColor: string) => ({
    backdrop: { kind: "dotted" as const, paperColor, color: "#57585b", spacing: 37 },
  });
  it("inverts the swatches for a light page shown dark", () => {
    expect(swatchesNight(dotted("#ffffff"), DARK_PAPER)).toBe(true);
  });
  it("keeps the true colours on a page whose own paper is dark", () => {
    expect(swatchesNight(dotted("#302f30"), DARK_PAPER)).toBe(false);
  });
  it("keeps the true colours by day", () => {
    expect(swatchesNight(dotted("#ffffff"), LIGHT_PAPER)).toBe(false);
  });
  it("follows the theme before a page is shown", () => {
    expect(swatchesNight(undefined, DARK_PAPER)).toBe(true);
    expect(swatchesNight(undefined, LIGHT_PAPER)).toBe(false);
  });
});

describe("isDarkPageSurface", () => {
  it("flags dark covers and dark paper, and leaves light paper and pale covers clear", () => {
    expect(isDarkPageSurface({ kind: "blank" }, LIGHT_PAPER)).toBe(false);
    expect(isDarkPageSurface({ kind: "blank", paperColor: "#fbf8ed" }, LIGHT_PAPER)).toBe(false);
    expect(isDarkPageSurface({ kind: "cover-gradient", paperColor: "#1f3a5f" }, LIGHT_PAPER)).toBe(
      true,
    );
    expect(isDarkPageSurface({ kind: "cover-gradient", paperColor: "#e8e0cf" }, LIGHT_PAPER)).toBe(
      false,
    );
    expect(isDarkPageSurface({ kind: "blank" }, DARK_PAPER)).toBe(true);
  });
});

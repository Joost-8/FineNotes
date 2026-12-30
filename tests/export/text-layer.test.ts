import { describe, expect, it } from "vitest";
import {
  type LayerRun,
  type TextContext,
  linkUrl,
  pageTextLayer,
  visualOrder,
} from "../../src/export/text-layer";
import {
  type ImageElement,
  type Page,
  type Stroke,
  type TableElement,
  type TextBoxElement,
  blankPage,
} from "../../src/model/document";
import { filledTape } from "../../src/model/tape-shape";

/** Every character half the font's size wide. */
const ctx: TextContext = {
  font: "",
  measureText(text: string) {
    const size = Number(/([\d.]+)px/.exec(this.font)?.[1] ?? 0);
    return {
      width: Array.from(text).length * size * 0.5,
      fontBoundingBoxAscent: size * 0.8,
      fontBoundingBoxDescent: size * 0.2,
    } as TextMetrics;
  },
};

const box = (text: string, more: Partial<TextBoxElement> = {}): TextBoxElement => ({
  id: "t",
  x: 100,
  y: 200,
  w: 400,
  text,
  color: "#000000",
  fontSize: 20,
  ...more,
});
const page = (...textBoxes: TextBoxElement[]): Page => ({ ...blankPage("p"), textBoxes });
const note = (more: Partial<ImageElement> & { folded?: true } = {}): ImageElement => {
  const { folded, ...rest } = more;
  const sticky = { color: "#fde68a", ...(folded ? { folded } : {}) };
  return { id: "n", path: "", x: 90, y: 190, w: 300, h: 300, sticky, ...rest } as ImageElement;
};
const tape = (x0: number, x1: number, y: number): Stroke =>
  ({ id: "c", tool: "tape", color: "#e6d3a3", size: 30, pts: [x0, y, 0.5, x1, y, 0.5] }) as Stroke;

const wordsOf = (run: LayerRun): string => run.chars.map((c) => c.text).join("");
const words = (p: Page): string[] => pageTextLayer(p, ctx).runs.map(wordsOf);

describe("linkUrl", () => {
  it("gives web, mail and phone addresses as percent-encoded ASCII", () => {
    expect(linkUrl("https://example.com/упр")).toBe("https://example.com/%D1%83%D0%BF%D1%80");
    expect(linkUrl("www.example.com")).toBe("https://www.example.com/");
    expect(linkUrl("mailto:a@b.nl")).toBe("mailto:a@b.nl");
  });

  it("refuses notes, scripts, files and what is no address", () => {
    for (const target of ["My note", "javascript:alert(1)", "file:///c:/x", "https://"]) {
      expect(linkUrl(target)).toBeNull();
    }
  });
});

describe("visualOrder", () => {
  const seen = (text: string): string =>
    visualOrder(Array.from(text, (c) => ({ text: c })))
      .map((g) => g.text)
      .join("");
  const [a, b, c] = ["\u05d0", "\u05d1", "\u05d2"];

  it("leaves left-to-right text alone", () => {
    expect(seen("Задача 3, a (b)")).toBe("Задача 3, a (b)");
  });

  it("turns a right-to-left stretch round and keeps its numbers", () => {
    expect(seen(`x ${a}${b} ${c} y`)).toBe(`x ${c} ${b}${a} y`);
    expect(seen(`x ${a}${b} 12.5 y`)).toBe(`x 12.5 ${b}${a} y`);
  });

  it("keeps an accent behind its letter", () => {
    const point = "\u05b8";
    expect(seen(`${a}${point}${b}`)).toBe(`${b}${a}${point}`);
  });
});

describe("pageTextLayer", () => {
  it("puts a box's lines on their baselines, at their width", () => {
    const { runs, links } = pageTextLayer(page(box("Задача 3\nab")), ctx);
    expect(runs.map(wordsOf)).toEqual(["Задача 3", "ab"]);
    // Inset 4 and 2; a 25 px line box with 20 px of glyphs in its middle, 16 above the baseline.
    expect(runs[0].toPage).toEqual([1, 0, 0, 1, 104, 220.5]);
    expect(runs[1].toPage).toEqual([1, 0, 0, 1, 104, 245.5]);
    expect(runs[0].size).toBe(20);
    expect(runs[0].chars.reduce((sum, ch) => sum + ch.width, 0)).toBe(80);
    expect(links).toEqual([]);
  });

  it("shows a link as its label and puts its address over just those words", () => {
    const { runs, links } = pageTextLayer(page(box("Do [this](https://a.nl/x) now")), ctx);
    expect(runs.map(wordsOf)).toEqual(["Do this now"]);
    expect(links).toEqual([
      {
        url: "https://a.nl/x",
        corners: [
          { x: 134, y: 202 },
          { x: 174, y: 202 },
          { x: 174, y: 227 },
          { x: 134, y: 227 },
        ],
      },
    ]);
  });

  it("gives a link that wraps one place per line, and a note link none", () => {
    const wrapped = pageTextLayer(page(box("[one two](https://a.nl)", { w: 50 })), ctx);
    expect(wrapped.links.map((l) => l.corners[0].y)).toEqual([202, 227]);
    expect(pageTextLayer(page(box("[[Note|words]]")), ctx).links).toEqual([]);
  });

  it("finds the right words for a link when the box is in capitals or justified", () => {
    const caps = pageTextLayer(page(box("ß [go](https://a.nl)", { caps: true })), ctx);
    expect(caps.runs.map(wordsOf)).toEqual(["SS GO"]);
    expect(caps.links[0].corners[0].x).toBe(134);
    const text = "aa [bb cc](https://a.nl) dd";
    const justified = pageTextLayer(page(box(text, { w: 98, align: "justify" })), ctx);
    expect(justified.runs.map(wordsOf)).toEqual(["aa bb cc", "dd"]);
    // Ninety px wide: 20 px words with 15 px between them, the gap in the link part of it.
    expect(justified.links).toHaveLength(1);
    expect(justified.links[0].corners[0].x).toBe(139);
    expect(justified.links[0].corners[1].x).toBe(194);
  });

  it("turns with the box", () => {
    const { runs, links } = pageTextLayer(
      page(box("[ab](https://a.nl)", { rotation: Math.PI / 2 })),
      ctx,
    );
    const m = runs[0].toPage.map((n) => Math.round(n * 100) / 100);
    expect(m).toEqual([0, 1, -1, 0, 79.5, 204]);
    expect(Math.round(links[0].corners[0].x)).toBe(98);
    expect(Math.round(links[0].corners[1].y)).toBe(224);
  });

  it("reads a Markdown box: headings, numbers and links", () => {
    const text = "# Big\n1. item [x](https://a.nl)";
    const { runs, links } = pageTextLayer(page(box(text, { markdown: true })), ctx);
    expect(runs.map((r) => wordsOf(r).trim())).toEqual(["Big", "1.", "item", "x"]);
    expect(runs[0].size).toBeCloseTo(36.04);
    expect(links.map((l) => l.url)).toEqual(["https://a.nl/"]);
  });

  it("reads tables cell by cell, links in them as the typed text they show", () => {
    const table = {
      id: "tb",
      x: 10,
      y: 10,
      cols: [200, 300],
      rows: [40],
      cells: [["Имя", "[a](https://a.nl)"]],
      color: "#000000",
      size: 1,
      fontSize: 20,
      textColor: "#000000",
    } as unknown as TableElement;
    const layer = pageTextLayer({ ...page(), tables: [table] }, ctx);
    expect(layer.runs.map(wordsOf)).toEqual(["Имя", "[a](https://a.nl)"]);
    expect(layer.links).toEqual([]);
  });

  it("is in reading order, whatever order the boxes were made in", () => {
    const low = box("low", { id: "a", y: 600 });
    const right = box("right", { id: "b", x: 600 });
    expect(words(page(low, right, box("left", { id: "c" })))).toEqual(["left", "right", "low"]);
  });

  it("leaves out what a tape covers, and a covered link", () => {
    const covered = page(box("ab [cd](https://a.nl) ef"));
    covered.strokes = [tape(130, 158, 214)];
    const layer = pageTextLayer(covered, ctx);
    expect(layer.runs.map(wordsOf)).toEqual(["ab ", " ef"]);
    expect(layer.links).toEqual([]);
  });

  it("keeps justified right-to-left words where each is painted, so a tape hides its own", () => {
    // Four two-letter words, 98 wide: three on the first line, the first painted leftmost.
    const [a, b, c, d] = ["\u05d0\u05d1", "\u05d2\u05d3", "\u05d4\u05d5", "\u05d6\u05d7"];
    const text = [a, b, c, d].join(" ");
    const hebrew = page(box(text, { w: 98, align: "justify" }));
    const back = (word: string): string => Array.from(word).reverse().join("");
    expect(words(hebrew)[0]).toBe([a, b, c].map(back).join(" "));
    hebrew.strokes = [tape(100, 126, 214)];
    expect(words(hebrew)[0].trim()).toBe([b, c].map(back).join(" "));
  });

  it("leaves out what stands in the middle of a filled circle, and under two tapes at once", () => {
    const covered = page(box("ab cd ef"));
    const loop: number[] = [];
    for (let i = 0; i <= 24; i++) {
      const t = (i / 24) * 2 * Math.PI;
      loop.push(145 + 90 * Math.cos(t), 214 + 90 * Math.sin(t), 0.5);
    }
    const disc = filledTape("circle", loop, 20);
    expect(disc).not.toBeNull();
    covered.strokes = [{ id: "c", tool: "tape", color: "#e6d3a3", ...disc! } as Stroke];
    expect(words(covered).join("")).toBe("");
    covered.strokes = [tape(90, 200, 214), { ...tape(90, 200, 216), id: "d" }];
    expect(words(covered).join("")).toBe("");
  });

  it("gives no link whose address a tape partly hides", () => {
    const covered = page(box("https://a.nl/answer42"));
    covered.strokes = [tape(234, 320, 214)];
    const layer = pageTextLayer(covered, ctx);
    expect(layer.runs.map(wordsOf)).toEqual(["https://a.nl/"]);
    expect(layer.links).toEqual([]);
  });

  it("leaves out table text under a filled table, or under a note on a higher layer", () => {
    const table = (id: string, more: object = {}): TableElement =>
      ({
        id,
        x: 100,
        y: 200,
        cols: [200],
        rows: [40],
        cells: [[id]],
        color: "#000000",
        size: 1,
        fontSize: 20,
        textColor: "#000000",
        ...more,
      }) as unknown as TableElement;
    const stacked = { ...page(), tables: [table("low"), table("top", { fill: "#ffffff" })] };
    expect(words(stacked)).toEqual(["top"]);
    // A row's tint shows the words under it; a solid row hides them.
    const over = (fill: string): Page => ({
      ...page(),
      tables: [table("low"), table("top", { rowFills: [fill] })],
    });
    expect(words(over("#fcc4194d"))).toEqual(["low", "top"]);
    expect(words(over("#fcc419"))).toEqual(["top"]);
    const layers = [
      { id: "l1", name: "1", at: "a" },
      { id: "l2", name: "2", at: "b" },
    ] as unknown as Page["layers"];
    const board = (on: string): Page => ({
      ...page(),
      layers,
      tables: [table("low", { layer: "l1" })],
      images: [note({ layer: on })],
    });
    expect(words(board("l2"))).toEqual([]);
    expect(words(board("l1"))).toEqual(["low"]);
  });

  it("leaves out what a later filled box covers, not a see-through one or an earlier one", () => {
    const over = (fill: string): TextBoxElement => box("", { id: "o", y: 190, h: 60, fill });
    expect(words(page(box("under"), over("#ffffff")))).toEqual([]);
    expect(words(page(box("under"), over("#ffffff80")))).toEqual(["under"]);
    expect(words(page(over("#ffffff"), box("on top")))).toEqual(["on top"]);
  });

  it("leaves out lines a fixed box cuts off, and text past the page", () => {
    expect(words(page(box("in\nout", { h: 27 })))).toEqual(["in"]);
    expect(words(page(box("gone", { x: 5000 })))).toEqual([]);
  });

  it("keeps a sticky note's text with the note: turned, clipped, hidden when folded", () => {
    const typed = box("note", { onSticky: "n" });
    const flat = { ...page(typed), images: [note()] };
    expect(words(flat)).toEqual(["note"]);
    const turned = { ...page(typed), images: [note({ rotation: Math.PI })] };
    expect(pageTextLayer(turned, ctx).runs[0].toPage[0]).toBeCloseTo(-1);
    expect(words({ ...page(typed), images: [note({ folded: true })] })).toEqual([]);
    expect(words({ ...page(typed), images: [note({ h: 5 })] })).toEqual([]);
  });

  it("writes a tab as the space it is drawn as, and nothing for an empty box", () => {
    expect(words(page(box("a\tb")))).toEqual(["a b"]);
    expect(words(page(box("  \n ")))).toEqual([]);
  });
});

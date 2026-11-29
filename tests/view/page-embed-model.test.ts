import { describe, expect, it } from "vitest";
import {
  BOARD_BLOCK,
  BOARD_CUT_STEP,
  boardDrawingBox,
  boardStartGeometry,
} from "../../src/model/board";
import type { Page } from "../../src/model/document";
import type { PreviewPage } from "../../src/model/preview-pages";
import {
  EMBED_CANVAS_BUDGET,
  EMBED_WIDTH_STEP,
  MAX_EMBED_DEVICE_HEIGHT,
  MAX_EMBED_DEVICE_WIDTH,
  PRINT_DPR,
  PRINT_FALLBACK_WIDTH,
  SharedNotebooks,
  boardEmbedBox,
  regionEmbedPart,
  embedColumn,
  embedInsertion,
  embedPageLabel,
  embedPageLink,
  embedPageNumbers,
  MAX_PREVIEW_PAGES,
  printPaintSize,
  embedPaintSize,
  embedLabel,
  embedTarget,
  embedWidth,
  embeddedPageNumber,
  embedsToRelease,
  pageLinkLabel,
} from "../../src/view/page-embed-model";

describe("embeddedPageNumber", () => {
  it.each([
    ["#page=3", 3],
    ["page=3", 3],
    ["#Page 3", 3],
    ["#p3", 3],
    ["#P12", 12],
    ["  #page = 7 ", 7],
    ["#page=1", 1],
  ])("reads %j as page %i", (subpath, page) => {
    expect(embeddedPageNumber(subpath)).toBe(page);
  });

  it("reads a page past any notebook's end, so the embed can say it is missing", () => {
    expect(embeddedPageNumber("#page=900")).toBe(900);
  });

  it.each([[""], ["#"], ["#Introduction"], ["#^block"], ["#page=0"], ["#page=-2"], ["#page3x"]])(
    "leaves %j to Obsidian",
    (subpath) => {
      expect(embeddedPageNumber(subpath)).toBeNull();
    },
  );
});

describe("embedTarget", () => {
  it("shows page 1 of a notebook embedded whole", () => {
    expect(embedTarget("")).toEqual({ page: 1, whole: true });
    expect(embedTarget("#")).toEqual({ page: 1, whole: true });
    expect(embedTarget("  ")).toEqual({ page: 1, whole: true });
  });

  it("shows the page a subpath names, past the end too", () => {
    expect(embedTarget("#page=1")).toEqual({ page: 1, whole: false });
    expect(embedTarget("#Page 3")).toEqual({ page: 3, whole: false });
    expect(embedTarget("#p40")).toEqual({ page: 40, whole: false });
  });

  it("leaves a block to Obsidian", () => {
    expect(embedTarget("#^block")).toBeNull();
    expect(embedTarget("^block")).toBeNull();
  });

  it("reads any other text as a region's name, decided once the notebook is read", () => {
    expect(embedTarget("#Krebs cycle")).toEqual({ page: 1, whole: false, region: "Krebs cycle" });
    // A heading reads the same way: with no region of its name it goes back to Obsidian.
    expect(embedTarget("#Introduction")).toEqual({ page: 1, whole: false, region: "Introduction" });
    expect(embedTarget("#page=0")).toEqual({ page: 1, whole: false, region: "page=0" });
  });

  it("puts a page before a region named like one", () => {
    for (const subpath of ["#page=3", "#Page 3", "#p3"]) {
      expect(embedTarget(subpath)).toEqual({ page: 3, whole: false });
    }
  });
});

describe("regionEmbedPart", () => {
  const page = (id: string, regions: Page["regions"]): Page => ({
    id,
    kind: "ink",
    geometry: { width: 1000, height: 1400 },
    backdrop: { kind: "blank" },
    strokes: [],
    images: [],
    textBoxes: [],
    ...(regions ? { regions } : {}),
  });
  const pages = [
    page("a", undefined),
    page("b", [{ id: "rg1", name: "Krebs cycle", x: 10, y: 20, w: 300, h: 200 }]),
  ];

  it("finds the region's page and cuts to it, whatever the name's case", () => {
    expect(regionEmbedPart(pages, "krebs  CYCLE")).toEqual({
      page: 2,
      crop: { x: 10, y: 20, width: 300, height: 200 },
    });
  });

  it("finds nothing for a name no region has: the embed goes back to Obsidian", () => {
    expect(regionEmbedPart(pages, "Introduction")).toBeNull();
  });
});

describe("a region embed's label and link", () => {
  const target = { page: 2, whole: false, region: "Krebs cycle" };

  it("reads as the notebook and the region's name", () => {
    expect(embedLabel("Mind map.notebook", target)).toBe("Mind map, Krebs cycle");
    expect(embedPageLabel("Mind map.notebook", target, 2, 1)).toBe("Mind map, Krebs cycle");
  });

  it("opens by its own link, which centres the board on the region", () => {
    expect(embedPageLink("Mind map.notebook#Krebs cycle", target, 2)).toBe(
      "Mind map.notebook#Krebs cycle",
    );
  });
});

describe("embedLabel", () => {
  it("names the whole notebook, or the page", () => {
    expect(embedLabel("Physics.notebook", { page: 1, whole: true })).toBe("Physics");
    expect(embedLabel("Physics.notebook", { page: 3, whole: false })).toBe("Physics, page 3");
  });
});

describe("pageLinkLabel", () => {
  it("names the notebook without its suffix", () => {
    expect(pageLinkLabel("Physics.notebook", 3)).toBe("Physics, page 3");
    expect(pageLinkLabel("Sketch.page", 1)).toBe("Sketch, page 1");
    expect(pageLinkLabel("Plain", 2)).toBe("Plain, page 2");
  });
});

describe("embedWidth", () => {
  it("takes live preview's width attribute first", () => {
    expect(embedWidth("320", "500")).toBe(320);
  });

  it("reads the size syntax from the alt text", () => {
    expect(embedWidth(null, "300")).toBe(300);
    expect(embedWidth(null, "300x200")).toBe(300);
    expect(embedWidth(null, " 250 X 100 ")).toBe(250);
    expect(embedWidth(null, "400x")).toBe(400);
  });

  it("ignores an alias, a zero and nothing", () => {
    expect(embedWidth(null, "Physics, page 3")).toBeNull();
    expect(embedWidth("0", "0")).toBeNull();
    expect(embedWidth(null, null)).toBeNull();
    expect(embedWidth("", "")).toBeNull();
    expect(embedWidth(null, "x200")).toBeNull();
  });
});

describe("embedPaintSize", () => {
  it("rounds the width up to the next step", () => {
    expect(embedPaintSize(700, 1)).toEqual({ cssWidth: 704, dpr: 1 });
    expect(embedPaintSize(EMBED_WIDTH_STEP, 2)).toEqual({ cssWidth: EMBED_WIDTH_STEP, dpr: 2 });
    expect(embedPaintSize(1, 2)).toEqual({ cssWidth: EMBED_WIDTH_STEP, dpr: 2 });
  });

  it("gives the same size for widths within one step, so a resize does not repaint", () => {
    expect(embedPaintSize(641, 2)).toEqual(embedPaintSize(700, 2));
  });

  it("caps the canvas width in device px", () => {
    const size = embedPaintSize(1600, 3);
    expect(size?.cssWidth).toBe(1600);
    expect((size?.cssWidth ?? 0) * (size?.dpr ?? 0)).toBeLessThanOrEqual(MAX_EMBED_DEVICE_WIDTH);
    expect(embedPaintSize(700, 2)).toEqual({ cssWidth: 704, dpr: 2 });
  });

  it("has no size for a box with no width, and a pixel ratio of 1 for a broken one", () => {
    expect(embedPaintSize(0, 2)).toBeNull();
    expect(embedPaintSize(Number.NaN, 2)).toBeNull();
    expect(embedPaintSize(100, 0)).toEqual({ cssWidth: 128, dpr: 1 });
    expect(embedPaintSize(100, Number.POSITIVE_INFINITY)).toEqual({ cssWidth: 128, dpr: 1 });
  });
});

describe("embedsToRelease", () => {
  const mb = 1024 * 1024;

  it("releases nothing under budget", () => {
    const painted = [
      { key: "a", bytes: 10 * mb, visible: false, lastSeen: 1 },
      { key: "b", bytes: 10 * mb, visible: true, lastSeen: 2 },
    ];
    expect(embedsToRelease(painted, EMBED_CANVAS_BUDGET)).toEqual([]);
  });

  it("releases the embeds off screen longest first until the rest fit", () => {
    const painted = [
      { key: "seen-late", bytes: 30 * mb, visible: false, lastSeen: 30 },
      { key: "on-screen", bytes: 30 * mb, visible: true, lastSeen: 40 },
      { key: "seen-early", bytes: 30 * mb, visible: false, lastSeen: 10 },
      { key: "seen-mid", bytes: 30 * mb, visible: false, lastSeen: 20 },
    ];
    expect(embedsToRelease(painted, 64 * mb)).toEqual(["seen-early", "seen-mid"]);
  });

  it("never releases one on screen, even over budget", () => {
    const painted = [
      { key: 1, bytes: 50 * mb, visible: true, lastSeen: 1 },
      { key: 2, bytes: 50 * mb, visible: true, lastSeen: 2 },
      { key: 3, bytes: 5 * mb, visible: false, lastSeen: 3 },
    ];
    expect(embedsToRelease(painted, 64 * mb)).toEqual([3]);
  });
});

describe("SharedNotebooks", () => {
  it("loads a notebook once for every embed of it", async () => {
    const shared = new SharedNotebooks<string>();
    let loads = 0;
    const load = (): Promise<string> => Promise.resolve(`doc${++loads}`);
    const [a, b] = await Promise.all([shared.get("P.md", 1, load), shared.get("P.md", 1, load)]);
    expect(a).toBe("doc1");
    expect(b).toBe("doc1");
    expect(loads).toBe(1);
  });

  it("loads again when the file's version moves, or it was forgotten", async () => {
    const shared = new SharedNotebooks<number>();
    let loads = 0;
    const load = (): Promise<number> => Promise.resolve(++loads);
    expect(await shared.get("P.md", 1, load)).toBe(1);
    expect(await shared.get("P.md", 2, load)).toBe(2);
    expect(await shared.get("P.md", 2, load)).toBe(2);
    expect(shared.forget("P.md")).toBe(true);
    expect(shared.forget("P.md")).toBe(false);
    expect(await shared.get("P.md", 2, load)).toBe(3);
  });

  it("keeps only the most recently asked for", async () => {
    const shared = new SharedNotebooks<string>(2);
    let loads = 0;
    const load = (name: string) => (): Promise<string> => {
      loads++;
      return Promise.resolve(name);
    };
    await shared.get("a", 1, load("a"));
    await shared.get("b", 1, load("b"));
    await shared.get("a", 1, load("a"));
    await shared.get("c", 1, load("c"));
    expect(shared.size).toBe(2);
    expect(loads).toBe(3);
    // "b" was the least recent, so it went; "a" is still held.
    await shared.get("a", 1, load("a"));
    expect(loads).toBe(3);
    await shared.get("b", 1, load("b"));
    expect(loads).toBe(4);
    shared.clear();
    expect(shared.size).toBe(0);
  });

  it("does not keep a load that failed", async () => {
    const shared = new SharedNotebooks<string>();
    await expect(shared.get("P.md", 1, () => Promise.reject(new Error("gone")))).rejects.toThrow(
      "gone",
    );
    // Let the cache's own rejection handler run.
    await Promise.resolve();
    expect(shared.size).toBe(0);
    expect(await shared.get("P.md", 1, () => Promise.resolve("back"))).toBe("back");
  });
});

describe("embedPageNumbers", () => {
  const whole = { page: 1, whole: true };
  /** `n` pages, a chapter every tenth. */
  const book = (n: number): PreviewPage[] =>
    Array.from({ length: n }, (_, i) => (i > 0 && i % 10 === 0 ? { title: `Ch ${i}` } : {}));

  it("shows every page of a notebook embedded whole in a note, however many", () => {
    expect(embedPageNumbers(whole, book(3))).toEqual([1, 2, 3]);
    expect(embedPageNumbers(whole, book(400))).toHaveLength(400);
    expect(embedPageNumbers(whole, [])).toEqual([]);
  });

  it("shows a long notebook's cover and chapters in a hover preview", () => {
    expect(embedPageNumbers(whole, book(5), true)).toEqual([1, 2, 3, 4, 5]);
    expect(embedPageNumbers(whole, book(400), true)).toHaveLength(MAX_PREVIEW_PAGES);
    expect(embedPageNumbers(whole, book(60), true)).toEqual([1, 2, 3, 4, 11, 21, 31, 41, 51]);
  });

  it("shows the one page a subpath names, whether or not the notebook has it", () => {
    expect(embedPageNumbers({ page: 4, whole: false }, book(9))).toEqual([4]);
    expect(embedPageNumbers({ page: 40, whole: false }, book(2), true)).toEqual([40]);
  });

  it("keeps a hover preview scrolled end to end inside the embeds' canvas budget", () => {
    // Obsidian's hover preview is about 450 CSS px wide; an A4 page at 2x.
    const size = embedPaintSize(450, 2);
    if (!size) throw new Error("no size");
    const width = Math.round(size.cssWidth * size.dpr);
    const bytes = width * Math.round(width * Math.SQRT2) * 4;
    expect(MAX_PREVIEW_PAGES * bytes).toBeLessThanOrEqual(EMBED_CANVAS_BUDGET);
    expect((MAX_PREVIEW_PAGES + 3) * bytes).toBeGreaterThan(EMBED_CANVAS_BUDGET);
  });
});

describe("embedPageLink", () => {
  it("opens the page clicked in a notebook embedded whole", () => {
    const whole = { page: 1, whole: true };
    expect(embedPageLink("Physics.notebook", whole, 3)).toBe("Physics.notebook#page=3");
    expect(embedPageLink("Courses/Physics.notebook.md", whole, 1)).toBe(
      "Courses/Physics.notebook.md#page=1",
    );
    expect(embedPageLink("Physics.notebook#", whole, 2)).toBe("Physics.notebook#page=2");
  });

  it("keeps a page embed's own link", () => {
    expect(embedPageLink("Physics.notebook#p3", { page: 3, whole: false }, 3)).toBe(
      "Physics.notebook#p3",
    );
  });
});

describe("embedPageLabel", () => {
  it("names each page of a notebook embedded whole, and the notebook when it has one page", () => {
    const whole = { page: 1, whole: true };
    expect(embedPageLabel("Physics.notebook", whole, 2, 5)).toBe("Physics, page 2");
    expect(embedPageLabel("Physics.notebook", whole, 1, 1)).toBe("Physics");
    expect(embedPageLabel("Physics.notebook", { page: 3, whole: false }, 3, 1)).toBe(
      "Physics, page 3",
    );
  });
});

describe("printPaintSize", () => {
  it("paints at the box's width, sharp for paper", () => {
    expect(printPaintSize(640)).toEqual({ cssWidth: 640, dpr: PRINT_DPR });
  });

  it("falls back to a text column's width when the layout gives none", () => {
    expect(printPaintSize(0).cssWidth).toBeGreaterThanOrEqual(PRINT_FALLBACK_WIDTH);
    expect(printPaintSize(Number.NaN).cssWidth).toBeGreaterThanOrEqual(PRINT_FALLBACK_WIDTH);
  });

  it("stays within the device-px cap", () => {
    const size = printPaintSize(1800);
    expect(size.cssWidth * size.dpr).toBeLessThanOrEqual(MAX_EMBED_DEVICE_WIDTH);
  });
});

describe("embedInsertion", () => {
  it("makes the link an embed", () => {
    expect(embedInsertion("[[Physics.notebook]]", "", "")).toBe("![[Physics.notebook]]");
    expect(embedInsertion("[Physics](Physics.notebook.md)", "", "")).toBe(
      "![Physics](Physics.notebook.md)",
    );
    expect(embedInsertion("![[Physics.notebook]]", "", "")).toBe("![[Physics.notebook]]");
  });

  it("makes it a paragraph of its own when the cursor is inside text", () => {
    expect(embedInsertion("[[A.notebook]]", "Vectors:", "")).toBe("\n\n![[A.notebook]]");
    expect(embedInsertion("[[A.notebook]]", "", " more")).toBe("![[A.notebook]]\n\n");
    expect(embedInsertion("[[A.notebook]]", "a", "b")).toBe("\n\n![[A.notebook]]\n\n");
    expect(embedInsertion("[[A.notebook]]", "   ", "\t")).toBe("![[A.notebook]]");
  });

  it("keeps a blank line from text on the lines around an empty one", () => {
    // An empty line between "Some text" and "### Vectors".
    expect(embedInsertion("[[A.notebook]]", "", "", "Some text", "### Vectors")).toBe(
      "\n![[A.notebook]]\n",
    );
    expect(embedInsertion("[[A.notebook]]", "", "", "", "")).toBe("![[A.notebook]]");
    expect(embedInsertion("[[A.notebook]]", "", "", "Text", "  ")).toBe("\n![[A.notebook]]");
  });

  it("preserves callout and blockquote prefixes without breaking the callout", () => {
    expect(embedInsertion("[[A.notebook]]", "> ", "", "> [!answer]", "")).toBe("![[A.notebook]]");
    expect(embedInsertion("[[A.notebook]]", ">", "", "> [!answer]", "")).toBe(" ![[A.notebook]]");
    expect(embedInsertion("[[A.notebook]]", "> [!answer]", "", "", "")).toBe("\n> ![[A.notebook]]");
    expect(embedInsertion("[[A.notebook]]", "> [!answer]", "", "", "> Existing")).toBe(
      "\n> ![[A.notebook]]\n>",
    );
    expect(embedInsertion("[[A.notebook]]", "> ", "", "> Some text", "")).toBe(
      "\n> ![[A.notebook]]",
    );
    expect(embedInsertion("[[A.notebook]]", "> Some text", "", "> [!answer]", "")).toBe(
      "\n>\n> ![[A.notebook]]",
    );
    expect(embedInsertion("[[A.notebook]]", "> Some ", "text", "", "")).toBe(
      "\n>\n> ![[A.notebook]]\n>\n> ",
    );
    expect(embedInsertion("[[A.notebook]]", "> > Nested", "", "", "")).toBe(
      "\n> >\n> > ![[A.notebook]]",
    );
    // Unquoted text directly below must be separated by a blank line so CommonMark
    // does not pull it into the quote as a lazy continuation.
    expect(embedInsertion("[[A.notebook]]", "> ", "", "> [!answer]", "Outside paragraph")).toBe(
      "![[A.notebook]]\n",
    );
    expect(embedInsertion("[[A.notebook]]", "> [!answer] Custom title", "", "", "")).toBe(
      "\n> ![[A.notebook]]",
    );
    // Nested callout returning to its outer parent must not emit a bare blank line that splits the parent.
    expect(embedInsertion("[[A.notebook]]", "> > Nested", "", "", "> Outer text")).toBe(
      "\n> >\n> > ![[A.notebook]]\n>",
    );
    expect(embedInsertion("[[A.notebook]]", "> > ", "", "> > [!note]", ">")).toBe(
      "![[A.notebook]]",
    );
  });
});

/** A board's one page, as a new board starts: five blocks each way, nothing on it. */
function boardPage(): Page {
  return {
    id: "p1",
    kind: "ink",
    geometry: boardStartGeometry(),
    backdrop: { kind: "dotted" },
    strokes: [],
    images: [],
    textBoxes: [],
  };
}

describe("boardEmbedBox", () => {
  it("cuts a board to its drawing, as its PDF export does", () => {
    const page = boardPage();
    page.strokes.push({
      id: "s1",
      color: "#000000",
      size: 4,
      tool: "pen",
      pts: [2000, 2100, 0.5, 2600, 2400, 0.5],
    });
    const box = boardEmbedBox(page);
    expect(box).toEqual(boardDrawingBox(page));
    // Far smaller than the grown page, and holding the ink with paper round it.
    expect(box.width).toBeLessThan(page.geometry.width / 4);
    expect(box.x).toBeLessThan(2000);
    expect(box.x + box.width).toBeGreaterThan(2600);
    expect(box.y).toBeLessThan(2100);
    expect(box.y + box.height).toBeGreaterThan(2400);
  });

  it("shows an empty board as a strip from its middle, wider than tall, on the paper's grid", () => {
    const page = boardPage();
    const box = boardEmbedBox(page);
    expect(box.width).toBe(BOARD_BLOCK);
    expect(box.height).toBe(BOARD_BLOCK / 2);
    expect(box.x % BOARD_CUT_STEP).toBe(0);
    expect(box.y % BOARD_CUT_STEP).toBe(0);
    // Round the middle of the page.
    expect(Math.abs(box.x + box.width / 2 - page.geometry.width / 2)).toBeLessThanOrEqual(
      BOARD_CUT_STEP,
    );
    expect(Math.abs(box.y + box.height / 2 - page.geometry.height / 2)).toBeLessThanOrEqual(
      BOARD_CUT_STEP,
    );
  });

  it("never cuts past a page smaller than the strip", () => {
    const page = boardPage();
    page.geometry = { width: 600, height: 300 };
    expect(boardEmbedBox(page)).toEqual({ x: 0, y: 0, width: 600, height: 300 });
  });
});

describe("embedPaintSize with a cut's aspect", () => {
  it("lowers the pixel ratio so a tall cut stays within the tallest canvas", () => {
    const size = embedPaintSize(640, 2, 5);
    expect(size?.cssWidth).toBe(640);
    expect((size?.dpr ?? 0) * 640 * 5).toBeCloseTo(MAX_EMBED_DEVICE_HEIGHT);
  });

  it("leaves a wide cut, and a whole page, as they were", () => {
    expect(embedPaintSize(640, 2, 0.5)).toEqual(embedPaintSize(640, 2));
    expect(embedPaintSize(640, 2, 0)).toEqual({ cssWidth: 640, dpr: 2 });
    expect(embedPaintSize(640, 2, Number.NaN)).toEqual({ cssWidth: 640, dpr: 2 });
  });

  it("holds a PDF export's paint to the same height", () => {
    const size = printPaintSize(680, 10);
    expect(size.cssWidth * size.dpr * 10).toBeLessThanOrEqual(MAX_EMBED_DEVICE_HEIGHT + 1e-6);
  });
});

describe("embedColumn", () => {
  it("moves a cursor on a callout header to the line's end", () => {
    expect(embedColumn("> [!note] Title", 0)).toBe(15);
    expect(embedColumn("> [!note] Title", 6)).toBe(15);
  });

  it("moves a cursor inside or before a quote prefix past it", () => {
    expect(embedColumn("> body", 0)).toBe(2);
    expect(embedColumn("> > body", 1)).toBe(4);
    expect(embedColumn("> body", 4)).toBe(4);
  });

  it("leaves a cursor on a plain line where it is", () => {
    expect(embedColumn("plain text", 0)).toBe(0);
    expect(embedColumn("plain text", 5)).toBe(5);
  });

  it("keeps a callout whole when the cursor is at the start of its body", () => {
    const line = "> body";
    const ch = embedColumn(line, 0);
    const before = line.slice(0, ch);
    const after = line.slice(ch);
    const insertion = embedInsertion("[[A]]", before, after, "> [!note] T", "");
    const result = `> [!note] T\n${before}${insertion}${after}`;
    for (const row of result.split("\n")) expect(row.startsWith(">")).toBe(true);
    expect(result).toContain("![[A]]");
    expect(result.endsWith("body")).toBe(true);
  });
});

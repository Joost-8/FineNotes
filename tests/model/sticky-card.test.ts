import { describe, expect, it, vi } from "vitest";
import {
  parseStickyCard,
  clampCardWidth,
  hasCardMarker,
  blankStickyTextBoxes,
  fitCardToPage,
  findSnapColumnForNewCard,
  computeColumnAlignment,
  computeVerticalReflowShifts,
  shouldApplyCardPaste,
  foldedScreenshotHeight,
  drawStickyCardOnCanvas,
  drawLiveStickyCardOnCanvas,
  computeCardFontPx,
  isNativeGroupDragBox,
  looksLikeRichMarkdown,
} from "../../src/view/sticky-cards";

vi.mock("obsidian", () => ({ Platform: {}, Setting: class {}, Notice: class {} }));

function makeMockCanvasCtx() {
  const calls: { op: string; args: unknown[] }[] = [];
  let depth = 0;
  const ctx = {
    font: "",
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    shadowColor: "",
    shadowBlur: 0,
    shadowOffsetY: 0,
    textBaseline: "",
    textAlign: "",
    direction: "ltr",
    save: () => {
      depth++;
      calls.push({ op: "save", args: [] });
    },
    restore: () => {
      depth--;
      calls.push({ op: "restore", args: [] });
    },
    beginPath: () => calls.push({ op: "beginPath", args: [] }),
    roundRect: (...args: unknown[]) => calls.push({ op: "roundRect", args }),
    rect: (...args: unknown[]) => calls.push({ op: "rect", args }),
    clip: () => calls.push({ op: "clip", args: [] }),
    fill: () => calls.push({ op: "fill", args: [] }),
    stroke: () => calls.push({ op: "stroke", args: [] }),
    fillRect: (...args: unknown[]) => calls.push({ op: "fillRect", args }),
    fillText: (...args: unknown[]) => calls.push({ op: "fillText", args }),
    translate: (...args: unknown[]) => calls.push({ op: "translate", args }),
    scale: (...args: unknown[]) => calls.push({ op: "scale", args }),
    rotate: (...args: unknown[]) => calls.push({ op: "rotate", args }),
    measureText: (text: string) => ({ width: text.length * 6 }),
    getDepth: () => depth,
    calls,
  };
  return ctx;
}

describe("Sticky cards", () => {
  it("leaves plain text alone", () => {
    expect(parseStickyCard("Moon")).toBeNull();
    expect(hasCardMarker("Moon")).toBe(false);
  });

  it("preserves titles containing colons", () => {
    const card = parseStickyCard("\u2063**Orbit: Moon**");
    expect(card?.title).toBe("Orbit: Moon");
    expect(card?.blocks).toHaveLength(0);
  });

  it("reads pinned cards with a list", () => {
    const card = parseStickyCard("📌 **Moon**\n- New\n- Full");
    expect(card?.title).toBe("Moon");
    expect(card?.blocks[0]?.type).toBe("ul");
  });

  it("bounds the configured page width", () => {
    expect(clampCardWidth(5)).toBe(130);
    expect(clampCardWidth(800)).toBe(650);
    expect(clampCardWidth(NaN)).toBe(260);
  });

  it("blanks only sticky text boxes without mutating inputs", () => {
    const boxes = [
      { id: "1", text: "\u2063**Card**\nBody" },
      { id: "2", text: "📌 Pinned" },
      { id: "3", text: "Regular note" },
    ];
    const result = blankStickyTextBoxes(boxes);
    expect(result).toEqual([
      { id: "1", text: "" },
      { id: "2", text: "" },
      { id: "3", text: "Regular note" },
    ]);
    expect(boxes[0]?.text).toBe("\u2063**Card**\nBody");
    expect(blankStickyTextBoxes(null)).toEqual([]);
  });

  it("fits cards inside the page margins", () => {
    expect(fitCardToPage(50, 260, 800)).toEqual({ x: 50, width: 260 });
    expect(fitCardToPage(600, 260, 800)).toEqual({ x: 534, width: 260 });
    expect(fitCardToPage(20, 900, 800)).toEqual({ x: 6, width: 788 });
    expect(fitCardToPage(0, 100, 8)).toEqual({ x: 6, width: 0 });
  });

  it("snaps new cards to the closest existing column within tolerance", () => {
    const existing = [
      { x: 100, w: 240 },
      { x: 420, w: 300 },
    ];
    expect(findSnapColumnForNewCard(existing, 125, 260, 800)).toEqual({ x: 100, w: 240 });
    expect(findSnapColumnForNewCard(existing, 250, 260, 800)).toEqual({ x: 250, w: 260 });
    expect(findSnapColumnForNewCard([{ x: 700, w: 200 }], 710, 260, 800)).toEqual({
      x: 594,
      w: 200,
    });
    expect(findSnapColumnForNewCard([{ x: NaN, w: 200 }], 120, 260, 800)).toEqual({
      x: 120,
      w: 260,
    });
  });

  it("aligns columns with two or more cards per page and clamps wide cards", () => {
    const entries = [
      { id: "b", pageId: "p1", x: 140, y: 200, w: 220, pageWidth: 800 },
      { id: "a", pageId: "p1", x: 110, y: 50, w: 200, pageWidth: 800 },
      { id: "solo", pageId: "p1", x: 500, y: 60, w: 200, pageWidth: 800 },
      { id: "p2a", pageId: "p2", x: 700, y: 30, w: 90, pageWidth: 800 },
      { id: "p2b", pageId: "p2", x: 680, y: 120, w: 200, pageWidth: 800 },
    ];
    const aligned = computeColumnAlignment(entries);
    expect(aligned.map(({ entry, x }) => ({ id: entry.id, x }))).toEqual([
      { id: "p2a", x: 700 },
      { id: "p2b", x: 594 },
      { id: "a", x: 110 },
      { id: "b", x: 110 },
    ]);
  });

  it("computes vertical reflow shifts on fold and unfold without disturbing other columns", () => {
    const card = { pageId: "p1", x: 100, y: 100, w: 200 };
    const below = { id: "below", pageId: "p1", x: 120, y: 260, w: 200, h: 80 };
    const side = { id: "side", pageId: "p1", x: 400, y: 260, w: 200, h: 80 };
    const above = { id: "above", pageId: "p1", x: 100, y: 20, w: 200, h: 50 };
    const otherPage = { id: "p2", pageId: "p2", x: 100, y: 260, w: 200, h: 80 };
    const others = [below, side, above, otherPage];

    expect(computeVerticalReflowShifts(card, others, 1.5, 40, 1000, true)).toEqual([]);

    const foldedShifts = computeVerticalReflowShifts(card, others, -120, 30, 1000, true);
    expect(foldedShifts).toEqual([{ other: below, y: 140 }]);

    const unfoldedShifts = computeVerticalReflowShifts(card, others, 120, 150, 350, false);
    expect(unfoldedShifts).toEqual([{ other: below, y: 270 }]);
  });

  it("detects rich markdown and card-level paste triggers", () => {
    expect(looksLikeRichMarkdown("plain sentence")).toBe(false);
    expect(looksLikeRichMarkdown("- single bullet")).toBe(false);
    expect(looksLikeRichMarkdown("**bold**")).toBe(true);
    expect(looksLikeRichMarkdown("*italic*")).toBe(true);
    expect(looksLikeRichMarkdown("`code`")).toBe(true);
    expect(looksLikeRichMarkdown("==highlight==")).toBe(true);
    expect(looksLikeRichMarkdown("1. First item")).toBe(true);
    expect(looksLikeRichMarkdown("Header\n- item")).toBe(true);
    expect(looksLikeRichMarkdown("Intro\n## Heading")).toBe(true);

    expect(shouldApplyCardPaste("   ", "", "", "", true)).toBe(false);
    expect(shouldApplyCardPaste("Quick note", "", "", "", false)).toBe(true);
    expect(shouldApplyCardPaste("📌 **Card**", "Existing", "", "Body", false)).toBe(true);
    expect(shouldApplyCardPaste("# Heading\nBody", "Existing", "", "Body", false)).toBe(true);
    expect(shouldApplyCardPaste("Title\n- bullet", "", "", "Body", true)).toBe(true);
    expect(shouldApplyCardPaste("Title\n- bullet", "Filled", "", "Body", true)).toBe(false);
    expect(shouldApplyCardPaste("plain text", "Filled", "", "Body", false)).toBe(false);
  });

  it("trims folded screenshot height to the folded cards and other content", () => {
    const cards = [{ tb: { y: 100, w: 200 }, rect: { width: 100, height: 15 } }];
    // folded card bottom = 100 + 15 * 200 / 100 = 130; height = 130 - 90 + 10 = 50
    expect(foldedScreenshotHeight(200, 90, 10, undefined, cards)).toBe(50);
    expect(foldedScreenshotHeight(200, 90, 10, 160, cards)).toBe(80);
    expect(foldedScreenshotHeight(40, 90, 10, 160, cards)).toBe(40);
    expect(foldedScreenshotHeight(200, 500, 10, undefined, [])).toBe(1);
  });

  it("draws fallback sticky cards on canvas for folded and expanded states", () => {
    const ctx = makeMockCanvasCtx();
    expect(drawStickyCardOnCanvas(ctx, { x: 0, y: 0, w: 200, text: "plain" }, false)).toBe(false);
    expect(drawStickyCardOnCanvas(ctx, { x: 0, y: 0, w: 0, text: "\u2063**A**" }, false)).toBe(
      false,
    );

    const foldedOk = drawStickyCardOnCanvas(
      ctx,
      { x: 10, y: 20, w: 240, text: "\u2063**Title** (sub)\nBody" },
      true,
      10,
    );
    expect(foldedOk).toBe(true);
    expect(ctx.getDepth()).toBe(0);
    expect(ctx.calls.some((c) => c.op === "fillText" && c.args[0] === "Title")).toBe(true);
    expect(ctx.calls.some((c) => c.op === "fillText" && c.args[0] === "▾")).toBe(true);

    const ctx2 = makeMockCanvasCtx();
    const expandedOk = drawStickyCardOnCanvas(
      ctx2,
      {
        x: 10,
        y: 20,
        w: 180,
        h: 120,
        text: "\u2063**Heading** (gloss)\n**Bold** *em* ==mark== `code`\n- Bullet\n1. First",
      },
      false,
      10,
    );
    expect(expandedOk).toBe(true);
    expect(ctx2.getDepth()).toBe(0);
    expect(ctx2.calls.some((c) => c.op === "fillText" && c.args[0] === "▴")).toBe(true);
  });

  it("draws a live mounted sticky card DOM on canvas", () => {
    const ctx = makeMockCanvasCtx();
    expect(drawLiveStickyCardOnCanvas(ctx, { x: 0, y: 0, w: 200 }, null)).toBe(false);

    const mkRect = (left: number, top: number, width: number, height: number) => ({
      left,
      top,
      right: left + width,
      bottom: top + height,
      width,
      height,
    });
    const baseStyle = {
      backgroundColor: "#ffffff",
      borderTopLeftRadius: "8px",
      borderRadius: "4px",
      borderBottomWidth: "1px",
      borderBottomStyle: "solid",
      borderBottomColor: "#cccccc",
      borderTopWidth: "1px",
      borderTopStyle: "solid",
      borderTopColor: "#cccccc",
      display: "block",
      visibility: "visible",
      opacity: "1",
      fontStyle: "normal",
      fontWeight: "400",
      fontSize: "16px",
      fontFamily: "sans-serif",
      color: "#222222",
      direction: "ltr",
      textOverflow: "clip",
      overflow: "visible",
      whiteSpace: "normal",
      getPropertyValue: () => "#1e5a52",
    };

    const titleEl = {
      parentElement: null as unknown,
      getBoundingClientRect: () => mkRect(15, 22, 40, 16),
      closest: (sel: string) => (sel.includes(".fnsc-title") ? titleEl : null),
    };
    const markEl = {
      parentElement: null as unknown,
      getClientRects: () => [mkRect(15, 50, 30, 14)],
      closest: () => null,
    };
    const listEl = { tagName: "OL", getAttribute: () => "2", children: [] as unknown[] };
    const liEl = {
      tagName: "LI",
      parentElement: listEl,
      getBoundingClientRect: () => mkRect(24, 70, 60, 14),
      closest: () => null,
    };
    listEl.children.push(liEl);
    const arrowGlyph = {
      parentElement: null as unknown,
      getBoundingClientRect: () => mkRect(190, 22, 12, 12),
    };
    const arrowEl = {
      parentElement: null as unknown,
      querySelector: () => arrowGlyph,
      getBoundingClientRect: () => mkRect(188, 20, 16, 16),
    };
    const headEl = {
      parentElement: null as unknown,
      getBoundingClientRect: () => mkRect(10, 20, 200, 24),
    };
    const bodyEl = {
      parentElement: null as unknown,
      getBoundingClientRect: () => mkRect(10, 44, 200, 60),
      contains: (el: unknown) => el === markEl || el === liEl,
    };

    const textNodes = [
      { data: "VeryLongTitleText", parentElement: titleEl },
      { data: "AB", parentElement: liEl },
    ];
    let walkIdx = 0;
    const doc = {
      defaultView: {
        getComputedStyle: (el: unknown) =>
          el === titleEl
            ? {
                ...baseStyle,
                textOverflow: "ellipsis",
                overflow: "hidden",
                whiteSpace: "nowrap",
              }
            : baseStyle,
      },
      createTreeWalker: () => ({
        nextNode: () => textNodes[walkIdx++] ?? null,
      }),
      createRange: () => {
        let start = 0;
        let end = 0;
        return {
          setStart: (_n: unknown, s: number) => {
            start = s;
          },
          setEnd: (_n: unknown, e: number) => {
            end = e;
          },
          getBoundingClientRect: () =>
            mkRect(15, start === 0 && end === 1 ? 70 : 88, (end - start) * 6, 14),
          detach: () => {},
        };
      },
    };
    const card = {
      ownerDocument: doc,
      offsetWidth: 400,
      classList: { contains: (cls: string) => cls === "is-folded" },
      getBoundingClientRect: () => mkRect(10, 20, 200, 100),
      querySelector: (sel: string) => {
        if (sel === ".fnsc-head") return headEl;
        if (sel === ".fnsc-body") return bodyEl;
        if (sel === ".fnsc-arrow") return arrowEl;
        return null;
      },
      querySelectorAll: (sel: string) => {
        if (sel.includes("mark")) return [markEl];
        if (sel === "li") return [liEl];
        return [];
      },
    };
    headEl.parentElement = card;
    bodyEl.parentElement = card;
    titleEl.parentElement = headEl;
    markEl.parentElement = bodyEl;
    arrowEl.parentElement = headEl;
    arrowGlyph.parentElement = arrowEl;

    const ok = drawLiveStickyCardOnCanvas(ctx, { x: 50, y: 60, w: 200 }, card);
    expect(ok).toBe(true);
    expect(ctx.getDepth()).toBe(0);
    expect(ctx.calls.some((c) => c.op === "fillText" && c.args[0] === "2.")).toBe(true);
    expect(ctx.calls.some((c) => c.op === "fillText" && c.args[0] === "\u25b2")).toBe(true);
    expect(ctx.calls.some((c) => c.op === "rotate" && c.args[0] === Math.PI)).toBe(true);
    expect(
      ctx.calls.some(
        (c) => c.op === "fillText" && typeof c.args[0] === "string" && c.args[0].endsWith("\u2026"),
      ),
    ).toBe(true);
  });

  it("computes card font size from page scale or textarea fallback", () => {
    expect(computeCardFontPx({ cardFontSize: 10, pageScale: 1.5, textarea: null })).toBe(15);
    expect(
      computeCardFontPx({
        cardFontSize: 12,
        pageScale: null,
        textarea: { style: { fontSize: "20px", transform: "scale(0.5)" } },
      }),
    ).toBe(10);
  });

  it("detects when a box is actively moved by native group drag", () => {
    const box = { id: "tb1" };
    const surface = {
      groupDrag: {
        lifted: true,
        selection: { pageId: "p1", textBoxes: [box] },
      },
    };
    expect(isNativeGroupDragBox(surface, "p1", box)).toBe(true);
    expect(isNativeGroupDragBox(surface, "p2", box)).toBe(false);
    expect(isNativeGroupDragBox(surface, "p1", { id: "other" })).toBe(false);
    expect(isNativeGroupDragBox({ groupDrag: { lifted: false } }, "p1", box)).toBe(false);
    expect(isNativeGroupDragBox(null, "p1", box)).toBe(false);
  });
});

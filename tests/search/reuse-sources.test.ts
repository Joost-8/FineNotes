import { describe, expect, it, vi } from "vitest";
import type { Page } from "../../src/model/document";
import { collectPageText, fold, foldedOf, searchPages } from "../../src/search/notebook-search";
import { reuseSources } from "../../src/search/reuse-sources";

/** `fold` as it was before its ASCII path (#353), the reference it must match. */
function foldReference(text: string): { text: string; map: number[] } {
  let out = "";
  const map: number[] = [];
  let i = 0;
  for (const ch of text) {
    const folded = ch.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
    for (let k = 0; k < folded.length; k++) map.push(i);
    out += folded;
    i += ch.length;
  }
  return { text: out, map };
}

function pdfPage(n: number, boxes: string[] = []): Page {
  return {
    id: `p${n}`,
    kind: "page",
    geometry: { width: 600, height: 800 },
    backdrop: { kind: "pdf", path: "book.pdf", page: n },
    strokes: [],
    images: [],
    textBoxes: boxes.map((text, i) => ({ id: `p${n}-t${i}`, x: 0, y: 0, w: 100, h: 20, text })),
  } as unknown as Page;
}

describe("fold's ASCII path", () => {
  it("matches the full fold on every ASCII character and on mixed text", () => {
    let ascii = "";
    for (let c = 0; c < 0x80; c++) ascii += String.fromCharCode(c);
    expect(fold(ascii)).toEqual(foldReference(ascii));
    const mixed = "TCP Café ﬁnal İstanbul 😀 x² ÅNGSTRÖM\nRené's  end";
    expect(fold(mixed)).toEqual(foldReference(mixed));
  });

  it("matches on random text of ASCII, accents, ligatures, astral and lone surrogates", () => {
    const chars = [..."aZ09 .\n-éÉüÜßﬁﬂİıøÆ😀𝔸́ς", "\ud800", "\udc00"];
    let seed = 7;
    const next = () => (seed = (seed * 1103515245 + 12345) >>> 0) % chars.length;
    for (let run = 0; run < 200; run++) {
      let text = "";
      for (let k = 0; k < 40; k++) text += chars[next()];
      expect(fold(text)).toEqual(foldReference(text));
    }
  });
});

describe("reuseSources (#353)", () => {
  const pages = [pdfPage(1, ["a note"]), pdfPage(2), pdfPage(3)];
  const printed = new Map([
    ["book.pdf:1", "Chapter 3 Transport Layer"],
    ["book.pdf:2", "TCP congestion control"],
  ]);
  const read = (page: Page) =>
    page.backdrop.kind === "pdf" ? printed.get(`book.pdf:${page.backdrop.page}`) : undefined;

  it("keeps the earlier objects of unchanged text, so nothing is folded again", () => {
    const first = reuseSources(collectPageText(pages, null, null, read), undefined);
    for (const page of first) for (const source of page.sources) foldedOf(source);
    // Page 3's text arrives, as the PDF is read further.
    printed.set("book.pdf:3", "Flow control");
    const made = collectPageText(pages, null, null, read);
    const again = reuseSources(made, first);
    expect(again[0].sources[0]).not.toBe(made[0].sources[0]);
    expect(again[0].sources).toEqual(first[0].sources);
    expect(again[0].sources[0]).toBe(first[0].sources[0]);
    expect(again[0].sources[1]).toBe(first[0].sources[1]);
    expect(again[1].sources[0]).toBe(first[1].sources[0]);
    expect(again[2].sources[0].text).toBe("Flow control");
    const normalize = vi.spyOn(String.prototype, "normalize");
    try {
      expect(searchPages(again, "control").map((hit) => hit.pageIndex)).toEqual([1, 2]);
      expect(normalize).not.toHaveBeenCalled();
    } finally {
      normalize.mockRestore();
    }
  });

  it("takes the new object when a page's text changed", () => {
    const first = collectPageText([pdfPage(1, ["old"])], null, null);
    const next = reuseSources(collectPageText([pdfPage(1, ["new"])], null, null), first);
    expect(next[0].sources[0].text).toBe("new");
    expect(next[0].sources[0]).not.toBe(first[0].sources[0]);
  });

  it("does not take a source of another kind or box with the same text", () => {
    const box = collectPageText([pdfPage(1, ["same"])], null, null);
    const printedOnly = collectPageText([pdfPage(1)], null, null, () => "same");
    const next = reuseSources(printedOnly, box);
    expect(next[0].sources[0].kind).toBe("pdf");
    expect(next[0].sources[0]).toBe(printedOnly[0].sources[0]);
  });

  it("returns the new index as it is without an earlier one", () => {
    const made = collectPageText(pages, null, null, read);
    expect(reuseSources(made, undefined)).toEqual(made);
    expect(reuseSources(made, [])).toEqual(made);
  });
});

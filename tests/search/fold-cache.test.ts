import { describe, expect, it, vi } from "vitest";
import { FoldCache } from "../../src/search/fold-cache";
import { collectPageText, fold, foldedOf } from "../../src/search/notebook-search";
import type { Page } from "../../src/model/document";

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

describe("fold's ASCII path", () => {
  it("matches the full fold on every ASCII character and on mixed text", () => {
    let ascii = "";
    for (let c = 0; c < 0x80; c++) ascii += String.fromCharCode(c);
    expect(fold(ascii)).toEqual(foldReference(ascii));
    const mixed = "TCP Café ﬁnal İstanbul 😀 x² ÅNGSTRÖM\nRené's  end";
    expect(fold(mixed)).toEqual(foldReference(mixed));
  });

  it("matches on random text drawn from ASCII, accents, ligatures and astral characters", () => {
    const pool = "aZ09 .\n-éÉüÜßﬁﬂİıøÆ😀𝔸́ς";
    const chars = [...pool];
    let seed = 7;
    const next = () => (seed = (seed * 1103515245 + 12345) >>> 0) % chars.length;
    for (let run = 0; run < 200; run++) {
      let text = "";
      for (let k = 0; k < 40; k++) text += chars[next()];
      expect(fold(text)).toEqual(foldReference(text));
    }
  });
});

describe("FoldCache", () => {
  it("folds a text once, however many times it is asked for", () => {
    const folder = vi.fn(fold);
    const cache = new FoldCache(folder);
    const first = cache.get("Congestion Control");
    expect(cache.get("Congestion Control")).toBe(first);
    expect(folder).toHaveBeenCalledTimes(1);
    expect(first.text).toBe("congestion control");
  });

  it("lets the least recently used text go once over its limit", () => {
    const folder = vi.fn(fold);
    const cache = new FoldCache(folder, 10);
    cache.get("aaaa");
    cache.get("bbbb");
    cache.get("aaaa"); // used again: bbbb is now the oldest
    cache.get("cccc"); // 12 chars: bbbb goes
    expect(cache.size).toBe(8);
    folder.mockClear();
    cache.get("aaaa");
    cache.get("cccc");
    expect(folder).not.toHaveBeenCalled();
    cache.get("bbbb");
    expect(folder).toHaveBeenCalledTimes(1);
  });

  it("does not keep a text longer than its limit, nor evict for it", () => {
    const cache = new FoldCache(fold, 10);
    cache.get("short");
    expect(cache.get("much longer than ten").text).toBe("much longer than ten");
    expect(cache.size).toBe(5);
  });
});

describe("a rebuilt search index (#353)", () => {
  it("does not fold a page's text again when the index is made again", () => {
    const text = "Chapter 3 Transport Layer: TCP congestion control";
    const pages = [
      {
        id: "p1",
        kind: "page",
        geometry: { width: 600, height: 800 },
        backdrop: { kind: "pdf", path: "book.pdf", page: 1 },
        strokes: [],
        images: [],
        textBoxes: [],
      },
    ] as unknown as Page[];
    const first = collectPageText(pages, null, null, () => text)[0].sources[0];
    const again = collectPageText(pages, null, null, () => text)[0].sources[0];
    expect(again).not.toBe(first);
    // The same folded text and map, not a new fold of it.
    expect(foldedOf(again).map).toBe(foldedOf(first).map);
  });
});

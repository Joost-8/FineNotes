import type { InkDocument, Page, Stroke } from "../../src/model/document";

/** A word 40 wide and 30 tall at (`x`, `y`), of two strokes: `id` and the next. */
export function word(id: string, x: number, y: number): Stroke[] {
  const next = `s${Number(id.slice(1)) + 1}`;
  const line = (name: string, pts: number[]): Stroke => ({
    id: name,
    tool: "pen",
    color: "#111111",
    size: 2,
    pts,
  });
  return [
    line(id, [x, y, 0.5, x + 20, y + 30, 0.5]),
    line(next, [x + 20, y + 30, 0.5, x + 40, y, 0.5]),
  ];
}

export function pageOf(strokes: Stroke[], more: Partial<Page> = {}): Page {
  return {
    id: "p1",
    kind: "ink",
    geometry: { width: 800, height: 1000 },
    backdrop: { kind: "blank" },
    strokes,
    images: [],
    textBoxes: [],
    ...more,
  };
}

export function docOf(...pages: Page[]): InkDocument {
  return {
    version: 1,
    view: { scrollY: 0, width: 800, scale: 1 },
    pages: pages.map((page, i) => ({ ...page, id: `p${i + 1}` })),
  } as InkDocument;
}

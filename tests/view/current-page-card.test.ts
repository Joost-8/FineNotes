import { describe, expect, it, vi } from "vitest";
import type { ResizeImportedPage } from "../../src/model/page-resize";

vi.mock("obsidian", async () => await import("./fake-obsidian"));

const { currentPageHost } = await import("../../src/view/current-page-card");
const { emptyDocument } = await import("../../src/model/document");

const A4 = { width: 1024, height: 1448 };

function notebook() {
  const doc = emptyDocument();
  const [scan] = doc.pages;
  scan.backdrop = { kind: "pdf", path: "Scan.pdf", page: 0 };
  scan.geometry = { width: 4000, height: 5000 };
  doc.pages.push({ ...structuredClone(scan), id: "p2", geometry: { ...A4 } });
  const apply = vi.fn((command: ResizeImportedPage) => command.apply(doc));
  const host = currentPageHost(scan, doc.pages, {
    painter: {} as never,
    deviceScale: () => 1,
    usePressure: false,
    highlighterAlpha: 0.4,
    textHeight: () => 40,
    apply,
  });
  return { doc, scan, host, apply };
}

describe("currentPageHost", () => {
  it("offers the other pages' size and resizes the import to it, keeping it", () => {
    const { scan, host, apply } = notebook();
    expect(host?.otherPages).toEqual(A4);
    host?.onResize(A4);
    expect(apply).toHaveBeenCalledOnce();
    expect(scan.geometry).toEqual(A4);
    expect(scan.backdrop).toMatchObject({ kind: "pdf", path: "Scan.pdf" });
  });

  it("makes no undo step for the size the page has", () => {
    const { host, apply } = notebook();
    host?.onResize({ width: 4000, height: 5000 });
    expect(apply).not.toHaveBeenCalled();
  });

  it("is not there on a page of paper", () => {
    const { doc, scan } = notebook();
    scan.backdrop = { kind: "blank" };
    expect(currentPageHost(scan, doc.pages, {} as never)).toBeUndefined();
  });
});

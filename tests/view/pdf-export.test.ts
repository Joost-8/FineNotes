import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { blankPage, type Page, type Stroke } from "../../src/model/document";
import { SetPageMargin } from "../../src/model/page-margin";
import { LIGHT_PAPER } from "../../src/canvas/backdrop";

vi.mock("obsidian", () => import("./fake-obsidian"));
vi.mock("../../src/canvas/renderer", () => ({
  renderPageThumbnail: vi.fn((canvas: HTMLCanvasElement) => {
    canvas.width = 8;
    canvas.height = 8;
  }),
  hasOverInk: (page: { textBoxes: unknown[] }) => page.textBoxes.length > 0,
}));
const { renderPageThumbnail } = await import("../../src/canvas/renderer");
const { exportPagesToPdf, paintPagePreview, withExportSwitches } =
  await import("../../src/view/pdf-export");
const jpg = readFileSync(new URL("../export/fixtures/white.jpg", import.meta.url));
const png = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNgAAIAAAUAAarVyFEAAAAASUVORK5CYII=",
    "base64",
  ),
);
const sources = {
  pdf: null,
  images: null,
  paper: LIGHT_PAPER,
  usePressure: false,
  highlighterAlpha: 0.3,
  vectorInk: false,
};
const pdfPage = () => ({
  ...blankPage("p1"),
  backdrop: { kind: "pdf" as const, path: "Lecture.pdf", page: 0 },
});
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("createEl", () => ({
    width: 0,
    height: 0,
    getContext: () => ({
      font: "",
      measureText: (text: string) => ({ width: text.length * 8 }),
    }),
    toBlob: (callback: (blob: Blob) => void, mime: string) =>
      callback(new Blob([mime === "image/png" ? png : jpg], { type: mime })),
  }));
});
afterEach(() => vi.unstubAllGlobals());
async function source() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage([600, 800]).drawText("Original PDF text", { font });
  return (await doc.save()).slice().buffer as ArrayBuffer;
}
describe("existing PDF export integration", () => {
  it("composes PDF source with annotation layers alongside ordinary pages", async () => {
    const page = pdfPage();
    page.textBoxes.push({
      id: "t1",
      x: 10,
      y: 10,
      w: 200,
      text: "Notebook text",
      fontSize: 16,
      color: "#000",
    });
    page.strokes = [
      { id: "s1", tool: "highlighter", color: "#ff0", size: 10, pts: [0, 0, 0.5, 50, 50, 0.5] },
      { id: "s2", tool: "pen", color: "#000", size: 3, pts: [0, 0, 0.5, 50, 50, 0.5] },
    ] as Stroke[];
    const readPdf = vi.fn(source);
    const onProgress = vi.fn();
    const bytes = await exportPagesToPdf(
      [page, blankPage("p2")],
      { ...sources, readPdf },
      { title: "Notebook", onProgress },
    );
    const result = await PDFDocument.load(bytes);
    expect(result.getPageCount()).toBe(2);
    expect(readPdf).toHaveBeenCalledWith("Lecture.pdf");
    expect(onProgress.mock.calls).toEqual([
      [0, 2],
      [1, 2],
      [2, 2],
    ]);
    expect(
      vi.mocked(renderPageThumbnail).mock.calls.map((call) => call[5].transparent ?? false),
    ).toEqual([true, true, true, false]);
    expect(
      vi
        .mocked(renderPageThumbnail)
        .mock.calls.map((call) => call[1].strokes.map((stroke) => stroke.id)),
    ).toEqual([[], ["s1"], ["s2"], []]);
  });
  it("writes typed text and its links into every kind of page it exports (#609)", async () => {
    const typed = (page: Page): Page => {
      const text = "Задача [here](https://example.com/)";
      page.textBoxes.push({ id: "t", x: 10, y: 10, w: 400, text, fontSize: 16, color: "#000" });
      return page;
    };
    const layers = [{ id: "l1" }, { id: "l2" }] as Page["layers"];
    const pages = [
      typed(pdfPage()),
      typed(blankPage("p2")),
      typed({ ...blankPage("p3"), layers }),
      blankPage("p4"),
    ];
    const linked = async (more: object): Promise<number[]> => {
      const bytes = await exportPagesToPdf(
        pages,
        { ...sources, readPdf: source, vectorInk: true, ...more },
        { title: "T" },
      );
      const doc = await PDFDocument.load(bytes);
      return doc.getPages().map((page) => page.node.Annots()?.size() ?? 0);
    };
    expect(await linked({})).toEqual([1, 1, 1, 0]);
    expect(await linked({ vectorInk: false })).toEqual([1, 1, 1, 0]);
    expect(await linked({ withoutAnnotations: true })).toEqual([0, 0, 0, 0]);
  });
  it("keeps an unannotated PDF page entirely vector without rasterizing its backdrop", async () => {
    const bytes = await exportPagesToPdf(
      [pdfPage()],
      { ...sources, readPdf: source },
      { title: "PDF" },
    );
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
    expect(renderPageThumbnail).not.toHaveBeenCalled();
  });
  it("leaves the cover tapes out when asked, and keeps them otherwise", async () => {
    const tape: Stroke = {
      id: "t",
      color: "#e6d3a3",
      size: 40,
      tool: "tape",
      pts: [0, 0, 0.5, 9, 0, 0.5],
    };
    const ink: Stroke = {
      id: "i",
      color: "#000000",
      size: 2,
      tool: "pen",
      pts: [0, 0, 0.5, 9, 9, 0.5],
    };
    const page = { ...blankPage("p1"), strokes: [tape, ink] };
    const drawn = (): string[] =>
      (vi.mocked(renderPageThumbnail).mock.calls.at(-1)?.[1] as { strokes: Stroke[] }).strokes.map(
        (s) => s.id,
      );
    await exportPagesToPdf([page], sources, { title: "T" });
    expect(drawn()).toEqual(["t", "i"]);
    await exportPagesToPdf([page], { ...sources, withoutTapes: true }, { title: "T" });
    expect(drawn()).toEqual(["i"]);
    expect(page.strokes).toHaveLength(2);
  });

  it("exports the page alone when annotations are left out (#387)", async () => {
    const ink: Stroke = {
      id: "i",
      color: "#000",
      size: 2,
      tool: "pen",
      pts: [0, 0, 0.5, 9, 9, 0.5],
    };
    const page = {
      ...blankPage("p1"),
      strokes: [ink],
      textBoxes: [{ id: "t1", x: 10, y: 20, w: 200, text: "Note", fontSize: 16 } as never],
    };
    const painted = (): { strokes: Stroke[]; textBoxes: unknown[] } =>
      vi.mocked(renderPageThumbnail).mock.calls.at(-1)?.[1] as never;
    await exportPagesToPdf([page], sources, { title: "T" });
    expect(painted().strokes).toHaveLength(1);
    expect(painted().textBoxes).toHaveLength(1);
    const clean = withExportSwitches(sources, {}, true);
    expect(clean.withoutAnnotations).toBe(true);
    await exportPagesToPdf([page], clean, { title: "T" });
    expect(painted().strokes).toEqual([]);
    expect(painted().textBoxes).toEqual([]);
    expect(page.strokes).toHaveLength(1);
    expect(withExportSwitches(sources, {}).withoutAnnotations).toBe(false);
  });

  it("drops a margin kept for its ink when the ink is left out (#387)", async () => {
    const page = { ...blankPage("p1"), geometry: { width: 1000, height: 1400 } };
    new SetPageMargin([{ page, margin: { left: 200, right: 0, top: 0, bottom: 0 } }]).apply({
      pages: [page],
    } as never);
    page.strokes.push({ id: "m", color: "#000", size: 4, tool: "pen", pts: [50, 100, 0.5] });
    const width = (): number =>
      (vi.mocked(renderPageThumbnail).mock.calls.at(-1)?.[1] as Page).geometry.width;
    const inked = { ...sources, margins: "inked" as const };
    await exportPagesToPdf([page], inked, { title: "T" });
    expect(width()).toBe(1200);
    await exportPagesToPdf([page], { ...inked, withoutAnnotations: true }, { title: "T" });
    expect(width()).toBe(1000);
  });

  it("retains the existing ordinary-page export without needing source PDF access", async () => {
    const bytes = await exportPagesToPdf([blankPage("p1")], sources, { title: "Plain" });
    expect(Buffer.from(bytes.subarray(0, 8)).toString()).toBe("%PDF-1.4");
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });
  it("stops on missing PDF sources rather than exporting a placeholder", async () => {
    await expect(
      exportPagesToPdf(
        [pdfPage()],
        {
          ...sources,
          readPdf: async () => {
            throw new Error("Missing PDF source");
          },
        },
        { title: "Missing" },
      ),
    ).rejects.toThrow("Missing PDF source");
    expect(renderPageThumbnail).not.toHaveBeenCalled();
  });
  it("honors cancellation before rendering and checks after the final page", async () => {
    await expect(
      exportPagesToPdf(
        [pdfPage()],
        { ...sources, readPdf: source },
        { title: "Stop", cancelled: () => true },
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
    let cancelled = false;
    vi.mocked(renderPageThumbnail).mockImplementationOnce((canvas) => {
      canvas.width = canvas.height = 8;
      cancelled = true;
    });
    await expect(
      exportPagesToPdf([blankPage("p1")], sources, { title: "Stop", cancelled: () => cancelled }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
  it("leaves the template out on plain paper, keeping the ink and the page's own furniture", async () => {
    const ruled = {
      ...blankPage("p1"),
      backdrop: { kind: "dotted" as const, paperColor: "#fdf6e3", texture: "fine" as const },
    };
    ruled.strokes = [{ id: "s1", tool: "pen", color: "#000", size: 3, pts: [0, 0, 0.5] }];
    const furniture = vi.fn(() => ({ header: null, number: "1" }) as never);
    await exportPagesToPdf([ruled], { ...sources, plainPaper: true, furniture }, { title: "P" });
    const painted = vi.mocked(renderPageThumbnail).mock.calls[0][1];
    expect(painted.backdrop).toEqual({ kind: "blank", paperColor: "#fdf6e3" });
    expect(painted.strokes.map((s) => s.id)).toEqual(["s1"]);
    // The notebook's page is not changed, and its furniture is asked for by that page.
    expect(ruled.backdrop.kind).toBe("dotted");
    expect(furniture).toHaveBeenCalledWith(ruled);
    // Without it, the template stays.
    vi.mocked(renderPageThumbnail).mockClear();
    await exportPagesToPdf([ruled], sources, { title: "P" });
    expect(vi.mocked(renderPageThumbnail).mock.calls[0][1]).toBe(ruled);
  });
});

describe("PDF export with vector ink", () => {
  const ink: Stroke[] = [
    { id: "s1", tool: "pen", color: "#000000", size: 3, pts: [10, 10, 0.5, 40, 12, 0.5] },
    { id: "h1", tool: "highlighter", color: "#ffff00", size: 12, pts: [10, 30, 0.5, 40, 30, 0.5] },
  ] as Stroke[];
  const parts = (): Array<string | undefined> =>
    vi.mocked(renderPageThumbnail).mock.calls.map((call) => call[5].parts);
  const streamsOf = async (bytes: Uint8Array): Promise<string> => {
    const { decodePDFRawStream, PDFName, PDFRawStream } = await import("pdf-lib");
    const doc = await PDFDocument.load(bytes);
    return doc.context
      .enumerateIndirectObjects()
      .flatMap(([, object]) =>
        object instanceof PDFRawStream &&
        object.dict.get(PDFName.of("Subtype")) !== PDFName.of("Image")
          ? [Buffer.from(decodePDFRawStream(object).decode()).toString("latin1")]
          : [],
      )
      .join("\n");
  };

  it("paints only what lies under the ink, and writes the ink as paths", async () => {
    const page = { ...blankPage("p1"), strokes: ink };
    const bytes = await exportPagesToPdf([page], { ...sources, vectorInk: true }, { title: "V" });
    expect(parts()).toEqual(["under"]);
    const text = await streamsOf(bytes);
    expect(text).toContain("10 10 m");
    expect(text).toContain(" gs");
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });

  it("paints what lies over the ink as a picture of its own, after the ink", async () => {
    const page = { ...blankPage("p1"), strokes: ink };
    page.textBoxes.push({
      id: "t",
      x: 0,
      y: 0,
      w: 100,
      text: "Typed",
      fontSize: 16,
      color: "#000",
    });
    await exportPagesToPdf([page], { ...sources, vectorInk: true }, { title: "V" });
    expect(parts()).toEqual(["under", "over"]);
  });

  it("lays a PDF page's ink over its own content, painting nothing for a page with only ink", async () => {
    const page = { ...pdfPage(), strokes: ink };
    const bytes = await exportPagesToPdf(
      [page],
      { ...sources, vectorInk: true, readPdf: source },
      { title: "V" },
    );
    expect(renderPageThumbnail).not.toHaveBeenCalled();
    const text = await streamsOf(bytes);
    expect(text).toMatch(/EmbeddedPdfPage-\d+ Do/);
    expect(text).toContain("10 10 m");
  });

  it("paints a PDF page's pictures under its ink and its text over it", async () => {
    const page = { ...pdfPage(), strokes: ink };
    page.images.push({ id: "i", path: "a.png", x: 0, y: 0, w: 10, h: 10 } as never);
    page.textBoxes.push({
      id: "t",
      x: 0,
      y: 0,
      w: 100,
      text: "Typed",
      fontSize: 16,
      color: "#000",
    });
    await exportPagesToPdf(
      [page],
      { ...sources, vectorInk: true, readPdf: source },
      { title: "V" },
    );
    expect(parts()).toEqual(["under", "over"]);
  });
});

describe("paintPagePreview exact PDF rendering", () => {
  it("rasterises a PDF page at the exact requested scale and releases it when exactPdf is true", async () => {
    const close = vi.fn();
    const renderExact = vi.fn(async () => ({
      ok: true as const,
      canvas: { width: 100, height: 100, close },
    }));
    const pdf = { renderExact, skipAnnotations: vi.fn() } as never;
    const page = pdfPage();
    const canvas = createEl("canvas");
    await paintPagePreview(
      canvas,
      page,
      { ...sources, pdf },
      page.geometry.width,
      3.5,
      undefined,
      true,
    );
    expect(renderExact).toHaveBeenCalledWith("Lecture.pdf", 0, page.geometry, 3.5);
    expect(close).toHaveBeenCalledTimes(1);
  });
});

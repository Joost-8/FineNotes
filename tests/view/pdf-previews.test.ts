/** `PdfPreviews` (pdf-pages.ts): a PDF's pages drawn small, opened once and let go (#495). */

import { beforeEach, describe, expect, it, vi } from "vitest";

const pdf = vi.hoisted(() => ({ opened: 0, destroyed: 0, drawn: [] as number[], fails: false }));
vi.mock("obsidian", () => ({
  loadPdfJs: async () => ({
    getDocument: () => {
      pdf.opened++;
      if (pdf.fails) return { promise: Promise.reject(new Error("no memory")) };
      return {
        promise: Promise.resolve({
          numPages: 3,
          getPage: async (n: number) => ({
            getViewport: ({ scale }: { scale: number }) => ({
              width: 600 * scale,
              height: 800 * scale,
            }),
            render: () => ({ promise: Promise.resolve().then(() => void pdf.drawn.push(n)) }),
          }),
          destroy: async () => void pdf.destroyed++,
        }),
      };
    },
  }),
}));
vi.mock("../../src/view/pdf-worker", () => ({ pdfAssets: () => ({}) }));
vi.mock("../../src/view/pdf-password", () => ({
  openPdf: (task: { promise: Promise<unknown> }) => task.promise,
}));
const { PdfPreviews } = await import("../../src/view/pdf-pages");

function canvas(devicePixelRatio = 1) {
  return {
    width: 0,
    height: 0,
    ownerDocument: { defaultView: { devicePixelRatio } },
    getContext: () => ({ fillRect: () => undefined }),
  };
}

describe("PdfPreviews", () => {
  beforeEach(() => Object.assign(pdf, { opened: 0, destroyed: 0, drawn: [] }));

  it("opens the PDF once, at the first page drawn, and draws at the screen's sharpness", async () => {
    const previews = new PdfPreviews(new ArrayBuffer(8));
    expect(pdf.opened).toBe(0);
    const sharp = canvas(3);
    await previews.paint(sharp as unknown as HTMLCanvasElement, 1, 120);
    await previews.paint(canvas() as unknown as HTMLCanvasElement, 0, 120);
    expect(pdf.opened).toBe(1);
    expect(pdf.drawn).toEqual([2, 1]);
    expect([sharp.width, sharp.height]).toEqual([240, 320]);
  });

  it("lets the PDF go, and opens it again for the next page", async () => {
    const previews = new PdfPreviews(new ArrayBuffer(8));
    await previews.paint(canvas() as unknown as HTMLCanvasElement, 0, 120);
    previews.release();
    previews.release();
    await vi.waitFor(() => expect(pdf.destroyed).toBe(1));
    await previews.paint(canvas() as unknown as HTMLCanvasElement, 1, 120);
    expect(pdf.opened).toBe(2);
    expect(pdf.drawn).toEqual([1, 2]);
  });

  it("tries again after a PDF that did not open", async () => {
    pdf.fails = true;
    const previews = new PdfPreviews(new ArrayBuffer(8));
    const draw = () => previews.paint(canvas() as unknown as HTMLCanvasElement, 0, 120);
    await expect(draw()).rejects.toThrow("no memory");
    pdf.fails = false;
    await draw();
    expect(pdf.drawn).toEqual([1]);
  });
});

/**
 * `src/import/image-pdf.ts` — a picture wrapped in a one-page PDF: the
 * cross-reference table must point at every object, the page must have the
 * picture's shape, and a JPEG must go in untouched.
 */

import { unzlibSync } from "fflate";
import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import {
  PICTURE_PAGE_WIDTH,
  jpegFitsPdf,
  picturePageSize,
  picturePdf,
  picturesPdf,
  rgbFromRgba,
} from "../../src/import/image-pdf";

const latin1 = (bytes: Uint8Array): string =>
  Array.from(bytes, (b) => String.fromCharCode(b)).join("");

function rgb(width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height * 3);
  for (let i = 0; i < out.length; i++) out[i] = (i * 37) % 256;
  return out;
}

describe("picturePdf", () => {
  it("writes a PDF whose cross-reference table points at each object", () => {
    const pdf = picturePdf({ width: 4, height: 3, data: rgb(4, 3), format: "rgb" });
    const text = latin1(pdf);
    expect(text.startsWith("%PDF-1.4\n")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    const startxref = Number(/startxref\n(\d+)\n%%EOF/.exec(text)?.[1]);
    expect(text.slice(startxref, startxref + 4)).toBe("xref");
    const entries = text.slice(startxref).split("\n").slice(3, 8);
    entries.forEach((entry, i) => {
      const offset = Number(entry.slice(0, 10));
      expect(text.slice(offset, offset + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`);
    });
    expect(text).toContain("/Size 6 /Root 1 0 R");
  });

  it("gives the page the picture's shape, A4 wide", () => {
    const text = latin1(
      picturePdf({ width: 400, height: 200, data: rgb(400, 200), format: "rgb" }),
    );
    const box = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(text);
    expect(Number(box?.[1])).toBeCloseTo(PICTURE_PAGE_WIDTH, 1);
    expect(Number(box?.[2])).toBeCloseTo(PICTURE_PAGE_WIDTH / 2, 1);
  });

  it("deflates raw RGB, and the stream inflates back to the pixels", () => {
    const pixels = rgb(5, 2);
    const pdf = picturePdf({ width: 5, height: 2, data: pixels, format: "rgb" });
    const text = latin1(pdf);
    expect(text).toContain("/Filter /FlateDecode");
    const length = Number(/\/FlateDecode \/Length (\d+)/.exec(text)?.[1]);
    const start = text.indexOf("stream\n", text.indexOf("/FlateDecode")) + "stream\n".length;
    expect(unzlibSync(pdf.slice(start, start + length))).toEqual(pixels);
  });

  it("puts a JPEG in as it is", () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
    const pdf = picturePdf({ width: 10, height: 10, data: jpeg, format: "jpeg" });
    const text = latin1(pdf);
    expect(text).toContain(`/Filter /DCTDecode /Length ${jpeg.length}`);
    const start = text.indexOf("stream\n", text.indexOf("/DCTDecode")) + "stream\n".length;
    expect(pdf.slice(start, start + jpeg.length)).toEqual(jpeg);
  });

  it("asks for smoothing, or a picture shows its pixels when it is enlarged", () => {
    const text = latin1(picturePdf({ width: 4, height: 3, data: rgb(4, 3), format: "rgb" }));
    expect(text).toContain("/Interpolate true");
  });

  it("refuses a picture with no size, or raw pixels of the wrong length", () => {
    expect(() =>
      picturePdf({ width: 0, height: 3, data: new Uint8Array(), format: "rgb" }),
    ).toThrow();
    expect(() => picturePdf({ width: 2.5, height: 3, data: rgb(2, 3), format: "rgb" })).toThrow();
    expect(() => picturePdf({ width: 2, height: 2, data: rgb(2, 1), format: "rgb" })).toThrow();
  });
});

describe("picturesPdf", () => {
  it("holds a page per picture, in order, each in its picture's shape", async () => {
    const sizes = [
      [4, 6],
      [6, 4],
      [5, 5],
    ] as const;
    const bytes = picturesPdf(
      sizes.map(([width, height]) => ({ width, height, data: rgb(width, height), format: "rgb" })),
    );
    const pages = (await PDFDocument.load(bytes)).getPages().map((page) => page.getSize());
    expect(pages).toHaveLength(3);
    pages.forEach((page, i) => {
      const [width, height] = sizes[i];
      expect(page.width).toBeCloseTo(picturePageSize({ width, height }).width, 1);
      expect(page.height).toBeCloseTo(picturePageSize({ width, height }).height, 1);
    });
  });

  it("refuses no pictures", () => {
    expect(() => picturesPdf([])).toThrow();
  });
});

describe("jpegFitsPdf", () => {
  const frame = (marker: number, w: number, h: number, colours = 3, bits = 8): number[] => [
    ...[0xff, marker, 0, 17, bits, h >> 8, h & 255, w >> 8, w & 255, colours],
    ...[1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1],
  ];
  const jfif = [0xff, 0xe0, 0, 6, 1, 2, 3, 4];
  const jpeg = (...parts: number[][]): Uint8Array => new Uint8Array([0xff, 0xd8, ...parts.flat()]);

  it("takes a plain colour JPEG, baseline or progressive", () => {
    expect(jpegFitsPdf(jpeg(jfif, frame(0xc0, 300, 400)), 300, 400)).toBe(true);
    expect(jpegFitsPdf(jpeg(jfif, frame(0xc2, 300, 400)), 300, 400)).toBe(true);
  });

  it("leaves a photo with an EXIF block to the canvas, which turns it upright", () => {
    const exif = [0xff, 0xe1, 0, 8, 0x45, 0x78, 0x69, 0x66, 0, 0];
    expect(jpegFitsPdf(jpeg(exif, frame(0xc0, 300, 400)), 300, 400)).toBe(false);
  });

  it("refuses grey, CMYK, another size, and what is no JPEG or cut short", () => {
    expect(jpegFitsPdf(jpeg(frame(0xc0, 300, 400, 1)), 300, 400)).toBe(false);
    expect(jpegFitsPdf(jpeg(frame(0xc0, 300, 400, 4)), 300, 400)).toBe(false);
    expect(jpegFitsPdf(jpeg(frame(0xc0, 400, 300)), 300, 400)).toBe(false);
    expect(jpegFitsPdf(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), 1, 1)).toBe(false);
    expect(jpegFitsPdf(jpeg(jfif), 300, 400)).toBe(false);
    expect(jpegFitsPdf(jpeg([0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), 300, 400)).toBe(false);
  });
});

describe("rgbFromRgba", () => {
  it("drops alpha, laying see-through pixels on white", () => {
    const rgba = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0, 128]);
    expect(Array.from(rgbFromRgba(rgba))).toEqual([255, 0, 0, 255, 255, 255, 127, 127, 127]);
  });
});

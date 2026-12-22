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
  pixelPicture,
} from "../../src/import/image-pdf";

const latin1 = (bytes: Uint8Array): string =>
  Array.from(bytes, (b) => String.fromCharCode(b)).join("");

/** Coloured, see-through nowhere. */
function rgba(width: number, height: number): Uint8Array {
  return Uint8Array.from({ length: width * height * 4 }, (_, i) =>
    i % 4 === 3 ? 255 : (i * 37) % 256,
  );
}

const pixels = (width: number, height: number) => pixelPicture(width, height, rgba(width, height));

describe("picturePdf", () => {
  it("writes a PDF whose cross-reference table points at each object", () => {
    const pdf = picturePdf(pixels(4, 3));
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
    const text = latin1(picturePdf(pixels(400, 200)));
    const box = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(text);
    expect(Number(box?.[1])).toBeCloseTo(PICTURE_PAGE_WIDTH, 1);
    expect(Number(box?.[2])).toBeCloseTo(PICTURE_PAGE_WIDTH / 2, 1);
  });

  /** The picture's stream in the PDF, inflated. */
  const inflated = (pdf: Uint8Array): number[] => {
    const text = latin1(pdf);
    const length = Number(/\/FlateDecode \/Length (\d+)/.exec(text)?.[1]);
    const start = text.indexOf("stream\n", text.indexOf("/FlateDecode")) + "stream\n".length;
    return Array.from(unzlibSync(pdf.slice(start, start + length)));
  };

  it("deflates pixels, see-through ones laid on white", () => {
    const pdf = picturePdf(
      pixelPicture(3, 1, new Uint8Array([255, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0, 128])),
    );
    expect(latin1(pdf)).toContain("/ColorSpace /DeviceRGB");
    expect(inflated(pdf)).toEqual([255, 0, 0, 255, 255, 255, 127, 127, 127]);
  });

  it("keeps one channel of a picture without colour", () => {
    const pdf = picturePdf(pixelPicture(2, 1, new Uint8Array([0, 0, 0, 255, 200, 200, 200, 255])));
    expect(latin1(pdf)).toContain("/ColorSpace /DeviceGray");
    expect(inflated(pdf)).toEqual([0, 200]);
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
    const text = latin1(picturePdf(pixels(4, 3)));
    expect(text).toContain("/Interpolate true");
  });

  it("refuses a picture with no size, or pixels of the wrong length", () => {
    const data = new Uint8Array();
    expect(() => picturePdf({ width: 0, height: 3, data, format: "rgb" })).toThrow();
    expect(() => picturePdf({ width: 2.5, height: 3, data, format: "rgb" })).toThrow();
    expect(() => pixelPicture(2, 2, rgba(2, 1))).toThrow();
  });
});

describe("picturesPdf", () => {
  it("holds a page per picture, in order, each in its picture's shape", async () => {
    const sizes = [
      [4, 6],
      [6, 4],
      [5, 5],
    ] as const;
    const bytes = picturesPdf(sizes.map(([width, height]) => pixels(width, height)));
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

  /** An EXIF block whose one entry is `tag` = `value`, in either byte order. */
  const exif = (tag: number, value: number, little = false): number[] => {
    const u16 = (n: number) => (little ? [n & 255, n >> 8] : [n >> 8, n & 255]);
    const u32 = (n: number) => (little ? [...u16(n), 0, 0] : [0, 0, ...u16(n)]);
    const mark = little ? 0x49 : 0x4d;
    const tiff = [mark, mark, ...u16(42), ...u32(8), ...u16(1)];
    const entry = [...u16(tag), ...u16(3), ...u32(1), ...u16(value), 0, 0, ...u32(0)];
    const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff, ...entry];
    return [0xff, 0xe1, 0, body.length + 2, ...body];
  };
  const photo = (block: number[]) => jpegFitsPdf(jpeg(block, frame(0xc0, 300, 400)), 300, 400);

  it("leaves a photo its EXIF turns to the canvas, which turns it upright", () => {
    expect(photo(exif(0x0112, 6))).toBe(false);
    expect(photo(exif(0x0112, 6, true))).toBe(false);
  });

  it("takes one whose EXIF says upright, or nothing: Safari's canvas writes that in a scan", () => {
    expect(photo(exif(0x0112, 1))).toBe(true);
    expect(photo(exif(0x0112, 1, true))).toBe(true);
    expect(photo(exif(0xa001, 1))).toBe(true);
  });

  it("refuses an EXIF block that is cut short", () => {
    expect(photo([0xff, 0xe1, 0, 10, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d])).toBe(false);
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

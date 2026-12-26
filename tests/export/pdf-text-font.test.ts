import { readFileSync } from "node:fs";
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  type PDFHexString,
  PDFName,
  type PDFNumber,
  type PDFRawStream,
  type PDFString,
  decodePDFRawStream,
} from "pdf-lib";
import { describe, expect, it } from "vitest";
import { PdfComposer } from "../../src/export/pdf-composer";
import { PdfTextFont, emptyGlyphFont } from "../../src/export/pdf-text-font";
import { POINTS_PER_PAGE_PX } from "../../src/export/pdf-writer";
import type { LayerRun, TextLayer } from "../../src/export/text-layer";

const jpeg = Uint8Array.from(readFileSync(new URL("./fixtures/white.jpg", import.meta.url)));
const W = 1000 * POINTS_PER_PAGE_PX;
const H = 1400 * POINTS_PER_PAGE_PX;

const run = (text: string, more: Partial<LayerRun> = {}): LayerRun => ({
  chars: Array.from(text, (c) => ({ text: c, width: 10 })),
  size: 20,
  toPage: [1, 0, 0, 1, 100, 200],
  ...more,
});

const inflate = (stream: unknown): string =>
  Buffer.from(decodePDFRawStream(stream as PDFRawStream).decode()).toString("latin1");

/** A one-page PDF with `text` over a white picture, read back. */
async function written(text: TextLayer): Promise<PDFDocument> {
  const composer = await PdfComposer.create("Text");
  await composer.addLayered(W, H, [{ jpeg }, { text }]);
  return PDFDocument.load(await composer.save());
}

/** The page's last content stream, and its only font. */
function textOf(doc: PDFDocument): { ops: string; font: PDFDict } {
  const { node } = doc.getPage(0);
  const streams = (node.Contents() as PDFArray).asArray();
  const fonts = node.Resources()?.lookup(PDFName.of("Font"), PDFDict);
  const [name] = fonts?.keys() ?? [];
  return {
    ops: inflate(doc.context.lookup(streams[streams.length - 1])),
    font: fonts?.lookup(name, PDFDict) as PDFDict,
  };
}

/** What a reader makes of the text shown: each code through /ToUnicode. */
function copied(ops: string, font: PDFDict): string[] {
  const cmap = inflate(font.lookup(PDFName.of("ToUnicode")));
  const chars = new Map<string, string>();
  for (const [, code, hex] of cmap.matchAll(/^<(\w{4})> <((?:\w{4})+)>$/gm)) {
    const units = hex.match(/\w{4}/g) ?? [];
    chars.set(code, String.fromCharCode(...units.map((u) => Number.parseInt(u, 16))));
  }
  return [...ops.matchAll(/<(\w*)> Tj/g)].map(([, hex]) =>
    (hex.match(/\w{4}/g) ?? []).map((code) => chars.get(code)).join(""),
  );
}

/** How many Type 0 fonts the document holds. */
function textFonts(doc: PDFDocument): number {
  const type0 = PDFName.of("Type0");
  return doc.context
    .enumerateIndirectObjects()
    .filter(([, o]) => o instanceof PDFDict && o.get(PDFName.of("Subtype")) === type0).length;
}

describe("the empty font", () => {
  it("is a well-formed TrueType file: every table inside it, the whole adding up", () => {
    const file = emptyGlyphFont();
    const view = new DataView(file.buffer);
    const tags: string[] = [];
    for (let i = 0; i < view.getUint16(4); i++) {
      const at = 12 + i * 16;
      tags.push(String.fromCharCode(...file.slice(at, at + 4)));
      expect(view.getUint32(at + 8) % 4).toBe(0);
      expect(view.getUint32(at + 8) + view.getUint32(at + 12)).toBeLessThanOrEqual(file.length);
    }
    expect(tags).toEqual(["glyf", "head", "hhea", "hmtx", "loca", "maxp"]);
    let sum = 0;
    for (let i = 0; i < file.length; i += 4) sum = (sum + view.getUint32(i)) >>> 0;
    expect(sum).toBe(0xb1b0afba);
  });
});

describe("PdfTextFont", () => {
  it("gives a character one code per width", async () => {
    const font = new PdfTextFont((await PDFDocument.create()).context);
    const a = font.encode([{ text: "a", width: 0.5 }]);
    expect(a).toEqual({ hex: "<0001>", width: 0.5 });
    expect(font.encode([{ text: "a", width: 0.501 }]).hex).toBe("<0001>");
    expect(font.encode([{ text: "a", width: 0.6 }]).hex).toBe("<0002>");
  });
});

describe("unseen text in a PDF", () => {
  it("is copied as typed in any script, and never painted", async () => {
    const texts = ["Problem 3", "Задача 3", "日本語 😀"];
    const { ops, font } = textOf(await written({ runs: texts.map((t) => run(t)), links: [] }));
    expect(copied(ops, font)).toEqual(texts);
    expect(ops).toContain("3 Tr");
    expect(ops).not.toMatch(/\b[012] Tr/);
  });

  it("stands where the words are painted, as wide as they are", async () => {
    // 10.03 px of 20 is 501.5 units, kept as 500: the run is stretched by the rest.
    const chars = Array.from("ab", (text) => ({ text, width: 10.03 }));
    const { ops, font } = textOf(await written({ runs: [run("", { chars })], links: [] }));
    const x = Number((100 * POINTS_PER_PAGE_PX).toFixed(5));
    const y = Number((H - 200 * POINTS_PER_PAGE_PX).toFixed(5));
    expect(ops).toContain(`1 0 0 1 ${x} ${y} Tm`);
    expect(ops).toContain("100.3 Tz");
    const descendant = (font.lookup(PDFName.of("DescendantFonts")) as PDFArray).lookup(0, PDFDict);
    const widths = (descendant.lookup(PDFName.of("W")) as PDFArray).lookup(1, PDFArray);
    expect(widths.asArray().map((n) => (n as PDFNumber).asNumber())).toEqual([500, 500]);
  });

  it("turns with a turned box", async () => {
    const quarter = run("a", { toPage: [0, 1, -1, 0, 0, 1400] });
    const { ops } = textOf(await written({ runs: [quarter], links: [] }));
    // Clockwise on the page: the letters run down it.
    expect(ops).toContain("0 -1 1 0 0 0 Tm");
  });

  it("shares one font between the pages, and has none without text", async () => {
    const composer = await PdfComposer.create("Two");
    const text = { runs: [run("a")], links: [] };
    await composer.addLayered(W, H, [{ jpeg }, { text }]);
    await composer.addImage(
      { jpeg, pixelWidth: 8, pixelHeight: 8, widthPt: W, heightPt: H },
      { runs: [run("b")], links: [] },
    );
    const doc = await PDFDocument.load(await composer.save());
    expect(textFonts(doc)).toBe(1);
    const bare = await PdfComposer.create("None");
    await bare.addLayered(W, H, [{ jpeg }]);
    const none = await PDFDocument.load(await bare.save());
    expect(textFonts(none)).toBe(0);
  });

  it("puts a link annotation over its words, with corners of its own when turned", async () => {
    const at = (points: number[][]): Array<{ x: number; y: number }> =>
      points.map(([x, y]) => ({ x, y }));
    const upright = at([
      [100, 200],
      [300, 200],
      [300, 225],
      [100, 225],
    ]);
    const turned = at([
      [100, 200],
      [200, 300],
      [180, 320],
      [80, 220],
    ]);
    const doc = await written({
      runs: [run("a")],
      links: [
        { url: "https://a.nl/x(1)", corners: upright },
        { url: "https://b.nl/", corners: turned },
      ],
    });
    const annots = doc.getPage(0).node.Annots() as PDFArray;
    const links = [0, 1].map((i) => annots.lookup(i, PDFDict));
    const numbers = (link: PDFDict, key: string): number[] =>
      link
        .lookup(PDFName.of(key), PDFArray)
        .asArray()
        .map((n) => Math.round((n as PDFNumber).asNumber() / POINTS_PER_PAGE_PX));
    const uri = (link: PDFDict): string => {
      const value = link.lookup(PDFName.of("A"), PDFDict).lookup(PDFName.of("URI"));
      return (value as PDFString | PDFHexString).decodeText();
    };
    expect(links.map(uri)).toEqual(["https://a.nl/x(1)", "https://b.nl/"]);
    expect(numbers(links[0], "Rect")).toEqual([100, 1175, 300, 1200]);
    expect(links[0].has(PDFName.of("QuadPoints"))).toBe(false);
    expect(numbers(links[1], "Rect")).toEqual([80, 1080, 200, 1200]);
    // Top left, top right, bottom left, bottom right.
    expect(numbers(links[1], "QuadPoints")).toEqual([100, 1200, 200, 1100, 80, 1180, 180, 1080]);
  });
});

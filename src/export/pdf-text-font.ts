/**
 * The font of an exported PDF's invisible text (`./text-layer`): one empty
 * glyph, so any script can be written without shipping a real font (the
 * standard PDF fonts have no Cyrillic, Greek or CJK). It is the way OCR
 * software puts text over a scan.
 *
 * Every pair of a character and its width gets a code of its own; the
 * font's /W table says how wide each is and its /ToUnicode which character
 * it stands for, so a reader's selection follows the painted words and what
 * is copied is the text as typed.
 */

import { type PDFContext, PDFHexString, type PDFRef } from "pdf-lib";

/** Units per em of the font and of /W. */
const EM = 1000;
/** How finely widths are kept, units: the coarser, the more characters share a code. */
const WIDTH_STEP = 5;
/** Codes are two bytes, and 0 is no character. */
const MAX_CODES = 0xffff;
/** The font box's top and bottom, units: how high a selection stands. */
const ASCENT = 800;
const DESCENT = -200;

const NAME = "FineNotesText";

const u16 = (n: number): number[] => [(n >> 8) & 0xff, n & 0xff];
const u32 = (n: number): number[] => [...u16(n >>> 16), ...u16(n & 0xffff)];
const zeros = (n: number): number[] => new Array<number>(n).fill(0);

/** A TrueType checksum: the bytes' 32-bit words added up. */
function checksum(bytes: readonly number[]): number {
  let sum = 0;
  bytes.forEach((byte, i) => {
    sum = (sum + byte * 2 ** (8 * (3 - (i % 4)))) >>> 0;
  });
  return sum;
}

/** The smallest TrueType font a PDF may embed: `.notdef` and one glyph, both empty. */
export function emptyGlyphFont(): Uint8Array {
  const version = u32(0x00010000);
  const tables: Array<[string, number[]]> = [
    ["glyf", [0]],
    [
      "head",
      [
        ...version,
        ...version,
        ...zeros(4), // the whole file's checksum, set below
        ...u32(0x5f0f3cf5),
        ...u16(0),
        ...u16(EM),
        ...zeros(16), // created, modified
        ...u16(0),
        ...u16(DESCENT),
        ...u16(EM),
        ...u16(ASCENT),
        ...u16(0),
        ...u16(8),
        ...u16(2),
        ...zeros(4), // short offsets in `loca`
      ],
    ],
    [
      "hhea",
      [
        ...version,
        ...u16(ASCENT),
        ...u16(DESCENT),
        ...u16(0),
        ...u16(EM / 2),
        ...zeros(22),
        ...u16(1), // one width, which both glyphs have
      ],
    ],
    ["hmtx", [...u16(EM / 2), ...zeros(4)]],
    ["loca", zeros(6)],
    ["maxp", [...version, ...u16(2), ...zeros(8), ...u16(1), ...zeros(16)]],
  ];
  const head = [...version, ...u16(tables.length), ...u16(64), ...u16(2), ...u16(32)];
  const body: number[] = [];
  const start = head.length + tables.length * 16;
  let headAt = 0;
  for (const [tag, bytes] of tables) {
    const at = start + body.length;
    if (tag === "head") headAt = at;
    head.push(...Array.from(tag, (c) => c.charCodeAt(0)));
    head.push(...u32(checksum(bytes)), ...u32(at), ...u32(bytes.length));
    body.push(...bytes);
    while (body.length % 4 !== 0) body.push(0);
  }
  const file = [...head, ...body];
  file.splice(headAt + 8, 4, ...u32((0xb1b0afba - checksum(file)) >>> 0));
  return Uint8Array.from(file);
}

const hex4 = (n: number): string => n.toString(16).toUpperCase().padStart(4, "0");

/** `text` as UTF-16BE hex. */
function utf16(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) out += hex4(text.charCodeAt(i));
  return out;
}

/** One document's invisible font: hands out codes while pages are written, then writes itself. */
export class PdfTextFont {
  /** The font's own object, to be named in a page's resources. */
  readonly ref: PDFRef;
  private readonly codes = new Map<string, number>();
  private readonly chars: Array<{ text: string; width: number }> = [];

  constructor(private readonly context: PDFContext) {
    this.ref = context.nextRef();
  }

  /**
   * `chars` (widths in ems) as a PDF string, and how wide the font makes
   * them, ems. A document with more codes than a font can hold leaves the
   * characters past that out.
   */
  encode(chars: ReadonlyArray<{ text: string; width: number }>): { hex: string; width: number } {
    let hex = "";
    let total = 0;
    for (const { text, width } of chars) {
      const units = Math.max(0, Math.round((width * EM) / WIDTH_STEP) * WIDTH_STEP);
      const key = `${units} ${text}`;
      let code = this.codes.get(key);
      if (code === undefined) {
        if (this.chars.length >= MAX_CODES) continue;
        this.chars.push({ text, width: units });
        code = this.chars.length;
        this.codes.set(key, code);
      }
      hex += hex4(code);
      total += units;
    }
    return { hex: `<${hex}>`, width: total / EM };
  }

  /** Write the font's objects, once every page is. */
  finish(): void {
    const { context } = this;
    const file = emptyGlyphFont();
    const descriptor = context.register(
      context.obj({
        Type: "FontDescriptor",
        FontName: NAME,
        Flags: 4,
        FontBBox: [0, DESCENT, EM, ASCENT],
        ItalicAngle: 0,
        Ascent: ASCENT,
        Descent: DESCENT,
        CapHeight: ASCENT,
        StemV: 80,
        FontFile2: context.register(context.flateStream(file, { Length1: file.length })),
      }),
    );
    // Every code draws the one empty glyph.
    const glyphs = new Uint8Array((this.chars.length + 1) * 2);
    for (let i = 3; i < glyphs.length; i += 2) glyphs[i] = 1;
    const descendant = context.register(
      context.obj({
        Type: "Font",
        Subtype: "CIDFontType2",
        BaseFont: NAME,
        // "Adobe" and "Identity", as plain bytes.
        CIDSystemInfo: {
          Registry: PDFHexString.of("41646F6265"),
          Ordering: PDFHexString.of("4964656E74697479"),
          Supplement: 0,
        },
        FontDescriptor: descriptor,
        DW: EM / 2,
        W: [1, this.chars.map((c) => c.width)],
        CIDToGIDMap: context.register(context.flateStream(glyphs)),
      }),
    );
    context.assign(
      this.ref,
      context.obj({
        Type: "Font",
        Subtype: "Type0",
        BaseFont: NAME,
        Encoding: "Identity-H",
        DescendantFonts: [descendant],
        ToUnicode: context.register(context.flateStream(this.toUnicode())),
      }),
    );
  }

  /** The CMap from codes to the characters they stand for. */
  private toUnicode(): string {
    const lines = [
      "/CIDInit /ProcSet findresource begin",
      "12 dict begin",
      "begincmap",
      "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
      "/CMapName /Adobe-Identity-UCS def",
      "/CMapType 2 def",
      "1 begincodespacerange",
      "<0000> <FFFF>",
      "endcodespacerange",
    ];
    // At most 100 entries a block, by the CMap format.
    for (let i = 0; i < this.chars.length; i += 100) {
      const part = this.chars.slice(i, i + 100);
      lines.push(`${part.length} beginbfchar`);
      part.forEach((c, j) => lines.push(`<${hex4(i + j + 1)}> <${utf16(c.text)}>`));
      lines.push("endbfchar");
    }
    lines.push("endcmap", "CMapName currentdict /CMap defineresource pop", "end", "end");
    return lines.join("\n");
  }
}

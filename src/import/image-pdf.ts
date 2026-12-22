/**
 * Pictures as a PDF, a page each, so a picture that is a page's paper (one
 * imported into My templates, a scan: FineNotes#443) is a PDF like every
 * other: drawn, thumbnailed and exported by the same PDF backdrop code, with
 * nothing new for a page to know about.
 *
 * A picture fills its page edge to edge. A JPEG goes in as it is
 * (`DCTDecode`, no re-encoding); anything else arrives as raw RGB from a
 * canvas and is deflated (`FlateDecode`).
 *
 * `/Interpolate true` has pdf.js smooth a picture drawn larger than its
 * pixels (a small one, or any when zoomed in) instead of showing squares.
 *
 * Pure: no DOM, no Obsidian.
 */

import { zlibSync } from "fflate";

export interface PdfPicture {
  /** Pixels across and down. */
  width: number;
  height: number;
  /** A JPEG file's bytes, or raw RGB rows (3 bytes a pixel, top row first). */
  data: Uint8Array;
  format: "jpeg" | "rgb";
}

/** The page's width in PDF points (A4's); its height follows the picture. */
export const PICTURE_PAGE_WIDTH = 595.28;

function points(value: number): string {
  return String(Math.round(value * 100) / 100);
}

/** The size of the PDF page {@link picturesPdf} makes for a picture, in PDF points. */
export function picturePageSize(picture: { width: number; height: number }): {
  width: number;
  height: number;
} {
  return {
    width: PICTURE_PAGE_WIDTH,
    height: (PICTURE_PAGE_WIDTH * picture.height) / picture.width,
  };
}

/** A one-page PDF showing `picture` over the whole page. */
export function picturePdf(picture: PdfPicture): Uint8Array {
  return picturesPdf([picture]);
}

/** A PDF with a page for each of `pictures`, in order, each filling its page. */
export function picturesPdf(pictures: readonly PdfPicture[]): Uint8Array {
  if (pictures.length === 0) throw new Error("A PDF needs a picture.");
  for (const { width, height, format, data } of pictures) {
    if (!(width > 0) || !(height > 0) || !Number.isInteger(width) || !Number.isInteger(height)) {
      throw new Error("A picture needs a whole, positive width and height.");
    }
    if (format === "rgb" && data.length !== width * height * 3) {
      throw new Error("Raw RGB must hold three bytes for every pixel.");
    }
  }

  const text = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let length = 0;
  const push = (part: string | Uint8Array): void => {
    const bytes = typeof part === "string" ? text.encode(part) : part;
    chunks.push(bytes);
    length += bytes.length;
  };
  const offsets: number[] = [];
  const object = (body: string | Array<string | Uint8Array>): void => {
    offsets.push(length);
    push(`${offsets.length} 0 obj\n`);
    for (const part of typeof body === "string" ? [body] : body) push(part);
    push("\nendobj\n");
  };

  // The header's second line marks the file as binary, as the spec advises.
  push("%PDF-1.4\n%");
  push(new Uint8Array([0xe2, 0xe3, 0xcf, 0xd3]));
  push("\n");
  object("<< /Type /Catalog /Pages 2 0 R >>");
  // Three objects a page, from number 3: the page, what it draws, the picture.
  const kids = pictures.map((_, i) => `${3 + i * 3} 0 R`).join(" ");
  object(`<< /Type /Pages /Kids [${kids}] /Count ${pictures.length} >>`);
  pictures.forEach((picture, i) => {
    const { width, height } = picture;
    const page = picturePageSize(picture);
    const size = `${points(page.width)} ${points(page.height)}`;
    const jpeg = picture.format === "jpeg";
    const image = jpeg ? picture.data : zlibSync(picture.data, { level: 6 });
    const content = `q ${points(page.width)} 0 0 ${points(page.height)} 0 0 cm /Im0 Do Q`;
    const first = 3 + i * 3;
    object(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${size}] ` +
        `/Resources << /XObject << /Im0 ${first + 2} 0 R >> >> /Contents ${first + 1} 0 R >>`,
    );
    object([`<< /Length ${text.encode(content).length} >>\nstream\n`, content, "\nendstream"]);
    object([
      `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Interpolate true /Filter /${jpeg ? "DCTDecode" : "FlateDecode"} ` +
        `/Length ${image.length} >>\nstream\n`,
      image,
      "\nendstream",
    ]);
  });

  const xref = length;
  push(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`);
  for (const offset of offsets) push(`${String(offset).padStart(10, "0")} 00000 n \n`);
  push(`trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const out = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

/**
 * Whether a JPEG file can go into a PDF as it is: three colours, 8 bits, the
 * `width` by `height` it is shown at, and no turn asked for by its EXIF tag
 * (a PDF draws the stored pixels and knows no such tag). Anything not
 * understood is a no.
 */
export function jpegFitsPdf(bytes: Uint8Array, width: number, height: number): boolean {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return false;
  const u16 = (i: number): number => (bytes[i] << 8) | bytes[i + 1];
  for (let at = 2; at + 9 < bytes.length;) {
    if (bytes[at] !== 0xff) return false;
    const marker = bytes[at + 1];
    if (marker === 0xff) {
      at++; // A fill byte before the marker.
      continue;
    }
    // An EXIF block may turn the picture: let a canvas apply it.
    if (marker === 0xe1 && bytes[at + 4] === 0x45 && bytes[at + 5] === 0x78) return false;
    // Baseline, extended and progressive frames; the others are rare and not for a PDF.
    if (marker >= 0xc0 && marker <= 0xc2) {
      return (
        bytes[at + 4] === 8 &&
        u16(at + 5) === height &&
        u16(at + 7) === width &&
        bytes[at + 9] === 3
      );
    }
    if (marker === 0xda || marker === 0xd9) return false;
    at += 2 + u16(at + 2);
  }
  return false;
}

/** Raw RGB from RGBA pixels (a canvas's `getImageData`), laid on white where see-through. */
export function rgbFromRgba(rgba: Uint8ClampedArray | Uint8Array): Uint8Array {
  const pixels = Math.floor(rgba.length / 4);
  const out = new Uint8Array(pixels * 3);
  for (let i = 0; i < pixels; i++) {
    const a = rgba[i * 4 + 3] / 255;
    for (let c = 0; c < 3; c++) {
      out[i * 3 + c] = Math.round(rgba[i * 4 + c] * a + 255 * (1 - a));
    }
  }
  return out;
}

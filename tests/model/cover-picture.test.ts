/**
 * `src/model/cover-picture.ts` — a picture as a notebook's cover: the
 * reference the cover backdrop keeps, how it is read back, what an older
 * FineNotes makes of it, and the `object-fit: cover` crop it is drawn with.
 */

import { describe, expect, it } from "vitest";
import {
  coverDecodeLongSide,
  coverFitSource,
  coverPictureOf,
  pageShowsPicture,
  readCoverPicture,
  withCoverPicture,
} from "../../src/model/cover-picture";
import { type InkDocument, type SyntheticBackdrop, emptyDocument } from "../../src/model/document";
import { decodeDocument, encodeDocument } from "../../src/model/serialize";
import { inflateFromBase64 } from "../../src/model/compress";

const cover: SyntheticBackdrop = { kind: "cover-gradient", paperColor: "#1f3a5f" };

function coveredDoc(backdrop: SyntheticBackdrop): InkDocument {
  const doc = emptyDocument(1024);
  doc.pages[0].backdrop = backdrop;
  return doc;
}

/** Every reader since 2.0 checked the whole label for a number, nothing more. */
function olderReaderAccepts(payload: string): boolean {
  const colon = payload.indexOf(":");
  return payload.startsWith("v") && Number.isFinite(Number(payload.slice(1, colon)));
}

function storedBackdrop(payload: string): Record<string, unknown> {
  const json = JSON.parse(inflateFromBase64(payload.slice(payload.indexOf(":") + 1))) as {
    pages: Array<{ backdrop: Record<string, unknown> }>;
  };
  return json.pages[0].backdrop;
}

describe("the cover's picture", () => {
  it("is a vault path on a cover backdrop, and nothing elsewhere", () => {
    const pictured = withCoverPicture(cover, "Uni/Attachments/Holiday.jpg");
    expect(pictured).toEqual({ ...cover, coverImage: "Uni/Attachments/Holiday.jpg" });
    expect(coverPictureOf(pictured)).toBe("Uni/Attachments/Holiday.jpg");
    expect(coverPictureOf(cover)).toBeNull();
    // Writing paper never takes one.
    expect(withCoverPicture({ kind: "ruled-narrow" }, "a.png")).toEqual({ kind: "ruled-narrow" });
    expect(coverPictureOf({ kind: "ruled-narrow", coverImage: "a.png" })).toBeNull();
    expect(coverPictureOf({ kind: "pdf", path: "Deck.pdf", page: 0 })).toBeNull();
    expect(coverPictureOf({ ...cover, coverImage: "" })).toBeNull();
  });

  it("comes off again, keeping the design and colour beneath it", () => {
    const pictured = withCoverPicture(cover, "a.jpg");
    expect(withCoverPicture(pictured, null)).toEqual(cover);
    expect(withCoverPicture(pictured, "b.png").coverImage).toBe("b.png");
    // The input is not changed.
    expect(pictured.coverImage).toBe("a.jpg");
  });

  it("is read back only as a non-empty path on a cover", () => {
    expect(readCoverPicture({ kind: "cover-orb", coverImage: "x.png" })).toEqual({
      coverImage: "x.png",
    });
    expect(readCoverPicture({ kind: "cover-orb", coverImage: "" })).toEqual({});
    expect(readCoverPicture({ kind: "cover-orb", coverImage: 7 })).toEqual({});
    expect(readCoverPicture({ kind: "dotted", coverImage: "x.png" })).toEqual({});
    expect(readCoverPicture({ coverImage: "x.png" })).toEqual({});
  });

  it("tells which pages show a picture", () => {
    const doc = coveredDoc(withCoverPicture(cover, "a.jpg"));
    expect(pageShowsPicture(doc.pages[0], "a.jpg")).toBe(true);
    expect(pageShowsPicture(doc.pages[0], "b.jpg")).toBe(false);
    doc.pages[0].images.push({ id: "i1", path: "b.jpg", x: 0, y: 0, w: 10, h: 10 });
    expect(pageShowsPicture(doc.pages[0], "b.jpg")).toBe(true);
  });
});

describe("the notebook file", () => {
  it("round-trips the picture's path with the design and colour", () => {
    const doc = coveredDoc(withCoverPicture(cover, "Notes/Attachments/Cover 1.jpg"));
    const back = decodeDocument(encodeDocument(doc));
    expect(back.pages[0].backdrop).toEqual({
      kind: "cover-gradient",
      paperColor: "#1f3a5f",
      coverImage: "Notes/Attachments/Cover 1.jpg",
    });
  });

  it("holds the path and never the picture", () => {
    const payload = encodeDocument(coveredDoc(withCoverPicture(cover, "a.jpg")));
    expect(storedBackdrop(payload).coverImage).toBe("a.jpg");
    // As small as the colour cover's, give or take the path.
    const plain = encodeDocument(coveredDoc(cover));
    expect(payload.length - plain.length).toBeLessThan(40);
  });

  it("drops a picture a hand edit put on writing paper", () => {
    const doc = coveredDoc({ kind: "dotted", coverImage: "a.jpg" });
    expect(decodeDocument(encodeDocument(doc)).pages[0].backdrop).toEqual({ kind: "dotted" });
  });

  it("still opens in an older FineNotes, as its colour cover", () => {
    const payload = encodeDocument(coveredDoc(withCoverPicture(cover, "a.jpg")));
    // No feature in the label: an older build reads it rather than holding it read-only.
    expect(payload.startsWith("v2:")).toBe(true);
    expect(olderReaderAccepts(payload)).toBe(true);
    // An older loader keeps only the backdrop fields it knows: the design and its colour.
    const stored = storedBackdrop(payload);
    const { coverImage: _unknown, ...known } = stored;
    expect(known).toEqual({ kind: "cover-gradient", paperColor: "#1f3a5f" });
    expect(coverPictureOf(known as unknown as SyntheticBackdrop)).toBeNull();
  });
});

describe("filling the cover (object-fit: cover)", () => {
  it("trims the sides of a wide picture on a tall cover, centred", () => {
    // 4000 x 3000 on a 1024 x 1448 page: the full height, a middle strip of the width.
    const src = coverFitSource(4000, 3000, 1024, 1448)!;
    expect(src.sh).toBe(3000);
    expect(src.sy).toBe(0);
    expect(src.sw).toBeCloseTo((3000 * 1024) / 1448, 6);
    expect(src.sx).toBeCloseTo((4000 - src.sw) / 2, 6);
    // The part kept has the page's shape.
    expect(src.sw / src.sh).toBeCloseTo(1024 / 1448, 9);
  });

  it("trims top and bottom of a tall picture on a wide cover", () => {
    const src = coverFitSource(1000, 3000, 1448, 1024)!;
    expect(src.sw).toBe(1000);
    expect(src.sx).toBe(0);
    expect(src.sh).toBeCloseTo((1000 * 1024) / 1448, 6);
    expect(src.sy + src.sh / 2).toBeCloseTo(1500, 6);
  });

  it("keeps a picture of the page's own shape whole", () => {
    expect(coverFitSource(512, 724, 1024, 1448)).toEqual({ sx: 0, sy: 0, sw: 512, sh: 724 });
  });

  it("refuses sizes that are not positive numbers", () => {
    expect(coverFitSource(0, 10, 10, 10)).toBeNull();
    expect(coverFitSource(10, Number.NaN, 10, 10)).toBeNull();
    expect(coverFitSource(10, 10, -1, 10)).toBeNull();
    expect(coverFitSource(Number.POSITIVE_INFINITY, 10, 10, 10)).toBeNull();
  });
});

describe("how sharp to decode it", () => {
  it("asks for the page's long side before the picture's shape is known", () => {
    expect(coverDecodeLongSide(1024, 1448, 0.25)).toBe(362);
    expect(coverDecodeLongSide(1024, 1448, 0)).toBe(1448);
  });

  it("asks for more of a picture whose shape overhangs the page", () => {
    // A panorama on a tall page is enlarged until its height fills it.
    const long = coverDecodeLongSide(1024, 1448, 0.25, { width: 4000, height: 1000 });
    expect(long).toBeCloseTo(4000 * (1448 / 1000) * 0.25, 6);
    // A picture of the page's own shape needs the page's long side.
    expect(coverDecodeLongSide(1024, 1448, 1, { width: 512, height: 724 })).toBeCloseTo(1448, 6);
  });
});

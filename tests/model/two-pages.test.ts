/**
 * `src/model/two-pages.ts` — a notebook's "Two pages side by side" setting
 * (discussion #635), stored as `meta.twoUp` only when on, and which pages
 * pair up. Every command undoes to a `JSON.stringify`-identical document
 * (contracts/api.md §3).
 */

import { describe, expect, it } from "vitest";
import { type InkDocument, type Page, blankPage, emptyDocument } from "../../src/model/document";
import { decodeDocument, encodeDocument } from "../../src/model/serialize";
import { SetTwoUp, firstPageAlone, pairingOf, readTwoUp, twoUpOn } from "../../src/model/two-pages";

const snapshot = (doc: InkDocument): string => JSON.stringify(doc);

function notebook(pages: number, more: Partial<InkDocument> = {}): InkDocument {
  const made: Page[] = Array.from({ length: pages }, (_, i) => blankPage(`p${i + 1}`));
  return { ...emptyDocument(), pages: made, ...more };
}

describe("the stored choice", () => {
  it("is on only for a value it knows", () => {
    expect(twoUpOn(null)).toBe(false);
    expect(twoUpOn(emptyDocument())).toBe(false);
    for (const value of ["auto", "alone", "paired"] as const) {
      expect(readTwoUp(value)).toBe(value);
      expect(twoUpOn({ twoUp: value })).toBe(true);
    }
    for (const value of [true, 2, "", "AUTO", null]) expect(readTwoUp(value)).toBeUndefined();
  });

  it("survives the file, a value it does not know is dropped, and off writes nothing", () => {
    const doc = notebook(2);
    expect("twoUp" in decodeDocument(encodeDocument(doc))).toBe(false);
    for (const value of ["auto", "alone", "paired"] as const) {
      doc.twoUp = value;
      expect(decodeDocument(encodeDocument(doc)).twoUp).toBe(value);
    }
    (doc as { twoUp?: unknown }).twoUp = "sideways";
    expect("twoUp" in decodeDocument(encodeDocument(doc))).toBe(false);
  });
});

describe("firstPageAlone", () => {
  it("is a cover's place until it is chosen", () => {
    const plain = notebook(3, { twoUp: "auto" });
    expect(firstPageAlone(plain)).toBe(false);
    const covered = notebook(3, { twoUp: "auto" });
    covered.pages[0].backdrop = { kind: "cover-plain" };
    expect(firstPageAlone(covered)).toBe(true);
    covered.twoUp = "paired";
    expect(firstPageAlone(covered)).toBe(false);
    plain.twoUp = "alone";
    expect(firstPageAlone(plain)).toBe(true);
  });
});

describe("pairingOf", () => {
  it("pairs a notebook that asks for it", () => {
    expect(pairingOf(notebook(3))).toBeNull();
    expect(pairingOf(notebook(3, { twoUp: "auto" }))).toBe("paired");
    expect(pairingOf(notebook(3, { twoUp: "alone" }))).toBe("alone");
  });

  it("not where there is nothing to pair, or the pages lie another way", () => {
    expect(pairingOf(notebook(1, { twoUp: "auto" }))).toBeNull();
    expect(pairingOf(notebook(3, { twoUp: "auto", joined: true }))).toBeNull();
    expect(pairingOf(notebook(3, { twoUp: "auto", scroll: "horizontal" }))).toBeNull();
    expect(pairingOf(notebook(3, { twoUp: "auto", single: true }))).toBeNull();
    const boards = notebook(2, { twoUp: "auto" });
    boards.pages[1].board = true;
    expect(pairingOf(boards)).toBeNull();
  });
});

describe("SetTwoUp", () => {
  it("on adds the key, and undo gives back the same document", () => {
    const doc = notebook(2);
    const before = snapshot(doc);
    const command = new SetTwoUp("auto");
    command.apply(doc);
    expect(doc.twoUp).toBe("auto");
    expect(command.label).toBe("Two pages side by side");
    command.invert(doc);
    expect(snapshot(doc)).toBe(before);
  });

  it("off and another pairing undo to the same document, key order included", () => {
    for (const choice of [undefined, "alone"] as const) {
      const doc: InkDocument = { ...notebook(2), twoUp: "auto", readOnly: true };
      const before = snapshot(doc);
      const command = new SetTwoUp(choice);
      command.apply(doc);
      expect(doc.twoUp).toBe(choice);
      command.invert(doc);
      expect(snapshot(doc)).toBe(before);
      command.apply(doc);
      expect(doc.twoUp).toBe(choice);
    }
  });
});

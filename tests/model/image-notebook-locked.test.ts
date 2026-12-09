/** Home's New › Add image: the picture is the page, and a stray pen or finger cannot move it. */

import { describe, expect, it } from "vitest";
import { buildImageNotebook, parseNotebookChoices } from "../../src/model/new-notebook";
import { decodeDocument, encodeDocument } from "../../src/model/serialize";

describe("a notebook made from a picture", () => {
  it("holds the picture locked, filling the page", () => {
    const doc = buildImageNotebook(
      { ...parseNotebookChoices(undefined), type: "notebook" },
      "Harbour",
      undefined,
      "Images/harbour.jpg",
      { width: 4000, height: 3000 },
    );
    const page = doc.pages[0];
    expect(page.images).toHaveLength(1);
    expect(page.images[0]).toMatchObject({
      path: "Images/harbour.jpg",
      x: 0,
      y: 0,
      w: page.geometry.width,
      h: page.geometry.height,
      locked: true,
    });
    expect(decodeDocument(encodeDocument(doc)).pages[0].images[0].locked).toBe(true);
  });
});

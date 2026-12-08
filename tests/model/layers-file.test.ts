/**
 * Layers on boards in the file (FineNotes#440): a board with one layer is
 * written exactly as before layers; a board with layers keeps every tag
 * through a save, is labelled so an older FineNotes will not save over it,
 * and two devices that add a layer each keep both.
 */

import { describe, expect, it } from "vitest";
import { type InkDocument, type Page, blankPage, emptyDocument } from "../../src/model/document";
import { decodeDocument, encodeDocument, encodeDocumentWith } from "../../src/model/serialize";
import { FIRST_LAYER, newLayerId, readLayers } from "../../src/model/layers";
import { needsNewerReader, readPayloadLabel } from "../../src/model/format-features";
import { pageFileText, readDevicePagesNotebook } from "../../src/model/device-pages";
import { deflateToBase64 } from "../../src/model/compress";

function boardDoc(): InkDocument {
  const doc = emptyDocument(1024);
  const page: Page = { ...blankPage("b1"), board: true };
  page.strokes.push({
    id: "s1",
    tool: "pen",
    color: "#1a1a1a",
    size: 3,
    pts: [10, 20, 0.5, 30, 40, 0.5],
  });
  doc.pages = [blankPage("p1"), page];
  return doc;
}

function withLayers(doc: InkDocument): InkDocument {
  const page = doc.pages[1];
  page.layers = [
    { id: FIRST_LAYER, name: "Cell", at: "i" },
    { id: "l2", name: "Labels", at: "r", locked: true },
  ];
  page.strokes.push(
    {
      id: "s2",
      tool: "pen",
      color: "#1a1a1a",
      size: 3,
      pts: [50, 60, 0.5, 70, 80, 0.5],
      layer: "l2",
    },
    {
      id: "shape",
      tool: "pen",
      color: "#1a1a1a",
      size: 3,
      shape: "rect",
      pts: [0, 0, 0.5, 90, 0, 0.5, 90, 90, 0.5],
      layer: "l2",
    },
  );
  page.images.push({ id: "i1", path: "a.png", x: 0, y: 0, w: 10, h: 10, layer: "l2" });
  page.images.push({
    id: "n1",
    path: "",
    x: 100,
    y: 100,
    w: 80,
    h: 80,
    sticky: { color: "#ffd43b" },
    layer: "l2",
  });
  page.strokes.push({
    id: "on-note",
    tool: "pen",
    color: "#1a1a1a",
    size: 3,
    pts: [110, 110, 0.5, 120, 120, 0.5],
    onSticky: "n1",
    layer: "l2",
  });
  page.textBoxes.push({
    id: "t1",
    x: 0,
    y: 0,
    w: 120,
    text: "nucleus",
    color: "#000000",
    fontSize: 16,
    layer: "l2",
  });
  page.tables = [
    {
      id: "g1",
      x: 0,
      y: 0,
      cols: [40],
      rows: [20],
      cells: [["a"]],
      color: "#000000",
      size: 1,
      textColor: "#000000",
      fontSize: 14,
      layer: "l2",
    },
  ];
  page.equations = [
    { id: "q1", x: 0, y: 0, w: 40, h: 20, tex: "x^2", color: "#000000", size: 16, layer: "l2" },
  ];
  page.connectors = [
    {
      id: "c1",
      from: { stroke: "s1", side: "top" },
      to: { stroke: "shape", side: "left" },
      color: "#000000",
      size: 2,
      layer: "l2",
    },
  ];
  page.strokes.push({
    id: "s0",
    tool: "pen",
    color: "#1a1a1a",
    size: 3,
    shape: "circle",
    pts: [0, 0, 0.5, 9, 9, 0.5, 0, 9, 0.5],
  });
  page.connectors[0].from.stroke = "s0";
  return doc;
}

describe("a board's layers in the file", () => {
  it("a board with one layer is written as before layers: no list, no tags, the same label", () => {
    const payload = encodeDocument(boardDoc());
    expect(payload).toBe(encodeDocument(decodeDocument(payload)));
    expect(payload.slice(0, payload.indexOf(":"))).not.toContain("layers");
    const back = decodeDocument(payload);
    expect("layers" in back.pages[1]).toBe(false);
  });

  it("keeps every element's layer and the list through a save", () => {
    const doc = withLayers(boardDoc());
    const back = decodeDocument(encodeDocument(doc));
    const page = back.pages[1];
    expect(page.layers).toEqual(doc.pages[1].layers);
    const tags = (list: Array<{ id: string; layer?: string }> | undefined) =>
      (list ?? []).map((e) => `${e.id}:${e.layer ?? "-"}`);
    expect(tags(page.strokes).sort()).toEqual(
      ["s1:-", "s2:l2", "shape:l2", "on-note:l2", "s0:-"].sort(),
    );
    expect(tags(page.images)).toEqual(["i1:l2", "n1:l2"]);
    expect(tags(page.textBoxes)).toEqual(["t1:l2"]);
    expect(tags(page.tables)).toEqual(["g1:l2"]);
    expect(tags(page.equations)).toEqual(["q1:l2"]);
    expect(tags(page.connectors)).toEqual(["c1:l2"]);
    expect(encodeDocument(back)).toBe(encodeDocument(decodeDocument(encodeDocument(back))));
  });

  it("is labelled `layers`, which an older FineNotes refuses to save over", () => {
    const payload = encodeDocument(withLayers(boardDoc()));
    const label = readPayloadLabel(payload.slice(0, payload.indexOf(":")));
    expect("features" in label && label.features).toContain("layers");
    // A build without the feature reads `layers` as unknown: it holds the notebook read-only.
    const older = payload.replace("+layers:", "+layers2:");
    expect(needsNewerReader(older)).toBe(true);
  });

  it("reads only well-formed layers, and none when fewer than two are left", () => {
    expect(readLayers("x")).toEqual([]);
    expect(readLayers([{ id: "l1", name: "a", at: "i" }])).toEqual([]);
    expect(
      readLayers([
        { id: "l1", name: "  Cell \n wall ", at: "i", locked: true },
        { id: "l1", name: "again", at: "j" },
        { id: "l2", name: 4, at: "r", locked: "yes" },
        { id: "l3", name: "bad key", at: "R!" },
        { id: "", name: "no id", at: "s" },
        null,
        { id: "l4", name: "x".repeat(100), at: "t" },
      ]),
    ).toEqual([
      { id: "l1", name: "Cell wall", at: "i", locked: true },
      { id: "l2", name: "", at: "r" },
      { id: "l4", name: "x".repeat(60), at: "t" },
    ]);
  });

  it("new layer ids carry the view's nonce, so two devices make two layers", () => {
    const page = withLayers(boardDoc()).pages[1];
    expect(newLayerId(page, "k9q")).toBe("l2k9q");
    expect(newLayerId(page)).toBe("l3");
    expect(newLayerId(page, "x2m")).not.toBe(newLayerId(page, "k9q"));
  });
});

describe("a board's layers kept as page files (#274)", () => {
  const A = "aaaa1111";
  const B = "bbbb2222";
  const payloadOf = (json: unknown) => `v2+boards+layers:${deflateToBase64(JSON.stringify(json))}`;

  it("joins layers by id: two devices adding one each keep both, with their ink", () => {
    const legacy = withLayers(boardDoc());
    const files = new Map<string, string>([
      [
        `b1.${A}.md`,
        pageFileText(
          payloadOf({
            dev: A,
            page: "b1",
            rev: 1,
            layers: [{ id: "l3aaa", name: "Answers", at: "v", d: `${A}.1` }],
            strokes: [
              {
                id: `${A}.2`,
                d: `${A}.2`,
                color: "#c2364a",
                size: 3,
                tool: "pen",
                pts: [1, 2, 128, 3, 4, 128],
                layer: "l3aaa",
              },
            ],
          }),
        ),
      ],
      [
        `b1.${B}.md`,
        pageFileText(
          payloadOf({
            dev: B,
            page: "b1",
            rev: 1,
            layers: [{ id: "l3bbb", name: "Hints", at: "v", d: `${B}.1` }],
          }),
        ),
      ],
    ]);
    const { doc } = readDevicePagesNotebook(encodeDocumentWith(legacy, ["device-pages"]), files);
    const page = doc.pages.find((p) => p.id === "b1");
    expect(page?.layers?.map((layer) => layer.id).sort()).toEqual(["l1", "l2", "l3aaa", "l3bbb"]);
    expect(page?.strokes.find((s) => s.id === `${A}.2`)?.layer).toBe("l3aaa");
  });
});

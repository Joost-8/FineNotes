import { describe, expect, it } from "vitest";
import type { Page, Stroke } from "../../src/model/document";
import {
  type PageLook,
  NO_LOOK,
  ToldWords,
  areaOfId,
  around,
  findSpot,
  findWords,
  listObjects,
  objectsText,
  printedLines,
  takenAreas,
} from "../../src/recognition/ask-sight";
import { pageOf, word } from "./ask-page-fixtures";

/** Three words on one line, and one word on a line below. */
const strokes = (): Stroke[] => [
  ...word("s1", 100, 100),
  ...word("s3", 220, 100),
  ...word("s5", 340, 100),
  ...word("s7", 100, 260),
];
const look = (): PageLook => ({
  ...NO_LOOK,
  words: [
    { text: "V", strokeIds: ["s1", "s2"] },
    { text: "=", strokeIds: ["s3", "s4"] },
    { text: "IR", strokeIds: ["s5", "s6"] },
    { text: "ohm", strokeIds: ["s7", "s8"] },
  ],
});

const sightOf = (page: Page, seen = look(), told?: ToldWords) => ({
  page,
  listed: listObjects(page, seen),
  print: seen.print,
  told,
});

describe("what is on a page, by id", () => {
  it("lists a line of handwriting with its words numbered as they were read", () => {
    const listed = listObjects(pageOf(strokes()), look());
    const ink = listed.filter((l) => l.kind === "handwriting");
    expect(ink.map((l) => [l.id, l.about.words])).toEqual([
      ["ink:s1", "1:V 2:= 3:IR"],
      ["ink:s7", "1:ohm"],
    ]);
  });

  it("finds one word, or some in a row, exactly where their ink is", () => {
    const page = pageOf(strokes());
    const sight = sightOf(page);
    expect(areaOfId(sight, "ink:s1/3")).toEqual([340, 100, 380, 130]);
    expect(areaOfId(sight, "ink:s1/2-3")).toEqual([220, 100, 380, 130]);
    // Any stroke of the line names it.
    expect(areaOfId(sight, "ink:s4/1")).toEqual([100, 100, 140, 130]);
    expect(areaOfId(sight, "ink:s1/4")).toBe("ink:s1 has only 3 words.");
    expect(areaOfId(sight, "ink:s1/0")).toMatch(/there is no/);
    expect(areaOfId(sight, "ink:s99")).toMatch(/there is no/);
  });

  it("keeps the numbers it told, also when a word before was erased or moved", () => {
    const page = pageOf(strokes());
    const told = new ToldWords();
    told.told(page.id, listObjects(page, look()));
    // The first word goes, so the line is now named by another stroke and has two words.
    page.strokes = page.strokes.filter((s) => s.id !== "s1" && s.id !== "s2");
    const now = { ...look(), words: look().words.slice(1) };
    const sight = sightOf(page, now, told);
    expect(areaOfId(sight, "ink:s1/3")).toEqual([340, 100, 380, 130]);
    expect(areaOfId(sight, "ink:s1/1")).toBe("ink:s1/1 is not on the page any more.");
    const moved = page.strokes.find((s) => s.id === "s5");
    if (moved) moved.pts = moved.pts.map((v, i) => (i % 3 === 1 ? v + 500 : v));
    expect(areaOfId(sight, "ink:s1/3")).toEqual([340, 100, 380, 630]);
  });

  it("numbers words that were not read too", () => {
    const page = pageOf(strokes());
    const sight = sightOf(page, NO_LOOK);
    expect(sight.listed[0]?.about.words).toBe(3);
    expect(areaOfId(sight, "ink:s1/2")).toEqual([220, 100, 260, 130]);
  });

  it("lists a PDF's print by line and finds a word of it", () => {
    const chars = [..."Ohm law"].map((ch, i) => ({ ch, x0: 50 + i * 10, x1: 60 + i * 10 }));
    const layout = { chars, lines: [{ start: 0, end: 7, top: 20, bottom: 32 }] };
    const print = printedLines(layout as unknown as Parameters<typeof printedLines>[0]);
    expect(print).toHaveLength(1);
    const page = pageOf([]);
    const sight = sightOf(page, { ...NO_LOOK, print });
    expect(areaOfId(sight, "pdf:1/2")).toEqual([90, 20, 120, 32]);
    expect(areaOfId(sight, "pdf:1")).toEqual([50, 20, 120, 32]);
    expect(areaOfId(sight, "pdf:1/3")).toBe("pdf:1 has only 2 words.");
    expect(areaOfId(sight, "pdf:2")).toMatch(/there is no/);
    expect(objectsText(1, page, sight.listed, print, 0)).toContain('"words":"1:Ohm 2:law"');
  });

  it("lists everything else with what it holds, but not on a hidden layer", () => {
    const page = pageOf([], {
      textBoxes: [
        { id: "t1", x: 100, y: 200, w: 300, text: "Hi", color: "#111111", fontSize: 20 },
        {
          id: "t2",
          x: 0,
          y: 0,
          w: 10,
          text: "No",
          color: "#111111",
          fontSize: 20,
          layer: "l2",
        } as Page["textBoxes"][number],
      ],
      comments: [{ id: "cm1", x: 5, y: 6, text: "Why?", author: "you", created: 1 }],
    });
    const listed = listObjects(page, NO_LOOK, new Set(["l2"]));
    expect(listed.map((l) => l.id)).toEqual(["text:t1", "comment:cm1"]);
    expect(listed[1]?.about).toMatchObject({ by: "the user" });
    const text = objectsText(3, page, listed, [], 0);
    expect(text).toMatch(/^Page 3, 2 objects:/);
    expect(text).toContain('"id":"text:t1"');
    expect(objectsText(3, page, listed, [], 5)).toBe("Page 3 has 2 objects.");
    expect(objectsText(3, page, [], [], 0)).toBe("Page 3 is empty.");
  });

  it("reads on in a page with a lot on it", () => {
    const page = pageOf([]);
    const print = Array.from({ length: 160 }, () => ({
      area: [0, 0, 1, 1] as const,
      words: [{ text: "x", area: [0, 0, 1, 1] as const }],
    }));
    expect(objectsText(1, page, [], print, 0)).toMatch(/read on with from: 150/);
    expect(objectsText(1, page, [], print, 150).split("\n")).toHaveLength(11);
  });

  it("knows what is written on, word by word, for a comment to stay clear of", () => {
    const sight = sightOf(pageOf(strokes()));
    expect(takenAreas(sight)).toHaveLength(4);
    expect(around([])).toBeNull();
  });
});

describe("finding some words on a page", () => {
  it("takes the row that is them, also read with a mistake, and not half of it", () => {
    const words = ["The", "sum", "of", "al1", "forces"];
    expect(findWords(words, "sum of")).toEqual([1, 2]);
    expect(findWords(words, "of all forces.")).toEqual([2, 4]);
    expect(findWords(words, "net torque")).toBeNull();
    expect(findWords(words, " ")).toBeNull();
  });

  it("looks in the handwriting, the print and what is typed, or takes an id", () => {
    const page = pageOf(strokes(), {
      textBoxes: [
        { id: "t1", x: 10, y: 500, w: 90, text: "Kirchhoff's law", color: "#111111", fontSize: 20 },
      ],
    });
    const sight = sightOf(page);
    expect(findSpot(sight, look(), "V = IR")).toEqual([100, 100, 380, 130]);
    expect(findSpot(sight, look(), "ink:s7")).toEqual(areaOfId(sight, "ink:s7"));
    expect(findSpot(sight, look(), "kirchhoff's")?.slice(0, 2)).toEqual([10, 500]);
    expect(findSpot(sight, look(), "entropy")).toBeNull();
  });
});

/** `src/canvas/text-heading.ts`: a typed text box as a contents heading (FineNotes#633). */

import { describe, expect, it } from "vitest";
import { MAX_PAGE_TITLE_LENGTH } from "../../src/model/contents";
import { type CoveredBox, textHeading } from "../../src/canvas/text-heading";

const covered = (
  text: string,
  box: Partial<CoveredBox["box"]> = {},
  cover: Partial<CoveredBox["cover"]> = {},
): CoveredBox => ({
  box: { text, fontSize: 20, ...box },
  cover: { x: 100, y: 200, h: 25, ...cover },
});
const titleOf = (text: string, box: Partial<CoveredBox["box"]> = {}) =>
  textHeading([covered(text, box)])?.title;

describe("textHeading: the title", () => {
  it("is the first line that says something", () => {
    expect(titleOf("Cell biology\nThe nucleus holds DNA")).toBe("Cell biology");
    expect(titleOf("\n   \n  Cell   biology \n")).toBe("Cell biology");
    expect(titleOf("Cell biology\r\nmore")).toBe("Cell biology");
  });

  it("leaves Markdown's marks out of a Markdown box", () => {
    const md = { markdown: true } as const;
    expect(titleOf("## The **cell** and ==its== [[Biology|parts]]", md)).toBe(
      "The cell and its parts",
    );
    expect(titleOf("---\n> - [ ] Read *chapter* 4", md)).toBe("Read chapter 4");
    expect(titleOf("3. Results", md)).toBe("3. Results");
    expect(titleOf("---\n\n#", md)).toBeUndefined();
    expect(titleOf("1. \nNext", md)).toBe("Next");
  });

  it("leaves the line's own marker out of a plain box, and nothing else", () => {
    expect(titleOf("# Cell biology")).toBe("Cell biology");
    expect(titleOf("☐ Read chapter 4")).toBe("Read chapter 4");
    expect(titleOf("• Membranes")).toBe("Membranes");
    expect(titleOf("2. Methods")).toBe("2. Methods");
    expect(titleOf("a * b * c, snake_case #1")).toBe("a * b * c, snake_case #1");
    expect(titleOf("-5 degrees")).toBe("-5 degrees");
  });

  it("cuts a long line after a whole word, and a long word where it must", () => {
    const long = titleOf("photosynthesis ".repeat(12)) ?? "";
    expect(long.length).toBeLessThanOrEqual(MAX_PAGE_TITLE_LENGTH);
    expect(long).toBe("photosynthesis ".repeat(5).trim());
    expect(titleOf("x".repeat(200))).toBe("x".repeat(MAX_PAGE_TITLE_LENGTH));
    // A cut that already falls between words loses none.
    const exact = `${"a".repeat(39)} ${"b".repeat(40)}`;
    expect(titleOf(`${exact} more`)).toBe(exact);
  });

  it("is none for boxes that say nothing", () => {
    expect(titleOf(" \n ")).toBeUndefined();
    expect(textHeading([])).toBeNull();
  });
});

describe("textHeading: where it sits", () => {
  it("is the middle of a one-line box, as for ink", () => {
    expect(textHeading([covered("Cells")])?.at).toEqual({ x: 100, y: 212.5 });
  });

  it("is the title's line in a taller box, not the box's middle", () => {
    const tall = { h: 500 };
    expect(textHeading([covered("Cells\na\nb", {}, tall)])?.at.y).toBe(214.5);
    expect(textHeading([covered("\n\nCells\na", {}, tall)])?.at.y).toBe(264.5);
    const framed = { padding: 10, border: { width: 2, color: "#000000" }, lineHeight: 2 };
    expect(textHeading([covered("Cells", framed, tall)])?.at.y).toBe(234);
    // A Markdown heading's line is as tall as it is drawn.
    const md = { markdown: true } as const;
    expect(textHeading([covered("###### Cells\na", md, tall)])?.at.y).toBe(214.5);
    expect(textHeading([covered("# Cells\na", md, tall)])?.at.y).toBeCloseTo(224.5, 1);
  });

  it("is the middle of a turned box", () => {
    expect(textHeading([covered("Cells\na", { rotation: 1 }, { h: 200 })])?.at.y).toBe(300);
  });

  it("takes the topmost box that says something", () => {
    const boxes = [
      covered("Below", {}, { y: 500 }),
      covered("Title", {}, { x: 40, y: 100 }),
      covered(" ", {}, { y: 20 }),
    ];
    expect(textHeading(boxes)).toEqual({ title: "Title", at: { x: 40, y: 112.5 } });
    expect(boxes[0].box.text).toBe("Below");
  });
});

import { describe, expect, it } from "vitest";
import { layoutToSvg, svgUrl } from "../../src/canvas/math-svg";
import { formulaText, linkPlace, withFormula, withLink } from "../../src/model/note-link-edit";
import { findMarks } from "../../src/model/note-links";
import { BOLD, blockText, textBlock, type TextNote } from "../../src/model/text-note";

let n = 0;
const id = (): string => `n${++n}`;
const note = (text: string, marks = 0): TextNote => ({
  blocks: [textBlock("a", "body", [{ text, marks }])],
});
const range = (from: number, to = from) => ({
  start: { block: 0, offset: from },
  end: { block: 0, offset: to },
});
const isNote = (name: string): boolean => name === "Other";
const linked = (text: string, from: number, to: number, target: string): string | null => {
  const from_ = note(text);
  const place = linkPlace(from_, range(from, to));
  const edit = place && withLink(from_, place, target, isNote, id);
  return edit ? blockText(edit.note.blocks[0]) : null;
};

describe("linking words", () => {
  it("links the selected words, without the spaces round them", () => {
    expect(linked("go to it now", 5, 9, "https://example.org")).toBe(
      "go to [it](https://example.org) now",
    );
    expect(linked("go to it now", 6, 8, "Other")).toBe("go to [[Other|it]] now");
  });

  it("changes and removes the link the caret is in", () => {
    expect(linked("go [it](https://a.org) now", 5, 5, "https://b.org")).toBe(
      "go [it](https://b.org) now",
    );
    expect(linked("go [it](https://a.org) now", 5, 5, "")).toBe("go it now");
    expect(linked("go [[Other|it]] now", 6, 6, "")).toBe("go it now");
  });

  it("leaves a link alone that nothing was changed about", () => {
    for (const link of [
      "[[Other#Results|see]]",
      "[[Other#Results]]",
      "[[report.pdf|the report]]",
      "[text](folder/Note.md#h)",
      "[[Not yet^b1|x]]",
    ]) {
      const from = note(`a ${link} b`);
      const place = linkPlace(from, range(5));
      if (!place) throw new Error("no place");
      expect(withLink(from, place, place.target, isNote, id)?.note).toBe(from);
    }
    const bare = note("go https://a.org/x now");
    const place = linkPlace(bare, range(6));
    expect(place && withLink(bare, place, "", isNote, id)?.note).toBe(bare);
  });

  it("puts the caret past the space after it, where it can be seen", () => {
    const from = note("go to it now");
    const place = linkPlace(from, range(6, 8));
    const edit = place && withLink(from, place, "Other", isNote, id);
    expect(edit?.caret.offset).toBe("go to [[Other|it]] ".length);
  });

  it("says no to what leads nowhere, to half a link and to code", () => {
    expect(linked("go to it now", 6, 8, "no such note")).toBeNull();
    expect(linked("go to it now", 6, 8, "javascript:alert(1)")).toBeNull();
    expect(linkPlace(note("go [it](https://a.org) now"), range(1, 5))).toBeNull();
    expect(
      linkPlace({ blocks: [textBlock("a", "mono", [{ text: "x", marks: 0 }])] }, range(0)),
    ).toBe(null);
  });

  it("leaves a line alone that was changed meanwhile", () => {
    const place = linkPlace(note("go to it"), range(6, 8));
    if (!place) throw new Error("no place");
    expect(withLink(note("go to them"), place, "Other", isNote, id)).toBeNull();
  });

  it("keeps the words' style", () => {
    const bold = note("bold", BOLD);
    const place = linkPlace(bold, range(0, 4));
    const edit = place && withLink(bold, place, "Other", isNote, id);
    const line = edit?.note.blocks[0];
    if (line?.type !== "text") throw new Error("no line");
    expect(line.runs).toEqual([{ text: "[[Other|bold]]", marks: BOLD }]);
    expect(edit?.caret).toEqual({ block: 0, offset: 14 });
  });
});

describe("changing a formula", () => {
  it("replaces that one, and nothing once it has gone", () => {
    const from = note("a $x$ and $y$");
    const mark = findMarks("a $x$ and $y$")[1];
    const edit = withFormula(from, "a", mark, "z\n+ 1", id);
    expect(edit && blockText(edit.note.blocks[0])).toBe("a $x$ and $z + 1$");
    expect(withFormula(note("a $x$ and y"), "a", mark, "z", id)).toBeNull();
    expect(formulaText(" x ", true)).toBe("$$x$$");
  });
});

describe("a formula as a picture", () => {
  it("draws letters, bars and curves, and escapes what it draws", () => {
    const { svg, width, height, depth } = layoutToSvg({
      w: 20,
      a: 10,
      d: 4,
      ops: [
        { k: "glyph", s: "<", x: 0, y: 0, size: 12, italic: true },
        { k: "rule", x: 0, y: -4, w: 10, h: 1 },
        {
          k: "path",
          d: [
            ["M", 0, 0],
            ["L", 5, 5],
          ],
          w: 1,
        },
      ],
    } as Parameters<typeof layoutToSvg>[0]);
    expect(svg).toContain("&lt;</text>");
    expect(svg).toContain('<rect x="0" y="-4" width="10" height="1"/>');
    expect(svg).toContain('d="M0 0L5 5"');
    expect([width, height, depth]).toEqual([23, 17, 5.5]);
    expect(svgUrl(svg)).not.toMatch(/[<># ]/);
  });
});

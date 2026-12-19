import { describe, expect, it } from "vitest";
import type { Stroke } from "../../src/model/document";
import { clipBlocks, clipOf, samePlain, withOwnStrokes } from "../../src/model/note-clip";
import { decodeNote } from "../../src/model/text-note-file";
import type { InkBlock, NoteBlock, TextNote } from "../../src/model/text-note";

function ids(): () => string {
  let n = 0;
  return () => `b${++n}`;
}

const stroke: Stroke = { id: "s1", color: "#1f1f1f", size: 3, tool: "pen", pts: [1, 2, 0.5] };
const ink: InkBlock = {
  type: "ink",
  id: "i",
  height: 200,
  strokes: [stroke],
  reading: { text: "hello\nthere", of: "h" },
};

const text = decodeNote(
  "# Title\nSome **bold** words\n3. three\n4. four\n- [x] done\n```js\na < b\nc\n```\n| x | y |\n| --- | --- |\n| 1 | 2 |",
  ids(),
);
const note: TextNote = { blocks: [...text.blocks, ink, { type: "image", id: "p", path: "a.png" }] };

const whole = { start: { block: 0, offset: 0 }, end: { block: note.blocks.length - 1, offset: 0 } };

describe("copying from a note", () => {
  it("takes drawings, pictures and tables along", () => {
    const blocks = clipBlocks(note, whole);
    expect(blocks).toEqual(note.blocks);
    const back = decodeNote(clipOf(blocks).markdown, ids()).blocks;
    expect(back.map((b) => b.type)).toEqual(note.blocks.map((b) => b.type));
    expect((back[back.length - 2] as InkBlock).strokes).toHaveLength(1);
  });

  it("cuts the paragraphs at its ends, and keeps their kind", () => {
    const range = { start: { block: 1, offset: 5 }, end: { block: 3, offset: 2 } };
    expect(clipOf(clipBlocks(note, range)).markdown).toBe("**bold** words\n3. three\n4. fo");
    const upTo = { start: { block: 2, offset: 0 }, end: { block: 4, offset: 0 } };
    expect(clipBlocks(note, upTo)).toEqual(note.blocks.slice(2, 4));
  });

  it("takes part of one paragraph as words", () => {
    const range = { start: { block: 2, offset: 0 }, end: { block: 2, offset: 5 } };
    expect(clipOf(clipBlocks(note, range))).toEqual({
      markdown: "three",
      plain: "three",
      html: "<p>three</p>",
    });
  });

  it("gives other apps words, never packed ink", () => {
    const clip = clipOf(note.blocks);
    expect(clip.plain).toBe(
      "Title\nSome bold words\n3. three\n4. four\n[x] done\na < b\nc\nx\ty\n1\t2\nhello\nthere\n![[a.png]]",
    );
    expect(clip.html).toBe(
      "<h1>Title</h1><p>Some <b>bold</b> words</p><ol><li>three</li><li>four</li></ol>" +
        "<ul><li>&#9745; done</li></ul><pre><code>a &lt; b\nc</code></pre>" +
        "<table><tr><th>x</th><th>y</th></tr><tr><td>1</td><td>2</td></tr></table>" +
        "<p>hello<br>there</p><p>![[a.png]]</p>",
    );
  });

  it("nests lists, and styles every mark", () => {
    const nested = decodeNote("- a\n\t1. b\n\t2. c\n- d\nA. e\na. <u>*f*</u> ~~g~~ ==h==", ids());
    expect(clipOf(nested.blocks).html).toBe(
      "<ul><li>a</li><ol><li>b</li><li>c</li></ol><li>d</li></ul>" +
        '<ol type="A"><li>e</li></ol>' +
        '<ol type="a"><li><i><u>f</u></i> <s>g</s> <mark>h</mark></li></ol>',
    );
  });

  it("never leaves a graph or an unread part out without a word", () => {
    const graph = {
      type: "graph",
      id: "g",
      spec: { expressions: ["x^2", "sin(x)"] },
    } as unknown as NoteBlock;
    const raw: NoteBlock = { type: "raw", id: "r", text: "%% kept %%" };
    expect(clipOf([graph]).plain).toBe("x^2, sin(x)");
    expect(clipOf([graph, raw]).html).toBe("<p>x^2, sin(x)</p><p>%% kept %%</p>");
  });

  it("knows its own text back from the clipboard", () => {
    expect(samePlain("a\r\nb \n", "a\nb")).toBe(true);
    expect(samePlain("a\u00a0b", "a b")).toBe(true);
    expect(samePlain("a", "b")).toBe(false);
  });

  it("gives a copy strokes of its own, and a moved drawing its old ones", () => {
    const blocks: NoteBlock[] = [ink, { type: "image", id: "p", path: "a.png" }];
    const copy = withOwnStrokes(blocks, note, () => "new");
    expect((copy[0] as InkBlock).strokes[0]).toEqual({ ...stroke, id: "new" });
    expect(copy[1]).toBe(blocks[1]);
    expect(withOwnStrokes(blocks, { blocks: [] }, () => "new")[0]).toBe(ink);
  });
});

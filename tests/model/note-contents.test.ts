import { describe, expect, it } from "vitest";
import {
  blockAtLine,
  blockOfSubpath,
  hasContents,
  headingDepths,
  noteHeadings,
} from "../../src/model/note-contents";
import { blockText } from "../../src/model/text-note";
import { parseNoteFile } from "../../src/model/text-note-file";

function parse(text: string): ReturnType<typeof parseNoteFile> {
  let n = 0;
  return parseNoteFile(text, () => `b${n++}`);
}

const FILE = [
  "---",
  "finenotes-note: 1",
  "---",
  "# Title",
  "",
  "Some words",
  "## One",
  "| a | b |",
  "| --- | --- |",
  "| 1 | 2 |",
  "",
  "## Two: the *second*",
  "",
  "```python",
  "x = 1",
  "y = 2",
  "```",
  "#### Deep",
  "- item",
  "",
  "after",
].join("\n");

describe("a note's headings", () => {
  it("lists them by rank, the title first, empty ones left out", () => {
    const { note } = parse("# T\n## A\n##\n### B\n###### C\nbody");
    expect(noteHeadings(note).map(({ rank, text }) => [rank, text])).toEqual([
      [1, "T"],
      [2, "A"],
      [3, "B"],
      [6, "C"],
    ]);
  });

  it("sets a heading in by one step, whatever rank it skips", () => {
    const { note } = parse("# T\n#### A\n###### B\n## C\n### D\n# E\n### F");
    expect(headingDepths(noteHeadings(note))).toEqual([0, 1, 2, 1, 2, 0, 1]);
  });

  it("has contents from two headings under the title", () => {
    expect(hasContents(parse("# T\nwords").note)).toBe(false);
    expect(hasContents(parse("# T\n## A\nwords").note)).toBe(false);
    expect(hasContents(parse("# T\n## A\n## B").note)).toBe(true);
  });
});

describe("a line of the file", () => {
  const { note, frontmatter } = parse(FILE);
  const lines = FILE.split("\n");
  const at = (text: string): string => {
    const block = note.blocks[blockAtLine(note, frontmatter, lines.indexOf(text))];
    return block?.type === "text" ? blockText(block) : (block?.type ?? "none");
  };

  it("finds the block written there, also past tables and code", () => {
    expect(at("# Title")).toBe("Title");
    expect(at("## One")).toBe("One");
    expect(at("| 1 | 2 |")).toBe("table");
    expect(at("## Two: the *second*")).toBe("Two: the second");
    expect(at("y = 2")).toBe("y = 2");
    expect(at("#### Deep")).toBe("Deep");
    expect(at("after")).toBe("after");
  });

  it("is nowhere in the frontmatter", () => {
    expect(blockAtLine(note, frontmatter, 1)).toBe(-1);
  });

  it("counts a file with Windows line breaks the same", () => {
    const windows = parse(lines.join("\r\n"));
    const index = blockAtLine(windows.note, windows.frontmatter, lines.indexOf("#### Deep"));
    expect(blockText(windows.note.blocks[index])).toBe("Deep");
  });
});

describe("a link to a heading", () => {
  const { note } = parse("# T\n## A\n### Same\n## Two: the second\n### Same");
  const named = (subpath: string): number => blockOfSubpath(note, subpath);

  it("finds it by name, as Obsidian writes the link", () => {
    expect(named("#A")).toBe(1);
    expect(named("#Two the second")).toBe(3);
    expect(named("#two: the second")).toBe(3);
  });

  it("takes the one under the headings named before it", () => {
    expect(named("#Same")).toBe(2);
    expect(named("#Two the second#Same")).toBe(4);
  });

  it("is -1 for a heading that is not there", () => {
    expect(named("#Gone")).toBe(-1);
    expect(named("#")).toBe(-1);
  });
});

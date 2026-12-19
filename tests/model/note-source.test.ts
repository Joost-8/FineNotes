import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import {
  buildNoteFile,
  decodeInline,
  decodeNote,
  encodeInline,
  encodeNote,
  parseNoteFile,
} from "../../src/model/text-note-file";
import {
  blockText,
  deleteRange,
  insertText,
  listMarkers,
  removeBlock,
  replaceBlock,
  keepStarts,
  splitBlock,
  textBlock,
  withTypingLine,
  type TextNote,
} from "../../src/model/text-note";
import { setCell } from "../../src/model/note-table";

function ids(prefix = "b"): () => string {
  let n = 0;
  return () => `${prefix}${++n}`;
}

const newId = ids("new");

/** Type `text` at the end of the block that holds `find`, as the page does. */
function typeAfter(note: TextNote, find: string, text: string): TextNote {
  const block = note.blocks.findIndex((b) => blockText(b).includes(find));
  expect(block, find).toBeGreaterThanOrEqual(0);
  return insertText(note, { block, offset: blockText(note.blocks[block]).length }, text, 0).note;
}

function read(markdown: string): TextNote {
  return withTypingLine(decodeNote(markdown, ids()), newId);
}

describe("a list that starts at 3", () => {
  const markers = (note: TextNote): unknown[] => listMarkers(note.blocks).filter(Boolean);

  it("still starts there when its first items go", () => {
    const note = read("3. a\n4. b\n5. c\n\ntext\n\n7. d\n8. e");
    const one = keepStarts(note, removeBlock(note, 0));
    expect(markers(one)).toEqual(["3.", "4.", "7.", "8."]);
    const two = { blocks: note.blocks.slice(2) };
    expect(markers(keepStarts(note, two))).toEqual(["3.", "7.", "8."]);
    const asText = replaceBlock(note, 0, textBlock("b1", "body", [{ text: "a", marks: 0 }]));
    expect(markers(keepStarts(note, asText))).toEqual(["3.", "4.", "7.", "8."]);
    expect(keepStarts(note, note)).toBe(note);
  });
});

/** What a note holds, without how its file wrote it. */
function content(note: TextNote): unknown[] {
  return note.blocks.map((block) =>
    block.type === "text"
      ? [block.kind, block.indent ?? 0, block.checked ?? false, block.runs, block.code ?? ""]
      : block.type === "table"
        ? block.rows
        : [block.type],
  );
}

function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const OTHERS = [
  "# Reading list",
  "",
  "J. Smith wrote this.",
  "K is not a list",
  "#### A fourth level",
  "###### And a sixth",
  "Euler: \\(x \\to 0\\) and $a_1 * b_1 * c_1$ and \\{a\\}",
  "",
  "---",
  "***",
  "Some `code * with * stars` and a_b_c",
  "```python {1,3}",
  "def f(x):",
  "    return x * 2",
  "",
  "```",
  "```",
  "```",
  "~~~",
  "tildes ``` inside",
  "~~~",
  "3. three",
  "4. four",
  "   1) nested",
  "   1) lazy",
  "7. seven",
  "",
  "A. apples",
  "B. pears",
  "",
  "J. ten",
  "K. eleven",
  "",
  "- a",
  "",
  "- loose",
  "    - four spaces",
  "        - eight spaces",
  "\t\t\t\t\t\t\t\t- very deep",
  "+ plus",
  "* [X] big x",
  "> quote",
  "> [!note] Callout",
  ">> nested",
  "",
  "| a | b  |  c |",
  "|:--|:-:|---:|",
  "| 1 | \\(x\\) |   3 |",
  "| only one |",
  "",
  "| x |",
  "|-|",
  "text under a table",
  "Trailing break  ",
  "<details><summary>More</summary>",
  "[a link](https://example.org/a_b_(c)_d) and https://example.org/_x_/y==",
  "[[Some *odd* name|alias]] #tag ^block-id",
  "![[picture.png|40]]",
  "![alt](other_picture_.png)",
  "%% a comment %%",
  "Footnote[^1]",
  "",
  "",
  "[^1]: text",
  "Line\\",
  "__bold__ and _italic_ and **bold _both_**",
  "2024. was a year",
  "1\\) not a list",
];

describe("a note read and saved", () => {
  it("is the same file, whatever wrote it", () => {
    const file = `---\ntags: [a]\n---\n${OTHERS.join("\n")}\n`;
    const { frontmatter, note } = parseNoteFile(file, ids());
    expect(buildNoteFile(frontmatter, withTypingLine(note, newId))).toBe(file);
  });

  it("is the same file for this project's own documents", () => {
    const files = readdirSync(".").filter((name) => name.endsWith(".md"));
    expect(files.length).toBeGreaterThan(3);
    for (const name of files) {
      const text = readFileSync(name, "utf8").replace(/\r\n/g, "\n");
      const { frontmatter, note } = parseNoteFile(text, ids());
      expect(buildNoteFile(frontmatter, note), name).toBe(text);
    }
  });

  it("is the same file for lines in any order", () => {
    const next = random(5);
    for (let round = 0; round < 600; round++) {
      const count = 1 + Math.floor(next() * 12);
      const lines = Array.from({ length: count }, () => OTHERS[Math.floor(next() * OTHERS.length)]);
      const text = lines.join("\n");
      expect(encodeNote(read(text)), JSON.stringify(text)).toBe(text);
    }
  });

  it("adds no line under a last picture", () => {
    expect(encodeNote(read("a\n![[b.png]]"))).toBe("a\n![[b.png]]");
    const typed = read("a\n![[b.png]]");
    const last = { block: 2, offset: 0 };
    expect(encodeNote(insertText(typed, last, "c", 0).note)).toBe("a\n![[b.png]]\nc");
  });
});

describe("one edit", () => {
  it("changes its own line and no other", () => {
    const text = OTHERS.join("\n");
    const lines = text.split("\n");
    for (const [find, line] of [
      ["Reading list", "# Reading list!"],
      ["J. Smith", "J. Smith wrote this.!"],
      ["fourth", "#### A fourth level!"],
      ["sixth", "###### And a sixth!"],
      ["Euler", "Euler: \\(x \\to 0\\) and $a_1 * b_1 * c_1$ and \\{a\\}!"],
      ["Some `code", "Some `code * with * stars` and a_b_c!"],
      ["def f", "def f(x):!"],
      ["three", "3. three!"],
      ["nested", "   1) nested!"],
      ["lazy", "   1) lazy!"],
      ["pears", "B. pears!"],
      ["ten", "J. ten!"],
      ["loose", "- loose!"],
      ["eight", "        - eight spaces!"],
      ["very deep", "\t\t\t\t\t\t\t\t- very deep!"],
      ["plus", "+ plus!"],
      ["big x", "* [x] big x!"],
      ["[!note]", "> [!note] Callout!"],
      ["a link", "[a link](https://example.org/a_b_(c)_d) and https://example.org/_x_/y==!"],
      ["#tag", "[[Some *odd* name|alias]] #tag ^block-id!"],
      ["alt", "![alt](other_picture_.png)!"],
      ["was a year", "2024. was a year!"],
      ["1)", "1\\) not a list!"],
    ] as const) {
      const after = encodeNote(typeAfter(read(text), find, "!")).split("\n");
      const at = after.findIndex((l, i) => l !== lines[i]);
      expect(after[at], find).toBe(line);
      expect([...after.slice(0, at), lines[at], ...after.slice(at + 1)], find).toEqual(lines);
    }
  });

  it("keeps a fence's language and the fences beside it", () => {
    const text = "```js\na\n```\n```py\nb\n```\n```py\nc\n```";
    expect(encodeNote(typeAfter(read(text), "b", "!"))).toBe(text.replace("b", "b!"));
    expect(encodeNote(typeAfter(read(text), "c", "!"))).toBe(text.replace("c", "c!"));
    const split = splitBlock(read(text), { block: 0, offset: 1 }, newId).note;
    expect(encodeNote(split)).toBe(text.replace("a", "a\n"));
    const tricky = "~~~a`b\nx\n~~~";
    expect(encodeNote(typeAfter(read(tricky), "x", "!"))).toBe(tricky.replace("x", "x!"));
  });

  it("keeps a table's alignment and the rows it did not touch", () => {
    const note = read("| a | b  |\n|:--|---:|\n| 1 | \\(x\\) |\n|2|   3|\n| \\| | c:\\d |");
    const table = note.blocks[0];
    if (table.type !== "table") throw new Error("no table");
    expect(table.align).toEqual(["left", "right"]);
    const text = encodeNote(replaceBlock(note, 0, setCell(table, 1, 0, "5")));
    expect(text).toBe("| a | b  |\n| :--- | ---: |\n| 5 | \\(x\\) |\n|2|   3|\n| \\| | c:\\d |");
  });

  it("keeps a table wider than the editor makes", () => {
    const row = (c: string): string => `| ${Array(20).fill(c).join(" | ")} |`;
    const note = read(`${row("a")}\n${row("---")}\n${row("b")}`);
    const table = note.blocks[0];
    if (table.type !== "table") throw new Error("no table");
    expect(table.rows[1]).toHaveLength(20);
    expect(encodeNote(replaceBlock(note, 0, setCell(table, 1, 19, "z")))).toMatch(/\| b \| z \|$/);
  });

  it("numbers what follows, and only that", () => {
    const note = read("1. a\n2. b * c\n3. d\n\ntext");
    expect(encodeNote(removeBlock(note, 0))).toBe("1. b * c\n2. d\n\ntext");
    const lazy = read("1. a\n1. b\n1. c");
    expect(encodeNote(removeBlock(lazy, 1))).toBe("1. a\n1. c");
    expect(listMarkers(read("3. a\n4. b").blocks)).toEqual(["3.", "4."]);
    expect(listMarkers(read("J. a\nK. b").blocks)).toEqual(["J.", "K."]);
  });

  it("closes a fence or a comment the file left open before anything is written under it", () => {
    const fence = read("```\na");
    const under = { blocks: [...fence.blocks, textBlock("n", "body", [{ text: "b", marks: 0 }])] };
    expect(encodeNote(under)).toBe("```\na\n```\nb");
    const raw = typeAfter(read("%%finenotes-ink\nv9:?"), "", "x");
    expect(raw.blocks).toHaveLength(2);
  });

  it("makes a name a list only where the lines around it do", () => {
    const names = read("J. Smith\nand\nK. Jones");
    const joined = removeBlock(names, 1);
    const text = encodeNote(joined);
    expect(text).toBe("J\\. Smith\nK. Jones");
    expect(content(read(text))).toEqual(content(joined));
  });

  it("reads back as what was on the page, after any edits", () => {
    const next = random(11);
    const pick = (n: number): number => Math.floor(next() * n);
    const typed = ["!", " *", "\\", "_", "$", "`", " - x", "**", "J. ", "[[a_b]]", "|", "="];
    for (let round = 0; round < 1500; round++) {
      const lines = Array.from({ length: 2 + pick(9) }, () => OTHERS[pick(OTHERS.length)]);
      let note = read(lines.join("\n"));
      const log: string[] = [JSON.stringify(lines.join("\n"))];
      for (let edit = 0; edit < 1 + pick(3); edit++) {
        const block = pick(note.blocks.length);
        const offset = pick(blockText(note.blocks[block]).length + 1);
        const what = pick(4);
        log.push(`${what} ${block} ${offset}`);
        if (what === 0) note = insertText(note, { block, offset }, typed[pick(12)], 0).note;
        else if (what === 1) note = splitBlock(note, { block, offset }, newId).note;
        else if (what === 2 && note.blocks.length > 1) note = removeBlock(note, block);
        else {
          const end = Math.min(note.blocks.length - 1, block + pick(3));
          const range = { start: { block, offset }, end: { block: end, offset: 0 } };
          if (end > block) note = deleteRange(note, range, newId).note;
        }
        note = withTypingLine(note, newId);
      }
      const text = encodeNote(note);
      const stored = read(text);
      // The line the page adds to type on is not in the file, and an item J left alone is a name.
      const texts = (n: TextNote): string =>
        n.blocks
          .map((b) => (b.type === "table" ? JSON.stringify(b.rows) : blockText(b)))
          .join("\n")
          .replace(/^[JK]\. /gm, "")
          .trimEnd();
      expect(texts(stored), `${log.join("\n")}\n=>\n${text}`).toBe(texts(note));
      expect(encodeNote(stored)).toBe(text);
    }
  });
});

describe("styled text others wrote", () => {
  const run = (text: string, marks = 0): { text: string; marks: number } => ({ text, marks });

  it("leaves formulas, code, links and addresses alone", () => {
    for (const text of [
      "\\(x \\to 0\\)",
      "$a * b * c$ and $\\{x\\}$",
      "`**not bold**`",
      "``a ` b``",
      "[x](http://a.b/_c_)",
      "http://a.b/_c_/d",
      "[[_private_ note]]",
      '<span class="_a_">',
      "snake_case_name",
      "Name: ______",
      "2 * 3 * 4",
      "$5 and $6",
    ]) {
      expect(decodeInline(text), text).toEqual([run(text)]);
      expect(encodeInline([run(text)]), text).toBe(text);
    }
  });

  it("reads underscores as italic and bold", () => {
    expect(decodeInline("_a b_ c")).toEqual([run("a b", 2), run(" c")]);
    expect(decodeInline("__a__ _b")).toEqual([run("a", 1), run(" _b")]);
    expect(decodeInline("**a _b_**")).toEqual([run("a ", 1), run("b", 3)]);
  });

  it("escapes only what would read as a mark", () => {
    expect(encodeInline([run("a *b* c")])).toBe("a \\*b\\* c");
    expect(encodeInline([run("_a_")])).toBe("\\_a\\_");
    expect(encodeInline([run("$a"), run("b$", 1)])).toBe("\\$a**b\\$**");
  });
});

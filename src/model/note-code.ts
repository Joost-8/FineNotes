/**
 * Code blocks in a text note: runs of monostyled lines that share a fence,
 * their language, and the colours of their words. PURE: the highlighter is
 * Obsidian's own (Prism), handed in as its tokens.
 */

import {
  CODE,
  blockText,
  codeEdges,
  removeBlock,
  replaceBlock,
  textBlock,
  type NoteBlock,
  type NoteEdit,
  type NotePoint,
  type TextBlock,
  type TextNote,
} from "./text-note";

/** The languages offered, by what the fence says; any other a file names is kept and shown. */
export const CODE_LANGUAGES: ReadonlyArray<[string, string]> = [
  ["bash", "Bash"],
  ["c", "C"],
  ["cpp", "C++"],
  ["csharp", "C#"],
  ["css", "CSS"],
  ["go", "Go"],
  ["haskell", "Haskell"],
  ["html", "HTML"],
  ["java", "Java"],
  ["javascript", "JavaScript"],
  ["json", "JSON"],
  ["kotlin", "Kotlin"],
  ["latex", "LaTeX"],
  ["matlab", "MATLAB"],
  ["python", "Python"],
  ["r", "R"],
  ["rust", "Rust"],
  ["sql", "SQL"],
  ["swift", "Swift"],
  ["typescript", "TypeScript"],
  ["yaml", "YAML"],
];

const SHORT: Readonly<Record<string, string>> = {
  js: "javascript",
  ts: "typescript",
  py: "python",
  sh: "bash",
  shell: "bash",
  "c++": "cpp",
  cs: "csharp",
  "c#": "csharp",
  hs: "haskell",
  tex: "latex",
  yml: "yaml",
  rs: "rust",
  kt: "kotlin",
};

/** The language a fence's words name (`python`, `python {1,3}`), in lower case; "" for none. */
export function codeLanguage(code: string | undefined): string {
  const word = /^[^\s{,]+/.exec(code ?? "")?.[0].toLowerCase() ?? "";
  return SHORT[word] ?? word;
}

/** The language's own name, or the fence's word for one not in the list; "" for none. */
export function languageName(code: string | undefined): string {
  const id = codeLanguage(code);
  return CODE_LANGUAGES.find(([key]) => key === id)?.[1] ?? id;
}

/** The first and last line of the code block line `index` is in, or null. */
export function codeBlockAt(
  blocks: readonly NoteBlock[],
  index: number,
): { from: number; to: number } | null {
  const block = blocks[index];
  if (block?.type !== "text" || block.kind !== "mono") return null;
  let from = index;
  let to = index;
  while (!codeEdges(blocks, from).start) from--;
  while (!codeEdges(blocks, to).end) to++;
  return { from, to };
}

/** The code a block holds, as it is copied. */
export function codeText(blocks: readonly NoteBlock[], index: number): string {
  const block = codeBlockAt(blocks, index);
  if (!block) return "";
  return blocks
    .slice(block.from, block.to + 1)
    .map((line) => blockText(line))
    .join("\n");
}

/** A fence's words with another language; what follows the first word (`{1,3}`) stays. */
export function withLanguage(code: string | undefined, language: string): string {
  return language === "" ? "" : (code ?? "").replace(/^[^\s{,]*/, language);
}

/**
 * Return on a code block's last line, where it ends the block: after the
 * closing fence typed as in Markdown, or on a second empty line. The caret
 * goes on in body text. Null: Return is a new line of code.
 */
export function leaveCode(note: TextNote, at: NotePoint): NoteEdit | null {
  const line = note.blocks[at.block];
  const block = codeBlockAt(note.blocks, at.block);
  if (line?.type !== "text" || !block || block.to !== at.block) return null;
  const text = blockText(line);
  if (/^`{3,}\s*$/.test(text) && at.offset === text.length) {
    return {
      note: replaceBlock(note, at.block, textBlock(line.id)),
      caret: { block: at.block, offset: 0 },
    };
  }
  const above = note.blocks[at.block - 1];
  if (text !== "" || at.block === block.from || blockText(above) !== "") return null;
  return {
    note: replaceBlock(removeBlock(note, at.block), at.block - 1, textBlock(line.id)),
    caret: { block: at.block - 1, offset: 0 },
  };
}

/** The note with the code block around line `index` in language `code` ("" for none). */
export function setCodeLanguage(note: TextNote, index: number, code: string): TextNote {
  const block = codeBlockAt(note.blocks, index);
  if (!block || (note.blocks[index] as TextBlock).code === (code || undefined)) return note;
  const blocks = note.blocks.slice();
  for (let i = block.from; i <= block.to; i++) {
    const line = blocks[i] as TextBlock;
    blocks[i] = textBlock(line.id, "mono", line.runs, {
      ...line,
      code,
      // A block of its own stays one under another that now has the same language.
      ...(i === block.from && i > 0 && blocks[i - 1].type === "text" ? { opens: true } : {}),
    });
  }
  return { blocks };
}

/** A line's words with its code blanked out, place for place: what may hold links. */
export function wordsOutsideCode(block: TextBlock): string {
  return block.runs
    .map((run) => (run.marks & CODE ? " ".repeat(run.text.length) : run.text))
    .join("");
}

/** The language a line typed as an opening fence names ("```python"), or null for any other line. */
export function typedFence(text: string): string | null {
  return /^`{3}\s*([^\s`]*)\s*$/.exec(text)?.[1] ?? null;
}

// ---------------------------------------------------------------- colours

export const CODE_COLOURS = [
  "comment",
  "keyword",
  "string",
  "function",
  "value",
  "operator",
  "property",
  "important",
] as const;
export type CodeColour = (typeof CODE_COLOURS)[number];

const COLOUR_OF: Readonly<Record<string, CodeColour>> = {
  comment: "comment",
  prolog: "comment",
  doctype: "comment",
  cdata: "comment",
  keyword: "keyword",
  atrule: "keyword",
  string: "string",
  char: "string",
  selector: "string",
  "attr-value": "string",
  "template-string": "string",
  "triple-quoted-string": "string",
  inserted: "string",
  function: "function",
  "class-name": "function",
  builtin: "function",
  number: "value",
  boolean: "value",
  constant: "value",
  symbol: "value",
  operator: "operator",
  entity: "operator",
  url: "operator",
  property: "property",
  tag: "property",
  "attr-name": "property",
  deleted: "property",
  regex: "important",
  important: "important",
  variable: "important",
};

/** A token as Prism gives them: plain text, or a type around more tokens. */
export type CodeToken =
  string | { readonly type: string; readonly content: CodeToken | readonly CodeToken[] };

export interface CodeSpan {
  /** Which line of the block, from 0, and where in it. */
  line: number;
  from: number;
  to: number;
  colour: CodeColour;
}

/** The coloured stretches of a code block, cut at its line breaks. */
export function codeSpans(tokens: CodeToken | readonly CodeToken[]): CodeSpan[] {
  const spans: CodeSpan[] = [];
  let line = 0;
  let at = 0;
  const walk = (token: CodeToken | readonly CodeToken[], colour: CodeColour | null): void => {
    if (typeof token === "string") {
      token.split("\n").forEach((part, i) => {
        if (i > 0) {
          line++;
          at = 0;
        }
        if (colour && part) {
          const last = spans[spans.length - 1];
          if (last && last.line === line && last.to === at && last.colour === colour) {
            last.to += part.length;
          } else spans.push({ line, from: at, to: at + part.length, colour });
        }
        at += part.length;
      });
    } else if (Array.isArray(token)) {
      for (const inner of token as readonly CodeToken[]) walk(inner, colour);
    } else {
      const { type, content } = token as Exclude<CodeToken, string>;
      walk(content, COLOUR_OF[type] ?? colour);
    }
  };
  walk(tokens, null);
  return spans;
}

/**
 * A text note's styled text as Markdown and back: bold, italic, strike,
 * underline and highlights. PURE.
 *
 * What other programs mean something by is left alone: a formula, a code
 * span, an address or a link's target is copied as it stands, and a
 * backslash is an escape only before a character this reader acts on, so
 * `\(x \to 0\)` stays those characters. Writing escapes as little as reads
 * back the same: "2 * 3" is written "2 * 3".
 */

import { formulaEnd } from "./note-links";
import {
  ANY_HIGHLIGHT,
  BOLD,
  CODE,
  HIGHLIGHT,
  HIGHLIGHTS,
  ITALIC,
  STRIKE,
  UNDERLINE,
  normalizeRuns,
  type Marks,
  type TextRun,
} from "./text-note";

/** Marks in the order they open; they close in reverse. */
const MARK_ORDER: ReadonlyArray<[Marks, string, string]> = [
  [BOLD, "**", "**"],
  [ITALIC, "*", "*"],
  [STRIKE, "~~", "~~"],
  [UNDERLINE, "<u>", "</u>"],
  [HIGHLIGHT, "==", "=="],
  // Markdown has one highlight; the other colours are Obsidian-readable HTML.
  ...HIGHLIGHTS.filter((h) => h.mark !== HIGHLIGHT).map((h): [Marks, string, string] => [
    h.mark,
    `<mark class="fn-${h.name}">`,
    "</mark>",
  ]),
];

const PUNCTUATION = /[!-/:-@[-`{-~]/;
/** The characters a backslash is an escape before; before any other it is a backslash. */
const ESCAPABLE = /[\\*~=<>_`#+\-.|!$%]/;
const WORD = /[\p{L}\p{N}_]/u;
/** Our own tags, which are marks and not text. */
const OWN_TAG = /^<\/?(?:u>|mark[ >])/i;

// ---------------------------------------------------------------- what is left alone

const WIKI_LINK = /\[\[[^\]\n]*\]\]/y;
const LINK_TARGET = /\]\([^()\s]*(?:\([^()\s]*\)[^()\s]*)*(?:\s+"[^"]*")?\)/y;
const ADDRESS = /https?:\/\/(?:(?!\\|\*|~~|==|<\/?(?:u|mark)\b)[^\s])+/y;
const TAG = /<\/?[a-z][^<>\n]*>/iy;
const COMMENT = /%%.*?%%/y;

function match(pattern: RegExp, text: string, at: number): string {
  pattern.lastIndex = at;
  return pattern.exec(text)?.[0] ?? "";
}

/** The length of the code span starting at `at`, or 0. */
function codeSpan(text: string, at: number): number {
  let ticks = 1;
  while (text[at + ticks] === "`") ticks++;
  for (let i = at + ticks; i < text.length; i++) {
    if (text[i] !== "`") continue;
    let run = 1;
    while (text[i + run] === "`") run++;
    if (run === ticks) return i + run - at;
    i += run - 1;
  }
  return 0;
}

/** The length of the formula starting at `at`, by Obsidian's rules, or 0. */
function formula(text: string, at: number): number {
  return Math.max(0, formulaEnd(text, at) - at);
}

/** How many characters from `at` on are copied as they stand: 0 for ordinary text. */
function opaqueAt(text: string, at: number): number {
  switch (text[at]) {
    case "`":
      return codeSpan(text, at);
    case "$":
      return formula(text, at);
    case "\\":
      // An escaped dollar keeps its backslash in the text (`note-links.ts` hides it).
      return text[at + 1] === "$" ? 2 : 0;
  }
  let found = "";
  switch (text[at]) {
    case "[":
      found = match(WIKI_LINK, text, at);
      break;
    case "]":
      found = match(LINK_TARGET, text, at);
      break;
    case "h":
      if (at === 0 || !WORD.test(text[at - 1])) {
        // An underscore it ends with may close an italic stretch.
        found = match(ADDRESS, text, at).replace(/_+$/, "");
      }
      break;
    case "<":
      if (!OWN_TAG.test(text.slice(at, at + 7))) found = match(TAG, text, at);
      break;
    case "%":
      found = match(COMMENT, text, at);
      break;
  }
  // A mark or an escape inside (a link's bold or underlined words) is still one.
  return /\*|~~|==|\\|<\/?(?:u>|mark[ >])/i.test(found) ? 0 : found.length;
}

// ---------------------------------------------------------------- writing

/**
 * How much is escaped: 0 only what is certain to be read as something else,
 * 1 every character marks are made of, 2 those and what opens a formula or
 * a code span. The least that reads back the same is written.
 */
type Care = 0 | 1 | 2;

function escapeText(text: string, care: Care): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const next = text[i + 1] ?? "";
    const opaque = care < 2 || (c === "\\" && next === "$") ? opaqueAt(text, i) : 0;
    if (opaque > 0) {
      out += text.slice(i, i + opaque);
      i += opaque - 1;
    } else if (c === "\\") {
      // At the end of a line a backslash is a line break.
      const acts = care === 0 ? ESCAPABLE.test(next) : PUNCTUATION.test(next);
      out += next === "" || acts ? "\\\\" : "\\";
    } else if (c === "<" && OWN_TAG.test(text.slice(i, i + 7))) {
      out += "\\<";
    } else if (care > 0 && (c === "*" || c === "~")) {
      out += `\\${c}`;
    } else if (care > 0 && c === "=" && (next === "=" || text[i - 1] === "=")) {
      out += "\\=";
    } else if (care > 0 && c === "_" && !(WORD.test(text[i - 1] ?? "") && WORD.test(next))) {
      out += "\\_";
    } else if (care === 2 && (c === "_" || c === "$" || c === "`" || c === "%")) {
      out += `\\${c}`;
    } else {
      out += c;
    }
  }
  return out;
}

/**
 * Runs with marks only on stretches that start and end on a non-space:
 * `**bold **` is not bold in Markdown, so the spaces at a marked run's edges
 * are written unmarked. Code keeps its spaces: they are inside its ticks.
 */
function tightRuns(runs: readonly TextRun[]): TextRun[] {
  const out: TextRun[] = [];
  for (const run of runs) {
    if (run.marks === 0 || run.marks & CODE) {
      out.push(run);
      continue;
    }
    const lead = /^\s*/.exec(run.text)?.[0] ?? "";
    const core = run.text.slice(lead.length).replace(/\s+$/, "");
    const trail = run.text.slice(lead.length + core.length);
    if (lead) out.push({ text: lead, marks: 0 });
    if (core) out.push({ text: core, marks: run.marks });
    if (trail) out.push({ text: trail, marks: 0 });
  }
  return normalizeRuns(out);
}

function write(runs: readonly TextRun[], care: Care): string {
  let out = "";
  /** The marks open now, outermost first: always in {@link MARK_ORDER}, so they nest one way. */
  const open: Marks[] = [];
  const reach = (marks: Marks): void => {
    const wanted = MARK_ORDER.filter(([mark]) => (marks & mark) !== 0);
    let shared = 0;
    while (shared < open.length && shared < wanted.length && open[shared] === wanted[shared][0]) {
      shared++;
    }
    // Close from the innermost out, down to what the next run still shares.
    while (open.length > shared) {
      const mark = open.pop();
      out += MARK_ORDER.find(([m]) => m === mark)?.[2] ?? "";
    }
    for (const [mark, opener] of wanted.slice(shared)) {
      out += opener;
      open.push(mark);
    }
  };
  for (const run of runs) {
    reach(run.marks & ~CODE);
    out += run.marks & CODE ? codeMark(run.text) : escapeText(run.text, care);
  }
  reach(0);
  return out;
}

/** Text as a code span: nothing in it is escaped, so its fence is longer than any ticks it holds. */
function codeMark(text: string): string {
  let longest = 0;
  for (const run of text.match(/`+/g) ?? []) longest = Math.max(longest, run.length);
  const fence = "`".repeat(longest + 1);
  // One space at each end is the fence's, not the code's: code that has its own gets one more.
  const pad = /^`|`$|^ .*\S.* $/.test(text) ? " " : "";
  return `${fence}${pad}${text}${pad}${fence}`;
}

/** What a code span holds: its ticks off, and the one space that keeps a tick apart from them. */
function codeInside(span: string): string {
  const ticks = /^`+/.exec(span)?.[0].length ?? 1;
  const text = span.slice(ticks, -ticks);
  return /^ (?=.*\S).* $/.test(text) ? text.slice(1, -1) : text;
}

function same(a: readonly TextRun[], b: readonly TextRun[]): boolean {
  return (
    a.length === b.length && a.every((run, i) => run.text === b[i].text && run.marks === b[i].marks)
  );
}

/** Runs as Markdown, with as few escapes as read back the same. */
export function encodeInline(runs: readonly TextRun[]): string {
  const tight = tightRuns(runs);
  for (const care of [0, 1] as const) {
    const text = write(tight, care);
    if (same(decodeInline(text), tight)) return text;
  }
  const text = write(tight, 2);
  if (!tight.some((run) => run.marks & CODE)) return text;
  // The dollars it escapes are read back with their backslash.
  const dollars = (all: readonly TextRun[]): TextRun[] =>
    all.map((run) => ({ ...run, text: run.text.replace(/\\\$/g, "$") }));
  if (same(dollars(decodeInline(text)), dollars(tight))) return text;
  // Code that Markdown would read into a link before it ("[[a" and code "]]"): its words come first.
  return encodeInline(normalizeRuns(tight.map((run) => ({ ...run, marks: run.marks & ~CODE }))));
}

// ---------------------------------------------------------------- reading

/** Whether `needle` occurs, unescaped, in `text` from `from` on. */
function later(text: string, needle: string, from: number): boolean {
  for (let i = from; i < text.length; i++) {
    if (text[i] === "\\") {
      i++;
      continue;
    }
    if (text.startsWith(needle, i)) return true;
    i += Math.max(0, opaqueAt(text, i) - 1);
  }
  return false;
}

/** Markdown as runs: the marks, and backslash escapes; all else is text. */
export function decodeInline(text: string): TextRun[] {
  const runs: TextRun[] = [];
  let marks: Marks = 0;
  let pending = "";
  /** What opened the bold and the italic that are open: `*` or `_` closes its own. */
  const by = { [BOLD]: "", [ITALIC]: "" } as Record<number, string>;
  const flush = (): void => {
    if (pending) runs.push({ text: pending, marks });
    pending = "";
  };
  const toggle = (mark: Marks, with_ = ""): void => {
    flush();
    marks ^= mark;
    if (mark === BOLD || mark === ITALIC) by[mark] = (marks & mark) !== 0 ? with_ : "";
  };
  const spaceAt = (index: number): boolean =>
    index < 0 || index >= text.length || /\s/.test(text[index]);
  const wordAt = (index: number): boolean =>
    index >= 0 && index < text.length && WORD.test(text[index]);
  /** Whether `mark` (one or two underscores) closes at `index`. */
  const closesAt = (mark: string, index: number): boolean =>
    text.startsWith(mark, index) && !spaceAt(index - 1) && !wordAt(index + mark.length);
  const closesLater = (mark: string, from: number): boolean => {
    for (let i = from; i < text.length; i++) {
      if (text[i] === "\\") i++;
      else if (closesAt(mark, i) && text[i - 1] !== "_") return true;
      else i += Math.max(0, opaqueAt(text, i) - 1);
    }
    return false;
  };
  /** An underscore mark at `i`: how many characters it took, 0 when it is text. */
  const underscore = (i: number): number => {
    for (const [mark, sign] of [
      [BOLD, "__"],
      [ITALIC, "_"],
    ] as const) {
      if ((marks & mark) !== 0) {
        if (by[mark] !== "_" || !closesAt(sign, i)) continue;
      } else if (
        !text.startsWith(sign, i) ||
        wordAt(i - 1) ||
        spaceAt(i + sign.length) ||
        text[i + sign.length] === "_" ||
        !closesLater(sign, i + sign.length + 1)
      ) {
        continue;
      }
      toggle(mark, "_");
      return sign.length;
    }
    return 0;
  };
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    const opaque = opaqueAt(text, i);
    if (opaque > 0 && c === "`") {
      flush();
      runs.push({ text: codeInside(text.slice(i, i + opaque)), marks: marks | CODE });
      i += opaque;
      continue;
    }
    if (opaque > 0) {
      pending += text.slice(i, i + opaque);
      i += opaque;
      continue;
    }
    if (c === "\\") {
      const next = text[i + 1] ?? "";
      // "1\)" at the start of a line is how "1)" is kept from being a list.
      const bracket =
        next === ")" && runs.length === 0 && /^\s*(?:\d{1,9}|[A-Za-z])$/.test(pending);
      if (bracket || ESCAPABLE.test(next)) {
        pending += next;
        i += 2;
        continue;
      }
    } else if (c === "_") {
      const took = underscore(i);
      if (took > 0) {
        i += took;
        continue;
      }
      // A row of underscores is a line to write on.
      while (text[i] === "_") {
        pending += "_";
        i++;
      }
      continue;
    } else if (c === "*") {
      const double = text[i + 1] === "*";
      // A mark that is open closes first; one only opens when it closes later.
      if (double && (marks & BOLD) !== 0 && by[BOLD] === "*" && !spaceAt(i - 1)) {
        toggle(BOLD);
        i += 2;
        continue;
      }
      if ((marks & ITALIC) !== 0 && by[ITALIC] === "*" && !spaceAt(i - 1)) {
        toggle(ITALIC);
        i += 1;
        continue;
      }
      if (double && (marks & BOLD) === 0 && !spaceAt(i + 2) && later(text, "**", i + 2)) {
        toggle(BOLD, "*");
        i += 2;
        continue;
      }
      if (!double && (marks & ITALIC) === 0 && !spaceAt(i + 1) && later(text, "*", i + 1)) {
        toggle(ITALIC, "*");
        i += 1;
        continue;
      }
    } else if (c === "~" && text[i + 1] === "~") {
      if ((marks & STRIKE) !== 0 || later(text, "~~", i + 2)) {
        toggle(STRIKE);
        i += 2;
        continue;
      }
    } else if (c === "=" && text[i + 1] === "=") {
      if ((marks & HIGHLIGHT) !== 0 || (!spaceAt(i + 2) && later(text, "==", i + 2))) {
        toggle(HIGHLIGHT);
        i += 2;
        continue;
      }
    } else if (c === "<") {
      const tag = text.slice(i, i + 4).toLowerCase();
      if (
        tag.startsWith("<u>") &&
        (marks & UNDERLINE) === 0 &&
        later(text.toLowerCase(), "</u>", i)
      ) {
        toggle(UNDERLINE);
        i += 3;
        continue;
      }
      if (tag === "</u>" && (marks & UNDERLINE) !== 0) {
        toggle(UNDERLINE);
        i += 4;
        continue;
      }
      const open = /^<mark(?: class="fn-([a-z]+)")?>/i.exec(text.slice(i, i + 32));
      if (open && (marks & ANY_HIGHLIGHT) === 0 && later(text.toLowerCase(), "</mark>", i)) {
        const tint = HIGHLIGHTS.find((h) => h.name === (open[1] ?? "yellow").toLowerCase());
        toggle(tint?.mark ?? HIGHLIGHT);
        i += open[0].length;
        continue;
      }
      if (text.slice(i, i + 7).toLowerCase() === "</mark>" && (marks & ANY_HIGHLIGHT) !== 0) {
        toggle(marks & ANY_HIGHLIGHT);
        i += 7;
        continue;
      }
    }
    pending += c;
    i++;
  }
  flush();
  return normalizeRuns(runs);
}

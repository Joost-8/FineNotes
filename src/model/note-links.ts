/**
 * What a text note's typed text shows as something else than its letters:
 * links as Obsidian finds them (`[[Note]]`, `[[Note|shown text]]`), Markdown
 * links (`[words](address)`), bare web addresses, and formulas (`$x^2$`,
 * `$$x^2$$`). PURE.
 *
 * The page draws them while you type (`note-editor.ts`): a link shows only
 * its words, a formula is set as in print, and either shows its source while
 * the caret is in it. The Markdown on disk is unchanged, so Obsidian's own
 * links and backlinks see them as in any note.
 */

export interface TextMark {
  /** `link` points into the vault, `url` anywhere else; `formula` is LaTeX; `escape` a `\$` that is money. */
  readonly kind: "link" | "url" | "formula" | "escape";
  /** Character offsets in the line, end exclusive. */
  readonly from: number;
  readonly to: number;
  /** A link's target, its `#heading` with it, without the `|text`; an address; or a formula's LaTeX. */
  readonly target: string;
  /** What shows of a link; the rest of it is hidden while the caret is elsewhere. */
  readonly shown?: { readonly from: number; readonly to: number };
  /** A formula written with `$$`: set as on a line of its own. */
  readonly display?: true;
}

const WIKI = /\[\[([^[\]\n|]+?)(?:\|([^[\]\n]*))?\]\]/y;
const LINK = /\[([^[\]\n]+)\]\(([^()\s]*(?:\([^()\s]*\)[^()\s]*)*)\)/y;
const ADDRESS = /https?:\/\/[^\s<>]+/y;

function at(pattern: RegExp, text: string, from: number): RegExpExecArray | null {
  pattern.lastIndex = from;
  return pattern.exec(text);
}

/** The end of the formula that opens at `from`, by Obsidian's rules, or 0. */
export function formulaEnd(text: string, from: number): number {
  if (text[from + 1] === "$") {
    const close = text.indexOf("$$", from + 2);
    return close > from + 2 ? close + 2 : 0;
  }
  if (/\s/.test(text[from + 1] ?? " ")) return 0;
  for (let i = from + 1; i < text.length; i++) {
    if (text[i] === "\\") i++;
    else if (text[i] === "$") {
      const closes = i > from + 1 && !/\s/.test(text[i - 1]) && !/\d/.test(text[i + 1] ?? "");
      return closes ? i + 1 : 0;
    }
  }
  return 0;
}

/** An address without the full stop, comma or bracket the sentence round it ends with. */
function trimAddress(address: string): string {
  let out = address.replace(/[.,;:!?'"]+$/, "");
  while (out.endsWith(")") && out.split(")").length > out.split("(").length) out = out.slice(0, -1);
  return out;
}

function markAt(text: string, from: number): TextMark | null {
  switch (text[from]) {
    case "[": {
      const wiki = at(WIKI, text, from);
      if (wiki) {
        const to = from + wiki[0].length;
        const target = wiki[1].trim();
        const words = wiki[2] ? from + 2 + wiki[1].length + 1 : from + 2;
        const end = wiki[2] ? to - 2 : from + 2 + wiki[1].length;
        return { kind: "link", from, to, target, shown: { from: words, to: end } };
      }
      const link = at(LINK, text, from);
      if (!link || link[2] === "" || link[1].trim() === "") return null;
      const outside = /^[a-z][a-z\d+.-]*:/i.test(link[2]);
      return {
        kind: outside ? "url" : "link",
        from,
        to: from + link[0].length,
        target: outside ? link[2] : decoded(link[2]),
        shown: { from: from + 1, to: from + 1 + link[1].length },
      };
    }
    case "h": {
      if (from > 0 && /[\p{L}\p{N}_]/u.test(text[from - 1])) return null;
      const found = at(ADDRESS, text, from);
      const address = found ? trimAddress(found[0]) : "";
      if (!/^https?:\/\/[^\s/]/.test(address)) return null;
      return { kind: "url", from, to: from + address.length, target: address };
    }
    case "\\": {
      // Kept in the text, or a price written with it would turn into a formula.
      if (text[from + 1] !== "$") return null;
      return {
        kind: "escape",
        from,
        to: from + 2,
        target: "$",
        shown: { from: from + 1, to: from + 2 },
      };
    }
    case "$": {
      const to = formulaEnd(text, from);
      if (to === 0) return null;
      const display = text[from + 1] === "$";
      const edge = display ? 2 : 1;
      const target = text.slice(from + edge, to - edge).trim();
      if (target === "") return null;
      return { kind: "formula", from, to, target, ...(display ? { display } : {}) };
    }
  }
  return null;
}

function decoded(target: string): string {
  try {
    return decodeURIComponent(target);
  } catch {
    return target;
  }
}

/** The links and formulas in a line of text, in order. */
export function findMarks(text: string): TextMark[] {
  const out: TextMark[] = [];
  if (!/[[$]|https?:/.test(text)) return out;
  for (let i = 0; i < text.length; i++) {
    const mark = markAt(text, i);
    if (!mark) {
      if (text[i] === "\\") i++;
      continue;
    }
    out.push(mark);
    i = mark.to - 1;
  }
  return out;
}

/** A short key for a line's marks: the page redraws a line only when it changes. */
export function marksKey(marks: readonly TextMark[]): string {
  return marks
    .map((m) => `${m.kind[0]}${m.from}-${m.to}${m.kind === "formula" ? `:${m.target}` : ""}`)
    .join(",");
}

/** The mark the caret is in or right against, or null: that one shows its source. */
export function markOpenAt(marks: readonly TextMark[], caret: number): TextMark | null {
  return marks.find((m) => caret >= m.from && caret <= m.to) ?? null;
}

/** The formula a line is, when it is nothing else: it stands on its own, centred. */
export function lineFormula(text: string, marks: readonly TextMark[]): TextMark | null {
  const [only] = marks;
  if (marks.length !== 1 || !only.display) return null;
  const rest = text.slice(0, only.from) + text.slice(only.to);
  return rest.trim() === "" ? only : null;
}

/** A line as it reads: links by their words. */
export function shownText(text: string): string {
  let out = "";
  let i = 0;
  for (const mark of findMarks(text)) {
    if (!mark.shown) continue;
    out += text.slice(i, mark.from) + text.slice(mark.shown.from, mark.shown.to);
    i = mark.to;
  }
  return out + text.slice(i);
}

// ---------------------------------------------------------------- making links

const SCHEME = /^(?:https?|mailto|tel|obsidian|zotero):/i;

/** Whether an address is one a tap may open: never a script or a file of the device. */
export function mayOpen(address: string): boolean {
  return SCHEME.test(address);
}

/** One web address and nothing else, as it is pasted over words; else null. */
export function onlyAddress(text: string): string | null {
  const clean = text.trim();
  return /^https?:\/\/[^\s<>]+$/i.test(clean) ? linkTarget(clean) : null;
}

/** An address as a Markdown link can hold it: brackets and spaces encoded. */
function linkTarget(address: string): string {
  return address.replace(/[()\s]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/**
 * What to put before and after `words` to make them a link to `to`: the name
 * of a note (`isNote`), or an address, whose `https://` may be left out. Null
 * where the words cannot be a link's.
 */
export function linkAround(
  words: string,
  to: string,
  isNote: (name: string) => boolean,
): { before: string; after: string } | null {
  const target = to.trim();
  if (target === "" || /[[\]\n]/.test(words)) return null;
  if (isNote(target)) {
    if (words === "" || words === target)
      return { before: "[[", after: words ? "]]" : `${target}]]` };
    if (words.includes("|")) return null;
    return { before: `[[${target}|`, after: "]]" };
  }
  const address = SCHEME.test(target)
    ? target
    : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target)
      ? `mailto:${target}`
      : /^[^\s/]+\.[^\s/]+/.test(target)
        ? `https://${target}`
        : null;
  if (!address) return null;
  const safe = linkTarget(address);
  if (words === "") {
    const bare = /^https?:/i.test(safe);
    return bare ? { before: safe, after: "" } : { before: `[${target}](${safe})`, after: "" };
  }
  return { before: "[", after: `](${safe})` };
}

/**
 * The link being typed before the caret: `[[` and what follows it, up to the
 * caret, with no `]]` yet. Its start offset (at the `[[`) and the query.
 */
export function openLinkAt(text: string, caret: number): { from: number; query: string } | null {
  const before = text.slice(0, caret);
  const start = before.lastIndexOf("[[");
  if (start < 0) return null;
  const query = before.slice(start + 2);
  if (/[\]\n|]/.test(query) || query.length > 80) return null;
  return { from: start, query };
}

/**
 * The names that best match a query: those that start with it first, then
 * those with a word that does, then any that contain it; shorter first within
 * each. At most `limit`.
 */
export function rankNames(names: readonly string[], query: string, limit = 6): string[] {
  const q = query.trim().toLowerCase();
  const scored: Array<{ name: string; rank: number }> = [];
  for (const name of names) {
    const low = name.toLowerCase();
    let rank: number;
    if (q === "") rank = 3;
    else if (low.startsWith(q)) rank = 0;
    else if (low.split(/[\s\-_./]+/).some((word) => word.startsWith(q))) rank = 1;
    else if (low.includes(q)) rank = 2;
    else continue;
    scored.push({ name, rank });
  }
  scored.sort(
    (a, b) => a.rank - b.rank || a.name.length - b.name.length || a.name.localeCompare(b.name),
  );
  return scored.slice(0, limit).map((s) => s.name);
}

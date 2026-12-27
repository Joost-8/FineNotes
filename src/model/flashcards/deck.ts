/**
 * A notebook's cards as a Markdown file, `<Notebook> flashcards.md`, in the
 * form Obsidian's Spaced Repetition plugin reads:
 *
 * ```text
 * #flashcards/Physics
 *
 * What is force?
 * ?
 * Mass times acceleration <!--card:ab12cd34 page:k3j2h1g0-->
 * ```
 *
 * An empty line ends a card. Everything else in the file (headings, the
 * user's own notes, that plugin's `<!--SR:…-->` marks) is kept as it is: an
 * edit replaces the lines of its one card.
 *
 * The card's mark stands at the end of its last line, never on a line of its
 * own: the Spaced Repetition parser drops a line that starts with `<!--`
 * together with the line after it, which would run two cards together.
 *
 * Pure: no DOM, no Obsidian. The file is a contract with other apps that
 * read it (`contracts/api.md`, "Flashcards").
 */

/**
 * One card. `id` is its mark's; a card written by hand without one is known
 * by its words until it is first edited here.
 */
export interface Flashcard {
  id: string;
  front: string;
  back: string;
  /** The notebook page it was made on (the page's id). */
  page?: string;
}

/** What a card file holds. */
export interface Deck {
  cards: Flashcard[];
  /** Left out of what is due (`flashcards-paused: true` in the properties). */
  paused: boolean;
}

const MARK = "<!--card:";
const SR_MARK = "<!--SR:";
const PAUSED = "flashcards-paused";

/** A card and the lines it takes up (`first` up to, not with, `end`). */
interface Found {
  card: Flashcard;
  /** Asked both ways by the Spaced Repetition plugin (`??`, `:::`): stays so when edited. */
  reversed: boolean;
  first: number;
  end: number;
  /** The Spaced Repetition plugin's marks, kept when the card is edited. */
  sr: string[];
}

export function readDeck(text: string): Deck {
  const lines = split(text);
  const end = properties(lines);
  return {
    cards: find(lines).map((found) => found.card),
    paused: end !== null && lines.slice(1, end).some((line) => property(line, PAUSED) === "true"),
  };
}

/** `text` with `card` added at its end. An empty `text` is a new file, its deck named after the notebook. */
export function addCard(text: string, notebook: string, card: Flashcard): string {
  const lines = split(text);
  const body = bodyStart(lines);
  if (lines.slice(body).every(isBlank)) {
    lines.length = Math.min(lines.length, body);
    lines.push(deckTag(notebook));
  }
  trimEnd(lines);
  // A code block left open would take the card in.
  const fence = openFence(lines.slice(body));
  if (fence !== null) lines.push(fence);
  lines.push("", ...written(card, []));
  return finish(text, lines);
}

/** `text` with the card's words changed; null when it is not there any more. */
export function editCard(text: string, id: string, front: string, back: string): string | null {
  const lines = split(text);
  const found = find(lines).find((f) => f.card.id === id);
  if (!found) return null;
  return replace(
    text,
    lines,
    found,
    written({ ...found.card, front, back }, found.sr, found.reversed),
  );
}

/** `text` without the card; null when it is not there any more. */
export function removeCard(text: string, id: string): string | null {
  const lines = split(text);
  const found = find(lines).find((f) => f.card.id === id);
  return found ? replace(text, lines, found, []) : null;
}

/** `text` with the deck paused, or going on. */
export function setPaused(text: string, paused: boolean): string {
  const lines = split(text);
  const end = properties(lines);
  if (end !== null) {
    const inside = lines.slice(1, end).filter((line) => property(line, PAUSED) === null);
    if (paused) inside.push(`${PAUSED}: true`);
    if (inside.length === 0) lines.splice(0, end + 1);
    else lines.splice(1, end - 1, ...inside);
  } else if (paused) {
    lines.unshift("---", `${PAUSED}: true`, "---");
  }
  return finish(text, lines);
}

/**
 * Whether a file named like a card file is one, by what it holds: a card
 * made here, or, beside its notebook (`hasNotebook`), what says it is for
 * cards. Any other file with that name is a note of the user's own.
 */
export function isCardFile(text: string, hasNotebook: boolean): boolean {
  if (/<!--card:\w/.test(text)) return true;
  if (!hasNotebook) return false;
  if (text.includes(SR_MARK)) return true;
  const lines = split(text);
  const body = bodyStart(lines);
  if (/(?:^|\s)#flashcards(?![\w-])/i.test(lines.slice(body).join("\n"))) return true;
  let inTags = false;
  return lines.slice(0, body).some((line) => {
    if (property(line, PAUSED) !== null) return true;
    if (/^\S/.test(line) && !line.startsWith("-")) inTags = /^tags?:/i.test(line);
    return inTags && /(?:^|[\s,["'#])flashcards(?![\w-])/i.test(line.replace(/^tags?:/i, " "));
  });
}

// --- Reading -------------------------------------------------------------------

// Not `trim`: that one also takes a byte order mark, and the words' id must
// come out the same in every reader of the file.
const LEADING = /^\p{White_Space}+/u;
const TRAILING = /\p{White_Space}+$/u;
const trimmed = (text: string): string => text.replace(LEADING, "").replace(TRAILING, "");
const trimmedEnd = (text: string): string => text.replace(TRAILING, "");
const isBlank = (line: string): boolean => trimmed(line) === "";

function split(text: string): string[] {
  return text.split("\n").map((line) => (line.endsWith("\r") ? line.slice(0, -1) : line));
}

/** The line that closes the properties (`---` … `---`) at the top, if any. */
function properties(lines: readonly string[]): number | null {
  if (trimmedEnd(lines[0] ?? "") !== "---") return null;
  const end = lines.findIndex((line, i) => i > 0 && trimmedEnd(line) === "---");
  return end < 0 ? null : end;
}

/** The first line after the properties. */
function bodyStart(lines: readonly string[]): number {
  const end = properties(lines);
  return end === null ? 0 : end + 1;
}

function property(line: string, name: string): string | null {
  return line.startsWith(`${name}:`) ? trimmed(line.slice(name.length + 1)) : null;
}

/** The fence a line opens a code block with (three or more ` or ~). */
function fenceOf(line: string): string | null {
  return /^(?:`{3,}|~{3,})/.exec(line)?.[0] ?? null;
}

/** The fence still open at the end of `lines`. */
function openFence(lines: readonly string[]): string | null {
  let open: string | null = null;
  for (const line of lines) {
    if (open === null) open = fenceOf(line);
    else if (line.startsWith(open)) open = null;
  }
  return open;
}

function find(lines: readonly string[]): Found[] {
  const found: Found[] = [];
  const add = (card: Found | null): void => void (card && found.push(card));
  let i = bodyStart(lines);
  while (i < lines.length) {
    if (isBlank(lines[i])) {
      i++;
      continue;
    }
    // A paragraph, the empty lines of its code blocks in it.
    const first = i;
    let separator = -1;
    const inline: number[] = [];
    let fence: string | null = null;
    for (; i < lines.length && (fence !== null || !isBlank(lines[i])); i++) {
      const line = lines[i];
      if (fence !== null) {
        if (line.startsWith(fence)) fence = null;
        continue;
      }
      fence = fenceOf(line);
      if (isSeparator(trimmed(line)) && i > first && separator < 0) separator = i;
      else if (inlineParts(line)) inline.push(i);
    }
    if (separator >= 0) {
      const front = lines.slice(first, separator).join("\n");
      add(
        cardOf(
          front,
          lines.slice(separator + 1, i).join("\n"),
          first,
          i,
          [],
          trimmed(lines[separator]) === "??",
        ),
      );
      continue;
    }
    for (const at of inline) {
      // That plugin's mark on the next line is the card's.
      const end = lines[at + 1]?.startsWith(SR_MARK) ? at + 2 : at + 1;
      const parts = inlineParts(lines[at]);
      if (parts) add(cardOf(parts[0], parts[1], at, end, lines.slice(at + 1, end), parts[2]));
    }
  }
  tellApart(found);
  return found;
}

/** Two cards with one id (a card copied by hand): the later ones get `-2`, `-3`… */
function tellApart(found: readonly Found[]): void {
  const taken = new Set<string>();
  for (const { card } of found) {
    const { id } = card;
    for (let n = 2; taken.has(card.id); n++) card.id = `${id}-${n}`;
    taken.add(card.id);
  }
}

/** `Question::Answer` (or `:::`, `reversed`: asked both ways there, one way here). */
function inlineParts(line: string): [front: string, back: string, reversed: boolean] | null {
  const at = line.indexOf("::");
  if (at < 0 || line.slice(0, at).split("`").length % 2 === 0) return null;
  const front = trimmed(line.slice(0, at));
  const back = trimmed(line.slice(at).replace(/^:+/, ""));
  return front !== "" && back !== "" ? [front, back, line.startsWith(":::", at)] : null;
}

function cardOf(
  frontText: string,
  backText: string,
  first: number,
  end: number,
  after: readonly string[],
  reversed: boolean,
): Found | null {
  const sr = [...after];
  let text = backText;
  for (let cut = takeMark(text, SR_MARK); cut; cut = takeMark(text, SR_MARK)) {
    sr.push(cut.mark);
    text = cut.rest;
  }
  let id: string | undefined;
  let page: string | undefined;
  for (let cut = takeMark(text, MARK); cut; cut = takeMark(text, MARK)) {
    const words = cut.mark
      .slice(MARK.length, -3)
      .split(/\p{White_Space}+/u)
      .filter((word) => word !== "");
    id = words[0];
    page = words
      .slice(1)
      .find((word) => word.startsWith("page:"))
      ?.slice("page:".length);
    text = cut.rest;
  }
  const front = unescape(trimmed(frontText));
  const back = unescape(trimmed(text));
  if (front === "" || (back === "" && id === undefined)) return null;
  const card: Flashcard = { id: id ?? wordsId(front, back), front, back };
  if (page !== undefined) card.page = page;
  return { card, reversed, first, end, sr };
}

/** The first `<!--…-->` starting with `start`, and the text without it. */
function takeMark(text: string, start: string): { mark: string; rest: string } | null {
  const from = text.indexOf(start);
  const close = from < 0 ? -1 : text.indexOf("-->", from);
  if (close < 0) return null;
  // A mark on a line of its own takes the line with it.
  const before = text
    .slice(0, from)
    .replace(/[ \t]+$/, "")
    .replace(/\n$/, "");
  return { mark: text.slice(from, close + 3), rest: before + text.slice(close + 3) };
}

/** An id made of a card's words (FNV-1a, 64 bits), for one that carries no mark. */
function wordsId(front: string, back: string): string {
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(`${front}\n?\n${back}`)) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
  }
  return `w${hash.toString(16).padStart(16, "0")}`;
}

// --- Writing -------------------------------------------------------------------

/** The card's lines. */
function written(card: Flashcard, sr: readonly string[], reversed = false): string[] {
  const back = safe(card.back);
  // A notebook kept as page files has ids like `ab12cd34.1`.
  const page = card.page !== undefined && /^[\w.]+$/.test(card.page) ? ` page:${card.page}` : "";
  const mark = ` ${MARK}${card.id}${page}-->`;
  const last = back.length - 1;
  // After a code block, on its own line: a space first, so that line does not
  // start with `<!--`.
  if (last >= 0 && fenceOf(back[last]) === null) back[last] += mark;
  else back.push(mark);
  return [...safe(card.front), reversed ? "??" : "?", ...back, ...sr];
}

/**
 * Typed words as lines a card can hold: no empty line outside a code block
 * (it would end the card), none that reads as the line between the sides or
 * as a comment, no code block left open.
 */
function safe(words: string): string[] {
  const plain = words
    .replace(/\r\n?/g, "\n")
    .split(MARK)
    .join("<!-- card:")
    .split(SR_MARK)
    .join("<!-- SR:");
  const out: string[] = [];
  let open: string | null = null;
  for (const raw of trimmed(plain).split("\n")) {
    const line = trimmedEnd(raw);
    if (open !== null) {
      if (line.startsWith(open)) open = null;
      out.push(line);
    } else if (line !== "") {
      open = fenceOf(line);
      out.push(needsEscape(trimmed(line)) ? `\\${trimmed(line)}` : line);
    }
  }
  if (open !== null) out.push(open);
  return out;
}

const isSeparator = (line: string): boolean => line === "?" || line === "??";
const needsEscape = (line: string): boolean => isSeparator(line) || line.startsWith("<!--");

function unescape(words: string): string {
  let open: string | null = null;
  return words
    .split("\n")
    .map((line) => {
      if (open !== null) {
        if (line.startsWith(open)) open = null;
        return line;
      }
      open = fenceOf(line);
      return line.startsWith("\\") && needsEscape(line.slice(1)) ? line.slice(1) : line;
    })
    .join("\n");
}

/** `#flashcards/Physics`: the deck's tag, letters and digits kept. */
function deckTag(notebook: string): string {
  const name = notebook.replace(/[^\p{Alphabetic}\p{N}_]+/gu, "-").replace(/^-|-$/g, "");
  return name === "" ? "#flashcards" : `#flashcards/${name}`;
}

function replace(
  text: string,
  lines: readonly string[],
  { first, end }: Found,
  card: string[],
): string {
  const before = lines.slice(0, first);
  const after = lines.slice(end);
  const noneOrBlank = (line: string | undefined): boolean => line === undefined || isBlank(line);
  if (card.length === 0) {
    // The empty line after the card goes with it.
    if (noneOrBlank(before.at(-1)) && after.length > 0 && isBlank(after[0])) after.shift();
  } else {
    // Cards that stood on lines side by side get their empty lines.
    if (!noneOrBlank(before.at(-1)) && bodyStart(lines) !== first) card.unshift("");
    if (!noneOrBlank(after[0])) card.push("");
  }
  return finish(text, [...before, ...card, ...after]);
}

function trimEnd(lines: string[]): void {
  while (lines.length > 0 && isBlank(lines[lines.length - 1])) lines.pop();
}

/** The lines as a file again, in `before`'s line ends, one at its end. */
function finish(before: string, lines: string[]): string {
  trimEnd(lines);
  if (lines.length === 0) return "";
  const end = before.includes("\r\n") ? "\r\n" : "\n";
  return lines.join(end) + end;
}

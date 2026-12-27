/**
 * The pages an answer points at. The model writes them as links in its
 * Markdown, `[Ohm's law](<page:3#V = IR>)`: the chat shows each as a card
 * with a picture of the page, and a saved chat still reads as a sentence.
 *
 * After `page:` comes the page (from 1), then where on it after a `#` (an id
 * of `read_objects`, or some words that stand there), then, for another
 * notebook, its path after an `@`. Only a notebook's: nothing else opens at
 * a page.
 *
 * PURE: no DOM, no Obsidian.
 */

export interface PageLink {
  /** The words of the link. */
  label: string;
  /** From 1. */
  page: number;
  /** An id, or words that stand there. */
  spot: string | null;
  /** Another notebook's path in the vault; null: this one. */
  notebook: string | null;
}

/** Most cards under one answer. */
export const MAX_PAGE_CARDS = 12;
const SCHEME = "page:";
const NOTEBOOK = /[^/]\.(notebook|page|ink|practice)\.md$/i;

/** `page:3#ink:s12@Physics/Week 2.notebook.md`, read; null when it is not that. */
export function pageTarget(link: string): Omit<PageLink, "label"> | null {
  const bare = link.trim().replace(/^<|>$/g, "");
  const match = /^page:(\d+)(.*)$/s.exec(bare);
  const page = Number(match?.[1]);
  if (!match || !Number.isSafeInteger(page) || page < 1) return null;
  const rest = match[2];
  // An `@` may also stand among the words of the spot ("5 V @ 2 A").
  const at = rest.lastIndexOf("@");
  const path = at < 0 ? "" : decoded(rest.slice(at + 1)).trim();
  let spot = rest;
  let notebook = "";
  if (at >= 0 && NOTEBOOK.test(path)) [spot, notebook] = [rest.slice(0, at), path];
  else if (at === 0 && !/\.md$/i.test(path)) [spot, notebook] = ["", `${path}.notebook.md`];
  if (spot !== "" && !spot.startsWith("#")) return null;
  notebook = notebook.replace(/^\/+|\/+$/g, "");
  // A path never leaves the vault, nor names a hidden file.
  if (notebook.includes("\\") || notebook.split("/").some((part) => part.startsWith("."))) {
    return null;
  }
  return { page, spot: decoded(spot.slice(1)).trim() || null, notebook: notebook || null };
}

/** Percent escapes undone; text that is not escaped stays. */
function decoded(text: string): string {
  return text.replace(/(%[0-9a-f]{2})+/gi, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run;
    }
  });
}

/** Where a link's target ends: its `)`, past pairs of brackets inside it; -1 when it does not. */
function linkEnd(text: string): number {
  if (text.startsWith("<")) {
    const end = text.indexOf(">)");
    return end < 0 || text.slice(0, end).includes("\n") ? -1 : end + 1;
  }
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\n") return -1;
    if (c === "(") depth++;
    else if (c === ")" && depth-- === 0) return i;
  }
  return -1;
}

/** The `[` that opens the label ending at the end of `text`; -1 when there is none. */
function labelStart(text: string): number {
  let depth = 0;
  for (let i = text.length - 1; i >= 0; i--) {
    const c = text[i];
    if (c === "\n") return -1;
    if (c === "]") depth++;
    else if (c === "[" && depth-- === 0) return i;
  }
  return -1;
}

/**
 * `text` with each `page:` link given to `write` (its label as written, and
 * where it leads; null when that is nowhere) and what that gives in its place.
 */
function each(text: string, write: (label: string, link: PageLink | null) => string): string {
  let out = "";
  let rest = text;
  for (;;) {
    const at = rest.indexOf("](");
    if (at < 0) return out + rest;
    const after = rest.slice(at + 2);
    const open = labelStart(rest.slice(0, at));
    const end = open < 0 ? -1 : linkEnd(after);
    const link = after.slice(0, Math.max(0, end));
    if (end < 0 || !link.replace(/^</, "").startsWith(SCHEME)) {
      out += rest.slice(0, at + 2);
      rest = after;
      continue;
    }
    const label = rest.slice(open + 1, at);
    const target = pageTarget(link);
    const plain = label.replace(/[*`]/g, "").trim();
    out += rest.slice(0, open) + write(label, target && { label: plain, ...target });
    rest = after.slice(end + 1);
  }
}

/**
 * The address a page link has in the chat, with its number: what a tap on its
 * words finds it by. A place in the text itself, which every renderer keeps.
 */
const IN_CHAT = "#finenotes-page-";

/** `answer` as the chat shows it, and the links in it by number; one that leads nowhere is its words. */
export function linksForChat(answer: string): { markdown: string; links: PageLink[] } {
  const links: PageLink[] = [];
  const markdown = each(answer, (label, link) =>
    link ? `[${label}](${IN_CHAT}${links.push(link) - 1})` : label,
  );
  return { markdown, links };
}

/** Which of {@link linksForChat}'s links the address `href` is, or -1. */
export function linkInChat(href: string): number {
  return href.startsWith(IN_CHAT) ? Number(href.slice(IN_CHAT.length)) : -1;
}

/** The pages `answer` points at, in order, one card for each place. */
export function pageCards(answer: string): PageLink[] {
  const found: PageLink[] = [];
  const same = (a: PageLink, b: PageLink): boolean =>
    a.page === b.page && a.notebook === b.notebook;
  each(answer, (label, link) => {
    const known = link && found.some((f) => same(f, link) && f.spot === link.spot);
    if (link && !known && found.length < MAX_PAGE_CARDS) found.push(link);
    return label;
  });
  // A page alone says nothing beside a place on that page.
  return found.filter((f) => f.spot !== null || !found.some((o) => o.spot !== null && same(o, f)));
}

/** `answer` with the words of those links alone: to show, to copy, or for a page. */
export function withoutPageLinks(answer: string): string {
  return each(answer, (label) => label);
}

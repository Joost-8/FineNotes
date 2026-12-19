/**
 * Links that name a page by its number (`[[#page=3]]`,
 * `[[Physics.notebook#page=3|Physics, page 3]]`) follow that page when pages
 * before it are added, removed or moved: a cover put in front made every one
 * of them open the page before (discussion #530). A link to a page that was
 * removed keeps its number.
 *
 * PURE: no DOM, no Obsidian.
 */

import type { Command } from "./commands";
import type { InkDocument, InkLink, Page, TextBoxElement } from "./document";
import { isExternalTarget } from "./text-links";

/** Where each page that moved went, by number: 1-based, as links count. */
export type PageMoves = ReadonlyMap<number, number>;

/** Whether the path of a link (before its `#`, "" for none) names this notebook. */
export type OwnPath = (path: string) => boolean;

/** The pages of `before` that are at another number in `after`, both as page ids in order. */
export function pageMoves(before: readonly string[], after: readonly string[]): PageMoves {
  const moves = new Map<number, number>();
  const now = new Map(after.map((id, i) => [id, i + 1]));
  before.forEach((id, i) => {
    const to = now.get(id);
    if (to !== undefined && to !== i + 1) moves.set(i + 1, to);
  });
  return moves;
}

/** A page subpath in every form `pageFromSubpath` reads; `%20` as a Markdown link writes a space. */
const SUBPATH_RE = /^(#(?:\s|%20)*(?:page(?:\s|%20)*=?(?:\s|%20)*|p))(\d+)((?:\s|%20)*)$/i;

/** A link's target with its page number moved, or `null` when it names no page that moved here. */
export function movedPageTarget(target: string, moves: PageMoves, own: OwnPath): string | null {
  const hash = target.indexOf("#");
  if (hash < 0 || isExternalTarget(target)) return null;
  const match = SUBPATH_RE.exec(target.slice(hash));
  const to = match ? moves.get(Number(match[2])) : undefined;
  if (!match || to === undefined) return null;
  const path = target.slice(0, hash).replace(/%20/g, " ").trim();
  return own(path) ? `${target.slice(0, hash)}${match[1]}${to}${match[3]}` : null;
}

/** Shown text that ends in the page's number, as "Copy link to page" writes it, with the new one. */
function movedLabel(label: string, target: string, moves: PageMoves): string {
  const from = Number(/(\d+)(?:\s|%20)*$/.exec(target)?.[1]);
  return label.replace(/(\bpage )(\d+)$/i, (whole, word: string, number: string) =>
    Number(number) === from ? `${word}${moves.get(from) ?? from}` : whole,
  );
}

// A wikilink, or a Markdown link with a plain or an <angled> target (a plain one
// may hold a pair of brackets, as `Lecture%20(1).notebook` does). One line each.
const LINK_RE = /\[\[([^[\]\n]+?)\]\]|\[([^[\]\n]*)\]\((<[^<>\n]+>|(?:[^()\s]|\([^()\s]*\))+)\)/g;

/** `text` with its links to moved pages of this notebook pointed at their new numbers. */
export function movePageLinks(text: string, moves: PageMoves, own: OwnPath): string {
  if (moves.size === 0 || !text.includes("#")) return text;
  return text.replace(LINK_RE, (whole, wiki?: string, label?: string, href?: string) => {
    if (wiki !== undefined) {
      const bar = wiki.indexOf("|");
      const target = bar < 0 ? wiki : wiki.slice(0, bar);
      const to = movedPageTarget(target, moves, own);
      if (to === null) return whole;
      const shown = bar < 0 ? "" : `|${movedLabel(wiki.slice(bar + 1), target, moves)}`;
      return `[[${to}${shown}]]`;
    }
    const angled = href?.startsWith("<") === true;
    const target = angled ? (href ?? "").slice(1, -1) : (href ?? "");
    const to = movedPageTarget(target, moves, own);
    if (to === null) return whole;
    return `[${movedLabel(label ?? "", target, moves)}](${angled ? `<${to}>` : to})`;
  });
}

/**
 * The notebook's own links to its pages, moved along with them: links typed
 * in text boxes and links on ink. Attached to the step that moved the pages
 * (`History.follow`), so one undo takes back both.
 */
export class FollowPageLinks implements Command {
  readonly label = "";
  /** Every text and ink link that names a place, as it was and as {@link apply} left it. */
  private boxes = new Map<TextBoxElement, { was: string; now: string }>();
  private links = new Map<InkLink, { was: string; now: string }>();

  constructor(
    private readonly moves: PageMoves,
    private readonly own: OwnPath,
  ) {}

  apply(doc: InkDocument): void {
    this.boxes.clear();
    this.links.clear();
    for (const page of doc.pages) {
      for (const box of page.textBoxes) {
        if (!box.text.includes("#")) continue;
        const now = movePageLinks(box.text, this.moves, this.own);
        this.boxes.set(box, { was: box.text, now });
        if (now !== box.text) box.text = now;
      }
      for (const link of page.links ?? []) {
        const now = movedPageTarget(link.target, this.moves, this.own) ?? link.target;
        this.links.set(link, { was: link.target, now });
        if (now !== link.target) link.target = now;
      }
    }
  }

  /**
   * Back to the numbers before. Typing in a text box is no step of its own,
   * so a text changed since keeps its words, and only its links move back.
   */
  invert(doc: InkDocument): void {
    const back = new Map([...this.moves].map(([from, to]) => [to, from]));
    for (const page of doc.pages) {
      for (const box of page.textBoxes) {
        const known = this.boxes.get(box);
        const text =
          known && known.now === box.text ? known.was : movePageLinks(box.text, back, this.own);
        if (text !== box.text) box.text = text;
      }
      for (const link of page.links ?? []) {
        const known = this.links.get(link);
        const target =
          known && known.now === link.target
            ? known.was
            : (movedPageTarget(link.target, back, this.own) ?? link.target);
        if (target !== link.target) link.target = target;
      }
    }
  }
}

const idsOf = (pages: readonly Page[]): string[] => pages.map((page) => page.id);

/** What `History.follow` attaches to a step that changed the pages from `before`: nothing when none moved. */
export function followPages(
  before: readonly Page[],
  after: readonly Page[],
  own: OwnPath,
): Command | null {
  const moves = pageMoves(idsOf(before), idsOf(after));
  return moves.size > 0 ? new FollowPageLinks(moves, own) : null;
}

/** A link in another note, as written there, and which of its links are this notebook's. */
export interface OutsideLink {
  note: string;
  text: string;
  own: OwnPath;
}

/**
 * Links in other notes and the pages they were written for
 * (`view/page-link-updates.ts`). A link found to lead to a page that moved
 * keeps the page order it was right for until it is updated, however many
 * times pages move meanwhile; every other link is taken as right now.
 */
export class LinkedOrder {
  private order: string[] = [];
  /** The order each link not updated yet was right for, by note and text. */
  private readonly waiting = new Map<string, string[]>();

  /** Another notebook (`other`), or this one read again: the pages as they are now. */
  reset(pages: readonly Page[], other = true): void {
    this.order = idsOf(pages);
    if (other) this.waiting.clear();
  }

  /** Whether the pages are in the order last looked at. */
  holds(pages: readonly Page[]): boolean {
    return pages.length === this.order.length && pages.every((p, i) => p.id === this.order[i]);
  }

  /** Which of `links` (every link to this notebook) name a page that moved, and their new text. */
  look(pages: readonly Page[], links: readonly OutsideLink[]): Map<OutsideLink, string> {
    const now = idsOf(pages);
    const moved = new Map<OutsideLink, string>();
    for (const link of links) {
      const was = this.waiting.get(keyOf(link)) ?? this.order;
      const text = movePageLinks(link.text, pageMoves(was, now), link.own);
      if (text === link.text) continue;
      moved.set(link, text);
    }
    const kept = new Map(
      [...moved.keys()].map((link) => [keyOf(link), this.waiting.get(keyOf(link)) ?? this.order]),
    );
    this.waiting.clear();
    for (const [key, was] of kept) this.waiting.set(key, was);
    this.order = now;
    return moved;
  }

  /** `links` were updated: right for the pages as last looked at. */
  updated(links: Iterable<OutsideLink>): void {
    for (const link of links) this.waiting.delete(keyOf(link));
  }
}

const keyOf = (link: OutsideLink): string => `${link.note}\n${link.text}`;

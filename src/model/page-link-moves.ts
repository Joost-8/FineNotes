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
import { SPOT_TAIL } from "./spot-link";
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
const SUBPATH_RE = new RegExp(
  `^(#(?:\\s|%20)*(?:page(?:\\s|%20)*=?(?:\\s|%20)*|p))(\\d+)((?:\\s|%20)*${SPOT_TAIL})$`,
  "i",
);

/** The number a link's page has now, given the one it names; `undefined`: leave the link. */
type Renumber = (page: number) => number | undefined;

/** A link's target with its page number as `to` has it, or `null` when it stays as it is. */
function renumberTarget(target: string, to: Renumber, own: OwnPath): string | null {
  const hash = target.indexOf("#");
  if (hash < 0 || isExternalTarget(target)) return null;
  const match = SUBPATH_RE.exec(target.slice(hash));
  if (!match || !own(target.slice(0, hash).replace(/%20/g, " ").trim())) return null;
  const page = to(Number(match[2]));
  if (page === undefined || page === Number(match[2])) return null;
  return `${target.slice(0, hash)}${match[1]}${page}${match[3]}`;
}

/** A link's target with its page number moved, or `null` when it names no page that moved here. */
export function movedPageTarget(target: string, moves: PageMoves, own: OwnPath): string | null {
  return renumberTarget(target, (page) => moves.get(page), own);
}

const pageNumber = (target: string): string | undefined =>
  SUBPATH_RE.exec(target.slice(target.indexOf("#")))?.[2];

/** Shown text that ends in the page's number, as "Copy link to page" writes it, with the new one. */
function movedLabel(label: string, from: string, to: string): string {
  const was = pageNumber(from);
  // A spot's words are its own, unless it had none to read and got the page's.
  const page = from.includes("&", from.indexOf("#")) ? /(, page )(\d+)$/ : /(\bpage )(\d+)$/i;
  return label.replace(page, (whole, word: string, number: string) =>
    number === was ? `${word}${pageNumber(to) ?? number}` : whole,
  );
}

// A wikilink, or a Markdown link with a plain or an <angled> target (a plain one
// may hold a pair of brackets, as `Lecture%20(1).notebook` does). One line each.
const LINK_RE = /\[\[([^[\]\n]+?)\]\]|\[([^[\]\n]*)\]\((<[^<>\n]+>|(?:[^()\s]|\([^()\s]*\))+)\)/g;

function renumberLinks(text: string, number: Renumber, own: OwnPath): string {
  if (!text.includes("#")) return text;
  return text.replace(LINK_RE, (whole, wiki?: string, label?: string, href?: string) => {
    if (wiki !== undefined) {
      const bar = wiki.indexOf("|");
      const target = bar < 0 ? wiki : wiki.slice(0, bar);
      const to = renumberTarget(target, number, own);
      if (to === null) return whole;
      return `[[${to}${bar < 0 ? "" : `|${movedLabel(wiki.slice(bar + 1), target, to)}`}]]`;
    }
    const angled = href?.startsWith("<") === true;
    const target = angled ? (href ?? "").slice(1, -1) : (href ?? "");
    const to = renumberTarget(target, number, own);
    if (to === null) return whole;
    return `[${movedLabel(label ?? "", target, to)}](${angled ? `<${to}>` : to})`;
  });
}

/** `text` with its links to moved pages of this notebook pointed at their new numbers. */
export function movePageLinks(text: string, moves: PageMoves, own: OwnPath): string {
  return moves.size === 0 ? text : renumberLinks(text, (page) => moves.get(page), own);
}

/**
 * The notebook's own links to its pages, moved along with them: links typed
 * in text boxes and links on ink. Attached to the step that moved the pages
 * (`History.follow`), so one undo takes back both.
 */
export class FollowPageLinks implements Command {
  readonly label = "";
  /** The numbers each text's and ink link's page links had and got, in the order they stand. */
  private numbers = new Map<TextBoxElement | InkLink, Array<{ was: number; now: number }>>();

  constructor(
    private readonly moves: PageMoves,
    private readonly own: OwnPath,
  ) {}

  apply(doc: InkDocument): void {
    this.numbers.clear();
    this.each(doc, (holder) => {
      const numbers: Array<{ was: number; now: number }> = [];
      this.numbers.set(holder, numbers);
      return (was) => {
        const now = this.moves.get(was) ?? was;
        numbers.push({ was, now });
        return now;
      };
    });
  }

  /**
   * Back to the numbers before. Typing in a text box is no step of its own,
   * so only the numbers go back, never the text: each link that was there to
   * what it was (one to a page the step removed kept its number, and may now
   * read as another page's), one typed since by where its page goes.
   */
  invert(doc: InkDocument): void {
    const back = new Map([...this.moves].map(([from, to]) => [to, from]));
    this.each(doc, (holder) => {
      const numbers = this.numbers.get(holder) ?? [];
      let at = 0;
      return (now) => (numbers[at]?.now === now ? numbers[at++].was : back.get(now));
    });
  }

  private each(doc: InkDocument, number: (holder: TextBoxElement | InkLink) => Renumber): void {
    for (const page of doc.pages) {
      for (const box of page.textBoxes) {
        const text = renumberLinks(box.text, number(box), this.own);
        if (text !== box.text) box.text = text;
      }
      for (const link of page.links ?? []) {
        link.target = renumberTarget(link.target, number(link), this.own) ?? link.target;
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
  private waiting = new Map<string, string[]>();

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
    const waiting = new Map<string, string[]>();
    for (const link of links) {
      const was = this.waiting.get(keyOf(link)) ?? this.order;
      let gone = false;
      const text = renumberLinks(
        link.text,
        (page) => {
          const id = was[page - 1];
          const at = id === undefined ? -1 : now.indexOf(id);
          // Its page was removed: nothing to offer, but an undo may bring it back.
          gone = id !== undefined && at < 0;
          return at < 0 ? undefined : at + 1;
        },
        link.own,
      );
      if (text !== link.text) moved.set(link, text);
      if (gone || text !== link.text) waiting.set(keyOf(link), was);
    }
    this.waiting = waiting;
    this.order = now;
    return moved;
  }

  /** `links` were updated: right for the pages as last looked at. */
  updated(links: Iterable<OutsideLink>): void {
    for (const link of links) this.waiting.delete(keyOf(link));
  }
}

const keyOf = (link: OutsideLink): string => `${link.note}\n${link.text}`;

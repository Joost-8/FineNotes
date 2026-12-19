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

// A wikilink, or a Markdown link with a plain or an <angled> target. One line each.
const LINK_RE = /\[\[([^[\]\n]+?)\]\]|\[([^[\]\n]*)\]\((<[^<>\n]+>|[^()\s]+)\)/g;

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
  private boxes: Array<[TextBoxElement, string]> = [];
  private links: Array<[InkLink, string]> = [];

  constructor(
    private readonly moves: PageMoves,
    private readonly own: OwnPath,
  ) {}

  apply(doc: InkDocument): void {
    this.boxes = [];
    this.links = [];
    for (const page of doc.pages) {
      for (const box of page.textBoxes) {
        const text = movePageLinks(box.text, this.moves, this.own);
        if (text === box.text) continue;
        this.boxes.push([box, box.text]);
        box.text = text;
      }
      for (const link of page.links ?? []) {
        const to = movedPageTarget(link.target, this.moves, this.own);
        if (to === null) continue;
        this.links.push([link, link.target]);
        link.target = to;
      }
    }
  }

  invert(): void {
    for (const [box, text] of this.boxes) box.text = text;
    for (const [link, target] of this.links) link.target = target;
    this.boxes = [];
    this.links = [];
  }

  /** Whether the notebook had any link to move. */
  get changed(): boolean {
    return this.boxes.length > 0 || this.links.length > 0;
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

/**
 * The page order links in other notes were written for, so they can be
 * offered an update once pages moved (`view/page-link-updates.ts`).
 */
export class LinkedOrder {
  private order: string[] = [];
  /** The order before the last change that was not taken up: an undo goes back to it. */
  private was: string[] | null = null;

  /** Another notebook, or this one read again from disk: its links are as they are. */
  reset(pages: readonly Page[]): void {
    this.order = idsOf(pages);
    this.was = null;
  }

  /** Whether the pages are in the order last settled. */
  holds(pages: readonly Page[]): boolean {
    return pages.length === this.order.length && pages.every((p, i) => p.id === this.order[i]);
  }

  /** What moved since the links were last right; none after an undo of a change not taken up. */
  moves(pages: readonly Page[]): PageMoves {
    const now = idsOf(pages);
    const same = (ids: readonly string[]): boolean =>
      ids.length === now.length && ids.every((id, i) => id === now[i]);
    if (this.was && same(this.was)) {
      this.order = now;
      this.was = null;
    }
    return pageMoves(this.order, now);
  }

  /** The links were looked at for `pages`; `taken`: they now match it. */
  settle(pages: readonly Page[], taken: boolean): void {
    this.was = taken ? null : (this.was ?? this.order);
    this.order = idsOf(pages);
  }
}

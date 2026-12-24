/**
 * The paper Ask AI gives a page (`add_pages`, `set_paper`): what it asked
 * for, laid over what the page has, so that a size alone keeps the ruling
 * and a colour alone keeps the lines as they were spaced.
 *
 * PURE: no DOM, no Obsidian.
 */

import {
  type Backdrop,
  type InkDocument,
  type Page,
  type PageGeometry,
  isCoverRuling,
} from "../model/document";
import { unmarginedGeometry, withoutFrame } from "../model/page-margin";
import { isTemplatePaper } from "../model/paper-library";
import { pageToInsertAfter } from "../model/page-commands";
import {
  COVER_COLORS,
  COVER_TEMPLATES,
  PAGE_SIZES,
  PAPER_COLORS,
  TEMPLATE_SECTIONS,
  coverBackdrop,
  paperColorOf,
  sizeGeometry,
  sizeOf,
  templateBackdrop,
} from "../model/templates";
import { isRecord } from "./llm-request";

type RulingId = (typeof TEMPLATE_SECTIONS)[number]["templates"][number]["ruling"];

/** What of a page's paper is asked for; the rest stays. */
export interface PaperWish {
  /** One of the app's papers or cover designs. */
  paper?: RulingId;
  /** One of the user's own papers, by name (My templates). */
  own?: string;
  /** The paper {@link own} names, once it was found and the notebook has its copy. */
  given?: Paper;
  /** A paper colour's id, or a cover colour's on a cover. */
  color?: string;
  /** A page size's id. */
  size?: string;
  landscape?: boolean;
}

/** A new page as asked for. */
export interface NewPage extends PaperWish {
  title?: string;
  text?: string;
}

/** Most pages in one call. */
export const MAX_NEW_PAGES = 60;
/** Longest text put on a new page, characters. */
const MAX_PAGE_TEXT = 4000;

const papers = (): RulingId[] =>
  [...TEMPLATE_SECTIONS.flatMap((s) => s.templates), ...COVER_TEMPLATES].map((x) => x.ruling);

/** The id of the paper or cover called `name`: its id, however it is spelled ("Ruled narrow"). */
export function paperId(name: string): RulingId | null {
  const id = name
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-");
  return papers().find((ruling) => ruling === id) ?? null;
}

/** The fields that say what paper a page is on. `listed`: with the names, which one tool says for all. */
export function paperSchema(listed: boolean): Record<string, unknown> {
  return {
    paper: {
      type: "string",
      description: listed
        ? `One of ${papers().join(", ")}; or one of the user's own from list_papers (own:Name).`
        : "One of those listed at add_pages, or own:Name.",
    },
    color: {
      type: "string",
      description:
        `${PAPER_COLORS.map((c) => c.id).join(", ")}; for a cover one of ` +
        `${COVER_COLORS.map((c) => c.id).join(", ")}.`,
    },
    size: {
      type: "string",
      enum: PAGE_SIZES.map((size) => size.id),
      description: "standard is A4.",
    },
    orientation: { type: "string", enum: ["portrait", "landscape"] },
  };
}

/** The new pages of `add_pages` and `create_notebook`. */
export function newPagesSchema(listed: boolean, description: string): Record<string, unknown> {
  return {
    type: "array",
    minItems: 1,
    maxItems: MAX_NEW_PAGES,
    description,
    items: {
      type: "object",
      properties: {
        ...paperSchema(listed),
        title: {
          type: "string",
          description: "Its title in the contents. It does not show on the page.",
        },
        text: { type: "string", description: "Plain text for a text box at the top of the page." },
      },
      additionalProperties: false,
    },
  };
}

/** The paper fields of a call, checked; or what is wrong with them. */
export function parsePaper(args: Record<string, unknown>): PaperWish | string {
  const text = (key: string): string => (typeof args[key] === "string" ? args[key].trim() : "");
  const wish: PaperWish = {};
  const name = text("paper");
  if (name) {
    // The user's own may have the name of one of the app's.
    const paper = name.startsWith("own:") ? null : paperId(name);
    if (paper) wish.paper = paper;
    else wish.own = name.replace(/^own:/, "").trim();
  }
  const color = text("color").toLowerCase();
  if (color) wish.color = color;
  const size = text("size");
  if (size) {
    if (!PAGE_SIZES.some((s) => s.id === size)) {
      return `"size" must be one of ${PAGE_SIZES.map((s) => s.id).join(", ")}.`;
    }
    wish.size = size;
  }
  const way = text("orientation");
  if (way) {
    if (way !== "portrait" && way !== "landscape") {
      return '"orientation" must be "portrait" or "landscape".';
    }
    wish.landscape = way === "landscape";
  }
  return wish;
}

/** The `pages` of a call, each checked; or what is wrong with the first bad one. */
export function parseNewPages(raw: unknown): NewPage[] | string {
  const items = Array.isArray(raw) ? (raw as unknown[]) : [];
  if (items.length === 0 || items.length > MAX_NEW_PAGES)
    return `Give 1 to ${MAX_NEW_PAGES} pages.`;
  const out: NewPage[] = [];
  for (const [i, item] of items.entries()) {
    const args = isRecord(item) ? item : {};
    const wrong = (why: string): string => `Page ${i + 1} of the list: ${why} Nothing was added.`;
    const wish = parsePaper(args);
    if (typeof wish === "string") return wrong(wish);
    const page: NewPage = wish;
    if (typeof args.title === "string" && args.title.trim()) page.title = args.title.trim();
    if (typeof args.text === "string" && args.text.trim()) {
      if (args.text.length > MAX_PAGE_TEXT) {
        return wrong(`"text" is too long (at most ${MAX_PAGE_TEXT} characters).`);
      }
      page.text = args.text.trim();
    }
    out.push(page);
  }
  return out;
}

export interface Paper {
  backdrop: Backdrop;
  geometry: PageGeometry;
}

/** The paper and size of `page` once `wish` is granted (its `own` left out); or why it cannot be. */
export function grantPaper(page: Page, wish: PaperWish): Paper | string {
  if (wish.given) {
    if (wish.color || wish.size || wish.landscape !== undefined) {
      return "one of the user's own papers has its own size and colour: leave those out.";
    }
    const { backdrop, geometry } = wish.given;
    // As wide as the page was, in the paper's own shape.
    const { width } = unmarginedGeometry(page);
    const height = Math.round((width * geometry.height) / geometry.width);
    return { backdrop: { ...backdrop }, geometry: { width, height } };
  }
  // A margin round the page belongs to its size: it goes when that is asked for.
  const resizes = wish.size !== undefined || wish.landscape !== undefined;
  const backdrop = resizes ? withoutFrame(page.backdrop) : page.backdrop;
  const geometry = resizes ? unmarginedGeometry(page) : page.geometry;
  const kind = wish.paper ?? backdrop.kind;
  const { color } = wish;
  if (color && kind === "pdf") {
    return 'This page is on a paper of its own that has one colour: name a "paper" too.';
  }
  const cover = kind !== "pdf" && isCoverRuling(kind) ? kind : null;
  if (color && cover && !COVER_COLORS.some((c) => c.id === color)) {
    return `A cover's "color" is one of ${COVER_COLORS.map((c) => c.id).join(", ")}.`;
  }
  const paperColor = PAPER_COLORS.find((c) => c.id === color)?.id;
  if (color && !cover && !paperColor) return `A page's "color" is white, yellow or dark.`;
  let paper: Backdrop = { ...backdrop };
  if (kind !== "pdf" && (wish.paper || color)) {
    const fresh = cover
      ? coverBackdrop(cover, color ?? "")
      : templateBackdrop(kind, paperColor ?? paperColorOf(backdrop));
    if (wish.paper || backdrop.kind === "pdf") {
      // The new paper goes in the frame the page has.
      const { frame, marginPaper, marginSpacing } = backdrop;
      paper = {
        ...fresh,
        ...(frame ? { frame } : {}),
        ...(frame && marginPaper ? { marginPaper } : {}),
        ...(frame && marginSpacing !== undefined ? { marginSpacing } : {}),
      };
    } else {
      // Its lines stay as they were spaced; only the colours change.
      const { paperColor: _paper, color: _line, ...rest } = backdrop;
      paper = {
        ...rest,
        ...(fresh.paperColor ? { paperColor: fresh.paperColor } : {}),
        ...(fresh.color ? { color: fresh.color } : {}),
      };
    }
  }
  const now = sizeOf(geometry)?.landscape ?? geometry.width > geometry.height;
  const landscape = wish.landscape ?? now;
  const shape = wish.size
    ? sizeGeometry(wish.size, landscape)
    : landscape === now
      ? { ...geometry }
      : { width: geometry.height, height: geometry.width };
  return { backdrop: paper, geometry: shape };
}

/** Why `page` cannot get other paper, or null when it can. */
export function paperRefusal(page: Page, templates: ReadonlySet<string>): string | null {
  if (page.board) return "it is a board, not a page.";
  const { backdrop } = page;
  // A page of a PDF's document is its print; a PDF the user put under it as paper can go.
  if (backdrop.kind === "pdf" && !isTemplatePaper(backdrop, templates)) {
    return "it shows a page of a PDF, which other paper would take away.";
  }
  return null;
}

/** What `page` would be on once `wish` is granted; or why not. */
export function changedPaper(
  page: Page,
  wish: PaperWish,
  templates: ReadonlySet<string>,
): Paper | string {
  const refused = paperRefusal(page, templates);
  if (refused) return refused;
  if (page.backdrop.kind === "pdf" && !wish.paper && !wish.given) {
    return 'its paper is a PDF, which keeps its size and colour: name a "paper" too.';
  }
  return grantPaper(page, wish);
}

/**
 * A new page after page `after` (1-based; 0: before the first) on the paper
 * asked for, the rest as the page beside it; or why it cannot be.
 */
export function newPageAfter(
  doc: InkDocument,
  after: number,
  wish: PaperWish,
  templates: ReadonlySet<string>,
): { index: number; page: Page } | string {
  const insert = pageToInsertAfter(doc, Math.max(0, after - 1), templates);
  if (!insert) return "The notebook has no pages.";
  const { page } = insert;
  const granted = grantPaper(page, wish);
  if (typeof granted === "string") return granted;
  return { index: after, page: { ...page, ...granted } };
}

/** "page 4" or "pages 4 to 7", from page numbers that follow each other. */
export function spanOf(first: number, count: number): string {
  return count === 1 ? `page ${first}` : `pages ${first} to ${first + count - 1}`;
}

/**
 * Ask AI's tools for what stands on a page and for pages themselves: listing
 * a page's objects by id (`read_objects`), pointing at them (`point_out`),
 * new pages on any paper (`add_pages`) and the paper of those there are
 * (`set_paper`). Their definitions, the check of a call's input and the
 * chat's line for each; running them is the view's (`ask-page-tools.ts`).
 *
 * PURE: no DOM, no Obsidian.
 */

import { t, tn } from "../i18n/translate";
import {
  MAX_NEW_PAGES,
  type NewPage,
  type PaperWish,
  newPagesSchema,
  paperSchema,
  parseNewPages,
  parsePaper,
} from "./ask-paper";
import { POINT_MARKS, type PointMark, type PointSpot } from "./ask-point";
import { isRecord } from "./llm-request";

/** Most spots one `point_out` marks. */
export const MAX_SPOTS = 20;
/** Longest comment on a spot, characters. */
const MAX_SPOT_COMMENT = 600;

const pageNumber = {
  type: "integer",
  minimum: 1,
  description: "1-based page number, as the user sees it in the notebook.",
} as const;

const fraction = { type: "number", minimum: 0, maximum: 1 } as const;

/** Another notebook than the open one: only one the AI made in this chat. */
export const madeNotebook = {
  type: "string",
  description:
    "Only to work in a notebook you made in this chat: its path. Leave it out for the open notebook.",
} as const;

export const PAGE_TOOLS = [
  {
    name: "read_objects",
    description:
      "List what is on a page: shapes, lines of handwriting, drawings, text boxes, sticky notes, tables, " +
      "graphs, equations, pictures, comments and a PDF's printed lines (pdf:7), each with its id, its place " +
      "and size as fractions of the page (0 to 1), and its text or look. A line's words are numbered " +
      "(1:The 2:sum): word 2 of ink:s12 is ink:s12/2, and words 2 to 4 are ink:s12/2-4. Handwriting is as " +
      "FineNotes read it, sometimes wrongly: trust the page's image for what it says, and this list for " +
      "where it is. Use it before point_out to find the ids; use read_pages to see the page.",
    input_schema: {
      type: "object",
      properties: {
        page: pageNumber,
        from: {
          type: "integer",
          minimum: 0,
          description: "Object to start at, to read on in a full page. Default 0.",
        },
        notebook: madeNotebook,
      },
      required: ["page"],
      additionalProperties: false,
    },
  },
  {
    name: "point_out",
    description:
      "Point at things on a page: a comment beside each, a mark in ink on it, or both. Name each by its id " +
      "from read_objects, and FineNotes finds the exact spot: a line, one or more words of it (ink:s12/3, " +
      "ink:s12/2-4, pdf:7/5), or any object. Only for something without an id, such as a part of a picture, " +
      `give x, y, width and height instead, as fractions of the page. At most ${MAX_SPOTS} spots, all of a ` +
      "page in one call. Marks: underline (light, the usual one), circle, box, highlight, or none. It does " +
      "not change the writing.",
    input_schema: {
      type: "object",
      properties: {
        page: pageNumber,
        spots: {
          type: "array",
          minItems: 1,
          maxItems: MAX_SPOTS,
          description: "What to point at.",
          items: {
            type: "object",
            properties: {
              id: {
                type: "string",
                description:
                  "What it is about, as small as fits: the wrong word or number, not its whole line.",
              },
              x: fraction,
              y: fraction,
              width: fraction,
              height: fraction,
              mark: {
                type: "string",
                enum: POINT_MARKS,
                description: "Default underline with an id, none without.",
              },
              comment: {
                type: "string",
                description: "What to say about it: one or two short sentences, plain text.",
              },
            },
            additionalProperties: false,
          },
        },
      },
      required: ["page", "spots"],
      additionalProperties: false,
    },
  },
  {
    name: "add_pages",
    description:
      `Add pages, up to ${MAX_NEW_PAGES} in one call, on any paper. What you leave out (paper, colour, size, ` +
      "orientation) is as on the page before it. Pages after them move up. The user can undo it.",
    input_schema: {
      type: "object",
      properties: {
        after: {
          type: "integer",
          minimum: 0,
          description: "The page they come after; 0 puts them first. Default the last page.",
        },
        pages: newPagesSchema(
          true,
          "One item for each new page; {} for one like the page before it.",
        ),
        notebook: madeNotebook,
      },
      required: ["pages"],
      additionalProperties: false,
    },
  },
  {
    name: "set_paper",
    description:
      "Change the paper, colour, size or orientation of pages that exist. What you leave out stays, and " +
      "what is written on them stays where it is. The user can undo it.",
    input_schema: {
      type: "object",
      properties: {
        pages: {
          type: "array",
          items: pageNumber,
          minItems: 1,
          maxItems: MAX_NEW_PAGES,
          description: "Which pages.",
        },
        ...paperSchema(false),
        notebook: madeNotebook,
      },
      required: ["pages"],
      additionalProperties: false,
    },
  },
] as const;

/** A checked call; `notebook` is one made in this chat, else the open one is meant. */
export type AskPageCall =
  | { tool: "read_objects"; page: number; from: number; notebook?: string }
  | { tool: "point_out"; page: number; spots: PointSpot[] }
  | { tool: "add_pages"; after: number | null; pages: NewPage[]; notebook?: string }
  | { tool: "set_paper"; pages: number[]; wish: PaperWish; notebook?: string };

type Args = Record<string, unknown>;

const whole = (value: unknown): number | null =>
  typeof value === "number" && Number.isInteger(value) ? value : null;

/** A number from 0 to 1 (a little past either edge is let in, at the edge); null when it is not one. */
export function fractionOf(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (value < -0.05 || value > 1.05) return null;
  return Math.min(1, Math.max(0, value));
}

function pageOf(args: Args, total: number): number | string {
  const page = whole(args.page);
  if (page === null) return '"page" must be a page number.';
  if (page < 1 || page > total) {
    return `There is no page ${page}: the notebook has ${total} page${total === 1 ? "" : "s"}.`;
  }
  return page;
}

/** The notebook a call works in and the pages it can name: how many another one has is seen when it runs. */
function notebookOf(args: Args, total: number): { made: { notebook?: string }; total: number } {
  const path = typeof args.notebook === "string" ? args.notebook.trim() : "";
  return path ? { made: { notebook: path }, total: Infinity } : { made: {}, total };
}

/** One spot of a `point_out`, checked; or what is wrong with it. */
function spotOf(item: unknown): PointSpot | string {
  const args: Args = isRecord(item) ? item : {};
  const id = typeof args.id === "string" ? args.id.trim() : "";
  const comment = typeof args.comment === "string" ? args.comment.trim() : "";
  if (comment.length > MAX_SPOT_COMMENT) {
    return `"comment" is too long (at most ${MAX_SPOT_COMMENT} characters).`;
  }
  const asked = args.mark ?? (id ? "underline" : "none");
  const mark = POINT_MARKS.find((m) => m === asked) as PointMark | undefined;
  if (!mark) return `"mark" must be one of ${POINT_MARKS.join(", ")}.`;
  if (mark === "none" && !comment) return 'give a "comment" or a "mark".';
  if (id) return { id, mark, comment };
  const x = fractionOf(args.x);
  const y = fractionOf(args.y);
  if (x === null || y === null) {
    return 'give an "id" from read_objects, or "x" and "y" from 0 to 1.';
  }
  const width = Math.min(fractionOf(args.width) ?? 0, 1 - x);
  const height = Math.min(fractionOf(args.height) ?? 0, 1 - y);
  if (mark !== "none" && (width <= 0 || height <= 0)) {
    return 'a mark without an id needs "width" and "height".';
  }
  return { x, y, width, height, mark, comment };
}

/** Check a call to one of {@link PAGE_TOOLS}; null when `name` is not one. */
export function parsePageCall(
  name: string,
  args: Args,
  totalPages: number,
): AskPageCall | { error: string } | null {
  switch (name) {
    case "read_objects": {
      const { made, total } = notebookOf(args, totalPages);
      const page = pageOf(args, total);
      if (typeof page === "string") return { error: page };
      return { tool: "read_objects", page, from: Math.max(0, whole(args.from) ?? 0), ...made };
    }
    case "point_out": {
      const page = pageOf(args, totalPages);
      if (typeof page === "string") return { error: page };
      const raw = Array.isArray(args.spots) ? (args.spots as unknown[]) : [];
      if (raw.length === 0 || raw.length > MAX_SPOTS) {
        return { error: `Give 1 to ${MAX_SPOTS} spots.` };
      }
      const spots: PointSpot[] = [];
      const wrong: string[] = [];
      raw.forEach((item, i) => {
        const spot = spotOf(item);
        if (typeof spot === "string") wrong.push(`Spot ${i + 1}: ${spot}`);
        else spots.push(spot);
      });
      if (wrong.length > 0) return { error: [...wrong, "Nothing was marked."].join("\n") };
      return { tool: "point_out", page, spots };
    }
    case "add_pages": {
      const { made, total } = notebookOf(args, totalPages);
      const after = args.after == null ? null : whole(args.after);
      if (args.after != null && (after === null || after < 0 || after > total)) {
        return { error: '"after" must be a page of the notebook, or 0.' };
      }
      const pages = parseNewPages(args.pages);
      if (typeof pages === "string") return { error: pages };
      return { tool: "add_pages", after, pages, ...made };
    }
    case "set_paper": {
      const { made, total } = notebookOf(args, totalPages);
      const raw = Array.isArray(args.pages) ? (args.pages as unknown[]) : [];
      const pages = [...new Set(raw)].filter(
        (p): p is number => whole(p) !== null && (p as number) >= 1 && (p as number) <= total,
      );
      if (pages.length === 0 || pages.length > MAX_NEW_PAGES) {
        return { error: `"pages" must be 1 to ${MAX_NEW_PAGES} pages of the notebook.` };
      }
      const wish = parsePaper(args);
      if (typeof wish === "string") return { error: wish };
      if (Object.keys(wish).length === 0) {
        return { error: "Give a paper, colour, size or orientation." };
      }
      return { tool: "set_paper", pages, wish, ...made };
    }
    default:
      return null;
  }
}

/** What the chat says while a call runs. */
export function pageCallStatus(call: AskPageCall): string {
  switch (call.tool) {
    case "read_objects":
      return t("ai.tool.lookingAtPage", { page: call.page });
    case "point_out":
      return t("ai.tool.marking", { page: call.page });
    case "add_pages":
      return tn("ai.tool.addingPages", call.pages.length);
    case "set_paper":
      return t("ai.tool.changingPaper");
  }
}

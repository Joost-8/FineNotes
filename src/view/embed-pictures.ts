/**
 * Settings → Embeds in notes, "How to embed a notebook": one small picture
 * for each way of embedding, drawn in the settings' own idiom (the row
 * drawings of `settings-art.ts`, the same `ga-*` classes and theme colours):
 * an Obsidian note with its title and a couple of lines of text, the link as
 * typed (a code chip), and under it what the note then shows.
 *
 * {@link embedPicture} is pure (the shapes, as data); {@link drawEmbedPictures}
 * puts the cards in the DOM, each with its link and meaning as text you can
 * select and its picture named for screen readers.
 */

import type { ArtShape } from "./settings-art";

/** The ways of embedding a notebook in a note, in the order the settings show them. */
export type EmbedForm = "whole" | "page" | "region" | "sketch" | "markdown";

export const EMBED_FORMS: readonly EmbedForm[] = ["whole", "page", "region", "sketch", "markdown"];

/** Each form's link, as typed in a note (syntax: the same in every language). */
export const EMBED_CODES: Readonly<Record<EmbedForm, string>> = {
  whole: "![[Notebook]]",
  page: "![[Notebook#page=3]]",
  region: "![[Notebook#Region name]]",
  sketch: "![[Notebook#id=hw-…]]",
  markdown: "![](Notebook.notebook.md#page=3)",
};

/** The picture's coordinate space. */
export const EMBED_PICTURE_BOX = { width: 160, height: 112 } as const;

const path = (cls: string, d: string): ArtShape => ({ tag: "path", cls, attrs: { d } });

const rect = (
  cls: string,
  x: number,
  y: number,
  width: number,
  height: number,
  rx = 0,
  extra: Record<string, string | number> = {},
): ArtShape => ({ tag: "rect", cls, attrs: { x, y, width, height, rx, ...extra } });

/** The note around every picture: its card, title, and two lines of text. */
function note(): ArtShape[] {
  return [
    rect("ga-card", 1, 1, 158, 110, 8),
    path("ga-embed-title", "M12 13h52"),
    path("ga-text", "M12 22h118M12 29h86"),
  ];
}

/** Stock Lucide pencil (24x24) for the Live Preview Handwrite-here edit button. */
const LUCIDE_PENCIL: ArtShape[] = [
  path(
    "ga-line",
    "M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z",
  ),
  path("ga-line", "M15 5l4 4"),
];

/** What the note shows for embed form `form`, below its text. */
function shown(form: EmbedForm): ArtShape[] {
  switch (form) {
    case "whole":
      // Vertical stack of notebook pages inside a scrollable embed with a scrollbar.
      return [
        rect("ga-surface", 12, 37, 136, 67, 5),
        // Page 1
        rect("ga-paper", 24, 42, 102, 36, 3),
        path("ga-rule", "M30 51h90M30 60h90M30 69h90"),
        path("ga-ink-thin", "M33 50c4-4 8 3 13-1s7-3 11 0M33 59c5-3 9 3 16-1s8 2 13-1"),
        rect("ga-chrome-part", 112, 45, 10, 7, 2),
        // Page 2 peeking directly underneath (vertical scroll)
        rect("ga-paper", 24, 82, 102, 20, 3),
        path("ga-rule", "M30 91h90M30 98h90"),
        path("ga-ink-thin", "M33 91c4-3 7 2 11-1s7 2 12-1"),
        rect("ga-chrome-part", 112, 85, 10, 7, 2),
        // Vertical scrollbar on right
        path("ga-line", "M138 44v53"),
        rect("ga-accent-solid", 136, 45, 4, 22, 2),
      ];
    case "page":
    case "markdown":
      // Single centered portrait page with an accent page indicator.
      return [
        rect("ga-surface", 12, 36, 64, 9, 3),
        path("ga-accent-thin", "M17 40.5h42"),
        rect("ga-paper", 44, 50, 72, 55, 3),
        path("ga-rule", "M51 60h58M51 70h58M51 80h58M51 90h58"),
        path(
          "ga-ink-thin",
          "M54 60c4-5 8 3 13-1s7-3 11 0M54 70c5-3 9 3 16-1s8 2 12-1M54 80c4-3 8 2 13-1",
        ),
        rect("ga-accent-solid", 98, 92, 13, 8, 2.5),
      ];
    case "region":
      // Tightly cropped snippet framed by an accent dashed crop box and language-neutral '#' tab.
      return [
        rect("ga-paper", 22, 47, 116, 44, 3),
        rect("ga-accent-thin", 20, 45, 120, 48, 4.5, { "stroke-dasharray": "4 3" }),
        path("ga-rule", "M29 62h102M29 73h102M29 83h102"),
        rect("ga-accent-solid", 26, 39, 20, 11, 3.5),
        path("ga-spine-thin", "M34 42l-1 5M38.5 42l-1 5M32.5 43.7h7M32 45.8h7"),
        path("ga-ink-thin", "M34 64c5-6 10 4 16-1s9-4 14 0M34 76c6-3 11 3 19-1"),
        rect("ga-accent-tint", 86, 56, 38, 24, 3),
        path("ga-accent-thin", "M93 74l8-11 7 7 8-9"),
      ];
    case "sketch":
      // Obsidian Live Preview Handwrite-here block: subtle surface box, no paper, top-right pencil.
      return [
        rect("ga-surface", 12, 38, 136, 40, 5),
        path("ga-embed-sketch", "M24 59c5-9 10-9 14-1s8 6 12-2 8-7 11 0 6 6 10-1"),
        path("ga-embed-sketch", "M84 62c3-8 14-12 22-6s5 13-6 12c-8-0.6-15-2-16-6z"),
        {
          tag: "g",
          cls: "ga-embed-pencil",
          attrs: { transform: "translate(134 41.5) scale(0.46)" },
          kids: LUCIDE_PENCIL,
        },
        path("ga-text", "M12 88h124M12 96h98M12 103h64"),
      ];
  }
}

/** The shapes of the picture for `form`: the note, its typed link, and what it shows. */
export function embedPicture(form: EmbedForm): ArtShape[] {
  return [...note(), ...shown(form)];
}

const SVG_NS = "http://www.w3.org/2000/svg";

function build(doc: Document, shape: ArtShape): SVGElement {
  const el = doc.createElementNS(SVG_NS, shape.tag);
  if (shape.cls) el.setAttribute("class", shape.cls);
  for (const [name, value] of Object.entries(shape.attrs ?? {}))
    el.setAttribute(name, String(value));
  for (const kid of shape.kids ?? []) el.append(build(doc, kid));
  return el;
}

/** One card's words: the link as typed, and what it shows. */
export interface EmbedCardText {
  code: string;
  meaning: string;
}

/** The cards, one per form, into `parent`: a picture, then its link and meaning as text. */
export function drawEmbedPictures(
  parent: HTMLElement,
  text: (form: EmbedForm) => EmbedCardText,
): HTMLElement {
  const doc = parent.ownerDocument;
  const grid = parent.createDiv({ cls: "goodobsidian-embed-cards" });
  for (const form of EMBED_FORMS) {
    const { code, meaning } = text(form);
    const card = grid.createDiv({ cls: "goodobsidian-embed-card" });
    const svg = doc.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", `0 0 ${EMBED_PICTURE_BOX.width} ${EMBED_PICTURE_BOX.height}`);
    svg.setAttribute("class", "goodobsidian-art-svg goodobsidian-embed-picture");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", `${code}: ${meaning}`);
    for (const shape of embedPicture(form)) svg.append(build(doc, shape));
    card.append(svg);
    card.createEl("code", { text: code });
    card.createDiv({ cls: "goodobsidian-embed-card-meaning", text: meaning });
  }
  return grid;
}

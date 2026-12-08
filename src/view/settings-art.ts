/**
 * The drawings on the settings rows: one small SVG per setting whose effect
 * can be seen, 72 x 48, with no words in it (the tab is in 42 languages).
 *
 * Each drawing is data, so it is the same in every language and costs nothing
 * until its row is drawn. A part of a drawing may say `when` it applies
 * ("undo=on", "tool=pen|highlighter"): {@link paintArt} puts `is-on` on it
 * while that is true, and `styles.css` turns the class into a CSS transition,
 * so changing a setting moves its drawing from the old state to the new. The
 * colours are the user's: Obsidian's accent and theme variables, FineNotes'
 * Look tokens, and the chosen page appearance for anything on paper
 * (`--art-*`, from {@link artStateOf}).
 */

import { SIZES } from "../constants";
import { DARK_PAPER, LIGHT_PAPER } from "../canvas/backdrop";
import { nightColor, nightRule } from "../canvas/night";
import { DEFAULT_SETTINGS, type GoodObsidianSettings } from "../settings-data";
import { lookPaletteOf, lookStyleOf } from "../model/look";

const SVG_NS = "http://www.w3.org/2000/svg";

/** One shape of a drawing: an SVG tag, its class, its attributes, when it applies, its children. */
export interface ArtShape {
  tag: "path" | "rect" | "circle" | "ellipse" | "g";
  cls?: string;
  attrs?: Record<string, string | number>;
  when?: string;
  kids?: ArtShape[];
}

function path(cls: string, d: string, when?: string): ArtShape {
  return { tag: "path", cls, attrs: { d }, when };
}

function rect(
  cls: string,
  x: number,
  y: number,
  width: number,
  height: number,
  rx = 0,
  when?: string,
): ArtShape {
  return { tag: "rect", cls, attrs: { x, y, width, height, rx }, when };
}

function dot(cls: string, cx: number, cy: number, r: number, when?: string): ArtShape {
  return { tag: "circle", cls, attrs: { cx, cy, r }, when };
}

function group(cls: string, kids: ArtShape[], when?: string): ArtShape {
  return { tag: "g", cls, kids, when };
}

/** The sheet most drawings happen on, in the chosen page appearance. */
const PAPER = rect("ga-paper", 1, 1, 70, 46, 7);
const RULES = path("ga-rule", "M8 17h56M8 32h56");

/** A pen held slanted, its nib at (0,0), for a `g` to place. */
const STYLUS: ArtShape[] = [
  path("ga-body", "M0 0l3-8 20-14 5 7-20 14z"),
  path("ga-accent-line", "M0 0l3-8 5 7z"),
];

/** The Colours drawing's group, which wears the chosen palette's preview class. */
const PALETTE_PREVIEW = "ga-palette goodobsidian-look-preview";

/** The class that gives `palette`'s colours to an element and what is inside it. */
export function paletteClass(palette: string): string {
  return `is-palette-${palette}`;
}

/** A line of handwriting, roughly 30 wide, for a `g` to place. */
const WORD = "M0 8c3-9 5-9 7-2s4 6 6-1 5-5 6 0 3 5 5 1 4-5 6-2";

/**
 * The drawings, by setting. Rows that cannot be drawn (a folder, a key) get a
 * Lucide tile instead: `settings.ts` says which.
 */
export const ART = {
  style: [
    rect("ga-surface", 1, 1, 70, 46, 7),
    rect("ga-shadow", 15, 19, 46, 16, 2, "style=brutalist|retro"),
    rect("ga-shadow-soft", 13, 18, 46, 16, 8, "style=material|fluent"),
    rect("ga-shadow-soft", 16, 21, 40, 14, 7, "style=island"),
    rect("ga-shadow-clay", 13, 20, 46, 16, 9, "style=clay"),
    group("ga-style-bar", [
      rect("ga-bar", 12, 16, 46, 16, 8, "style=default|material|fluent|island"),
      rect("ga-bar ga-bar-clay", 11, 15, 48, 18, 9, "style=clay"),
      path(
        "ga-bar ga-bar-sketch",
        "M13 17.5c9-1.6 34-1.4 44-.3 1.6 3.6 1.4 10 .2 14-11 1.3-35 1.2-44.4.1-1.3-4-1.4-10 .2-13.8z",
        "style=sketch",
      ),
      rect("ga-bar ga-bar-glass", 12, 16, 46, 16, 8, "style=glass"),
      rect("ga-bar ga-bar-paper", 12, 16, 46, 16, 3, "style=paper"),
      rect("ga-bar", 10, 14, 50, 20, 10, "style=soft"),
      rect("ga-bar", 12, 16, 46, 16, 1, "style=brutalist|retro"),
      path("ga-glint", "M18 19.5h34", "style=glass"),
      rect("ga-tool-on", 16, 19.5, 12, 9, 4),
      dot("ga-tool", 35, 24, 2.6),
      dot("ga-tool", 45, 24, 2.6),
    ]),
  ],
  /* Settings is Obsidian's window, which a palette does not reach (it is worn
     by FineNotes' own surfaces only), so the drawing wears the palette itself:
     `paintArt` gives this group the Looks section's preview class. */
  palette: [
    group(PALETTE_PREVIEW, [
      rect("ga-surface", 1, 1, 70, 46, 7),
      rect("ga-card", 9, 9, 54, 30, 6),
      dot("ga-fill", 21, 24, 6.5),
      dot("ga-fill-normal", 36, 24, 6.5),
      dot("ga-fill-muted", 51, 24, 6.5),
    ]),
  ],
  simpleLook: [
    rect("ga-surface", 1, 1, 70, 46, 7),
    rect("ga-card", 3, 9, 66, 36, 3, "simple=on"),
    group(
      "ga-chrome",
      [
        rect("ga-chrome-part", 3, 3, 66, 5, 2),
        rect("ga-chrome-part", 3, 40, 66, 5, 2),
        rect("ga-chrome-part", 3, 10, 6, 28, 2),
        rect("ga-chrome-part", 11, 10, 14, 28, 2),
      ],
      "simple=off",
    ),
    rect("ga-card", 27, 10, 42, 28, 3, "simple=off"),
    path("ga-accent-line", "M34 18h18M34 25h24M34 32h12", "simple=off"),
    path("ga-accent-line", "M13 18h34M13 26h46M13 34h24", "simple=on"),
    // The parts the look shows again, over its page (none by default).
    rect("ga-chrome-part", 3, 10, 4, 28, 1.5, "sribbon=on"),
    rect("ga-chrome-part", 8, 10, 11, 28, 2, "sleft=on"),
    rect("ga-chrome-part", 56, 10, 13, 28, 2, "sright=on"),
    rect("ga-chrome-part", 3, 40, 66, 5, 2, "sstatus=on"),
  ],
  updates: [
    rect("ga-surface", 1, 1, 70, 46, 7),
    group("ga-gear", [
      dot("ga-line", 22, 24, 7),
      path(
        "ga-line",
        "M22 12v4M22 32v4M10 24h4M30 24h4M13.5 15.5l2.8 2.8M27.7 29.7l2.8 2.8M13.5 32.5l2.8-2.8M27.7 18.3l2.8-2.8",
      ),
    ]),
    dot("ga-fill", 31, 14, 4.5, "updates=remind|dot"),
    group(
      "ga-pop",
      [rect("ga-card", 38, 18, 28, 18, 4), path("ga-line", "M43 24h18M43 30h11")],
      "updates=remind",
    ),
  ],
  startWith: [
    PAPER,
    RULES,
    path("ga-start", "M11 31c5-15 9-15 13-2s8 11 12-2 8-11 12-1 6 7 13 1", "tool=pen|highlighter"),
    group(
      "ga-tool-eraser",
      [rect("ga-accent-box", 26, 15, 22, 13, 3), path("ga-accent-line", "M33 15v13")],
      "tool=eraser",
    ),
    {
      tag: "ellipse",
      cls: "ga-dash",
      attrs: { cx: 36, cy: 24, rx: 24, ry: 14 },
      when: "tool=select",
    },
    // Text: the Text setting's box and T, with the caret waiting in it.
    group(
      "ga-tool-text",
      [
        rect("ga-text-box", 19, 12, 34, 24, 3),
        path("ga-text", "M26 19.5V17.5H38V19.5M32 17.5V30.5M29.5 30.5H34.5"),
        path("ga-accent-line", "M44 18v12"),
      ],
      "tool=text",
    ),
  ],
  undo: [
    PAPER,
    // A hand with two fingers down: the tap, and the arrow it undoes with.
    path(
      "ga-hand-fill",
      "M16.5 19.2A2 2 0 0 1 20.5 19.2V25.5V18.2A2 2 0 0 1 24.5 18.2V26A1.8 1.8 0 0 1 28.1 26V27.4A1.7 1.7 0 0 1 31.5 27.6V32.2A6.8 6.8 0 0 1 24.7 39H20.6C18 39 15.8 37.8 14.4 35.8L11.8 32.2A1.85 1.85 0 0 1 14.8 30L16.5 31.6Z",
    ),
    path("ga-hand-outline", "M16.5 27V19.2A2 2 0 0 1 20.5 19.2V25.8"),
    path("ga-hand-outline", "M20.5 25.5V18.2A2 2 0 0 1 24.5 18.2V26.2"),
    path("ga-hand-outline", "M24.5 26A1.8 1.8 0 0 1 28.1 26V28"),
    path(
      "ga-hand-outline",
      "M28.1 27.4A1.7 1.7 0 0 1 31.5 27.6V32.2A6.8 6.8 0 0 1 24.7 39H20.6C18 39 15.8 37.8 14.4 35.8L11.8 32.2A1.85 1.85 0 0 1 14.8 30L16.5 31.6V27",
    ),
    dot("ga-finger", 18.5, 14.2, 1.55, "undo=on"),
    dot("ga-finger", 22.5, 13.2, 1.55, "undo=on"),
    group(
      "ga-undo-arrow",
      [
        path("ga-accent-line", "M49 15L44 20L49 25"),
        path("ga-accent-line", "M44 20H54.5A6.5 6.5 0 0 1 54.5 33H49"),
      ],
      "undo=on",
    ),
    group(
      "ga-undo-arrow",
      [
        path("ga-line", "M49 15L44 20L49 25"),
        path("ga-line", "M44 20H54.5A6.5 6.5 0 0 1 54.5 33H49"),
      ],
      "undo=off",
    ),
  ],
  lasso: [
    PAPER,
    { tag: "ellipse", cls: "ga-dash", attrs: { cx: 29, cy: 24, rx: 20, ry: 14 } },
    path("ga-accent-line", "M16 24C19 19 22 28 26 24C29 20 32 28 36 24"),
    path("ga-accent-line", "M42 26C46 21 50 29 54 25C57 22 60 27 63 24", "lasso=on"),
    path("ga-line", "M42 26C46 21 50 29 54 25C57 22 60 27 63 24", "lasso=off"),
  ],
  textDrag: [
    PAPER,
    rect("ga-text-box", 15, 11, 34, 24, 3, "drag=off"),
    rect("ga-text-box", 15, 11, 44, 24, 3, "drag=on"),
    path("ga-text", "M22 18.5V16.5H34V18.5M28 16.5V29.5M25.5 29.5H30.5"),
    dot("ga-handle", 59, 35, 3.6, "drag=on"),
    path("ga-accent-thin", "M62 36L67 41M67 37V41H63", "drag=on"),
  ],
  barrel: [
    PAPER,
    {
      tag: "g",
      attrs: { transform: "translate(11 41) scale(.85)" },
      kids: [...STYLUS, dot("ga-fill", 12, -13, 2.4)],
      when: "barrel=erase|lasso|pan|none",
    },
    // Erase, also hovering: the pen held above the paper's line (discussion #209).
    {
      tag: "g",
      attrs: { transform: "translate(13 33) scale(.85)" },
      kids: [...STYLUS, dot("ga-fill", 12, -13, 2.4)],
      when: "barrel=erase-hover",
    },
    path("ga-dash", "M6 40h16", "barrel=erase-hover"),
    group(
      "",
      [rect("ga-accent-box", 44, 12, 18, 12, 3), path("ga-accent-line", "M50 12v12")],
      "barrel=erase|erase-hover",
    ),
    {
      tag: "ellipse",
      cls: "ga-dash",
      attrs: { cx: 53, cy: 20, rx: 13, ry: 9 },
      when: "barrel=lasso",
    },
    path(
      "ga-accent-line",
      "M53 11v18M44 20h18M50 14l3-3 3 3M50 26l3 3 3-3M47 17l-3 3 3 3M59 17l3 3-3 3",
      "barrel=pan",
    ),
    path("ga-line", "M47 14l12 12M59 14L47 26", "barrel=none"),
  ],
  stylusClick: [
    PAPER,
    {
      tag: "g",
      attrs: { transform: "translate(11 39) scale(.85)" },
      kids: [...STYLUS, dot("ga-fill", 12, -13, 2.4)],
    },
    path("ga-line", "M12 42h22"),
    group(
      "",
      [
        rect("ga-card", 42, 10, 24, 24, 4),
        dot("ga-fill", 49, 22, 2.6),
        dot("ga-tool", 55, 22, 2.6),
        dot("ga-tool", 61, 22, 2.6),
      ],
      "click=pen-menu",
    ),
    group(
      "",
      [rect("ga-accent-box", 44, 14, 20, 14, 3), path("ga-accent-line", "M50 14v14")],
      "click=eraser",
    ),
    path("ga-line", "M47 15l12 12M59 15L47 27", "click=none"),
  ],
  pressure: [
    PAPER,
    path("ga-ink-even", "M10 31c10-16 20-16 27-3s16 9 25-8", "pressure=off"),
    path(
      "ga-ink-fill",
      "M10 30c10-17 21-18 28-4s15 10 24-7c-7 21-18 24-27 9S20 15 10 30z",
      "pressure=on",
    ),
  ],
  tilt: [
    PAPER,
    path("ga-ink-thin", "M16 37h46", "tilt=off"),
    path("ga-ink-broad", "M16 37h46", "tilt=on"),
    group("ga-tilt-pen", [
      path("ga-body", "M26 34l4-20 7 1.5-5 19.8z"),
      path("ga-accent-line", "M26 34l1.2-6 5 1z"),
    ]),
  ],
  customColors: [
    PAPER,
    dot("ga-swatch-1", 14, 24, 6),
    dot("ga-swatch-2", 29, 24, 6),
    dot("ga-swatch-3", 44, 24, 6),
    dot("ga-swatch-4", 59, 24, 6),
  ],
  pageAppearance: [
    rect("ga-paper", 22, 3, 28, 42, 3),
    path("ga-rule", "M27 12h18M27 21h18M27 30h18M27 39h18"),
    path("ga-ink-even", "M28 20c3-5 5 3 8-1s4 2 7-1"),
  ],
  paperWidth: [
    rect("ga-paper ga-paper-width", 21, 3, 30, 34, 3),
    path("ga-accent-thin", "M10 43h52M14 40l-4 3 4 3M58 40l4 3-4 3"),
  ],
  ownFolder: [
    rect("ga-surface", 1, 1, 70, 46, 7),
    // A notebook, and the folder it gets (or the one it shares).
    rect("ga-accent-tint", 11.5, 15, 14, 18, 1.5),
    rect("ga-accent-crisp", 11.5, 15, 14, 18, 1.5),
    path("ga-accent-crisp", "M9.5 19.5H13.2M9.5 24H13.2M9.5 28.5H13.2"),
    path("ga-accent-thin", "M29 24H37.5M34.5 21L37.5 24L34.5 27", "own=on"),
    path(
      "ga-folder-tab",
      "M43.36 30.66V17.22A1.68 1.68 0 0 1 45.04 15.54H50.3L52.32 18.34H60.72A1.68 1.68 0 0 1 62.4 20.02V22.26H47.39A1.68 1.68 0 0 0 45.82 23.38Z",
      "own=on",
    ),
    path(
      "ga-outline",
      "M43.36 30.66V17.22A1.68 1.68 0 0 1 45.04 15.54H50.3L52.32 18.34H60.72A1.68 1.68 0 0 1 62.4 20.02V22.26",
      "own=on",
    ),
    path(
      "ga-outline",
      "M43.36 30.66L45.82 23.38A1.68 1.68 0 0 1 47.39 22.26H62.18A1.34 1.34 0 0 1 63.52 23.94L61.73 30.88A1.68 1.68 0 0 1 60.05 32.34H45.04A1.68 1.68 0 0 1 43.36 30.66Z",
      "own=on",
    ),
    path(
      "ga-folder-tab",
      "M43.65 20.43V17.8A1.58 1.58 0 0 1 45.23 16.23H50.16L52.05 18.85H60.98A1.58 1.58 0 0 1 62.55 20.43Z",
      "own=off",
    ),
    path(
      "ga-outline",
      "M43.65 17.8A1.58 1.58 0 0 1 45.23 16.23H50.16L52.05 18.85H60.98A1.58 1.58 0 0 1 62.55 20.43V30.4A1.58 1.58 0 0 1 60.98 31.98H45.23A1.58 1.58 0 0 1 43.65 30.4Z",
      "own=off",
    ),
  ],
  contextMenu: [
    rect("ga-card", 12, 5, 48, 38, 6),
    path("ga-line", "M20 14h22M20 22h30"),
    rect("ga-marked", 16, 27, 40, 11, 3, "menu=on"),
    path("ga-accent-thin", "M22 30v5M19.5 32.5h5", "menu=on"),
    path("ga-accent-line", "M29 32.5h21", "menu=on"),
  ],
  libraryButton: [
    rect("ga-surface", 1, 1, 70, 46, 7),
    path("ga-surface", "M1 20h70"),
    rect("ga-chrome-part", 10, 7.5, 6, 6, 1.5),
    rect("ga-chrome-part", 20, 7.5, 6, 6, 1.5),
    rect("ga-chrome-part", 30, 7.5, 6, 6, 1.5),
    // The Library button: three books on a shelf.
    group(
      "ga-pop-in",
      [
        path("ga-accent-tint", "M57.6 6.2L60.2 5.6L62.2 14.8L59.6 15.4Z"),
        rect("ga-accent-crisp", 49.5, 5.4, 2.8, 10.2, 0.7),
        rect("ga-accent-crisp", 53.5, 6.8, 2.8, 8.8, 0.7),
        path(
          "ga-accent-crisp",
          "M57.6 6.2L59.8 5.6A0.7 0.7 0 0 1 60.6 6.2L62.4 14.4A0.7 0.7 0 0 1 61.8 15.2L59.6 15.7A0.7 0.7 0 0 1 58.8 15.1L57 6.9A0.7 0.7 0 0 1 57.6 6.2Z",
        ),
      ],
      "library=on",
    ),
    path("ga-line", "M10 28.5h32M10 36.5h22"),
  ],
  folderNotebooks: [
    rect("ga-surface", 1, 1, 70, 46, 7),
    group(
      "ga-pop-in",
      [
        rect("ga-accent-tint", 26.25, 10.5, 21, 27, 2.25),
        rect("ga-accent-crisp", 26.25, 10.5, 21, 27, 2.25),
        path("ga-accent-crisp", "M23.25 17.25H28.8M23.25 24H28.8M23.25 30.75H28.8"),
      ],
      "folders=on",
    ),
    path(
      "ga-folder-tab",
      "M22.15 19.18V15.3A2.33 2.33 0 0 1 24.48 12.98H31.76L34.55 16.85H47.73A2.33 2.33 0 0 1 50.05 19.18Z",
      "folders=off",
    ),
    path(
      "ga-outline",
      "M22.15 15.3A2.33 2.33 0 0 1 24.48 12.98H31.76L34.55 16.85H47.73A2.33 2.33 0 0 1 50.05 19.18V33.9A2.33 2.33 0 0 1 47.73 36.23H24.48A2.33 2.33 0 0 1 22.15 33.9Z",
      "folders=off",
    ),
  ],
  readWith: [
    PAPER,
    rect("ga-marked", 14, 14, 44, 18, 4, "read=grape|mine"),
    { tag: "g", attrs: { transform: "translate(21 19)" }, kids: [path("ga-ink-even", WORD)] },
    path("ga-rule", "M12 38h48"),
    group(
      "ga-pop-in",
      [dot("ga-accent-solid", 60, 12, 6), path("ga-spine-thin", "M57 12l2 2 4-4")],
      "read=mine",
    ),
  ],
  underline: [
    PAPER,
    { tag: "g", attrs: { transform: "translate(21 16)" }, kids: [path("ga-ink-even", WORD)] },
    path("ga-dots", "M16 33h40", "check=on"),
  ],
  calc: [
    PAPER,
    path(
      "ga-ink-even",
      "M8 19l2-2v13M14 20c1-3 6-3 6 1 0 3-6 6-6 9h6M24 23l5 6M29 23l-5 6M37 17l-5 9h8M38 20v10M44 22h5M44 27h5",
    ),
    path(
      "ga-accent-line",
      "M57 17l-4 8h7M58 20v9M63 18.2c2.6 0 3.6 1.5 2.2 3-1.5 1.5-3.2 2.4-3.2 4.3 0 1.6 2.2 2.6 3.8 1.5 1.5-1 1.2-3-.2-4.3-1.4-1.3-3.4-1.5-2.6-4.5z",
      "calc=on",
    ),
  ],
  autoRecognize: [
    rect("ga-paper", 6, 4, 26, 40, 3),
    {
      tag: "g",
      attrs: { transform: "translate(9 12) scale(.66)" },
      kids: [path("ga-ink-even", WORD)],
    },
    {
      tag: "g",
      attrs: { transform: "translate(9 25) scale(.66)" },
      kids: [path("ga-ink-even", WORD)],
    },
    path("ga-accent-line", "M36 24h6M39 21l3 3-3 3", "auto=on"),
    rect("ga-card", 46, 4, 22, 40, 3, "auto=on"),
    path("ga-line", "M51 14h12M51 22h12M51 30h8", "auto=on"),
    rect("ga-card-off", 46, 4, 22, 40, 3, "auto=off"),
  ],
  debugHud: [
    PAPER,
    path("ga-rule", "M8 17h56M8 32h56"),
    group(
      "ga-pop-in",
      [
        rect("ga-hud", 8, 8, 42, 32, 3),
        path("ga-accent-line ga-hud-line", "M13 15h26M13 22h32M13 29h20M13 35h28"),
      ],
      "debug=on",
    ),
  ],
} as const satisfies Record<string, readonly ArtShape[]>;

export type ArtId = keyof typeof ART;

/** What a drawing's parts ask about, and the `--art-*` colours and sizes. */
export interface ArtState {
  on: Record<string, string>;
  vars: Record<string, string>;
}

/** Whether a part's `when` holds: "key=a|b" against the state. */
export function artPartOn(when: string, on: Record<string, string>): boolean {
  const at = when.indexOf("=");
  if (at < 0) return false;
  return when
    .slice(at + 1)
    .split("|")
    .includes(on[when.slice(0, at)] ?? "");
}

const YES_NO = (value: unknown): string => (value === true ? "on" : "off");

/** The rule colour of a ruled page by day. */
const RULE_DAY = "#d5dcea";

/** A nib the drawing can show: a size from 0 (thin) to 1 (the widest setting). */
function sizeShare(size: number): number {
  const widest = SIZES[SIZES.length - 1] ?? 12;
  return Math.max(0, Math.min(1, size / widest));
}

/** One stored number or colour list as the drawings show it, for a setting's current value. */
export function artStateOf(
  settings: GoodObsidianSettings,
  extra: { dark: boolean; reader: string; updates: string; autoRecognizing?: boolean },
): ArtState {
  const night =
    settings.pageAppearance === "dark" || (settings.pageAppearance === "system" && extra.dark);
  const inkOf = (color: string): string => (night ? nightColor(color) : color);
  const tool = settings.defaultTool;
  const share = sizeShare(Number(settings.defaultSize) || 3);
  const highlighter = tool === "highlighter";
  const width = String(highlighter ? 7 + share * 8 : 1.4 + share * 3.2);
  const custom = settings.customColors;
  const paperScale = (settings.paperWidth || DEFAULT_SETTINGS.paperWidth) / 1024;
  const vars: Record<string, string> = {
    "--art-paper": (night ? DARK_PAPER : LIGHT_PAPER).paper,
    "--art-rule": night ? nightRule(RULE_DAY) : RULE_DAY,
    "--art-ink": inkOf("#1b2a6b"),
    "--art-start-ink": inkOf(settings.defaultColor),
    "--art-start-width": `${width}px`,
    "--art-start-opacity": highlighter ? "0.45" : "1",
    "--art-paper-scale": String(Math.max(0.55, Math.min(1.35, paperScale))),
  };
  for (let i = 0; i < 4; i++) {
    const color = custom[i];
    vars[`--art-swatch-${i + 1}`] = color ? inkOf(color) : "transparent";
    vars[`--art-swatch-${i + 1}-line`] = color
      ? "transparent"
      : "var(--background-modifier-border)";
  }
  return {
    on: {
      style: lookStyleOf(settings.lookStyle),
      palette: lookPaletteOf(settings.lookPalette),
      simple: YES_NO(settings.simpleLook),
      sleft: YES_NO(settings.simpleLook && settings.simpleLookShow.includes("leftSidebar")),
      sright: YES_NO(settings.simpleLook && settings.simpleLookShow.includes("rightSidebar")),
      sribbon: YES_NO(settings.simpleLook && settings.simpleLookShow.includes("ribbon")),
      sstatus: YES_NO(settings.simpleLook && settings.simpleLookShow.includes("statusBar")),
      updates: extra.updates,
      tool,
      undo: YES_NO(settings.fingerTapUndo),
      lasso: YES_NO(settings.lassoTouches),
      drag: YES_NO(settings.textDragSize),
      barrel: settings.barrelButton,
      click: settings.stylusButtonClick,
      pressure: YES_NO(settings.pressureWidth),
      tilt: YES_NO(settings.pencilTilt),
      own: YES_NO(settings.notebookOwnFolder),
      menu: YES_NO(settings.showNewNotebookInContextMenu),
      library: YES_NO(settings.showNewNotebookInExplorer),
      folders: YES_NO(settings.folderNotebooks),
      read: extra.reader,
      check: YES_NO(settings.checkHandwrittenWords),
      calc: YES_NO(settings.calcNotes),
      auto: extra.autoRecognizing ? "on" : "off",
      debug: YES_NO(settings.debugHud),
    },
    vars,
  };
}

function build(doc: Document, shape: ArtShape): SVGElement {
  const el = doc.createElementNS(SVG_NS, shape.tag);
  if (shape.cls) el.setAttribute("class", shape.cls);
  for (const [name, value] of Object.entries(shape.attrs ?? {})) {
    el.setAttribute(name, String(value));
  }
  if (shape.when) {
    el.setAttribute("data-when", shape.when);
    el.setAttribute("class", `${shape.cls ?? ""} ga-when`.trim());
  }
  for (const kid of shape.kids ?? []) el.append(build(doc, kid));
  return el;
}

/** The drawing `id` as an SVG, its parts' states left for {@link paintArt}. */
export function drawArt(id: ArtId, doc: Document): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 72 48");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "goodobsidian-art-svg");
  for (const shape of ART[id]) svg.append(build(doc, shape));
  return svg;
}

/**
 * Put the state on every drawing under `root`. The colours are variables on
 * `root` itself, so a drawing added later has them at once; `is-on` is set
 * on each part that says when it applies.
 */
export function paintArt(root: HTMLElement, state: ArtState): void {
  root.setCssProps(state.vars);
  for (const el of Array.from(root.querySelectorAll("[data-when]"))) {
    el.toggleClass("is-on", artPartOn(el.getAttribute("data-when") ?? "", state.on));
  }
  const wear = paletteClass(state.on.palette ?? "obsidian");
  for (const el of Array.from(root.querySelectorAll(".ga-palette"))) {
    for (const cls of Array.from(el.classList)) {
      if (cls.startsWith("is-palette-") && cls !== wear) el.classList.remove(cls);
    }
    el.classList.add(wear);
  }
}

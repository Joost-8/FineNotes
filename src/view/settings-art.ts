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
  tag: "path" | "rect" | "circle" | "ellipse" | "g" | "text";
  cls?: string;
  attrs?: Record<string, string | number>;
  when?: string;
  text?: string;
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
    group("ga-style-bar", [
      rect("ga-bar", 12, 16, 46, 16, 8, "style=default|material|fluent"),
      rect("ga-bar ga-bar-glass", 12, 16, 46, 16, 8, "style=glass"),
      rect("ga-bar ga-bar-paper", 12, 16, 46, 16, 3, "style=paper"),
      rect("ga-bar", 10, 14, 50, 20, 10, "style=soft"),
      rect("ga-bar", 12, 18.5, 46, 11, 5.5, "style=compact"),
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
  ],
  undo: [
    PAPER,
    dot("ga-finger", 22, 28, 6.5, "undo=on"),
    dot("ga-finger", 38, 22, 6.5, "undo=on"),
    dot("ga-finger-off", 22, 28, 6.5, "undo=off"),
    dot("ga-finger-off", 38, 22, 6.5, "undo=off"),
    group(
      "ga-undo-arrow",
      [
        path("ga-accent-line", "M49 16v6h6"),
        path("ga-accent-line", "M64 30a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L49 26"),
      ],
      "undo=on",
    ),
  ],
  lasso: [
    PAPER,
    { tag: "ellipse", cls: "ga-dash", attrs: { cx: 30, cy: 24, rx: 22, ry: 15 } },
    path("ga-accent-line", "M16 25c3-5 6 5 9 0s6 5 9 0"),
    path("ga-accent-line", "M46 27c3-4 6 4 9 0s5 3 9 0", "lasso=on"),
    path("ga-line", "M46 27c3-4 6 4 9 0s5 3 9 0", "lasso=off"),
  ],
  textDrag: [
    PAPER,
    rect("ga-text-box", 10, 14, 22, 20, 2),
    path("ga-text", "M15 21v8M15 21h6M15 21h-3"),
    dot("ga-handle", 32, 34, 3.5, "drag=on"),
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
    path("ga-folder", "M12 12h16l4 5h28v24H12z", "own=on"),
    path("ga-folder-off", "M12 12h16l4 5h28v24H12z", "own=off"),
    rect("ga-accent-solid", 27, 21, 15, 17, 2),
    rect("ga-card ga-own-left", 15, 25, 9, 13, 1.5, "own=on"),
    rect("ga-card ga-own-right", 46, 25, 10, 13, 1.5, "own=on"),
  ],
  contextMenu: [
    rect("ga-card", 14, 5, 44, 38, 6),
    path("ga-line", "M21 14h22M21 23h28"),
    path("ga-accent-line", "M21 32h8M34 32h16", "menu=on"),
  ],
  libraryButton: [
    rect("ga-surface", 6, 6, 60, 36, 6),
    path("ga-line", "M13 15h3M22 15h3M31 15h3"),
    rect("ga-accent-solid ga-pop-in", 50, 10, 10, 10, 2.5, "library=on"),
    path("ga-line", "M13 27h30M13 35h22"),
  ],
  folderNotebooks: [
    path("ga-folder", "M18 12h14l4 5h18v22H18z", "folders=off"),
    group(
      "ga-pop-in",
      [rect("ga-accent-solid", 24, 7, 26, 34, 3), path("ga-spine", "M29 7v34")],
      "folders=on",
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
  if (shape.text !== undefined) el.textContent = shape.text;
  for (const kid of shape.kids ?? []) el.append(build(doc, kid));
  return el;
}


const POLISHED_ART: Partial<Record<ArtId, readonly ArtShape[]>> = {
  "updates": [
    {
      "tag": "rect",
      "cls": "ga-surface",
      "attrs": {
        "x": 1,
        "y": 1,
        "width": 70,
        "height": 46,
        "rx": 7
      }
    },
    {
      "tag": "g",
      "cls": "ga-gear",
      "attrs": {},
      "kids": [
        {
          "tag": "circle",
          "cls": "ga-line",
          "attrs": {
            "cx": 22,
            "cy": 24,
            "r": 6.2
          }
        },
        {
          "tag": "path",
          "cls": "ga-line",
          "attrs": {
            "d": "M27.7 26.4L29.9 27.3M24.4 29.7L25.3 31.9M19.6 29.7L18.7 31.9M16.3 26.4L14.1 27.3M16.3 21.6L14.1 20.7M19.6 18.3L18.7 16.1M24.4 18.3L25.3 16.1M27.7 21.6L29.9 20.7"
          }
        }
      ]
    },
    {
      "tag": "circle",
      "cls": "ga-fill",
      "attrs": {
        "cx": 29.5,
        "cy": 15.5,
        "r": 3.8
      },
      "when": "updates=remind|dot"
    },
    {
      "tag": "g",
      "cls": "ga-pop",
      "attrs": {},
      "kids": [
        {
          "tag": "rect",
          "cls": "ga-card",
          "attrs": {
            "x": 38,
            "y": 15,
            "width": 26,
            "height": 18,
            "rx": 4
          }
        },
        {
          "tag": "path",
          "cls": "ga-line",
          "attrs": {
            "d": "M43 21.5h16M43 27.5h10"
          }
        }
      ],
      "when": "updates=remind"
    }
  ],
  "startWith": [
    {
      "tag": "rect",
      "cls": "ga-paper",
      "attrs": {
        "x": 1,
        "y": 1,
        "width": 70,
        "height": 46,
        "rx": 7
      }
    },
    {
      "tag": "path",
      "cls": "ga-rule",
      "attrs": {
        "d": "M8 17h56M8 32h56"
      }
    },
    {
      "tag": "path",
      "cls": "ga-start",
      "attrs": {
        "d": "M10 29C15 16 21 16 26 26C31 35 37 35 42 24C47 14 54 15 61 25"
      },
      "when": "tool=pen|highlighter"
    },
    {
      "tag": "g",
      "cls": "",
      "attrs": {
        "transform": "translate(25 12) scale(1)"
      },
      "kids": [
        {
          "tag": "path",
          "cls": "ga-accent-solid",
          "attrs": {
            "d": "M13.1 4.1A2.1 2.1 0 0 1 16.1 4.1L19.9 7.9A2.1 2.1 0 0 1 19.9 10.9L15.4 15.4L8.6 8.6Z"
          }
        },
        {
          "tag": "path",
          "cls": "ga-accent-soft",
          "attrs": {
            "d": "M7.5 9.7L14.3 16.5L11.3 19.5H6.8L4 16.7A2.1 2.1 0 0 1 4 13.7Z"
          }
        }
      ],
      "when": "tool=eraser"
    },
    {
      "tag": "path",
      "cls": "ga-dash",
      "attrs": {
        "d": "M22 14C28 9 43 10 48 15C53 20 51 29 45 33C39 37 26 37 21 31C17 26 17 18 22 14Z"
      },
      "when": "tool=select"
    }
  ],
  "lasso": [
    {
      "tag": "rect",
      "cls": "ga-paper",
      "attrs": {
        "x": 1,
        "y": 1,
        "width": 70,
        "height": 46,
        "rx": 7
      }
    },
    {
      "tag": "ellipse",
      "cls": "ga-dash",
      "attrs": {
        "cx": 29,
        "cy": 24,
        "rx": 20,
        "ry": 14
      }
    },
    {
      "tag": "path",
      "cls": "ga-accent-line",
      "attrs": {
        "d": "M16 24C19 19 22 28 26 24C29 20 32 28 36 24"
      }
    },
    {
      "tag": "path",
      "cls": "ga-accent-line",
      "attrs": {
        "d": "M42 26C46 21 50 29 54 25C57 22 60 27 63 24"
      },
      "when": "lasso=on"
    },
    {
      "tag": "path",
      "cls": "ga-line",
      "attrs": {
        "d": "M42 26C46 21 50 29 54 25C57 22 60 27 63 24"
      },
      "when": "lasso=off"
    }
  ],
  "textDrag": [
    {
      "tag": "rect",
      "cls": "ga-paper",
      "attrs": {
        "x": 1,
        "y": 1,
        "width": 70,
        "height": 46,
        "rx": 7
      }
    },
    {
      "tag": "rect",
      "cls": "ga-text-box",
      "attrs": {
        "x": 15,
        "y": 11,
        "width": 34,
        "height": 24,
        "rx": 3
      }
    },
    {
      "tag": "path",
      "cls": "ga-text",
      "attrs": {
        "d": "M22 18.5V16.5H34V18.5M28 16.5V29.5M25.5 29.5H30.5"
      }
    },
    {
      "tag": "circle",
      "cls": "ga-handle",
      "attrs": {
        "cx": 49,
        "cy": 35,
        "r": 3.6
      },
      "when": "drag=on"
    },
    {
      "tag": "path",
      "cls": "ga-accent-thin",
      "attrs": {
        "d": "M53.5 35.5L59 41M59 37V41H55"
      },
      "when": "drag=on"
    }
  ],
  "pressure": [
    {
      "tag": "rect",
      "cls": "ga-paper",
      "attrs": {
        "x": 1,
        "y": 1,
        "width": 70,
        "height": 46,
        "rx": 7
      }
    },
    {
      "tag": "path",
      "cls": "ga-ink-even",
      "attrs": {
        "d": "M11 30C19 14 29 14 36 25C43 36 52 35 61 18"
      },
      "when": "pressure=off"
    },
    {
      "tag": "path",
      "cls": "ga-ink-fill",
      "attrs": {
        "d": "M10.5 30.5C18.5 13 29.5 12 37 23.5C44 34 52 33 61.5 17.5C53 37 42.5 39 34.5 27C27.5 16.5 19 17 10.5 30.5Z"
      },
      "when": "pressure=on"
    }
  ],
  "contextMenu": [
    {
      "tag": "rect",
      "cls": "ga-card",
      "attrs": {
        "x": 12,
        "y": 5,
        "width": 48,
        "height": 38,
        "rx": 6
      }
    },
    {
      "tag": "path",
      "cls": "ga-line",
      "attrs": {
        "d": "M20 14h22M20 22h30"
      }
    },
    {
      "tag": "rect",
      "cls": "ga-marked",
      "attrs": {
        "x": 16,
        "y": 27,
        "width": 40,
        "height": 11,
        "rx": 3
      },
      "when": "menu=on"
    },
    {
      "tag": "path",
      "cls": "ga-accent-thin",
      "attrs": {
        "d": "M22 30v5M19.5 32.5h5"
      },
      "when": "menu=on"
    },
    {
      "tag": "path",
      "cls": "ga-accent-line",
      "attrs": {
        "d": "M29 32.5h21"
      },
      "when": "menu=on"
    }
  ],
  "readWith": [
    {
      "tag": "rect",
      "cls": "ga-paper",
      "attrs": {
        "x": 1,
        "y": 1,
        "width": 70,
        "height": 46,
        "rx": 7
      }
    },
    {
      "tag": "rect",
      "cls": "ga-marked",
      "attrs": {
        "x": 10,
        "y": 15,
        "width": 42,
        "height": 16,
        "rx": 4
      },
      "when": "read=grape|mine"
    },
    {
      "tag": "path",
      "cls": "ga-ink-even",
      "attrs": {
        "d": "M15 26C18 18 21 18 23 24C25 29 28 29 30 23C32 18 35 18 37 24C39 28 42 27 46 21"
      }
    },
    {
      "tag": "path",
      "cls": "ga-rule",
      "attrs": {
        "d": "M10 37h52"
      }
    },
    {
      "tag": "g",
      "cls": "ga-pop-in",
      "attrs": {},
      "kids": [
        {
          "tag": "circle",
          "cls": "ga-accent-solid",
          "attrs": {
            "cx": 59,
            "cy": 13,
            "r": 6.2
          }
        },
        {
          "tag": "path",
          "cls": "ga-spine-thin",
          "attrs": {
            "d": "M56 13.2L58.2 15.4L62.2 11.2"
          }
        }
      ],
      "when": "read=mine"
    }
  ],
  "undo": [
    {
      "tag": "rect",
      "cls": "ga-paper",
      "attrs": {
        "x": 1,
        "y": 1,
        "width": 70,
        "height": 46,
        "rx": 7
      }
    },
    {
      "tag": "circle",
      "cls": "ga-tap-dot",
      "attrs": {
        "cx": 18.5,
        "cy": 14.2,
        "r": 1.55
      },
      "when": "undo=on"
    },
    {
      "tag": "circle",
      "cls": "ga-tap-dot",
      "attrs": {
        "cx": 22.5,
        "cy": 13.2,
        "r": 1.55
      },
      "when": "undo=on"
    },
    {
      "tag": "g",
      "cls": "",
      "attrs": {},
      "kids": [
        {
          "tag": "path",
          "cls": "ga-hand-fill",
          "attrs": {
            "d": "M16.5 19.2A2 2 0 0 1 20.5 19.2V25.5V18.2A2 2 0 0 1 24.5 18.2V26A1.8 1.8 0 0 1 28.1 26V27.4A1.7 1.7 0 0 1 31.5 27.6V32.2A6.8 6.8 0 0 1 24.7 39H20.6C18 39 15.8 37.8 14.4 35.8L11.8 32.2A1.85 1.85 0 0 1 14.8 30L16.5 31.6Z"
          }
        },
        {
          "tag": "path",
          "cls": "ga-hand-line",
          "attrs": {
            "d": "M16.5 27V19.2A2 2 0 0 1 20.5 19.2V25.8"
          }
        },
        {
          "tag": "path",
          "cls": "ga-hand-line",
          "attrs": {
            "d": "M20.5 25.5V18.2A2 2 0 0 1 24.5 18.2V26.2"
          }
        },
        {
          "tag": "path",
          "cls": "ga-hand-line",
          "attrs": {
            "d": "M24.5 26A1.8 1.8 0 0 1 28.1 26V28"
          }
        },
        {
          "tag": "path",
          "cls": "ga-hand-line",
          "attrs": {
            "d": "M28.1 27.4A1.7 1.7 0 0 1 31.5 27.6V32.2A6.8 6.8 0 0 1 24.7 39H20.6C18 39 15.8 37.8 14.4 35.8L11.8 32.2A1.85 1.85 0 0 1 14.8 30L16.5 31.6V27"
          }
        }
      ]
    },
    {
      "tag": "g",
      "cls": "ga-undo-arrow",
      "attrs": {},
      "kids": [
        {
          "tag": "path",
          "cls": "ga-accent-line",
          "attrs": {
            "d": "M49 15L44 20L49 25"
          }
        },
        {
          "tag": "path",
          "cls": "ga-accent-line",
          "attrs": {
            "d": "M44 20H54.5A6.5 6.5 0 0 1 54.5 33H49"
          }
        }
      ],
      "when": "undo=on"
    }
  ],
  "barrel": [
    {
      "tag": "rect",
      "cls": "ga-paper",
      "attrs": {
        "x": 1,
        "y": 1,
        "width": 70,
        "height": 46,
        "rx": 7
      }
    },
    {
      "tag": "g",
      "cls": "",
      "attrs": {
        "transform": "translate(5.5 14.5) scale(0.92)"
      },
      "kids": [
        {
          "tag": "g",
          "cls": "",
          "attrs": {
            "transform": "rotate(32 12 10)"
          },
          "kids": [
            {
              "tag": "path",
              "cls": "ga-body",
              "attrs": {
                "d": "M7.2 -0.90A1.5 1.5 0 0 1 8.7 -2.40H12V1.40H7.7A0.5 0.5 0 0 1 7.2 0.90Z"
              }
            },
            {
              "tag": "path",
              "cls": "ga-body-facet",
              "attrs": {
                "d": "M12 -2.40H15.3A1.5 1.5 0 0 1 16.8 -0.90V0.90A0.5 0.5 0 0 1 16.3 1.40H12Z"
              }
            },
            {
              "tag": "path",
              "cls": "ga-body",
              "attrs": {
                "d": "M7.7 2.80H12V12.15H9.1Q8.65 12.15 8.52 11.7L7.35 7.3V3.30A0.5 0.5 0 0 1 7.7 2.80Z"
              }
            },
            {
              "tag": "path",
              "cls": "ga-body-facet",
              "attrs": {
                "d": "M12 2.80H16.3A0.5 0.5 0 0 1 16.65 3.30V7.3L15.48 11.7Q15.35 12.15 14.9 12.15H12Z"
              }
            },
            {
              "tag": "path",
              "cls": "ga-accent-solid",
              "attrs": {
                "d": "M9.6 13.55H12V21.89C11.2 21.89 10.65 21.38 10.45 20.6L9.22 14.1A0.45 0.45 0 0 1 9.6 13.55Z"
              }
            },
            {
              "tag": "path",
              "cls": "ga-accent-facet",
              "attrs": {
                "d": "M12 13.55H14.4A0.45 0.45 0 0 1 14.78 14.1L13.55 20.6C13.35 21.38 12.8 21.89 12 21.89Z"
              }
            },
            {
              "tag": "rect",
              "cls": "ga-accent-solid",
              "attrs": {
                "x": 4.9,
                "y": 4,
                "width": 2,
                "height": 4.8,
                "rx": 1
              }
            },
            {
              "tag": "path",
              "cls": "ga-accent-thin",
              "attrs": {
                "d": "M3.1 4.9A3.0 3.0 0 0 0 3.1 7.9"
              }
            },
            {
              "tag": "path",
              "cls": "ga-accent-thin",
              "attrs": {
                "d": "M1.2 3.7A4.8 4.8 0 0 0 1.2 9.1"
              }
            }
          ]
        }
      ],
      "when": "barrel=erase|lasso|pan|none"
    },
    {
      "tag": "g",
      "cls": "",
      "attrs": {
        "transform": "translate(5.5 11) scale(0.92)"
      },
      "kids": [
        {
          "tag": "g",
          "cls": "",
          "attrs": {
            "transform": "rotate(32 12 10)"
          },
          "kids": [
            {
              "tag": "path",
              "cls": "ga-body",
              "attrs": {
                "d": "M7.2 -0.90A1.5 1.5 0 0 1 8.7 -2.40H12V1.40H7.7A0.5 0.5 0 0 1 7.2 0.90Z"
              }
            },
            {
              "tag": "path",
              "cls": "ga-body-facet",
              "attrs": {
                "d": "M12 -2.40H15.3A1.5 1.5 0 0 1 16.8 -0.90V0.90A0.5 0.5 0 0 1 16.3 1.40H12Z"
              }
            },
            {
              "tag": "path",
              "cls": "ga-body",
              "attrs": {
                "d": "M7.7 2.80H12V12.15H9.1Q8.65 12.15 8.52 11.7L7.35 7.3V3.30A0.5 0.5 0 0 1 7.7 2.80Z"
              }
            },
            {
              "tag": "path",
              "cls": "ga-body-facet",
              "attrs": {
                "d": "M12 2.80H16.3A0.5 0.5 0 0 1 16.65 3.30V7.3L15.48 11.7Q15.35 12.15 14.9 12.15H12Z"
              }
            },
            {
              "tag": "path",
              "cls": "ga-accent-solid",
              "attrs": {
                "d": "M9.6 13.55H12V21.89C11.2 21.89 10.65 21.38 10.45 20.6L9.22 14.1A0.45 0.45 0 0 1 9.6 13.55Z"
              }
            },
            {
              "tag": "path",
              "cls": "ga-accent-facet",
              "attrs": {
                "d": "M12 13.55H14.4A0.45 0.45 0 0 1 14.78 14.1L13.55 20.6C13.35 21.38 12.8 21.89 12 21.89Z"
              }
            },
            {
              "tag": "rect",
              "cls": "ga-accent-solid",
              "attrs": {
                "x": 4.9,
                "y": 4,
                "width": 2,
                "height": 4.8,
                "rx": 1
              }
            },
            {
              "tag": "path",
              "cls": "ga-accent-thin",
              "attrs": {
                "d": "M3.1 4.9A3.0 3.0 0 0 0 3.1 7.9"
              }
            },
            {
              "tag": "path",
              "cls": "ga-accent-thin",
              "attrs": {
                "d": "M1.2 3.7A4.8 4.8 0 0 0 1.2 9.1"
              }
            }
          ]
        }
      ],
      "when": "barrel=erase-hover"
    },
    {
      "tag": "path",
      "cls": "ga-hover-dash",
      "attrs": {
        "d": "M7 38.5h19"
      },
      "when": "barrel=erase-hover"
    },
    {
      "tag": "path",
      "cls": "ga-arrow-muted",
      "attrs": {
        "d": "M32 24H39.5M36.8 21.3L39.5 24L36.8 26.7"
      }
    },
    {
      "tag": "g",
      "cls": "",
      "attrs": {
        "transform": "translate(46 13) scale(0.92)"
      },
      "kids": [
        {
          "tag": "path",
          "cls": "ga-accent-solid",
          "attrs": {
            "d": "M13.1 4.1A2.1 2.1 0 0 1 16.1 4.1L19.9 7.9A2.1 2.1 0 0 1 19.9 10.9L15.4 15.4L8.6 8.6Z"
          }
        },
        {
          "tag": "path",
          "cls": "ga-accent-soft",
          "attrs": {
            "d": "M7.5 9.7L14.3 16.5L11.3 19.5H6.8L4 16.7A2.1 2.1 0 0 1 4 13.7Z"
          }
        }
      ],
      "when": "barrel=erase|erase-hover"
    },
    {
      "tag": "ellipse",
      "cls": "ga-dash",
      "attrs": {
        "cx": 55.5,
        "cy": 24,
        "rx": 9.2,
        "ry": 6.8
      },
      "when": "barrel=lasso"
    },
    {
      "tag": "path",
      "cls": "ga-accent-thin",
      "attrs": {
        "d": "M55.5 15.5V32.5M47 24H64M53 18L55.5 15.5L58 18M53 30L55.5 32.5L58 30M49.5 21.5L47 24L49.5 26.5M61.5 21.5L64 24L61.5 26.5"
      },
      "when": "barrel=pan"
    },
    {
      "tag": "path",
      "cls": "ga-line",
      "attrs": {
        "d": "M51 19.5L60 28.5M60 19.5L51 28.5"
      },
      "when": "barrel=none"
    }
  ],
  "stylusClick": [
    {
      "tag": "rect",
      "cls": "ga-paper",
      "attrs": {
        "x": 1,
        "y": 1,
        "width": 70,
        "height": 46,
        "rx": 7
      }
    },
    {
      "tag": "g",
      "cls": "",
      "attrs": {
        "transform": "translate(3.5 14.8) scale(0.88)"
      },
      "kids": [
        {
          "tag": "g",
          "cls": "",
          "attrs": {
            "transform": "rotate(30 12 10)"
          },
          "kids": [
            {
              "tag": "path",
              "cls": "ga-body",
              "attrs": {
                "d": "M7.2 -0.90A1.5 1.5 0 0 1 8.7 -2.40H12V1.40H7.7A0.5 0.5 0 0 1 7.2 0.90Z"
              }
            },
            {
              "tag": "path",
              "cls": "ga-body-facet",
              "attrs": {
                "d": "M12 -2.40H15.3A1.5 1.5 0 0 1 16.8 -0.90V0.90A0.5 0.5 0 0 1 16.3 1.40H12Z"
              }
            },
            {
              "tag": "path",
              "cls": "ga-body",
              "attrs": {
                "d": "M7.7 2.80H12V12.15H9.1Q8.65 12.15 8.52 11.7L7.35 7.3V3.30A0.5 0.5 0 0 1 7.7 2.80Z"
              }
            },
            {
              "tag": "path",
              "cls": "ga-body-facet",
              "attrs": {
                "d": "M12 2.80H16.3A0.5 0.5 0 0 1 16.65 3.30V7.3L15.48 11.7Q15.35 12.15 14.9 12.15H12Z"
              }
            },
            {
              "tag": "path",
              "cls": "ga-accent-solid",
              "attrs": {
                "d": "M9.6 13.55H12V21.89C11.2 21.89 10.65 21.38 10.45 20.6L9.22 14.1A0.45 0.45 0 0 1 9.6 13.55Z"
              }
            },
            {
              "tag": "path",
              "cls": "ga-accent-facet",
              "attrs": {
                "d": "M12 13.55H14.4A0.45 0.45 0 0 1 14.78 14.1L13.55 20.6C13.35 21.38 12.8 21.89 12 21.89Z"
              }
            },
            {
              "tag": "path",
              "cls": "ga-accent-thin",
              "attrs": {
                "d": "M2.8 5.0L5.2 7.0L2.8 9.0"
              }
            },
            {
              "tag": "path",
              "cls": "ga-accent-thin",
              "attrs": {
                "d": "M21.2 5.0L18.8 7.0L21.2 9.0"
              }
            }
          ]
        }
      ]
    },
    {
      "tag": "path",
      "cls": "ga-arrow-muted",
      "attrs": {
        "d": "M31.5 24H38.5M35.9 21.4L38.5 24L35.9 26.6"
      }
    },
    {
      "tag": "g",
      "cls": "",
      "attrs": {},
      "kids": [
        {
          "tag": "path",
          "cls": "ga-menu-card",
          "attrs": {
            "d": "M46.5 10H64A3 3 0 0 1 67 13V35A3 3 0 0 1 64 38H46.5A3 3 0 0 1 43.5 35V26.5L41.5 24L43.5 21.5V13A3 3 0 0 1 46.5 10Z"
          }
        },
        {
          "tag": "rect",
          "cls": "ga-marked",
          "attrs": {
            "x": 45.5,
            "y": 12.5,
            "width": 19.5,
            "height": 6.8,
            "rx": 2
          }
        },
        {
          "tag": "circle",
          "cls": "ga-fill",
          "attrs": {
            "cx": 48.5,
            "cy": 15.9,
            "r": 1.6
          }
        },
        {
          "tag": "path",
          "cls": "ga-accent-thin",
          "attrs": {
            "d": "M52.3 15.9H62"
          }
        },
        {
          "tag": "circle",
          "cls": "ga-tool",
          "attrs": {
            "cx": 48.5,
            "cy": 24,
            "r": 1.5
          }
        },
        {
          "tag": "path",
          "cls": "ga-line-thin",
          "attrs": {
            "d": "M52.3 24H61.5"
          }
        },
        {
          "tag": "circle",
          "cls": "ga-tool",
          "attrs": {
            "cx": 48.5,
            "cy": 32.1,
            "r": 1.5
          }
        },
        {
          "tag": "path",
          "cls": "ga-line-thin",
          "attrs": {
            "d": "M52.3 32.1H59.5"
          }
        }
      ],
      "when": "click=pen-menu"
    },
    {
      "tag": "g",
      "cls": "",
      "attrs": {
        "transform": "translate(46 13) scale(0.92)"
      },
      "kids": [
        {
          "tag": "path",
          "cls": "ga-accent-solid",
          "attrs": {
            "d": "M13.1 4.1A2.1 2.1 0 0 1 16.1 4.1L19.9 7.9A2.1 2.1 0 0 1 19.9 10.9L15.4 15.4L8.6 8.6Z"
          }
        },
        {
          "tag": "path",
          "cls": "ga-accent-soft",
          "attrs": {
            "d": "M7.5 9.7L14.3 16.5L11.3 19.5H6.8L4 16.7A2.1 2.1 0 0 1 4 13.7Z"
          }
        }
      ],
      "when": "click=eraser"
    },
    {
      "tag": "path",
      "cls": "ga-line",
      "attrs": {
        "d": "M51 19.5L60 28.5M60 19.5L51 28.5"
      },
      "when": "click=none"
    }
  ],
  "tilt": [
    {
      "tag": "rect",
      "cls": "ga-paper",
      "attrs": {
        "x": 1,
        "y": 1,
        "width": 70,
        "height": 46,
        "rx": 7
      }
    },
    {
      "tag": "path",
      "cls": "ga-ink-broad",
      "attrs": {
        "d": "M12 37h48"
      },
      "when": "tilt=on"
    },
    {
      "tag": "path",
      "cls": "ga-ink-thin",
      "attrs": {
        "d": "M12 37h48"
      },
      "when": "tilt=off"
    },
    {
      "tag": "g",
      "cls": "",
      "attrs": {
        "transform": "translate(20.5 18.2) scale(1.12)"
      },
      "kids": [
        {
          "tag": "g",
          "cls": "",
          "attrs": {
            "transform": "rotate(66 12 10)"
          },
          "kids": [
            {
              "tag": "path",
              "cls": "ga-body",
              "attrs": {
                "d": "M7.2 3.10A1.5 1.5 0 0 1 8.7 1.60H12V5.40H7.7A0.5 0.5 0 0 1 7.2 4.90Z"
              }
            },
            {
              "tag": "path",
              "cls": "ga-body-facet",
              "attrs": {
                "d": "M12 1.60H15.3A1.5 1.5 0 0 1 16.8 3.10V4.90A0.5 0.5 0 0 1 16.3 5.40H12Z"
              }
            },
            {
              "tag": "path",
              "cls": "ga-body",
              "attrs": {
                "d": "M7.7 6.80H12V12.15H9.1Q8.65 12.15 8.52 11.7L7.35 7.3V7.30A0.5 0.5 0 0 1 7.7 6.80Z"
              }
            },
            {
              "tag": "path",
              "cls": "ga-body-facet",
              "attrs": {
                "d": "M12 6.80H16.3A0.5 0.5 0 0 1 16.65 7.30V7.3L15.48 11.7Q15.35 12.15 14.9 12.15H12Z"
              }
            },
            {
              "tag": "path",
              "cls": "ga-accent-solid",
              "attrs": {
                "d": "M9.6 13.55H12V21.89C11.2 21.89 10.65 21.38 10.45 20.6L9.22 14.1A0.45 0.45 0 0 1 9.6 13.55Z"
              }
            },
            {
              "tag": "path",
              "cls": "ga-accent-facet",
              "attrs": {
                "d": "M12 13.55H14.4A0.45 0.45 0 0 1 14.78 14.1L13.55 20.6C13.35 21.38 12.8 21.89 12 21.89Z"
              }
            }
          ]
        }
      ],
      "when": "tilt=on"
    },
    {
      "tag": "g",
      "cls": "",
      "attrs": {
        "transform": "translate(23 12.2) scale(1.12)"
      },
      "kids": [
        {
          "tag": "g",
          "cls": "",
          "attrs": {
            "transform": "rotate(16 12 10)"
          },
          "kids": [
            {
              "tag": "path",
              "cls": "ga-body",
              "attrs": {
                "d": "M7.2 3.10A1.5 1.5 0 0 1 8.7 1.60H12V5.40H7.7A0.5 0.5 0 0 1 7.2 4.90Z"
              }
            },
            {
              "tag": "path",
              "cls": "ga-body-facet",
              "attrs": {
                "d": "M12 1.60H15.3A1.5 1.5 0 0 1 16.8 3.10V4.90A0.5 0.5 0 0 1 16.3 5.40H12Z"
              }
            },
            {
              "tag": "path",
              "cls": "ga-body",
              "attrs": {
                "d": "M7.7 6.80H12V12.15H9.1Q8.65 12.15 8.52 11.7L7.35 7.3V7.30A0.5 0.5 0 0 1 7.7 6.80Z"
              }
            },
            {
              "tag": "path",
              "cls": "ga-body-facet",
              "attrs": {
                "d": "M12 6.80H16.3A0.5 0.5 0 0 1 16.65 7.30V7.3L15.48 11.7Q15.35 12.15 14.9 12.15H12Z"
              }
            },
            {
              "tag": "path",
              "cls": "ga-accent-solid",
              "attrs": {
                "d": "M9.6 13.55H12V21.89C11.2 21.89 10.65 21.38 10.45 20.6L9.22 14.1A0.45 0.45 0 0 1 9.6 13.55Z"
              }
            },
            {
              "tag": "path",
              "cls": "ga-accent-facet",
              "attrs": {
                "d": "M12 13.55H14.4A0.45 0.45 0 0 1 14.78 14.1L13.55 20.6C13.35 21.38 12.8 21.89 12 21.89Z"
              }
            }
          ]
        }
      ],
      "when": "tilt=off"
    }
  ],
  "ownFolder": [
    {
      "tag": "rect",
      "cls": "ga-surface",
      "attrs": {
        "x": 1,
        "y": 1,
        "width": 70,
        "height": 46,
        "rx": 7
      }
    },
    {
      "tag": "g",
      "cls": "",
      "attrs": {
        "transform": "translate(6 12) scale(1)"
      },
      "kids": [
        {
          "tag": "rect",
          "cls": "ga-accent-tint",
          "attrs": {
            "x": 5.5,
            "y": 3,
            "width": 14,
            "height": 18,
            "rx": 1.5
          }
        },
        {
          "tag": "rect",
          "cls": "ga-accent-noscale",
          "attrs": {
            "x": 5.5,
            "y": 3,
            "width": 14,
            "height": 18,
            "rx": 1.5
          }
        },
        {
          "tag": "path",
          "cls": "ga-accent-noscale",
          "attrs": {
            "d": "M3.5 7.5H7.2M3.5 12H7.2M3.5 16.5H7.2"
          }
        }
      ]
    },
    {
      "tag": "path",
      "cls": "ga-accent-thin",
      "attrs": {
        "d": "M29 24H37.5M34.5 21L37.5 24L34.5 27"
      },
      "when": "own=on"
    },
    {
      "tag": "g",
      "cls": "",
      "attrs": {
        "transform": "translate(40 10.5) scale(1.12)"
      },
      "kids": [
        {
          "tag": "path",
          "cls": "ga-folder-tab",
          "attrs": {
            "d": "M3 18V6A1.5 1.5 0 0 1 4.5 4.5H9.2L11 7H18.5A1.5 1.5 0 0 1 20 8.5V10.5H6.6A1.5 1.5 0 0 0 5.2 11.5Z"
          }
        },
        {
          "tag": "path",
          "cls": "ga-line-noscale",
          "attrs": {
            "d": "M3 18V6A1.5 1.5 0 0 1 4.5 4.5H9.2L11 7H18.5A1.5 1.5 0 0 1 20 8.5V10.5"
          }
        },
        {
          "tag": "path",
          "cls": "ga-line-noscale",
          "attrs": {
            "d": "M3 18L5.2 11.5A1.5 1.5 0 0 1 6.6 10.5H19.8A1.2 1.2 0 0 1 21 12L19.4 18.2A1.5 1.5 0 0 1 17.9 19.5H4.5A1.5 1.5 0 0 1 3 18Z"
          }
        }
      ],
      "when": "own=on"
    },
    {
      "tag": "g",
      "cls": "",
      "attrs": {
        "transform": "translate(40.5 11.5) scale(1.05)"
      },
      "kids": [
        {
          "tag": "path",
          "cls": "ga-folder-tab",
          "attrs": {
            "d": "M3 8.5V6A1.5 1.5 0 0 1 4.5 4.5H9.2L11 7H19.5A1.5 1.5 0 0 1 21 8.5Z"
          }
        },
        {
          "tag": "path",
          "cls": "ga-line-noscale",
          "attrs": {
            "d": "M3 6A1.5 1.5 0 0 1 4.5 4.5H9.2L11 7H19.5A1.5 1.5 0 0 1 21 8.5V18A1.5 1.5 0 0 1 19.5 19.5H4.5A1.5 1.5 0 0 1 3 18Z"
          }
        }
      ],
      "when": "own=off"
    }
  ],
  "libraryButton": [
    {
      "tag": "rect",
      "cls": "ga-surface",
      "attrs": {
        "x": 1,
        "y": 1,
        "width": 70,
        "height": 46,
        "rx": 7
      }
    },
    {
      "tag": "path",
      "cls": "ga-rule-dark",
      "attrs": {
        "d": "M1 20h70"
      }
    },
    {
      "tag": "rect",
      "cls": "ga-chrome-part",
      "attrs": {
        "x": 10,
        "y": 7.5,
        "width": 6,
        "height": 6,
        "rx": 1.5
      }
    },
    {
      "tag": "rect",
      "cls": "ga-chrome-part",
      "attrs": {
        "x": 20,
        "y": 7.5,
        "width": 6,
        "height": 6,
        "rx": 1.5
      }
    },
    {
      "tag": "rect",
      "cls": "ga-chrome-part",
      "attrs": {
        "x": 30,
        "y": 7.5,
        "width": 6,
        "height": 6,
        "rx": 1.5
      }
    },
    {
      "tag": "g",
      "cls": "",
      "attrs": {},
      "kids": [
        {
          "tag": "path",
          "cls": "ga-accent-tint",
          "attrs": {
            "d": "M57.6 6.2L60.2 5.6L62.2 14.8L59.6 15.4Z"
          }
        },
        {
          "tag": "rect",
          "cls": "ga-accent-crisp",
          "attrs": {
            "x": 49.5,
            "y": 5.4,
            "width": 2.8,
            "height": 10.2,
            "rx": 0.7
          }
        },
        {
          "tag": "rect",
          "cls": "ga-accent-crisp",
          "attrs": {
            "x": 53.5,
            "y": 6.8,
            "width": 2.8,
            "height": 8.8,
            "rx": 0.7
          }
        },
        {
          "tag": "path",
          "cls": "ga-accent-crisp",
          "attrs": {
            "d": "M57.6 6.2L59.8 5.6A0.7 0.7 0 0 1 60.6 6.2L62.4 14.4A0.7 0.7 0 0 1 61.8 15.2L59.6 15.7A0.7 0.7 0 0 1 58.8 15.1L57 6.9A0.7 0.7 0 0 1 57.6 6.2Z"
          }
        }
      ],
      "when": "library=on"
    },
    {
      "tag": "path",
      "cls": "ga-line",
      "attrs": {
        "d": "M10 28.5h32M10 36.5h22"
      }
    }
  ],
  "folderNotebooks": [
    {
      "tag": "rect",
      "cls": "ga-surface",
      "attrs": {
        "x": 1,
        "y": 1,
        "width": 70,
        "height": 46,
        "rx": 7
      }
    },
    {
      "tag": "g",
      "cls": "",
      "attrs": {
        "transform": "translate(18 6) scale(1.5)"
      },
      "kids": [
        {
          "tag": "rect",
          "cls": "ga-accent-tint",
          "attrs": {
            "x": 5.5,
            "y": 3,
            "width": 14,
            "height": 18,
            "rx": 1.5
          }
        },
        {
          "tag": "rect",
          "cls": "ga-accent-noscale",
          "attrs": {
            "x": 5.5,
            "y": 3,
            "width": 14,
            "height": 18,
            "rx": 1.5
          }
        },
        {
          "tag": "path",
          "cls": "ga-accent-noscale",
          "attrs": {
            "d": "M3.5 7.5H7.2M3.5 12H7.2M3.5 16.5H7.2"
          }
        }
      ],
      "when": "folders=on"
    },
    {
      "tag": "g",
      "cls": "",
      "attrs": {
        "transform": "translate(17.5 6) scale(1.55)"
      },
      "kids": [
        {
          "tag": "path",
          "cls": "ga-folder-tab",
          "attrs": {
            "d": "M3 8.5V6A1.5 1.5 0 0 1 4.5 4.5H9.2L11 7H19.5A1.5 1.5 0 0 1 21 8.5Z"
          }
        },
        {
          "tag": "path",
          "cls": "ga-line-noscale",
          "attrs": {
            "d": "M3 6A1.5 1.5 0 0 1 4.5 4.5H9.2L11 7H19.5A1.5 1.5 0 0 1 21 8.5V18A1.5 1.5 0 0 1 19.5 19.5H4.5A1.5 1.5 0 0 1 3 18Z"
          }
        }
      ],
      "when": "folders=off"
    }
  ],
  "calc": [
    {
      "tag": "rect",
      "cls": "ga-paper",
      "attrs": {
        "x": 1,
        "y": 1,
        "width": 70,
        "height": 46,
        "rx": 7
      }
    },
    {
      "tag": "path",
      "cls": "ga-rule",
      "attrs": {
        "d": "M8 33h56"
      }
    },
    {
      "tag": "path",
      "cls": "ga-handwrite-ink",
      "attrs": {
        "d": "M10.5 21.5C11.5 18 17 17.8 17 21.2C17 24.5 11.2 27.2 10 30.8C12.8 30.5 15.5 30.7 18 30.4"
      }
    },
    {
      "tag": "path",
      "cls": "ga-handwrite-ink",
      "attrs": {
        "d": "M23.8 21.8L23.2 28.6M20.2 25.4L26.8 25"
      }
    },
    {
      "tag": "path",
      "cls": "ga-handwrite-ink",
      "attrs": {
        "d": "M29.8 21.5C30.8 18 36.2 17.8 36.2 21.2C36.2 24.5 30.5 27.2 29.2 30.8C32 30.5 34.8 30.7 37.2 30.4"
      }
    },
    {
      "tag": "path",
      "cls": "ga-handwrite-ink",
      "attrs": {
        "d": "M40.8 23.6L46.4 23.3M40.5 27.2L46.1 26.9"
      }
    },
    {
      "tag": "path",
      "cls": "ga-handwrite-ans",
      "attrs": {
        "d": "M54.2 18.2L50.4 26.2L59.2 25.6M56.6 18.5L54.8 31.2"
      },
      "when": "calc=on"
    }
  ],
  "style": [
    {
      "tag": "rect",
      "cls": "ga-surface",
      "attrs": {
        "x": 1,
        "y": 1,
        "width": 70,
        "height": 46,
        "rx": 7
      }
    },
    {
      "tag": "rect",
      "cls": "ga-shadow",
      "attrs": {
        "x": 15,
        "y": 19,
        "width": 46,
        "height": 16,
        "rx": 2
      },
      "when": "style=brutalist|retro"
    },
    {
      "tag": "rect",
      "cls": "ga-shadow-soft",
      "attrs": {
        "x": 13,
        "y": 18,
        "width": 46,
        "height": 16,
        "rx": 8
      },
      "when": "style=material|fluent"
    },
    {
      "tag": "rect",
      "cls": "ga-bar",
      "attrs": {
        "x": 12,
        "y": 16,
        "width": 48,
        "height": 16,
        "rx": 8
      },
      "when": "style=default|material|fluent"
    },
    {
      "tag": "rect",
      "cls": "ga-bar-glass-new",
      "attrs": {
        "x": 12,
        "y": 16,
        "width": 48,
        "height": 16,
        "rx": 8
      },
      "when": "style=glass"
    },
    {
      "tag": "path",
      "cls": "ga-glass-band",
      "attrs": {
        "d": "M26 16.6H32.5L26.5 31.4H20Z"
      },
      "when": "style=glass"
    },
    {
      "tag": "path",
      "cls": "ga-glass-band-thin",
      "attrs": {
        "d": "M35.5 16.6H38.5L32.5 31.4H29.5Z"
      },
      "when": "style=glass"
    },
    {
      "tag": "path",
      "cls": "ga-glass-rim",
      "attrs": {
        "d": "M19 16.6H53"
      },
      "when": "style=glass"
    },
    {
      "tag": "rect",
      "cls": "ga-bar ga-bar-paper",
      "attrs": {
        "x": 12,
        "y": 16,
        "width": 48,
        "height": 16,
        "rx": 3
      },
      "when": "style=paper"
    },
    {
      "tag": "rect",
      "cls": "ga-bar",
      "attrs": {
        "x": 10,
        "y": 14,
        "width": 52,
        "height": 20,
        "rx": 10
      },
      "when": "style=soft"
    },
    {
      "tag": "rect",
      "cls": "ga-bar ga-bar-brutalist",
      "attrs": {
        "x": 12,
        "y": 16,
        "width": 48,
        "height": 16,
        "rx": 2
      },
      "when": "style=brutalist|retro"
    },
    {
      "tag": "rect",
      "cls": "ga-fill",
      "attrs": {
        "x": 17,
        "y": 21,
        "width": 12,
        "height": 6,
        "rx": 3
      }
    },
    {
      "tag": "circle",
      "cls": "ga-tool",
      "attrs": {
        "cx": 36,
        "cy": 24,
        "r": 2.4
      }
    },
    {
      "tag": "circle",
      "cls": "ga-tool",
      "attrs": {
        "cx": 44,
        "cy": 24,
        "r": 2.4
      }
    },
    {
      "tag": "circle",
      "cls": "ga-tool",
      "attrs": {
        "cx": 52,
        "cy": 24,
        "r": 2.4
      }
    }
  ],
  "simpleLook": [
    {
      "tag": "rect",
      "cls": "ga-surface",
      "attrs": {
        "x": 3,
        "y": 3,
        "width": 66,
        "height": 42,
        "rx": 6
      }
    },
    {
      "tag": "path",
      "cls": "ga-rule-dark",
      "attrs": {
        "d": "M3 11.5h66"
      },
      "when": "simple=off"
    },
    {
      "tag": "rect",
      "cls": "ga-tab-active",
      "attrs": {
        "x": 7,
        "y": 5.5,
        "width": 16,
        "height": 4.5,
        "rx": 1.5
      },
      "when": "simple=off"
    },
    {
      "tag": "rect",
      "cls": "ga-chrome-part",
      "attrs": {
        "x": 25,
        "y": 6,
        "width": 12,
        "height": 3.8,
        "rx": 1.2
      },
      "when": "simple=off"
    },
    {
      "tag": "rect",
      "cls": "ga-chrome-part",
      "attrs": {
        "x": 5.5,
        "y": 14,
        "width": 3.5,
        "height": 22,
        "rx": 1
      },
      "when": "simple=off"
    },
    {
      "tag": "rect",
      "cls": "ga-card",
      "attrs": {
        "x": 11,
        "y": 14,
        "width": 15,
        "height": 22,
        "rx": 2
      },
      "when": "simple=off"
    },
    {
      "tag": "path",
      "cls": "ga-line-thin",
      "attrs": {
        "d": "M14 19h9M14 23.5h7M14 28h8"
      },
      "when": "simple=off"
    },
    {
      "tag": "rect",
      "cls": "ga-card",
      "attrs": {
        "x": 28.5,
        "y": 14,
        "width": 37.5,
        "height": 22,
        "rx": 2.5
      },
      "when": "simple=off"
    },
    {
      "tag": "path",
      "cls": "ga-accent-line",
      "attrs": {
        "d": "M33 20h14M33 25.5h22M33 31h16"
      },
      "when": "simple=off"
    },
    {
      "tag": "rect",
      "cls": "ga-chrome-part",
      "attrs": {
        "x": 5.5,
        "y": 38.5,
        "width": 60.5,
        "height": 3.5,
        "rx": 1
      },
      "when": "simple=off"
    },
    {
      "tag": "rect",
      "cls": "ga-card",
      "attrs": {
        "x": 6.5,
        "y": 6.5,
        "width": 59,
        "height": 35,
        "rx": 3.5
      },
      "when": "simple=on"
    },
    {
      "tag": "path",
      "cls": "ga-accent-line",
      "attrs": {
        "d": "M13 16.5h24M13 24h38M13 31.5h28"
      },
      "when": "simple=on"
    }
  ],
  "autoRecognize": [
    {
      "tag": "rect",
      "cls": "ga-paper",
      "attrs": {
        "x": 1,
        "y": 1,
        "width": 70,
        "height": 46,
        "rx": 7
      }
    },
    {
      "tag": "path",
      "cls": "ga-ink-even",
      "attrs": {
        "d": "M14 15.5C17 9.5 20.5 9.5 22.5 14C24.5 18 27.5 17.5 29.5 13C31.5 9.5 34.5 10 36.5 14C38.5 17.5 41.5 16.5 44.5 12C47 8.5 50 10.5 53 14.5C55 17 57.5 16 59.5 12.5"
      }
    },
    {
      "tag": "path",
      "cls": "ga-accent-thin",
      "attrs": {
        "d": "M36 20V27.5M33.2 25L36 27.8L38.8 25"
      },
      "when": "auto=on"
    },
    {
      "tag": "path",
      "cls": "ga-accent-solid",
      "attrs": {
        "d": "M45.5 20.5L46.4 22.8L48.7 23.7L46.4 24.6L45.5 26.9L44.6 24.6L42.3 23.7L44.6 22.8Z"
      },
      "when": "auto=on"
    },
    {
      "tag": "rect",
      "cls": "ga-marked",
      "attrs": {
        "x": 12,
        "y": 30.5,
        "width": 48,
        "height": 11.5,
        "rx": 3.5
      },
      "when": "auto=on"
    },
    {
      "tag": "text",
      "cls": "ga-rec-txt",
      "attrs": {
        "x": 18,
        "y": 39.2,
        "font-size": 8.5,
        "font-weight": 700,
        "font-family": "system-ui,-apple-system,sans-serif"
      },
      "text": "Aa",
      "when": "auto=on"
    },
    {
      "tag": "path",
      "cls": "ga-accent-line",
      "attrs": {
        "d": "M32 36.2h22"
      },
      "when": "auto=on"
    },
    {
      "tag": "path",
      "cls": "ga-rule",
      "attrs": {
        "d": "M12 36h48"
      },
      "when": "auto=off"
    }
  ]
};

/** The drawing `id` as an SVG, its parts' states left for {@link paintArt}. */
export function drawArt(id: ArtId, doc: Document): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 72 48");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "goodobsidian-art-svg");
  for (const shape of POLISHED_ART[id] ?? ART[id]) svg.append(build(doc, shape));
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

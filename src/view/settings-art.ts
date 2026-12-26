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

import { ONE_FINGER_TAP_ACTIONS } from "../input/finger-tap-action";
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

/** Native FineNotes ballpoint pen (`pen-glyphs.ts`) upright with nib at (12, 21.4), for a `g` to place. */
const PEN_BALL: ArtShape[] = [
  path("ga-hand-outline", "M9.8 1.5h4.4v11H9.8z"),
  path("ga-hand-outline", "M14.2 3h1.3v6.5"),
  path("ga-accent-solid", "M9.4 12.5h5.2l-1.8 7.4h-1.6z"),
  dot("ga-accent-solid", 12, 21.4, 1.2),
];

/** Stock Lucide eraser (24x24) matching FineNotes' eraser toolbar button. */
const LUCIDE_ERASER: ArtShape[] = [
  path(
    "ga-accent-line",
    "M21 21H8a2 2 0 0 1-1.42-.59l-3.99-4a2 2 0 0 1 0-2.82l10-10a2 2 0 0 1 2.82 0l6 6a2 2 0 0 1 0 2.82L12.83 21",
  ),
  path("ga-accent-line", "M5.08 11.09l8.83 8.83"),
];

/** Stock Lucide settings gear (24x24) for the Updates card. */
const LUCIDE_GEAR: ArtShape[] = [
  path(
    "ga-line",
    "M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915",
  ),
  dot("ga-line", 12, 12, 3),
];

/** Stock Lucide folder (24x24). */
const LUCIDE_FOLDER: ArtShape[] = [
  path(
    "ga-outline",
    "M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z",
  ),
];

/** Stock Lucide open folder (24x24). */
const LUCIDE_FOLDER_OPEN: ArtShape[] = [
  path(
    "ga-outline",
    "m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2",
  ),
];

/** Stock Lucide notebook (24x24). */
const LUCIDE_NOTEBOOK: ArtShape[] = [
  rect("ga-accent-tint", 4, 2, 16, 20, 2),
  rect("ga-accent-thin", 4, 2, 16, 20, 2),
  path("ga-accent-thin", "M2 6h4M2 10h4M2 14h4M2 18h4M16 2v20"),
];

/** Native FineNotes Library icon (`ICON_LIBRARY_SVG` in `constants.ts`, 24x24). */
const NATIVE_LIBRARY: ArtShape[] = [
  rect("ga-accent-solid", 3, 4, 5, 16, 1.2),
  rect("ga-accent-solid ga-lib-mid", 9.5, 2.5, 5, 17.5, 1.2),
  {
    tag: "g",
    attrs: { transform: "rotate(-12 18.5 12.5)" },
    kids: [rect("ga-accent-line", 16, 5, 5, 15, 1.2)],
  },
  path("ga-accent-line", "M2 21.5h20"),
];

/** The Colours drawing's group, which wears the chosen palette's preview class. */
const PALETTE_PREVIEW = "ga-palette goodobsidian-look-preview";

/** The class that gives `palette`'s colours to an element and what is inside it. */
export function paletteClass(palette: string): string {
  return `is-palette-${palette}`;
}

/** A line of handwriting, roughly 30 wide, for a `g` to place. */
const WORD = "M0 8c3-9 5-9 7-2s4 6 6-1 5-5 6 0 3 5 5 1 4-5 6-2";

/** Two fingers tapping, or one, and what `key`'s tap does beside them: undo, redo, a fit, or a tool. */
function fingerTapArt(key: "once" | "twice" | "one"): ArtShape[] {
  const tools = ONE_FINGER_TAP_ACTIONS.filter(
    (a) => a !== "none" && a !== "undo" && a !== "redo" && a !== "fit",
  );
  const some = `${key}=undo|redo|fit|${tools.join("|")}`;
  // The middle finger, up beside the first or folded with the others.
  const lone = key === "one";
  const middle = lone ? "V26A2 2 0 0 1 24.5 26" : "V25.5V18.2A2 2 0 0 1 24.5 18.2V26";
  const arrow = ["M49 15L44 20L49 25", "M44 20H54.5A6.5 6.5 0 0 1 54.5 33H49"];
  return [
    PAPER,
    // A hand with two fingers down: 2-beat tap dip + pulsing tap dots.
    group("ga-hand-group", [
      path(
        "ga-hand-fill",
        `M16.5 19.2A2 2 0 0 1 20.5 19.2${middle}A1.8 1.8 0 0 1 28.1 26V27.4A1.7 1.7 0 0 1 31.5 27.6V32.2A6.8 6.8 0 0 1 24.7 39H20.6C18 39 15.8 37.8 14.4 35.8L11.8 32.2A1.85 1.85 0 0 1 14.8 30L16.5 31.6Z`,
      ),
      path("ga-hand-outline", "M16.5 27V19.2A2 2 0 0 1 20.5 19.2V25.8"),
      path(
        "ga-hand-outline",
        lone ? "M20.5 26A2 2 0 0 1 24.5 26V28" : "M20.5 25.5V18.2A2 2 0 0 1 24.5 18.2V26.2",
      ),
      path("ga-hand-outline", "M24.5 26A1.8 1.8 0 0 1 28.1 26V28"),
      path(
        "ga-hand-outline",
        "M28.1 27.4A1.7 1.7 0 0 1 31.5 27.6V32.2A6.8 6.8 0 0 1 24.7 39H20.6C18 39 15.8 37.8 14.4 35.8L11.8 32.2A1.85 1.85 0 0 1 14.8 30L16.5 31.6V27",
      ),
    ]),
    dot("ga-finger", 18.5, 14.2, 1.55, some),
    ...(lone ? [] : [dot("ga-finger", 22.5, 13.2, 1.55, some)]),
    group(
      "ga-undo-arrow",
      arrow.map((d) => path("ga-accent-line", d)),
      `${key}=undo`,
    ),
    group(
      "ga-undo-arrow",
      arrow.map((d) => path("ga-line", d)),
      `${key}=none`,
    ),
    group(
      "ga-undo-arrow",
      [
        path("ga-accent-line", "M52 15L57 20L52 25"),
        path("ga-accent-line", "M57 20H46.5A6.5 6.5 0 0 0 46.5 33H52"),
      ],
      `${key}=redo`,
    ),
    group(
      "ga-undo-arrow",
      [path("ga-accent-line", "M42 24H62M46 20L42 24L46 28M58 20L62 24L58 28")],
      `${key}=fit`,
    ),
    group(
      "ga-undo-arrow",
      [
        path("ga-accent-line", "M44 33L45.2 28.2L55.6 17.8A2.5 2.5 0 0 1 59.2 21.4L48.8 31.8Z"),
        path("ga-accent-line", "M53 20.4L56.6 24"),
      ],
      `${key}=${tools.join("|")}`,
    ),
  ];
}

/**
 * The drawings, by setting. Rows that cannot be drawn (a folder, a key) get a
 * Lucide tile instead: `settings.ts` says which.
 */
export const ART = {
  style: [
    rect("ga-surface", 1, 1, 70, 46, 7),
    rect("ga-shadow ga-style-shadow", 12, 16, 48, 16, 2, "style=brutalist|retro"),
    rect("ga-shadow-soft ga-style-shadow-soft", 12, 16, 48, 16, 8, "style=material|fluent"),
    rect("ga-shadow-soft ga-style-shadow-island", 15, 18, 42, 14, 7, "style=island"),
    rect("ga-shadow-clay ga-style-shadow-clay", 12, 16, 48, 16, 9, "style=clay"),
    group("ga-style-bar ga-style-shell", [
      rect("ga-bar", 12, 16, 48, 16, 8, "style=default|material|fluent|island"),
      rect("ga-bar ga-bar-clay", 11, 15, 50, 18, 9, "style=clay"),
      path(
        "ga-bar ga-bar-sketch",
        "M13 17.5c9-1.6 36-1.4 46-.3 1.6 3.6 1.4 10 .2 14-11 1.3-37 1.2-46.4.1-1.3-4-1.4-10 .2-13.8z",
        "style=sketch",
      ),
      rect("ga-bar ga-bar-glass", 12, 16, 48, 16, 8, "style=glass"),
      rect("ga-bar ga-bar-paper", 12, 16, 48, 16, 3, "style=paper"),
      rect("ga-bar", 10, 14, 52, 20, 10, "style=soft"),
      rect("ga-bar ga-bar-brutalist", 12, 16, 48, 16, 2, "style=brutalist|retro"),
      group(
        "ga-glass-fx",
        [
          path("ga-glass-band", "M26 16.6H32.5L26.5 31.4H20Z"),
          path("ga-glass-band ga-glass-band-soft", "M35.5 16.6H38.5L32.5 31.4H29.5Z"),
          path("ga-glint", "M19 16.6H53"),
        ],
        "style=glass",
      ),
      rect("ga-tool-on", 17, 21, 12, 6, 3),
      dot("ga-tool", 36, 24, 2.4),
      dot("ga-tool", 44, 24, 2.4),
      dot("ga-tool", 52, 24, 2.4),
    ]),
  ],
  /* Settings is Obsidian's window, which a palette does not reach (it is worn
     by FineNotes' own surfaces only), so the drawing wears the palette itself:
     `paintArt` gives this group the Looks section's preview class. */
  palette: [
    group(PALETTE_PREVIEW, [
      rect("ga-surface", 1, 1, 70, 46, 7),
      rect("ga-card", 9, 9, 54, 30, 6),
      dot("ga-fill ga-pal-dot ga-pal-dot-1", 21, 24, 6.5),
      dot("ga-fill-normal ga-pal-dot ga-pal-dot-2", 36, 24, 6.5),
      dot("ga-fill-muted ga-pal-dot ga-pal-dot-3", 51, 24, 6.5),
    ]),
  ],
  simpleLook: [
    rect("ga-surface", 1, 1, 70, 46, 7),
    // Top tab bar (visible only when Simple Look is OFF).
    group("ga-bar-top", [
      path("ga-surface", "M1 10.5h70"),
      rect("ga-accent-tint", 10.5, 4, 15, 4.4, 1.4),
      rect("ga-chrome-part", 27.5, 4.5, 11, 3.5, 1.1),
      dot("ga-chrome-part", 6.2, 6.2, 1.4),
    ]),
    // Left Ribbon (stock square tiles; visible when Simple Look OFF or Ribbon kept).
    group("ga-bar-ribbon", [
      rect("ga-panel ga-side-rect", 4, 4, 4.5, 40, 1.5),
      group("ga-side-marks", [
        rect("ga-chrome-part", 5.2, 3.5, 2.1, 2.1, 0.5),
        rect("ga-chrome-part", 5.2, 8.5, 2.1, 2.1, 0.5),
        rect("ga-chrome-part", 5.2, 13.5, 2.1, 2.1, 0.5),
      ]),
    ]),
    // Left Sidebar (slides cleanly to x=4 without ribbon, x=10.5 with ribbon).
    group("ga-bar-left", [
      rect("ga-panel ga-side-rect", 0, 4, 13, 40, 2),
      group("ga-side-marks", [path("ga-line", "M3 5h7M3 9.5h5.2M3 14h6.4")]),
    ]),
    // Right Sidebar (slides in from right edge when Right kept).
    group("ga-bar-right", [
      rect("ga-panel ga-side-rect", 55, 4, 13, 40, 2),
      group("ga-side-marks", [path("ga-line", "M58 5h7M58 9.5h5M58 14h6")]),
    ]),
    // Bottom Status Bar (slides up from bottom edge when Simple Look OFF or Status kept).
    group("ga-bar-status", [
      rect("ga-panel", 4, 39.5, 64, 4.5, 1.5),
      rect("ga-chrome-part", 52, 41, 6, 1.6, 0.8),
      rect("ga-chrome-part", 60, 41, 5, 1.6, 0.8),
    ]),
    // Main Note Canvas (dynamically resizes around whichever bars are active).
    rect("ga-card ga-sl-canvas", 4, 4, 64, 40, 3),
    group("ga-sl-lines", [path("ga-accent-thin", "M0 0h11M0 5.5h15.5M0 11h9")]),
  ],
  updates: [
    rect("ga-surface", 1, 1, 70, 46, 7),
    group("ga-gear", [
      {
        tag: "g",
        attrs: { transform: "translate(10 12)" },
        kids: LUCIDE_GEAR,
      },
    ]),
    dot("ga-fill ga-upd-dot", 31, 14, 4.5, "updates=remind|dot"),
    group(
      "ga-upd-pop",
      [rect("ga-card", 38, 18, 28, 18, 4), path("ga-line", "M43 24h18M43 30h11")],
      "updates=remind",
    ),
  ],
  startWith: [
    PAPER,
    RULES,
    path("ga-start", "M11 31c5-15 9-15 13-2s8 11 12-2 8-11 12-1 6 7 13 1", "tool=pen|highlighter"),
    group(
      "ga-wipe-wrap",
      [
        {
          tag: "g",
          attrs: { transform: "translate(24.5 12.5) scale(0.96)" },
          kids: LUCIDE_ERASER,
        },
      ],
      "tool=eraser",
    ),
    group(
      "ga-start-lasso",
      [
        {
          tag: "ellipse",
          cls: "ga-dash",
          attrs: { cx: 36, cy: 24, rx: 24, ry: 14 },
        },
        path(
          "ga-lasso-cover",
          "M17 17C23 9 43 9 53 16C60 21 59 30 51 35C42 40 23 39 16 32C11 27 12 21 17 17Z",
        ),
      ],
      "tool=select",
    ),
  ],
  fingerDoubleTap: fingerTapArt("twice"),
  fingerTap: fingerTapArt("once"),
  oneFingerTap: fingerTapArt("one"),
  lasso: [
    PAPER,
    { tag: "ellipse", cls: "ga-dash ga-lasso-loop", attrs: { cx: 29, cy: 24, rx: 20, ry: 14 } },
    path(
      "ga-lasso-cover",
      "M12 17C17 9 34 8 44 15C50 20 50 29 44 34C36 39 18 39 12 33C7 28 8 22 12 17Z",
    ),
    path("ga-accent-line", "M16 24C19 19 22 28 26 24C29 20 32 28 36 24"),
    path("ga-lasso-touch-stroke", "M42 26C46 21 50 29 54 25C57 22 60 27 63 24", "lasso=on"),
    path("ga-line", "M42 26C46 21 50 29 54 25C57 22 60 27 63 24", "lasso=off"),
  ],
  textDrag: [
    PAPER,
    rect("ga-text-box", 15, 11, 34, 24, 3, "drag=off"),
    rect("ga-text-box", 15, 11, 44, 24, 3, "drag=on"),
    path("ga-text", "M22 18.5V16.5H34V18.5M28 16.5V29.5M25.5 29.5H30.5"),
    group("ga-drag-handle-group", [
      dot("ga-handle", 59, 35, 3.6),
      path("ga-accent-thin", "M62 36L67 41M67 37V41H63"),
    ]),
  ],
  barrel: [
    PAPER,
    // Single pen lifts smoothly on erase-hover; side pill depresses inward when held.
    path("ga-hand-outline", "M8 38h18", "barrel=erase|lasso|pan|none"),
    path("ga-dash", "M8 38.5h18", "barrel=erase-hover"),
    group("ga-barrel-lift", [
      {
        tag: "g",
        attrs: { transform: "translate(13 36.6) rotate(34) translate(-12 -21.4)" },
        kids: [
          ...PEN_BALL,
          rect("ga-accent-solid ga-barrel-btn", 7, 4.8, 2, 5.2, 1),
          path("ga-accent-thin ga-hold-arrow", "M2.2 7.4H5.6M3.8 5.6L5.6 7.4L3.8 9.2"),
        ],
      },
    ]),
    path("ga-line", "M32 24h7M36.5 21.5L39 24l-2.5 2.5"),
    group(
      "ga-pop-wrap",
      [
        {
          tag: "g",
          attrs: { transform: "translate(44 13) scale(0.92)" },
          kids: LUCIDE_ERASER,
        },
      ],
      "barrel=erase|erase-hover",
    ),
    {
      tag: "ellipse",
      cls: "ga-dash",
      attrs: { cx: 54, cy: 24, rx: 11, ry: 8 },
      when: "barrel=lasso",
    },
    path(
      "ga-accent-line",
      "M54 15v18M45 24h18M51 18l3-3 3 3M51 30l3 3 3-3M48 21l-3 3 3 3M60 21l3 3-3 3",
      "barrel=pan",
    ),
    path("ga-line", "M49 19l10 10M59 19L49 29", "barrel=none"),
  ],
  stylusClick: [
    PAPER,
    // Single click side pill while hovering: side pill + 2 concentric tap waves.
    path("ga-dash", "M8 38.5h18"),
    {
      tag: "g",
      attrs: { transform: "translate(14 31.2) rotate(34) translate(-12 -21.4)" },
      kids: [
        ...PEN_BALL,
        rect("ga-accent-solid", 7, 4.8, 2, 5.2, 1),
        path(
          "ga-accent-thin ga-click-waves",
          "M5.1 5.7A3 3 0 0 0 5.1 9.1M3.2 4.5A4.8 4.8 0 0 0 3.2 10.3",
        ),
      ],
    },
    path("ga-line", "M32 24h7M36.5 21.5L39 24l-2.5 2.5"),
    group(
      "ga-pop-wrap",
      [
        rect("ga-card", 43, 11, 22, 26, 4),
        dot("ga-fill", 49, 17, 2.1),
        path("ga-accent-thin", "M53 17h8"),
        dot("ga-tool", 49, 24, 2.0),
        path("ga-line", "M53 24h8"),
        dot("ga-tool", 49, 31, 2.0),
        path("ga-line", "M53 31h6"),
      ],
      "click=pen-menu",
    ),
    group(
      "ga-pop-wrap",
      [
        {
          tag: "g",
          attrs: { transform: "translate(44 13) scale(0.92)" },
          kids: LUCIDE_ERASER,
        },
      ],
      "click=eraser",
    ),
    path("ga-line", "M49 19l10 10M59 19L49 29", "click=none"),
  ],
  pressure: [
    PAPER,
    path("ga-ink-even", "M10 31c10-16 20-16 27-3s16 9 25-8", "pressure=off"),
    path(
      "ga-ink-fill ga-press-swell",
      "M10 30c10-17 21-18 28-4s15 10 24-7c-7 21-18 24-27 9S20 15 10 30z",
      "pressure=on",
    ),
  ],
  tilt: [
    PAPER,
    path("ga-ink-thin", "M16 37h46", "tilt=off"),
    path("ga-ink-broad", "M16 37h46", "tilt=on"),
    group("ga-tilt-pen", [
      {
        tag: "g",
        attrs: { transform: "translate(26 35) translate(-12 -21.4)" },
        kids: PEN_BALL,
      },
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
    // Stock Lucide notebook and folder (open when on, closed when off).
    group("ga-own-nb", [
      {
        tag: "g",
        attrs: { transform: "translate(8 13.5) scale(0.88)" },
        kids: LUCIDE_NOTEBOOK,
      },
    ]),
    path("ga-accent-thin ga-slide-right", "M29 24H37.5M34.5 21L37.5 24L34.5 27", "own=on"),
    group(
      "ga-folder-open-wrap",
      [
        {
          tag: "g",
          attrs: { transform: "translate(42 13.5) scale(0.88)" },
          kids: LUCIDE_FOLDER_OPEN,
        },
      ],
      "own=on",
    ),
    group(
      "ga-folder-closed-wrap",
      [
        {
          tag: "g",
          attrs: { transform: "translate(42 13.5) scale(0.88)" },
          kids: LUCIDE_FOLDER,
        },
      ],
      "own=off",
    ),
  ],
  contextMenu: [
    rect("ga-card", 12, 5, 48, 38, 6),
    path("ga-line", "M20 14h22M20 22h30"),
    group(
      "ga-menu-row",
      [
        rect("ga-marked", 16, 27, 40, 11, 3),
        path("ga-accent-thin", "M22 30v5M19.5 32.5h5"),
        path("ga-accent-line", "M29 32.5h21"),
      ],
      "menu=on",
    ),
  ],
  libraryButton: [
    rect("ga-surface", 1, 1, 70, 46, 7),
    path("ga-surface", "M1 20h70"),
    rect("ga-chrome-part", 10, 7.5, 6, 6, 1.5),
    rect("ga-chrome-part", 20, 7.5, 6, 6, 1.5),
    rect("ga-chrome-part", 30, 7.5, 6, 6, 1.5),
    // Native FineNotes Library icon (`ICON_LIBRARY_SVG`).
    group(
      "ga-drop-in",
      [
        {
          tag: "g",
          attrs: { transform: "translate(49.5 4.5) scale(0.5)" },
          kids: NATIVE_LIBRARY,
        },
      ],
      "library=on",
    ),
    path("ga-line", "M10 28.5h32M10 36.5h22"),
  ],
  folderNotebooks: [
    rect("ga-surface", 1, 1, 70, 46, 7),
    group(
      "ga-swap-wrap",
      [
        {
          tag: "g",
          attrs: { transform: "translate(23 11) scale(1.08)" },
          kids: LUCIDE_NOTEBOOK,
        },
      ],
      "folders=on",
    ),
    group(
      "ga-swap-wrap",
      [
        {
          tag: "g",
          attrs: { transform: "translate(23 11) scale(1.08)" },
          kids: LUCIDE_FOLDER,
        },
      ],
      "folders=off",
    ),
  ],
  readWith: [
    PAPER,
    rect("ga-marked ga-wipe-lr", 14, 14, 44, 18, 4, "read=grape|mine"),
    { tag: "g", attrs: { transform: "translate(21 19)" }, kids: [path("ga-ink-even", WORD)] },
    path("ga-rule", "M12 38h48"),
    group(
      "ga-pop-wrap",
      [dot("ga-accent-solid", 60, 12, 6), path("ga-spine-thin", "M57 12l2 2 4-4")],
      "read=mine",
    ),
  ],
  underline: [
    PAPER,
    { tag: "g", attrs: { transform: "translate(21 16)" }, kids: [path("ga-ink-even", WORD)] },
    path("ga-dots ga-dots-wipe", "M16 33h40", "check=on"),
  ],
  calc: [
    PAPER,
    path(
      "ga-ink-even",
      "M8 19l2-2v13M14 20c1-3 6-3 6 1 0 3-6 6-6 9h6M24 23l5 6M29 23l-5 6M37 17l-5 9h8M38 20v10M44 22h5M44 27h5",
    ),
    path(
      "ga-accent-line ga-calc-ans",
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
    path("ga-accent-line ga-slide-right", "M36 24h6M39 21l3 3-3 3", "auto=on"),
    group(
      "ga-slide-up",
      [rect("ga-card", 46, 4, 22, 40, 3), path("ga-line", "M51 14h12M51 22h12M51 30h8")],
      "auto=on",
    ),
    rect("ga-card-off", 46, 4, 22, 40, 3, "auto=off"),
  ],
  debugHud: [
    PAPER,
    path("ga-rule", "M8 17h56M8 32h56"),
    group(
      "ga-pop-wrap",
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
      twice: settings.twoFingerDoubleTap,
      once: settings.twoFingerTap,
      one: settings.oneFingerDoubleTap,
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
  svg.setAttribute("data-art", id);
  for (const shape of ART[id]) svg.append(build(doc, shape));
  return svg;
}

const ART_STATE_KEY: Partial<Record<ArtId, string>> = {
  style: "style",
  palette: "palette",
  startWith: "tool",
  barrel: "barrel",
  stylusClick: "click",
  tilt: "tilt",
  fingerDoubleTap: "twice",
  fingerTap: "once",
  oneFingerTap: "one",
  lasso: "lasso",
  textDrag: "drag",
  ownFolder: "own",
  updates: "updates",
};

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
  for (const svg of Array.from(root.querySelectorAll<SVGSVGElement>("svg[data-art]"))) {
    const id = svg.getAttribute("data-art") as ArtId | null;
    if (!id) continue;
    const key = ART_STATE_KEY[id];
    const val = key ? (state.on[key] ?? "") : "";
    svg.classList.toggle("is-style-glass", id === "style" && val === "glass");
    svg.classList.toggle("is-style-soft", id === "style" && val === "soft");
    svg.classList.toggle("is-simple", id === "simpleLook" && state.on.simple === "on");
    svg.classList.toggle("has-ribbon", id === "simpleLook" && state.on.sribbon === "on");
    svg.classList.toggle("has-left", id === "simpleLook" && state.on.sleft === "on");
    svg.classList.toggle("has-right", id === "simpleLook" && state.on.sright === "on");
    svg.classList.toggle("has-status", id === "simpleLook" && state.on.sstatus === "on");
    svg.classList.toggle("is-barrel-hover", id === "barrel" && val === "erase-hover");
    svg.classList.toggle("is-barrel-held", id === "barrel" && val !== "none");
    svg.classList.toggle("is-barrel-none", id === "barrel" && val === "none");
    svg.classList.toggle("is-click-none", id === "stylusClick" && val === "none");
    svg.classList.toggle(
      "is-undo-on",
      (id === "fingerDoubleTap" || id === "fingerTap" || id === "oneFingerTap") && val !== "none",
    );
    svg.classList.toggle("is-lasso-on", id === "lasso" && val === "on");
    svg.classList.toggle("is-drag-on", id === "textDrag" && val === "on");
    svg.classList.toggle("is-own-on", id === "ownFolder" && val === "on");
    svg.classList.toggle("is-upd-dot", id === "updates" && val === "dot");
    svg.classList.toggle("is-upd-remind", id === "updates" && val === "remind");
    if (key) {
      const prev = svg.getAttribute("data-art-state");
      if (prev !== null && prev !== val) {
        svg.classList.remove("is-art-pulse");
        void svg.getBoundingClientRect();
        svg.classList.add("is-art-pulse");
      }
      svg.setAttribute("data-art-state", val);
    }
  }
}

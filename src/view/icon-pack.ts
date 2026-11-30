/**
 * FineNotes drawings for scoped UI icons and the toolbar's SVG previews.
 */

import { addIcon, getIcon, setIcon as obsidianSetIcon } from "obsidian";
import { ICON_IMPORT_NOTEBOOK, ICON_LIBRARY, ICON_STYLUS_ONLY } from "../constants";
import { WRITING_GUIDES_ICON } from "../model/writing-guides";

export const HANDWRITE_HERE_ICON = "finenotes-handwrite-here";

type IconPart = readonly [
  tag: "circle" | "ellipse" | "g" | "line" | "path" | "polygon" | "polyline" | "rect",
  attrs: Readonly<Record<string, string>>,
  children?: readonly IconPart[],
];

const SVG_NS = "http://www.w3.org/2000/svg";
const OUTLINE = {
  fill: "none",
  stroke: "currentColor",
  "stroke-width": "1.75",
  "stroke-linecap": "round",
  "stroke-linejoin": "round",
};

const SHAPE_GLYPHS = {
  circle: [["circle", { cx: "12", cy: "12", r: "8.5" }]],
  diamond: [
    [
      "g",
      { transform: "translate(12 12) scale(0.9) translate(-12 -12)", "stroke-width": "1.94" },
      [
        [
          "path",
          {
            d: "M2.7 10.3a2.41 2.41 0 0 0 0 3.41l7.59 7.59a2.41 2.41 0 0 0 3.41 0l7.59-7.59a2.41 2.41 0 0 0 0-3.41l-7.59-7.59a2.41 2.41 0 0 0-3.41 0Z",
          },
        ],
      ],
    ],
  ],
  heart: [
    [
      "g",
      { transform: "translate(12 12) scale(0.9) translate(-12 -12)", "stroke-width": "1.94" },
      [
        [
          "path",
          {
            d: "M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z",
          },
        ],
      ],
    ],
  ],
  square: [["rect", { x: "3.5", y: "3.5", width: "17", height: "17", rx: "1.5" }]],
  star: [
    [
      "g",
      { transform: "translate(12 12) scale(0.9) translate(-12 -12)", "stroke-width": "1.94" },
      [
        [
          "path",
          {
            d: "M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z",
          },
        ],
      ],
    ],
  ],
  triangle: [
    [
      "g",
      { transform: "translate(12 12) scale(0.9) translate(-12 -12)", "stroke-width": "1.94" },
      [["path", { d: "M13.73 4a2 2 0 0 0-3.46 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" }]],
    ],
  ],
} satisfies Record<string, readonly IconPart[]>;

/** Obsidian registers the inside of a 100-unit SVG. Our drawings use 24 units. */
function registeredShape(parts: readonly IconPart[]): string {
  const markup = ([tag, attrs, children]: IconPart): string => {
    const attributes = Object.entries(attrs)
      .map(([key, value]) => ` ${key}="${value}"`)
      .join("");
    return `<${tag}${attributes}>${children?.map(markup).join("") ?? ""}</${tag}>`;
  };
  return markup(["g", { transform: "scale(4.16667)", ...OUTLINE }, parts]);
}

const FINE_NOTES_LUCIDE_SVGS: Record<string, string> = {
  "alert-triangle":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/></g></g>',
  "align-center":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6H20M7 10H17M4 14H20M6 18H18"/></g>',
  "align-justify":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6H20M4 10H20M4 14H20M4 18H20"/></g>',
  "align-left":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6H20M4 10H14M4 14H20M4 18H16"/></g>',
  "align-right":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6H20M10 10H20M4 14H20M8 18H20"/></g>',
  "arrow-down":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4V20M6.8 14.8L12 20L17.2 14.8"/></g>',
  "arrow-down-to-line":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5V16.5M6.8 11.3L12 16.5L17.2 11.3M5 20.5H19"/></g>',
  "arrow-left":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12H4M9.2 6.8L4 12L9.2 17.2"/></g>',
  "arrow-left-to-line":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M20.5 12H7.5M12.7 6.8L7.5 12L12.7 17.2M3.5 5V19"/></g>',
  "arrow-right":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12H20M14.8 6.8L20 12L14.8 17.2"/></g>',
  "arrow-right-to-line":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 12H16.5M11.3 6.8L16.5 12L11.3 17.2M20.5 5V19"/></g>',
  "arrow-up":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20V4M6.8 9.2L12 4L17.2 9.2"/></g>',
  "arrow-up-circle":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 15.8V8.2M8.6 11.6L12 8.2L15.4 11.6"/></g>',
  "arrow-up-down":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M7.5 19.5V4.5M4 8L7.5 4.5L11 8"/><path d="M16.5 4.5V19.5M13 16L16.5 19.5L20 16"/></g>',
  "arrow-up-to-line":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20.5V7.5M6.8 12.7L12 7.5L17.2 12.7M5 3.5H19"/></g>',
  "audio-lines":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10V14M8 6.5V17.5M12 4V20M16 7V17M20 10V14"/></g>',
  "audio-waveform":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10V14M7.2 7.5V16.5M10.4 4.5V19.5M13.6 7V17M16.8 5.5V18.5M20 9.5V14.5"/></g>',
  ban: '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M6 6L18 18"/></g>',
  bandage:
    '<g transform="scale(4.16667)" fill="currentColor"><path fill-rule="evenodd" d="M8.15 5H12a5.06 6.45 0 0 1 4.78 8.53c1.34.15 2.68-.2 3.81-.87a.52.52 0 0 1 .69.74l-1.2 1.74.44.4a.5.5 0 0 1-.09.8c-1.63.96-3.55 1.56-6.02 1.56H8.15a5.06 6.45 0 0 1 0-12.9Zm.05 3.53a2.15 2.92 0 1 0 0 5.84 2.15 2.92 0 1 0 0-5.84Z"/><path fill="var(--gob-icon-roll-face, rgba(128,128,128,0.45))" fill-rule="evenodd" d="M8.15 5a5.06 6.45 0 1 1 0 12.9 5.06 6.45 0 1 1 0-12.9Zm.05 3.53a2.15 2.92 0 1 0 0 5.84 2.15 2.92 0 1 0 0-5.84Z"/></g>',
  bold: '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8"/></g></g>',
  book: '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 19A2 2 0 0 1 6.5 17H19.5V21H6.5A2 2 0 0 1 4.5 19Z" fill="currentColor" fill-opacity="0.20" stroke="none"/><path d="M6 3H18A1.5 1.5 0 0 1 19.5 4.5V17H6.5A2 2 0 0 0 4.5 19V4.5A1.5 1.5 0 0 1 6 3Z"/><path d="M4.5 19A2 2 0 0 0 6.5 21H19.5V17"/></g>',
  "book-open":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 6.5A3.5 3.5 0 0 1 15.5 4H20A1 1 0 0 1 21 5V18A1 1 0 0 1 20 19H15A3 3 0 0 0 12 20.5Z" fill="currentColor" fill-opacity="0.18" stroke="none"/><path d="M12 6.5V20.5"/><path d="M12 6.5A3.5 3.5 0 0 0 8.5 4H4A1 1 0 0 0 3 5V18A1 1 0 0 0 4 19H9A3 3 0 0 1 12 20.5"/><path d="M12 6.5A3.5 3.5 0 0 1 15.5 4H20A1 1 0 0 1 21 5V18A1 1 0 0 1 20 19H15A3 3 0 0 0 12 20.5"/></g>',
  bookmark:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/></g></g>',
  bot: '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 8.5V4.5H8.5"/><rect x="4.5" y="8.5" width="15" height="11.5" rx="1.5"/><path d="M3 14.2H4.5M19.5 14.2H21M9.2 13.2V15.2M14.8 13.2V15.2"/></g>',
  box: '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5L19.5 7.7V16.3L12 20.5L4.5 16.3V7.7Z"/><path d="M12 12V20.5M12 12L19.5 7.7M12 12L4.5 7.7"/></g>',
  "box-select":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M7.2 3.5H5A1.5 1.5 0 0 0 3.5 5V7.2M3.5 10.6V13.4M3.5 16.8V19A1.5 1.5 0 0 0 5 20.5H7.2M10.6 20.5H13.4M16.8 20.5H19A1.5 1.5 0 0 0 20.5 19V16.8M20.5 13.4V10.6M20.5 7.2V5A1.5 1.5 0 0 0 19 3.5H16.8M13.4 3.5H10.6"/></g>',
  briefcase:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7.5" width="18" height="12.5" rx="1.5" fill="currentColor" fill-opacity="0.16" stroke="none"/><rect x="3" y="7.5" width="18" height="12.5" rx="1.5"/><path d="M8.5 7.5V5.5A1.5 1.5 0 0 1 10 4H14A1.5 1.5 0 0 1 15.5 5.5V7.5"/><path d="M3 13H21" stroke-opacity="0.34"/></g>',
  "bring-to-front":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><rect x="8" y="8" width="8" height="8" rx="1.5"/><path d="M4 10a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2"/><path d="M14 20a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2v-4a2 2 0 0 0-2-2"/></g></g>',
  "brush-cleaning":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M18.37 2.63 14 7l-1.59-1.59a2 2 0 0 0-2.82 0L8 7l9 9 1.59-1.59a2 2 0 0 0 0-2.82L17 10l4.37-4.37a2.12 2.12 0 1 0-3-3Z"/><path d="M9 8c-2 3-4 3.5-7 4l8 10c2-1 6-5 6-7"/><path d="M14.5 17.5 4.5 15"/><path d="M5 4V7M3.5 5.5H6.5" stroke-opacity="0.34"/></g>',
  bug: '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="m8 2 1.88 1.88"/><path d="M14.12 3.88 16 2"/><path d="M9 7.13v-1a3.003 3.003 0 1 1 6 0v1"/><path d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6"/><path d="M12 20v-9"/><path d="M6.53 9C4.6 8.8 3 7.1 3 5"/><path d="M6 13H2"/><path d="M3 21c0-2.1 1.7-3.9 3.8-4"/><path d="M20.97 5c0 2.1-1.6 3.8-3.5 4"/><path d="M22 13h-4"/><path d="M17.2 17c2.1.1 3.8 1.9 3.8 4"/></g></g>',
  calculator:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><rect width="16" height="20" x="4" y="2" rx="1.5"/><line x1="8" x2="16" y1="6" y2="6"/><line x1="16" x2="16" y1="14" y2="18"/><path d="M16 10h.01"/><path d="M12 10h.01"/><path d="M8 10h.01"/><path d="M12 14h.01"/><path d="M8 14h.01"/><path d="M12 18h.01"/><path d="M8 18h.01"/></g></g>',
  camera:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/></g></g>',
  check:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12.5L9.5 17.5L19.5 6.5"/></g>',
  "check-circle":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M8.5 12.2L10.8 14.5L15.5 9.8"/></g>',
  "chevron-down":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M6.8 9.4L12 14.6L17.2 9.4"/></g>',
  "chevron-left":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M14.6 6.8L9.4 12L14.6 17.2"/></g>',
  "chevron-right":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M9.4 6.8L14.6 12L9.4 17.2"/></g>',
  "chevron-up":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M6.8 14.6L12 9.4L17.2 14.6"/></g>',
  "chevrons-right":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M6.2 6.8L11.4 12L6.2 17.2M13 6.8L18.2 12L13 17.2"/></g>',
  circle: registeredShape(SHAPE_GLYPHS.circle),
  "circle-check":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M8.5 12.2L10.8 14.5L15.5 9.8"/></g>',
  "circle-plus":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 8.5V15.5M8.5 12H15.5"/></g>',
  "clipboard-paste":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M15 2H9a1 1 0 0 0-1 1v2c0 .6.4 1 1 1h6c.6 0 1-.4 1-1V3c0-.6-.4-1-1-1Z"/><path d="M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2M16 4h2a2 2 0 0 1 2 2v2M11 14h10"/><path d="m17 10 4 4-4 4"/></g></g>',
  code: '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 7.5L4 12L8.5 16.5"/><path d="M15.5 7.5L20 12L15.5 16.5"/><path d="M13.5 5.5L10.5 18.5" stroke-opacity="0.34"/></g>',
  coins:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M13.744 17.736a6 6 0 1 1-7.48-7.48"/><path d="M15 6h1v4"/><path d="m6.134 14.768.866-.5 2 3.464"/><circle cx="16" cy="8" r="6"/></g></g>',
  "columns-3":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="17" height="17" rx="1.5"/><path d="M9.2 3.5V20.5M14.8 3.5V20.5"/></g>',
  contrast:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 3.5A8.5 8.5 0 0 1 12 20.5Z" fill="currentColor" stroke="none"/></g>',
  copy: '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="8.5" y="8.5" width="12" height="12" rx="1.5"/><path d="M5 15.5A1.5 1.5 0 0 1 3.5 14V5A1.5 1.5 0 0 1 5 3.5H14A1.5 1.5 0 0 1 15.5 5"/></g>',
  "copy-plus":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12.5 20.5H10A1.5 1.5 0 0 1 8.5 19V10A1.5 1.5 0 0 1 10 8.5H19A1.5 1.5 0 0 1 20.5 10V12.5"/><path d="M5 15.5A1.5 1.5 0 0 1 3.5 14V5A1.5 1.5 0 0 1 5 3.5H14A1.5 1.5 0 0 1 15.5 5"/><path d="M17.5 14.5V20.5M14.5 17.5H20.5"/></g>',
  "corner-down-left":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M9.2 10.2L4.5 14.9L9.2 19.6"/><path d="M19.5 4.5V11.4A3.5 3.5 0 0 1 16 14.9H4.5"/></g>',
  cpu: '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="12" height="12" rx="1.5"/><rect x="9.5" y="9.5" width="5" height="5" rx="1" fill="currentColor" fill-opacity="0.20"/><path d="M9 3.5V6M15 3.5V6M9 18V20.5M15 18V20.5M3.5 9H6M3.5 15H6M18 9H20.5M18 15H20.5"/></g>',
  crop: '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/></g></g>',
  diamond: registeredShape(SHAPE_GLYPHS.diamond),
  download:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5V14.5M7.6 10.1L12 14.5L16.4 10.1"/><path d="M4.5 16.5V19A1.5 1.5 0 0 0 6 20.5H18A1.5 1.5 0 0 0 19.5 19V16.5"/></g>',
  equal:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><line x1="5" x2="19" y1="9" y2="9"/><line x1="5" x2="19" y1="15" y2="15"/></g>',
  eraser:
    '<g transform="scale(4.16667)" fill="none"><path d="M13.1 4.1A2.1 2.1 0 0 1 16.1 4.1L19.9 7.9A2.1 2.1 0 0 1 19.9 10.9L15.4 15.4L8.6 8.6Z" fill="currentColor"/><path d="M7.5 9.7L14.3 16.5L11.3 19.5H6.8L4 16.7A2.1 2.1 0 0 1 4 13.7Z" fill="currentColor" fill-opacity="0.32"/></g>',
  "eraser-by-line":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 6H16.5"/><path d="M3.5 11.2H11" stroke-opacity="0.34"/><path d="M3.5 16.4H8.5"/><g transform="translate(9.5 8.8) scale(0.58)" stroke="none"><path d="M13.1 4.1A2.1 2.1 0 0 1 16.1 4.1L19.9 7.9A2.1 2.1 0 0 1 19.9 10.9L15.4 15.4L8.6 8.6Z" fill="currentColor"/><path d="M7.5 9.7L14.3 16.5L11.3 19.5H6.8L4 16.7A2.1 2.1 0 0 1 4 13.7Z" fill="currentColor" fill-opacity="0.34"/></g></g>',
  "eraser-whole-stroke":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(5.5 0.5) scale(0.72)" stroke="none"><path d="M13.1 4.1A2.1 2.1 0 0 1 16.1 4.1L19.9 7.9A2.1 2.1 0 0 1 19.9 10.9L15.4 15.4L8.6 8.6Z" fill="currentColor"/><path d="M7.5 9.7L14.3 16.5L11.3 19.5H6.8L4 16.7A2.1 2.1 0 0 1 4 13.7Z" fill="currentColor" fill-opacity="0.34"/></g><path d="M3 19.5C4.5 16.5 6 15 7.4 16.2C8.8 17.4 8 19.8 10 19.4C11.6 19.1 12.6 17.6 14 16.5"/></g>',
  "external-link":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 4H20V9.5M11 13L20 4"/><path d="M18 13.5V18.5A1.5 1.5 0 0 1 16.5 20H5.5A1.5 1.5 0 0 1 4 18.5V7.5A1.5 1.5 0 0 1 5.5 6H10.5"/></g>',
  eye: '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/></g></g>',
  "eye-off":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/></g></g>',
  file: '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 3V7A1 1 0 0 0 15.5 8H19.5Z" fill="currentColor" fill-opacity="0.24" stroke="none"/><path d="M14.5 3V7A1 1 0 0 0 15.5 8H19.5"/><path d="M6 3H14.5L19.5 8V19.5A1.5 1.5 0 0 1 18 21H6A1.5 1.5 0 0 1 4.5 19.5V4.5A1.5 1.5 0 0 1 6 3Z"/></g>',
  "file-code-2":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 3V7A1 1 0 0 0 15.5 8H19.5Z" fill="currentColor" fill-opacity="0.24" stroke="none"/><path d="M14.5 3V7A1 1 0 0 0 15.5 8H19.5"/><path d="M4.5 9V4.5A1.5 1.5 0 0 1 6 3H14.5L19.5 8V19.5A1.5 1.5 0 0 1 18 21H12.5"/><path d="M5.5 12.2L3 14.7L5.5 17.2M9.5 12.2L12 14.7L9.5 17.2"/></g>',
  "file-cog":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 3V7A1 1 0 0 0 15.5 8H19.5Z" fill="currentColor" fill-opacity="0.24" stroke="none"/><path d="M14.5 3V7A1 1 0 0 0 15.5 8H19.5"/><path d="M4.5 9V4.5A1.5 1.5 0 0 1 6 3H14.5L19.5 8V19.5A1.5 1.5 0 0 1 18 21H12"/><circle cx="7.2" cy="15.2" r="2.7"/><path d="M7.2 11.4V12.5M7.2 17.9V19M3.9 13.3L4.9 13.9M9.5 16.5L10.5 17.1M10.5 13.3L9.5 13.9M4.9 16.5L3.9 17.1"/></g>',
  "file-image":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 3V7A1 1 0 0 0 15.5 8H19.5Z" fill="currentColor" fill-opacity="0.24" stroke="none"/><path d="M14.5 3V7A1 1 0 0 0 15.5 8H19.5"/><path d="M6 3H14.5L19.5 8V19.5A1.5 1.5 0 0 1 18 21H6A1.5 1.5 0 0 1 4.5 19.5V4.5A1.5 1.5 0 0 1 6 3Z"/><circle cx="9.2" cy="11.2" r="1.35" fill="currentColor" stroke="none"/><path d="M19.5 17L15.8 13.3A1.3 1.3 0 0 0 13.9 13.3L8.2 21"/></g>',
  "file-input":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 3V7A1 1 0 0 0 15.5 8H19.5Z" fill="currentColor" fill-opacity="0.24" stroke="none"/><path d="M14.5 3V7A1 1 0 0 0 15.5 8H19.5"/><path d="M4.5 9V4.5A1.5 1.5 0 0 1 6 3H14.5L19.5 8V19.5A1.5 1.5 0 0 1 18 21H6A1.5 1.5 0 0 1 4.5 19.5V19"/><path d="M3 14.2H12.2M8.8 10.8L12.2 14.2L8.8 17.6"/></g>',
  "file-plus":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 3V7A1 1 0 0 0 15.5 8H19.5Z" fill="currentColor" fill-opacity="0.24" stroke="none"/><path d="M14.5 3V7A1 1 0 0 0 15.5 8H19.5"/><path d="M12.5 21H6A1.5 1.5 0 0 1 4.5 19.5V4.5A1.5 1.5 0 0 1 6 3H14.5L19.5 8V12.5"/><path d="M17.5 14.5V20.5M14.5 17.5H20.5"/></g>',
  "file-plus-2":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 3V7A1 1 0 0 0 15.5 8H19.5Z" fill="currentColor" fill-opacity="0.24" stroke="none"/><path d="M14.5 3V7A1 1 0 0 0 15.5 8H19.5"/><path d="M4.5 9V4.5A1.5 1.5 0 0 1 6 3H14.5L19.5 8V19.5A1.5 1.5 0 0 1 18 21H11"/><path d="M6.5 12.2V18.2M3.5 15.2H9.5"/></g>',
  "file-question":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 3V7A1 1 0 0 0 15.5 8H19.5Z" fill="currentColor" fill-opacity="0.24" stroke="none"/><path d="M14.5 3V7A1 1 0 0 0 15.5 8H19.5"/><path d="M4.5 8V4.5A1.5 1.5 0 0 1 6 3H14.5L19.5 8V19.5A1.5 1.5 0 0 1 18 21H11"/><path d="M3.6 12.2A2.25 2.25 0 0 1 8 13C8 14.4 5.9 14.9 5.9 16.1"/><circle cx="5.9" cy="19.3" r="1.2" fill="currentColor" stroke="none"/></g>',
  "file-scan":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 3V7A1 1 0 0 0 15.5 8H19.5Z" fill="currentColor" fill-opacity="0.24" stroke="none"/><path d="M14.5 3V7A1 1 0 0 0 15.5 8H19.5"/><path d="M4.5 11V4.5A1.5 1.5 0 0 1 6 3H14.5L19.5 8V11"/><path d="M19.5 16.5V19.5A1.5 1.5 0 0 1 18 21H6A1.5 1.5 0 0 1 4.5 19.5V16.5"/><path d="M3 13.8H21"/></g>',
  "file-search":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 3V7A1 1 0 0 0 15.5 8H19.5Z" fill="currentColor" fill-opacity="0.24" stroke="none"/><path d="M14.5 3V7A1 1 0 0 0 15.5 8H19.5"/><path d="M4.5 8.5V4.5A1.5 1.5 0 0 1 6 3H14.5L19.5 8V19.5A1.5 1.5 0 0 1 18 21H12.5"/><circle cx="6.2" cy="14.2" r="2.8"/><path d="M8.3 16.3L10.4 18.4"/></g>',
  "file-text":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 3V7A1 1 0 0 0 15.5 8H19.5Z" fill="currentColor" fill-opacity="0.24" stroke="none"/><path d="M14.5 3V7A1 1 0 0 0 15.5 8H19.5"/><path d="M6 3H14.5L19.5 8V19.5A1.5 1.5 0 0 1 18 21H6A1.5 1.5 0 0 1 4.5 19.5V4.5A1.5 1.5 0 0 1 6 3Z"/><path d="M8 12.5H16M8 16H13.5" stroke-opacity="0.34"/></g>',
  "file-up":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 3V7A1 1 0 0 0 15.5 8H19.5Z" fill="currentColor" fill-opacity="0.24" stroke="none"/><path d="M14.5 3V7A1 1 0 0 0 15.5 8H19.5"/><path d="M4.5 8.5V4.5A1.5 1.5 0 0 1 6 3H14.5L19.5 8V19.5A1.5 1.5 0 0 1 18 21H11.5"/><path d="M6.5 20V11.5M3.2 14.8L6.5 11.5L9.8 14.8"/></g>',
  files:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M15.5 3V6.5A1 1 0 0 0 16.5 7.5H20Z" fill="currentColor" fill-opacity="0.24" stroke="none"/><path d="M8.5 3H15.5L20 7.5V16.5A1.5 1.5 0 0 1 18.5 18H8.5A1.5 1.5 0 0 1 7 16.5V4.5A1.5 1.5 0 0 1 8.5 3Z"/><path d="M15.5 3V6.5A1 1 0 0 0 16.5 7.5H20"/><path d="M4 7.5V19.5A1.5 1.5 0 0 0 5.5 21H15.5" stroke-opacity="0.38"/></g>',
  "fill-none":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="17" height="17" rx="1.5"/><path d="M6.5 17.5L17.5 6.5" stroke-opacity="0.38"/></g>',
  "flask-conical":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M6.4 15.2H17.6L19.8 18.8A1.5 1.5 0 0 1 18.5 21H5.5A1.5 1.5 0 0 1 4.2 18.8Z" fill="currentColor" fill-opacity="0.22" stroke="none"/><path d="M9.5 3.5V9.5L4.2 18.8A1.5 1.5 0 0 0 5.5 21H18.5A1.5 1.5 0 0 0 19.8 18.8L14.5 9.5V3.5"/><path d="M8 3.5H16"/><path d="M6.4 15.2H17.6"/></g>',
  "flip-horizontal-2":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="m3 7 5 5-5 5V7"/><path d="m21 7-5 5 5 5V7"/><path d="M12 20v2"/><path d="M12 14v2"/><path d="M12 8v2"/><path d="M12 2v2"/></g></g>',
  "flip-vertical-2":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="m17 3-5 5-5-5h10"/><path d="m17 21-5-5-5 5h10"/><path d="M4 12H2"/><path d="M10 12H8"/><path d="M16 12h-2"/><path d="M22 12h-2"/></g></g>',
  folder:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5V6A1.5 1.5 0 0 1 4.5 4.5H9.2L11 7H19.5A1.5 1.5 0 0 1 21 8.5Z" fill="currentColor" fill-opacity="0.18" stroke="none"/><path d="M3 6A1.5 1.5 0 0 1 4.5 4.5H9.2L11 7H19.5A1.5 1.5 0 0 1 21 8.5V18A1.5 1.5 0 0 1 19.5 19.5H4.5A1.5 1.5 0 0 1 3 18Z"/></g>',
  "folder-heart":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5V6A1.5 1.5 0 0 1 4.5 4.5H9.2L11 7H19.5A1.5 1.5 0 0 1 21 8.5Z" fill="currentColor" fill-opacity="0.18" stroke="none"/><path d="M11.5 19.5H4.5A1.5 1.5 0 0 1 3 18V6A1.5 1.5 0 0 1 4.5 4.5H9.2L11 7H19.5A1.5 1.5 0 0 1 21 8.5V11"/><path d="M17.5 20.5C17.2 20.5 14 18.2 14 15.8A1.85 1.85 0 0 1 17.5 14.8A1.85 1.85 0 0 1 21 15.8C21 18.2 17.8 20.5 17.5 20.5Z" fill="currentColor" fill-opacity="0.22"/></g>',
  "folder-input":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5V6A1.5 1.5 0 0 1 4.5 4.5H9.2L11 7H19.5A1.5 1.5 0 0 1 21 8.5Z" fill="currentColor" fill-opacity="0.18" stroke="none"/><path d="M3 9V6A1.5 1.5 0 0 1 4.5 4.5H9.2L11 7H19.5A1.5 1.5 0 0 1 21 8.5V18A1.5 1.5 0 0 1 19.5 19.5H5.5"/><path d="M3 14H12.5M9.1 10.6L12.5 14L9.1 17.4"/></g>',
  "folder-open":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18V6A1.5 1.5 0 0 1 4.5 4.5H9.2L11 7H18.5A1.5 1.5 0 0 1 20 8.5V10.5H6.6A1.5 1.5 0 0 0 5.2 11.5Z" fill="currentColor" fill-opacity="0.18" stroke="none"/><path d="M3 18V6A1.5 1.5 0 0 1 4.5 4.5H9.2L11 7H18.5A1.5 1.5 0 0 1 20 8.5V10.5"/><path d="M3 18L5.2 11.5A1.5 1.5 0 0 1 6.6 10.5H19.8A1.2 1.2 0 0 1 21 12L19.4 18.2A1.5 1.5 0 0 1 17.9 19.5H4.5A1.5 1.5 0 0 1 3 18Z"/></g>',
  "folder-plus":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5V6A1.5 1.5 0 0 1 4.5 4.5H9.2L11 7H19.5A1.5 1.5 0 0 1 21 8.5Z" fill="currentColor" fill-opacity="0.18" stroke="none"/><path d="M12 19.5H4.5A1.5 1.5 0 0 1 3 18V6A1.5 1.5 0 0 1 4.5 4.5H9.2L11 7H19.5A1.5 1.5 0 0 1 21 8.5V12"/><path d="M17.5 14.5V20.5M14.5 17.5H20.5"/></g>',
  frame:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><line x1="22" x2="2" y1="6" y2="6"/><line x1="22" x2="2" y1="18" y2="18"/><line x1="6" x2="6" y1="2" y2="22"/><line x1="18" x2="18" y1="2" y2="22"/></g></g>',
  "function-square":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="17" height="17" rx="1.5"/><path d="M9.2 17C11 17 11.6 15.8 12 12C12.4 8.2 13 7 14.8 7"/><path d="M9.5 11.5H14.5"/></g>',
  globe:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M3.5 12H20.5"/><path d="M12 3.5A12 12 0 0 1 15.5 12A12 12 0 0 1 12 20.5A12 12 0 0 1 8.5 12A12 12 0 0 1 12 3.5Z"/></g>',
  "graduation-cap":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z"/><path d="M22 10v6"/><path d="M6 12.5V16a6 3 0 0 0 12 0v-3.5"/></g></g>',
  grape:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M22 5V2l-5.89 5.89"/><circle cx="16.6" cy="15.89" r="3"/><circle cx="8.11" cy="7.4" r="3"/><circle cx="12.35" cy="11.65" r="3"/><circle cx="13.91" cy="5.85" r="3"/><circle cx="18.15" cy="10.09" r="3"/><circle cx="6.56" cy="13.2" r="3"/><circle cx="10.8" cy="17.44" r="3"/><circle cx="5" cy="19" r="3"/></g></g>',
  grid: '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="17" height="17" rx="1.5"/><path d="M3.5 9.2H20.5M3.5 14.8H20.5M9.2 3.5V20.5M14.8 3.5V20.5"/></g>',
  grip: '<g transform="scale(4.16667)" fill="currentColor"><circle cx="6.5" cy="6.5" r="1.35"/><circle cx="12" cy="6.5" r="1.35"/><circle cx="17.5" cy="6.5" r="1.35"/><circle cx="6.5" cy="12" r="1.35"/><circle cx="12" cy="12" r="1.35"/><circle cx="17.5" cy="12" r="1.35"/><circle cx="6.5" cy="17.5" r="1.35"/><circle cx="12" cy="17.5" r="1.35"/><circle cx="17.5" cy="17.5" r="1.35"/></g>',
  "grip-horizontal":
    '<g transform="scale(4.16667)" fill="currentColor"><circle cx="6.5" cy="9.2" r="1.35"/><circle cx="12" cy="9.2" r="1.35"/><circle cx="17.5" cy="9.2" r="1.35"/><circle cx="6.5" cy="14.8" r="1.35"/><circle cx="12" cy="14.8" r="1.35"/><circle cx="17.5" cy="14.8" r="1.35"/></g>',
  hand: '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M16.7 9A1.35 1.35 0 0 1 19.4 9V14.6A6 6 0 0 1 13.4 20.6H11.5C9.4 20.6 7.8 19.8 6.5 18.4L3.9 15.6A1.5 1.5 0 0 1 6.1 13.6L8.6 15.2V6.8A1.35 1.35 0 0 1 11.3 6.8V10.8"/><path d="M11.3 6.8V5A1.35 1.35 0 0 1 14 5V10.8"/><path d="M14 6.6A1.35 1.35 0 0 1 16.7 6.6V11.2"/></g>',
  "hand-grab":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M16.5 11.2A1.35 1.35 0 0 1 19.2 11.2V14.8A5.8 5.8 0 0 1 13.4 20.6H11.4A5.8 5.8 0 0 1 5.6 14.8V13.4A1.4 1.4 0 0 1 8.4 13.4V9.6A1.35 1.35 0 0 1 11.1 9.6V11.2"/><path d="M11.1 9.2A1.35 1.35 0 0 1 13.8 9.2V11.2"/><path d="M13.8 9.6A1.35 1.35 0 0 1 16.5 9.6V11.6"/></g>',
  heading:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M6 12h12"/><path d="M6 20V4"/><path d="M18 20V4"/></g>',
  heart: registeredShape(SHAPE_GLYPHS.heart),
  "heart-handshake":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/><path d="M12 5 9.04 7.96a2.17 2.17 0 0 0 0 3.08c.82.82 2.13.85 3 .07l2.07-1.9a2.82 2.82 0 0 1 3.79 0l2.96 2.66"/><path d="m18 15-2-2"/><path d="m15 18-2-2"/></g></g>',
  highlighter:
    '<g transform="scale(4.16667)" fill="none"><g transform="rotate(45 12 12)"><path d="M6.4 3.1A1.5 1.5 0 0 1 7.9 1.6H16.1A1.5 1.5 0 0 1 17.6 3.1V4.9Q17.6 5.4 17.1 5.4H6.9Q6.4 5.4 6.4 4.9Z" fill="currentColor"/><path d="M12 1.6H16.1A1.5 1.5 0 0 1 17.6 3.1V4.9Q17.6 5.4 17.1 5.4H12Z" fill="var(--gob-icon-body-facet, rgba(128,128,128,0.22))"/><path d="M7.7 6.8H16.3Q16.82 6.8 16.64 7.33L16.03 9.03Q15.9 9.45 15.45 9.45H8.55Q8.1 9.45 7.97 9.03L7.36 7.33Q7.18 6.8 7.7 6.8Z" fill="currentColor"/><path d="M12 6.8H16.3Q16.82 6.8 16.64 7.33L16.03 9.03Q15.9 9.45 15.45 9.45H12Z" fill="var(--gob-icon-body-facet, rgba(128,128,128,0.22))"/><path d="M8.37 10.85H15.63Q16.15 10.85 16.15 11.37V18.35Q16.15 18.65 15.86 18.77L8.46 21.69Q7.85 21.93 7.85 21.27V11.37Q7.85 10.85 8.37 10.85Z" fill="currentColor"/><path d="M12 10.85H15.63Q16.15 10.85 16.15 11.37V18.35Q16.15 18.65 15.86 18.77L12 20.3Z" fill="var(--gob-icon-body-facet, rgba(128,128,128,0.22))"/></g></g>',
  house:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></g></g>',
  image:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="17" height="17" rx="1.5"/><circle cx="8.75" cy="8.75" r="1.75"/><path d="M20.5 15.2L16.2 10.9A1.5 1.5 0 0 0 14.08 10.9L6.5 20.5"/></g>',
  "image-plus":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20.5H5A1.5 1.5 0 0 1 3.5 19V5A1.5 1.5 0 0 1 5 3.5H19A1.5 1.5 0 0 1 20.5 5V12"/><circle cx="8.75" cy="8.75" r="1.75"/><path d="M15.2 12L14.08 10.9A1.5 1.5 0 0 0 11.96 10.9L5.5 19.8"/><path d="M17.5 14.5V20.5M14.5 17.5H20.5"/></g>',
  inbox:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/></g></g>',
  indent:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M21 12H11"/><path d="M21 18H11"/><path d="M21 6H11"/><path d="m3 8 4 4-4 4"/></g></g>',
  infinity:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M12 12c-2-2.67-4-4-6-4a4 4 0 1 0 0 8c2 0 4-1.33 6-4Zm0 0c2 2.67 4 4 6 4a4 4 0 0 0 0-8c-2 0-4 1.33-6 4Z"/></g></g>',
  info: '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 16V11.8"/><circle cx="12" cy="8.4" r="1.15" fill="currentColor" stroke="none"/></g>',
  "key-round":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z"/><circle cx="16.5" cy="7.5" r="1.15" fill="currentColor" stroke="none"/></g></g>',
  keyboard:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M10 8h.01"/><path d="M12 12h.01"/><path d="M14 8h.01"/><path d="M16 12h.01"/><path d="M18 8h.01"/><path d="M6 8h.01"/><path d="M7 16h10"/><path d="M8 12h.01"/><rect width="20" height="16" x="2" y="4" rx="1.5"/></g></g>',
  languages:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="m22 22-5-10-5 10"/><path d="M14 18h6"/></g></g>',
  lasso:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4.29 13.51A9 6.8 0 1 1 7.23 15.77"/><circle cx="5.64" cy="14.81" r="1.85"/><path d="M7.6 20.8A4.2 4.2 0 0 1 5.64 16.66"/></g>',
  "lasso-freehand":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M6 5.25c3.75-3 10.5-2.25 13.5 0.75s1.5 6.75-1.5 9-2.25 4.5-6 4.5-8.25-3-8.25-6.75 0-5.25 2.25-7.5z" fill="currentColor" fill-opacity="0.22" stroke-dasharray="3 2.6"/></g>',
  "lasso-rect":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="17" height="17" rx="1.5" fill="currentColor" fill-opacity="0.14" stroke="none"/><path d="M7.2 3.5H5A1.5 1.5 0 0 0 3.5 5V7.2M3.5 10.6V13.4M3.5 16.8V19A1.5 1.5 0 0 0 5 20.5H7.2M10.6 20.5H13.4M16.8 20.5H19A1.5 1.5 0 0 0 20.5 19V16.8M20.5 13.4V10.6M20.5 7.2V5A1.5 1.5 0 0 0 19 3.5H16.8M13.4 3.5H10.6"/></g>',
  layers:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z"/><path d="M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12"/><path d="M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17"/></g></g>',
  "layout-grid":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/></g>',
  "layout-template":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="17" height="5.5" rx="1.5"/><rect x="3.5" y="12" width="8.5" height="8.5" rx="1.5"/><rect x="15" y="12" width="5.5" height="8.5" rx="1.5"/></g>',
  "life-buoy":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.5"/><path d="M6 6L9.5 9.5M18 6L14.5 9.5M18 18L14.5 14.5M6 18L9.5 14.5"/></g>',
  lightbulb:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/></g></g>',
  "line-spacing":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 4.5V19.5M3.8 7.2L6.5 4.5L9.2 7.2M3.8 16.8L6.5 19.5L9.2 16.8"/><path d="M12 6H20M12 12H20M12 18H20"/></g>',
  link: '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></g></g>',
  list: '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M3 12h.01"/><path d="M3 18h.01"/><path d="M3 6h.01"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M8 6h13"/></g></g>',
  "list-bullet":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M10 6H20M10 12H20M10 18H20"/><circle cx="5.2" cy="6" r="1.35" fill="currentColor" stroke="none"/><circle cx="5.2" cy="12" r="1.35" fill="currentColor" stroke="none"/><circle cx="5.2" cy="18" r="1.35" fill="currentColor" stroke="none"/></g>',
  "list-ordered":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M11 6H20M11 12H20M11 18H20"/><g stroke-width="1.35"><path d="M4.6 4.8L5.8 4V8M4.6 8H7"/><path d="M4.4 10.7C4.8 10 6.5 10 6.7 11C6.8 11.8 4.4 12.7 4.4 13.8H6.9"/><path d="M4.5 16.4C5 15.9 6.7 15.9 6.7 16.9C6.7 17.5 6 17.8 5.4 17.8C6.1 17.8 6.8 18.2 6.8 18.9C6.8 19.8 5 19.9 4.4 19.3"/></g></g>',
  "list-plus":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6.5H19.5M4 12H15.5M4 17.5H11.5"/><path d="M17.5 14.5V20.5M14.5 17.5H20.5"/></g>',
  "list-x":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M11 12H3"/><path d="M16 6H3"/><path d="M16 18H3"/><path d="m19 10-4 4"/><path d="m15 10 4 4"/></g></g>',
  loader:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M12 2v4"/><path d="m16.2 7.8 2.9-2.9"/><path d="M18 12h4"/><path d="m16.2 16.2 2.9 2.9"/><path d="M12 18v4"/><path d="m4.9 19.1 2.9-2.9"/><path d="M2 12h4"/><path d="m4.9 4.9 2.9 2.9"/></g></g>',
  lock: '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><rect width="18" height="11" x="3" y="11" rx="1.5"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></g></g>',
  "lock-open":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><rect width="18" height="11" x="3" y="11" rx="1.5"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></g></g>',
  magnet:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="m12 15 4 4"/><path d="M2.352 10.648a1.205 1.205 0 0 0 0 1.704l2.296 2.296a1.205 1.205 0 0 0 1.704 0l6.029-6.029a1 1 0 1 1 3 3l-6.029 6.029a1.205 1.205 0 0 0 0 1.704l2.296 2.296a1.205 1.205 0 0 0 1.704 0l6.365-6.367A1 1 0 0 0 8.716 4.282z"/><path d="m5 8 4 4"/></g></g>',
  "maximize-2":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 4H20V9.5M9.5 20H4V14.5M20 4L13.5 10.5M4 20L10.5 13.5"/></g>',
  md: '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 3V7A1 1 0 0 0 15.5 8H19.5Z" fill="currentColor" fill-opacity="0.24" stroke="none"/><path d="M14.5 3V7A1 1 0 0 0 15.5 8H19.5"/><path d="M4.5 9.5V4.5A1.5 1.5 0 0 1 6 3H14.5L19.5 8V19.5A1.5 1.5 0 0 1 18 21H6A1.5 1.5 0 0 1 4.5 19.5V19"/><g stroke-width="1.45"><path d="M3.5 17V12.2L6 15.1L8.5 12.2V17"/><path d="M11.3 17V12.2H12.7A2.4 2.4 0 0 1 12.7 17Z"/></g></g>',
  "message-circle-plus":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20.5A8.5 8.5 0 0 1 8 19.5L3.5 20.5L4.5 16A8.5 8.5 0 1 1 20.5 12"/><path d="M17.5 14.5V20.5M14.5 17.5H20.5"/></g>',
  "message-square-plus":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12.5 17.5H7.5L3.5 20.5V5A1.5 1.5 0 0 1 5 3.5H19A1.5 1.5 0 0 1 20.5 5V12"/><path d="M17.5 14.5V20.5M14.5 17.5H20.5"/></g>',
  "messages-square":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2z"/><path d="M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1"/></g></g>',
  mic: '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/></g></g>',
  "minimize-2":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M19.5 9.5H14V4M4.5 14.5H10V20M14 10L20 4M10 14L4 20"/></g>',
  minus:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12H19.5"/></g>',
  moon: '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></g></g>',
  "more-horizontal":
    '<g transform="scale(4.16667)" fill="currentColor"><circle cx="5.5" cy="12" r="1.35"/><circle cx="12" cy="12" r="1.35"/><circle cx="18.5" cy="12" r="1.35"/></g>',
  move: '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5V20.5M3.5 12H20.5M9.2 6.3L12 3.5L14.8 6.3M9.2 17.7L12 20.5L14.8 17.7M6.3 9.2L3.5 12L6.3 14.8M17.7 9.2L20.5 12L17.7 14.8"/></g>',
  "move-diagonal-2":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 4.5L19.5 19.5M4.5 10V4.5H10M19.5 14V19.5H14"/></g>',
  "move-horizontal":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 12H20.5M7.5 8L3.5 12L7.5 16M16.5 8L20.5 12L16.5 16"/></g>',
  music:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M9 17.5V6.2L19.5 4.2V15.5"/><path d="M9 10L19.5 8" stroke-opacity="0.34"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="17" cy="15.5" r="2.5"/></g>',
  notebook:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="5.5" y="3" width="14" height="18" rx="1.5"/><path d="M3.5 7.5H7.2M3.5 12H7.2M3.5 16.5H7.2"/></g>',
  "notebook-pen":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12.5 21H7A1.5 1.5 0 0 1 5.5 19.5V4.5A1.5 1.5 0 0 1 7 3H18A1.5 1.5 0 0 1 19.5 4.5V12.5"/><path d="M3.5 7.5H7.2M3.5 12H7.2M3.5 16.5H7.2"/><path d="M17.5 14.5V20.5M14.5 17.5H20.5"/></g>',
  "notebook-text":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="5.5" y="3" width="14" height="18" rx="1.5"/><path d="M3.5 7.5H7.2M3.5 12H7.2M3.5 16.5H7.2"/><path d="M10.2 8.5H16.2M10.2 12H16.2M10.2 15.5H14" stroke-opacity="0.34"/></g>',
  "notepad-text":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4.5H18A1.5 1.5 0 0 1 19.5 6V8H4.5V6A1.5 1.5 0 0 1 6 4.5Z" fill="currentColor" fill-opacity="0.16" stroke="none"/><rect x="4.5" y="4.5" width="15" height="16.5" rx="1.5"/><path d="M8.5 3V6.2M12 3V6.2M15.5 3V6.2"/><path d="M8.2 11.5H15.8M8.2 15H13.2" stroke-opacity="0.34"/></g>',
  outdent:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M21 12H11"/><path d="M21 18H11"/><path d="M21 6H11"/><path d="m7 8-4 4 4 4"/></g></g>',
  "paint-bucket":
    '<g transform="scale(4.16667)" fill="none"><path d="M11.42 3.51 C12.45 4.54, 13.52 8.63, 13.8 12.64" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/><path d="M10.59 5.61Q10.94 5.25 11.29 5.61L17.09 11.41Q17.45 11.76 17.09 12.11L11.72 17.49A1.5 1.5 0 0 1 9.6 17.49L5.21 13.1A1.5 1.5 0 0 1 5.21 10.98Z" fill="var(--gob-icon-bucket-wall, rgba(128,128,128,0.35))"/><path d="M4.77 12.04H17.16L11.72 17.49A1.5 1.5 0 0 1 9.6 17.49L5.21 13.1A1.5 1.5 0 0 1 4.77 12.04Z" fill="var(--gob-icon-ink, #68a7e0)"/><path d="M19.4 13.4C20.9 15.4 21.7 16.9 21.7 18.2A2.3 2.3 0 0 1 17.1 18.2C17.1 16.9 17.9 15.4 19.4 13.4Z" fill="var(--gob-icon-ink, #68a7e0)"/><path d="M10.06 8.9 C9.78 4.9, 10.39 2.48, 11.42 3.51" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/><circle cx="10.06" cy="8.9" r="1.25" fill="currentColor"/></g>',
  paintbrush:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M13.6 16.6L6.0 14.4"/><path d="M17.8 3.6A1.5 1.5 0 0 1 19.9 5.7L16.3 9.3L17.3 10.3A1.5 1.5 0 0 1 17.3 12.4L16.3 13.4L10.6 7.7L11.6 6.7A1.5 1.5 0 0 1 13.7 6.7L14.7 7.7Z"/><path d="M10.6 7.7C8.9 10.1 6.9 10.9 4.4 11.4A0.6 0.6 0 0 0 4.1 12.3L10.7 19.8A1 1 0 0 0 11.9 20C13.8 19 16 15.8 16.3 13.4"/></g>',
  palette:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/></g></g>',
  "panel-bottom":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="17" height="17" rx="1.5"/><path d="M3.5 14.5H20.5"/></g>',
  "panel-left":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="17" height="17" rx="1.5"/><path d="M9.5 3.5V20.5"/></g>',
  "panel-left-close":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="17" height="17" rx="1.5"/><path d="M9.5 3.5V20.5"/><path d="M16 9.5L13.5 12L16 14.5"/></g>',
  "panel-right":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="17" height="17" rx="1.5"/><path d="M14.5 3.5V20.5"/></g>',
  "panel-right-dashed":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="17" height="17" rx="1.5"/><path d="M14.5 3.5V6M14.5 9.5V14.5M14.5 18V20.5"/></g>',
  "panel-top":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="17" height="17" rx="1.5"/><path d="M3.5 9.5H20.5"/></g>',
  "panel-top-open":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="17" height="17" rx="1.5"/><path d="M3.5 9.5H20.5"/><path d="M9.5 13.5L12 16L14.5 13.5"/></g>',
  paperclip:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M13.234 20.252 21 12.3"/><path d="m16 6-8.414 8.586a2 2 0 0 0 0 2.828 2 2 0 0 0 2.828 0l8.414-8.586a4 4 0 0 0 0-5.656 4 4 0 0 0-5.656 0l-8.415 8.585a6 6 0 1 0 8.486 8.486"/></g></g>',
  pause:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><rect x="14" y="4" width="4" height="16" rx="1"/><rect x="6" y="4" width="4" height="16" rx="1"/></g></g>',
  pdf: '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 3V7A1 1 0 0 0 15.5 8H19.5Z" fill="currentColor" fill-opacity="0.24" stroke="none"/><path d="M14.5 3V7A1 1 0 0 0 15.5 8H19.5"/><path d="M4.5 9.5V4.5A1.5 1.5 0 0 1 6 3H14.5L19.5 8V19.5A1.5 1.5 0 0 1 18 21H6A1.5 1.5 0 0 1 4.5 19.5V19"/><g stroke-width="1.4"><path d="M3.2 17V12.2H4.9A1.2 1.2 0 0 1 4.9 14.6H3.2"/><path d="M8.1 17V12.2H9.3A2.4 2.4 0 0 1 9.3 17Z"/><path d="M13.5 17V12.2H15.8M13.5 14.6H15.3"/></g></g>',
  "pen-line":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12.5 19.5H20.5" stroke-opacity="0.34"/><path d="M4.2 19.5L6.1 14.4L15.1 5.4A1.5 1.5 0 0 1 17.22 5.4L18.4 6.58A1.5 1.5 0 0 1 18.4 8.7L9.4 17.7Z"/><path d="M13.4 7.1L16.7 10.4"/></g>',
  "pen-tool":
    '<g transform="scale(4.16667)" fill="none"><g transform="rotate(45 12 12)"><path d="M7.2 3.1A1.5 1.5 0 0 1 8.7 1.6H15.3A1.5 1.5 0 0 1 16.8 3.1V4.9Q16.8 5.4 16.3 5.4H7.7Q7.2 5.4 7.2 4.9Z" fill="currentColor"/><path d="M12 1.6H15.3A1.5 1.5 0 0 1 16.8 3.1V4.9Q16.8 5.4 16.3 5.4H12Z" fill="var(--gob-icon-body-facet, rgba(128,128,128,0.22))"/><path d="M8.3 6.8H15.7Q16.1 6.8 16.35 7.25C18.2 9.8 18.55 12.5 17.2 15.1C16 17.45 14.4 19.6 12.65 21.9V14.45A1.5 1.5 0 1 0 11.35 14.45V21.9C9.6 19.6 8 17.45 6.8 15.1C5.45 12.5 5.8 9.8 7.65 7.25Q7.9 6.8 8.3 6.8Z" fill="currentColor"/><path d="M12 6.8H15.7Q16.1 6.8 16.35 7.25C18.2 9.8 18.55 12.5 17.2 15.1C16 17.45 14.4 19.6 12.65 21.9V14.45A1.5 1.5 0 0 0 12 11.6Z" fill="var(--gob-icon-body-facet, rgba(128,128,128,0.22))"/></g></g>',
  pencil:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4.2 19.8L6.2 14.4L15.6 5A1.5 1.5 0 0 1 17.72 5L19 6.28A1.5 1.5 0 0 1 19 8.4L9.6 17.8Z"/><path d="M13.8 6.8L17.2 10.2"/></g>',
  "pencil-line":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12.5 19.5H20.5" stroke-opacity="0.34"/><path d="M4.2 19.5L6.1 14.4L15.1 5.4A1.5 1.5 0 0 1 17.22 5.4L18.4 6.58A1.5 1.5 0 0 1 18.4 8.7L9.4 17.7Z"/><path d="M13.4 7.1L16.7 10.4"/></g>',
  "picture-in-picture-2":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M21 9V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v10c0 1.1.9 2 2 2h4"/><rect width="10" height="7" x="12" y="13" rx="1.5"/></g></g>',
  pin: '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></g></g>',
  pipette:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="m2 22 1-1h3l9-9"/><path d="M3 21v-3l9-9"/><path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z"/></g></g>',
  plane:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M17.8 19.2L16 11L19.5 7.5A1.5 1.5 0 0 0 17.4 5.4L13.9 8.9L5.7 7.1L4.2 8.6L10.6 12.2L7.8 15L5 14.5L3.8 15.7L7.3 17.6L9.2 21.1L10.4 19.9L9.9 17.1L12.7 14.3L16.3 20.7Z"/></g>',
  play: '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 4.8A1.2 1.2 0 0 1 8.3 3.8L18.8 10.9A1.3 1.3 0 0 1 18.8 13.1L8.3 20.2A1.2 1.2 0 0 1 6.5 19.2Z"/></g>',
  plug: '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21V16.5M9.2 8.5V3.5M14.8 8.5V3.5"/><path d="M16.5 8.5A1 1 0 0 1 17.5 9.5V13A3.5 3.5 0 0 1 14 16.5H10A3.5 3.5 0 0 1 6.5 13V9.5A1 1 0 0 1 7.5 8.5Z"/></g>',
  plus: '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4.5V19.5M4.5 12H19.5"/></g>',
  pointer:
    '<g transform="scale(4.16667)" fill="currentColor"><g transform="rotate(45 12 12)"><path fill-rule="evenodd" d="M12 1.2a2.75 2.75 0 0 1 2.75 2.75v8.9c0 .64-.32 1.13-.86 1.38l-.89.42h-2l-.89-.42c-.54-.25-.86-.74-.86-1.38v-8.9A2.75 2.75 0 0 1 12 1.2Zm0 5.9a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 1 0 0-2.4Z"/><path d="M12 16v2.35" stroke="var(--gob-icon-laser, #fa626c)" stroke-width="1.35" stroke-linecap="round" stroke-opacity=".62"/><circle cx="12" cy="20.45" r="3.05" fill="var(--gob-icon-laser, #fa626c)" fill-opacity=".24"/><circle cx="12" cy="20.45" r="1.63" fill="var(--gob-icon-laser, #fa626c)"/></g></g>',
  presentation:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M2 3h20"/><path d="M21 3v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V3"/><path d="m7 21 5-5 5 5"/></g></g>',
  "rectangle-horizontal":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><rect width="20" height="12" x="2" y="6" rx="1.5"/></g></g>',
  "rectangle-vertical":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><rect width="12" height="20" x="6" y="2" rx="1.5"/></g></g>',
  "redo-2":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6.5L19 10.5L15 14.5"/><path d="M19 10.5H9.5A4.5 4.5 0 0 0 9.5 19.5H14"/></g>',
  "refresh-cw":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10A8 8 0 0 0 6.3 6.3L4 8.5M20 4.5V10H14.5"/><path d="M4 14A8 8 0 0 0 17.7 17.7L20 15.5M4 19.5V14H9.5"/></g>',
  "right-triangle":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h16L4 4z"/></g>',
  "rotate-ccw":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12A7.5 7.5 0 1 0 6.7 6.7L4.5 9"/><path d="M4.5 4V9H9.5"/></g>',
  ruler:
    '<g transform="scale(4.16667)" fill="none"><g transform="rotate(45 12 12)"><path d="M7.9 3.8A1.8 1.8 0 0 1 9.7 2H14.3A1.8 1.8 0 0 1 16.1 3.8V20.2A1.8 1.8 0 0 1 14.3 22H9.7A1.8 1.8 0 0 1 7.9 20.2V17.4H11V15.8H7.9V12.8H12.2V11.2H7.9V8.2H11V6.6H7.9Z" fill="currentColor"/></g></g>',
  "ruler-protractor":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 17.5A8.5 8.5 0 0 1 20.5 17.5Z" fill="currentColor" fill-opacity="0.14"/><path d="M12 9V11.4M6.6 11.4L8.2 13M17.4 11.4L15.8 13"/><circle cx="12" cy="17.5" r="1.25" fill="currentColor" stroke="none"/></g>',
  "ruler-square":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3.8 20.2V3.8L20.2 20.2Z" fill="currentColor" fill-opacity="0.14"/><path d="M7.8 16.2V12.2L11.8 16.2Z"/></g>',
  "ruler-straight":
    '<g transform="scale(4.16667)" fill="none"><g transform="rotate(90 12 12)"><path d="M7.9 3.8A1.8 1.8 0 0 1 9.7 2H14.3A1.8 1.8 0 0 1 16.1 3.8V20.2A1.8 1.8 0 0 1 14.3 22H9.7A1.8 1.8 0 0 1 7.9 20.2V17.4H11V15.8H7.9V12.8H12.2V11.2H7.9V8.2H11V6.6H7.9Z" fill="currentColor"/></g></g>',
  scan: '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 7.5V5A1.5 1.5 0 0 1 5 3.5H7.5M16.5 3.5H19A1.5 1.5 0 0 1 20.5 5V7.5M20.5 16.5V19A1.5 1.5 0 0 1 19 20.5H16.5M7.5 20.5H5A1.5 1.5 0 0 1 3.5 19V16.5"/></g>',
  "scan-line":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 7.5V5A1.5 1.5 0 0 1 5 3.5H7.5M16.5 3.5H19A1.5 1.5 0 0 1 20.5 5V7.5M20.5 16.5V19A1.5 1.5 0 0 1 19 20.5H16.5M7.5 20.5H5A1.5 1.5 0 0 1 3.5 19V16.5"/><path d="M6.5 12H17.5"/></g>',
  "scan-text":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 7.5V5A1.5 1.5 0 0 1 5 3.5H7.5M16.5 3.5H19A1.5 1.5 0 0 1 20.5 5V7.5M20.5 16.5V19A1.5 1.5 0 0 1 19 20.5H16.5M7.5 20.5H5A1.5 1.5 0 0 1 3.5 19V16.5"/><path d="M7.5 8.5H14.5M7.5 12H16.5M7.5 15.5H12.5"/></g>',
  scissors:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="6" r="3"/><path d="M8.12 8.12 12 12"/><path d="M20 4 8.12 15.88"/><circle cx="6" cy="18" r="3"/><path d="M14.8 14.8 20 20"/></g>',
  search:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></g></g>',
  "send-to-back":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><rect x="14" y="14" width="8" height="8" rx="1.5"/><rect x="2" y="2" width="8" height="8" rx="1.5"/><path d="M7 14v1a2 2 0 0 0 2 2h1"/><path d="M14 7h1a2 2 0 0 1 2 2v1"/></g></g>',
  server:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="4" width="17" height="6.8" rx="1.5"/><rect x="3.5" y="13.2" width="17" height="6.8" rx="1.5"/><circle cx="7.2" cy="7.4" r="1.15" fill="currentColor" stroke="none"/><circle cx="7.2" cy="16.6" r="1.15" fill="currentColor" stroke="none"/></g>',
  settings:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></g></g>',
  "settings-2":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7.5H12.5M18.5 7.5H20"/><circle cx="15.5" cy="7.5" r="2.8"/><path d="M4 16.5H5.5M11.5 16.5H20"/><circle cx="8.5" cy="16.5" r="2.8"/></g>',
  "shape-arrow":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 19.5L19.5 4.5M12.5 4.5H19.5V11.5"/></g>',
  "shape-auto":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M14.2 9.01A5.5 5.5 0 1 1 9.01 14.2H12.7A1.5 1.5 0 0 0 14.2 12.7Z" fill="currentColor" fill-opacity="0.18" stroke="none"/><path d="M14.2 9.01A5.5 5.5 0 1 1 9.01 14.2"/><rect x="4" y="4" width="10.2" height="10.2" rx="1.5"/></g>',
  "shape-line":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 19.5L19.5 4.5"/></g>',
  "shape-roundrect":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5.5" width="17" height="13" rx="5"/></g>',
  "shape-table":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="4.5" width="17" height="15" rx="1.5"/><path d="M3.5 9.5H20.5M3.5 14.5H20.5M9.2 4.5V19.5M14.8 4.5V19.5"/></g>',
  shapes:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.2L16 10H8Z"/><rect x="3" y="14" width="7" height="7" rx="1"/><circle cx="17.5" cy="17.5" r="3.5"/></g>',
  share:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 14.5V3.5M7.6 7.9L12 3.5L16.4 7.9"/><path d="M4.5 12.5V19A1.5 1.5 0 0 0 6 20.5H18A1.5 1.5 0 0 0 19.5 19V12.5"/></g>',
  "share-2":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="17.5" cy="5.5" r="2.6"/><circle cx="6.5" cy="12" r="2.6"/><circle cx="17.5" cy="18.5" r="2.6"/><path d="M8.8 13.3L15.2 17.2M15.2 6.8L8.8 10.7"/></g>',
  sigma:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M18 7V5a1 1 0 0 0-1-1H6.5a.5.5 0 0 0-.4.8l4.5 6a2 2 0 0 1 0 2.4l-4.5 6a.5.5 0 0 0 .4.8H17a1 1 0 0 0 1-1v-2"/></g></g>',
  signature:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 20H20.5" stroke-opacity="0.34"/><path d="M4 7.6C5.8 5.2 9.8 4.8 12.2 5.8M8 5.8C6.8 10 5.4 14 4.2 16.8M4.8 11.8C7 11.2 9.4 11.2 11.2 11.8"/><path d="M11.8 11.2C11.6 13.2 11.4 14.8 11.2 16.2C12.4 13.2 14.4 10.8 15.8 10.8C17 10.8 16.6 14 16.6 15.6C16.6 16.6 18.2 16.6 19.8 15.2"/></g>',
  smartphone:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><rect width="14" height="20" x="5" y="2" rx="1.5"/><path d="M12 18h.01"/></g></g>',
  smile:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M8.8 14.2A4 4 0 0 0 15.2 14.2"/><circle cx="9.2" cy="9.8" r="1.15" fill="currentColor" stroke="none"/><circle cx="14.8" cy="9.8" r="1.15" fill="currentColor" stroke="none"/></g>',
  sparkles:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/><path d="M20 3v4"/><path d="M22 5h-4"/><path d="M4 17v2"/><path d="M5 18H3"/></g></g>',
  "spell-check":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="m6 16 6-12 6 12"/><path d="M8 12h8"/><path d="m16 20 2 2 4-4"/></g></g>',
  spline:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="5.5" cy="18.5" r="2.2"/><circle cx="18.5" cy="5.5" r="2.2"/><path d="M5.5 16.3A11 11 0 0 1 16.3 5.5"/></g>',
  square: registeredShape(SHAPE_GLYPHS.square),
  "square-check-big":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M20.5 10.5V19A1.5 1.5 0 0 1 19 20.5H5A1.5 1.5 0 0 1 3.5 19V5A1.5 1.5 0 0 1 5 3.5H16"/><path d="M8.5 11.8L11.5 14.8L20.5 5.8"/></g>',
  "square-dashed":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M7.2 3.5H5A1.5 1.5 0 0 0 3.5 5V7.2M3.5 10.6V13.4M3.5 16.8V19A1.5 1.5 0 0 0 5 20.5H7.2M10.6 20.5H13.4M16.8 20.5H19A1.5 1.5 0 0 0 20.5 19V16.8M20.5 13.4V10.6M20.5 7.2V5A1.5 1.5 0 0 0 19 3.5H16.8M13.4 3.5H10.6"/></g>',
  "square-round-corner":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="17" height="17" rx="5.5"/></g>',
  "square-slash":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="17" height="17" rx="1.5"/><path d="M9 15L15 9"/></g>',
  "square-x":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="17" height="17" rx="1.5"/><path d="M9 9L15 15M15 9L9 15"/></g>',
  squircle:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5C18.2 3.5 20.5 5.8 20.5 12C20.5 18.2 18.2 20.5 12 20.5C5.8 20.5 3.5 18.2 3.5 12C3.5 5.8 5.8 3.5 12 3.5Z"/></g>',
  star: registeredShape(SHAPE_GLYPHS.star),
  sticker:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M14.2 20.21V15.2A1 1 0 0 1 15.2 14.2H20.21Z" fill="currentColor" fill-opacity="0.24" stroke="none"/><path d="M20.21 14.2A8.5 8.5 0 1 0 14.2 20.21L20.21 14.2Z"/><path d="M14.2 20.21V15.2A1 1 0 0 1 15.2 14.2H20.21"/><circle cx="8.8" cy="9.5" r="1.05" fill="currentColor" stroke="none"/><circle cx="13.4" cy="9.5" r="1.05" fill="currentColor" stroke="none"/><path d="M9.1 12.8A2.5 2.5 0 0 0 13.1 12.8"/></g>',
  "sticky-note":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 20.5V15.5A1 1 0 0 1 15.5 14.5H20.5Z" fill="currentColor" fill-opacity="0.24" stroke="none"/><path d="M5 3.5H19A1.5 1.5 0 0 1 20.5 5V14.5L14.5 20.5H5A1.5 1.5 0 0 1 3.5 19V5A1.5 1.5 0 0 1 5 3.5Z"/><path d="M14.5 20.5V15.5A1 1 0 0 1 15.5 14.5H20.5"/><path d="M7.5 8.5H16.5M7.5 12.2H12.5" stroke-opacity="0.32"/></g>',
  tablet:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="3.5" width="15" height="17" rx="1.5"/><circle cx="12" cy="17.5" r="1.1" fill="currentColor" stroke="none"/></g>',
  tag: '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r=".5" fill="currentColor"/></g></g>',
  "text-cursor-input":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M5 4h1a3 3 0 0 1 3 3 3 3 0 0 1 3-3h1"/><path d="M13 20h-1a3 3 0 0 1-3-3 3 3 0 0 1-3 3H5"/><path d="M5 16H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h1"/><path d="M13 8h7a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-7"/><path d="M9 7v10"/></g></g>',
  timer:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 3.5H14.5M12 13.5L15 10.5"/><circle cx="12" cy="13.5" r="7"/></g>',
  toolbox:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><path d="M17 13.8V20.2M13.8 17H20.2"/></g>',
  "trash-2":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6.5H20"/><path d="M9 6.5V4.5A1 1 0 0 1 10 3.5H14A1 1 0 0 1 15 4.5V6.5"/><path d="M5.5 6.5L6.5 19A1.5 1.5 0 0 0 8 20.5H16A1.5 1.5 0 0 0 17.5 19L18.5 6.5"/><path d="M10 11V16.5M14 11V16.5"/></g>',
  triangle: registeredShape(SHAPE_GLYPHS.triangle),
  type: '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 6.5V3.5H19.5V6.5"/><path d="M12 3.5V20.5"/><path d="M9 20.5H15"/></g>',
  "undo-2":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6.5L5 10.5L9 14.5"/><path d="M5 10.5H14.5A4.5 4.5 0 0 1 14.5 19.5H10"/></g>',
  unlink:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="m18.84 12.25 1.72-1.71h-.02a5.004 5.004 0 0 0-.12-7.07 5.006 5.006 0 0 0-6.95 0l-1.72 1.71"/><path d="m5.17 11.75-1.71 1.71a5.004 5.004 0 0 0 .12 7.07 5.006 5.006 0 0 0 6.95 0l1.71-1.71"/><line x1="8" x2="8" y1="2" y2="5"/><line x1="2" x2="5" y1="8" y2="8"/><line x1="16" x2="16" y1="19" y2="22"/><line x1="19" x2="22" y1="16" y2="16"/></g></g>',
  "update-companion-pdf":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 3V7A1 1 0 0 0 15.5 8H19.5Z" fill="currentColor" fill-opacity="0.24" stroke="none"/><path d="M14.5 3V7A1 1 0 0 0 15.5 8H19.5"/><path d="M4.5 8.5V4.5A1.5 1.5 0 0 1 6 3H14.5L19.5 8V19.5A1.5 1.5 0 0 1 18 21H12.8"/><path d="M13 12.2H16.5M14 15.8H16.5" stroke-opacity="0.34"/><path d="M11 13.8A4.2 4.2 0 0 0 3.8 13.4"/><path d="M11.2 10.8V14H8"/><path d="M3.6 17A4.2 4.2 0 0 0 10.8 17.4"/><path d="M3.4 20V16.8H6.6"/></g>',
  vault:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3.5" width="16.5" height="17" rx="1.5"/><path d="M3 7.5H5.2M3 16.5H5.2"/><circle cx="13" cy="12" r="4.2"/><circle cx="13" cy="12" r="1.35" fill="currentColor" stroke="none"/><path d="M13 7.8V10.2M16.6 14.1L14.5 12.9M9.4 14.1L11.5 12.9"/></g>',
  "vector-square":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M19.5 7.5V16.5M4.5 7.5V16.5M7.5 4.5H16.5M7.5 19.5H16.5"/><rect x="3" y="3" width="4.5" height="4.5" rx="1"/><rect x="16.5" y="3" width="4.5" height="4.5" rx="1"/><rect x="3" y="16.5" width="4.5" height="4.5" rx="1"/><rect x="16.5" y="16.5" width="4.5" height="4.5" rx="1"/></g>',
  "wand-sparkles":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M20.2 5.4L18.6 3.8A1.5 1.5 0 0 0 16.5 3.8L3.8 16.5A1.5 1.5 0 0 0 3.8 18.6L5.4 20.2A1.5 1.5 0 0 0 7.5 20.2L20.2 7.5A1.5 1.5 0 0 0 20.2 5.4Z"/><path d="M14 6.5L17.5 10"/><path d="M5 4V7M3.5 5.5H6.5M18 15V18M16.5 16.5H19.5"/></g>',
  waves:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(12 12) scale(0.9) translate(-12 -12)" stroke-width="1.94"><path d="M2 6c.6.5 1.2 1 2.5 1C7 7 7 5 9.5 5c2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/><path d="M2 12c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/><path d="M2 18c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 2.6 0 2.4 2 5 2 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1"/></g></g>',
  "wifi-off":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g opacity="0.34"><path d="M3.5 9.2A12.5 12.5 0 0 1 20.5 9.2"/><path d="M6.3 12.8A8.5 8.5 0 0 1 17.7 12.8"/><path d="M9.2 16.2A4.5 4.5 0 0 1 14.8 16.2"/><circle cx="12" cy="19.5" r="1.35" fill="currentColor" stroke="none"/></g><path d="M3.8 3.8L20.2 20.2"/></g>',
  x: '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M5.5 5.5L18.5 18.5M18.5 5.5L5.5 18.5"/></g>',
  "x-circle":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M9.2 9.2L14.8 14.8M14.8 9.2L9.2 14.8"/></g>',
  "zoom-in":
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" x2="16.65" y1="21" y2="16.65"/><line x1="11" x2="11" y1="8" y2="14"/><line x1="8" x2="14" y1="11" y2="11"/></g>',
};

const FINE_NOTES_CUSTOM_SVGS: Record<string, string> = {
  [HANDWRITE_HERE_ICON]:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5H9.5" stroke-opacity="0.32"/><path d="M4 19.5H20"/><path d="M8.2 15.8L9.83 12.05L15.77 6.11A1.5 1.5 0 0 1 17.89 8.23L11.95 14.17Z" fill="currentColor" fill-opacity="0.22"/></g>',
  [ICON_IMPORT_NOTEBOOK]:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M5.5 9V4.5A1.5 1.5 0 0 1 7 3H18A1.5 1.5 0 0 1 19.5 4.5V19.5A1.5 1.5 0 0 1 18 21H7A1.5 1.5 0 0 1 5.5 19.5V15"/><path d="M3.5 7.5H7.2M3.5 16.5H7.2"/><path d="M3 12H12.5M9.5 9L12.5 12L9.5 15"/></g>',
  [ICON_LIBRARY]:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M13 6L16.5 5L20 19L16.5 20Z" fill="currentColor" fill-opacity="0.18" stroke="none"/><rect x="4" y="4" width="3.8" height="16" rx="1"/><rect x="8.8" y="6" width="3.8" height="14" rx="1"/><path d="M13.6 6.2L16.8 5.2A1 1 0 0 1 18 5.9L20.5 18.6A1 1 0 0 1 19.7 19.8L16.6 20.4A1 1 0 0 1 15.4 19.6L13 7.3A1 1 0 0 1 13.6 6.2Z"/></g>',
  [ICON_STYLUS_ONLY]:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g opacity="0.34"><path d="M16.7 9A1.35 1.35 0 0 1 19.4 9V14.6A6 6 0 0 1 13.4 20.6H11.5C9.4 20.6 7.8 19.8 6.5 18.4L3.9 15.6A1.5 1.5 0 0 1 6.1 13.6L8.6 15.2V6.8A1.35 1.35 0 0 1 11.3 6.8V10.8"/><path d="M11.3 6.8V5A1.35 1.35 0 0 1 14 5V10.8"/><path d="M14 6.6A1.35 1.35 0 0 1 16.7 6.6V11.2"/></g><path d="M3.8 3.8L20.2 20.2"/></g>',
  [WRITING_GUIDES_ICON]:
    '<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><g opacity="0.34"><path d="M4.2 9.2H19.8M4.2 14.8H19.8M9.2 4.2V19.8M14.8 4.2V19.8"/></g><rect x="3.5" y="3.5" width="17" height="17" rx="1.5"/></g>',
};

const POPOVER_GLYPHS: Record<string, readonly IconPart[]> = {
  ...SHAPE_GLYPHS,
  "align-center": [["path", { d: "M4 6H20M7 10H17M4 14H20M6 18H18" }]],
  "align-justify": [["path", { d: "M4 6H20M4 10H20M4 14H20M4 18H20" }]],
  "align-left": [["path", { d: "M4 6H20M4 10H14M4 14H20M4 18H16" }]],
  "align-right": [["path", { d: "M4 6H20M10 10H20M4 14H20M8 18H20" }]],
  "eraser-by-line": [
    ["path", { d: "M3.5 6H16.5" }],
    ["path", { d: "M3.5 11.2H11", "stroke-opacity": "0.34" }],
    ["path", { d: "M3.5 16.4H8.5" }],
    [
      "g",
      { transform: "translate(9.5 8.8) scale(0.58)", stroke: "none" },
      [
        [
          "path",
          {
            d: "M13.1 4.1A2.1 2.1 0 0 1 16.1 4.1L19.9 7.9A2.1 2.1 0 0 1 19.9 10.9L15.4 15.4L8.6 8.6Z",
            fill: "currentColor",
          },
        ],
        [
          "path",
          {
            d: "M7.5 9.7L14.3 16.5L11.3 19.5H6.8L4 16.7A2.1 2.1 0 0 1 4 13.7Z",
            fill: "currentColor",
            "fill-opacity": "0.34",
          },
        ],
      ],
    ],
  ],
  "eraser-whole-stroke": [
    [
      "g",
      { transform: "translate(5.5 0.5) scale(0.72)", stroke: "none" },
      [
        [
          "path",
          {
            d: "M13.1 4.1A2.1 2.1 0 0 1 16.1 4.1L19.9 7.9A2.1 2.1 0 0 1 19.9 10.9L15.4 15.4L8.6 8.6Z",
            fill: "currentColor",
          },
        ],
        [
          "path",
          {
            d: "M7.5 9.7L14.3 16.5L11.3 19.5H6.8L4 16.7A2.1 2.1 0 0 1 4 13.7Z",
            fill: "currentColor",
            "fill-opacity": "0.34",
          },
        ],
      ],
    ],
    [
      "path",
      { d: "M3 19.5C4.5 16.5 6 15 7.4 16.2C8.8 17.4 8 19.8 10 19.4C11.6 19.1 12.6 17.6 14 16.5" },
    ],
  ],
  "fill-none": [
    ["rect", { x: "3.5", y: "3.5", width: "17", height: "17", rx: "1.5" }],
    ["path", { d: "M6.5 17.5L17.5 6.5", "stroke-opacity": "0.38" }],
  ],
  "lasso-freehand": [
    [
      "path",
      {
        d: "M6 5.25c3.75-3 10.5-2.25 13.5 0.75s1.5 6.75-1.5 9-2.25 4.5-6 4.5-8.25-3-8.25-6.75 0-5.25 2.25-7.5z",
        fill: "currentColor",
        "fill-opacity": "0.22",
        "stroke-dasharray": "3 2.6",
      },
    ],
  ],
  "lasso-rect": [
    [
      "rect",
      {
        x: "3.5",
        y: "3.5",
        width: "17",
        height: "17",
        rx: "1.5",
        fill: "currentColor",
        "fill-opacity": "0.14",
        stroke: "none",
      },
    ],
    [
      "path",
      {
        d: "M7.2 3.5H5A1.5 1.5 0 0 0 3.5 5V7.2M3.5 10.6V13.4M3.5 16.8V19A1.5 1.5 0 0 0 5 20.5H7.2M10.6 20.5H13.4M16.8 20.5H19A1.5 1.5 0 0 0 20.5 19V16.8M20.5 13.4V10.6M20.5 7.2V5A1.5 1.5 0 0 0 19 3.5H16.8M13.4 3.5H10.6",
      },
    ],
  ],
  "line-spacing": [
    ["path", { d: "M6.5 4.5V19.5M3.8 7.2L6.5 4.5L9.2 7.2M3.8 16.8L6.5 19.5L9.2 16.8" }],
    ["path", { d: "M12 6H20M12 12H20M12 18H20" }],
  ],
  "list-bullet": [
    ["path", { d: "M10 6H20M10 12H20M10 18H20" }],
    ["circle", { cx: "5.2", cy: "6", r: "1.35", fill: "currentColor", stroke: "none" }],
    ["circle", { cx: "5.2", cy: "12", r: "1.35", fill: "currentColor", stroke: "none" }],
    ["circle", { cx: "5.2", cy: "18", r: "1.35", fill: "currentColor", stroke: "none" }],
  ],
  "list-ordered": [
    ["path", { d: "M11 6H20M11 12H20M11 18H20" }],
    [
      "g",
      { "stroke-width": "1.35" },
      [
        ["path", { d: "M4.6 4.8L5.8 4V8M4.6 8H7" }],
        ["path", { d: "M4.4 10.7C4.8 10 6.5 10 6.7 11C6.8 11.8 4.4 12.7 4.4 13.8H6.9" }],
        [
          "path",
          {
            d: "M4.5 16.4C5 15.9 6.7 15.9 6.7 16.9C6.7 17.5 6 17.8 5.4 17.8C6.1 17.8 6.8 18.2 6.8 18.9C6.8 19.8 5 19.9 4.4 19.3",
          },
        ],
      ],
    ],
  ],
  "ruler-protractor": [
    [
      "path",
      { d: "M3.5 17.5A8.5 8.5 0 0 1 20.5 17.5Z", fill: "currentColor", "fill-opacity": "0.14" },
    ],
    ["path", { d: "M12 9V11.4M6.6 11.4L8.2 13M17.4 11.4L15.8 13" }],
    ["circle", { cx: "12", cy: "17.5", r: "1.25", fill: "currentColor", stroke: "none" }],
  ],
  "ruler-square": [
    ["path", { d: "M3.8 20.2V3.8L20.2 20.2Z", fill: "currentColor", "fill-opacity": "0.14" }],
    ["path", { d: "M7.8 16.2V12.2L11.8 16.2Z" }],
  ],
  "ruler-straight": [
    [
      "g",
      { transform: "rotate(90 12 12)", stroke: "none" },
      [
        [
          "path",
          {
            d: "M7.9 3.8A1.8 1.8 0 0 1 9.7 2H14.3A1.8 1.8 0 0 1 16.1 3.8V20.2A1.8 1.8 0 0 1 14.3 22H9.7A1.8 1.8 0 0 1 7.9 20.2V17.4H11V15.8H7.9V12.8H12.2V11.2H7.9V8.2H11V6.6H7.9Z",
            fill: "currentColor",
          },
        ],
      ],
    ],
  ],
  "shape-arrow": [["path", { d: "M4.5 19.5L19.5 4.5M12.5 4.5H19.5V11.5" }]],
  "shape-auto": [
    [
      "path",
      {
        d: "M14.2 9.01A5.5 5.5 0 1 1 9.01 14.2H12.7A1.5 1.5 0 0 0 14.2 12.7Z",
        fill: "currentColor",
        "fill-opacity": "0.18",
        stroke: "none",
      },
    ],
    ["path", { d: "M14.2 9.01A5.5 5.5 0 1 1 9.01 14.2" }],
    ["rect", { x: "4", y: "4", width: "10.2", height: "10.2", rx: "1.5" }],
  ],
  "shape-line": [["path", { d: "M4.5 19.5L19.5 4.5" }]],
  "shape-roundrect": [["rect", { x: "3.5", y: "5.5", width: "17", height: "13", rx: "5" }]],
  "shape-table": [
    ["rect", { x: "3.5", y: "4.5", width: "17", height: "15", rx: "1.5" }],
    ["path", { d: "M3.5 9.5H20.5M3.5 14.5H20.5M9.2 4.5V19.5M14.8 4.5V19.5" }],
  ],
};

export function fnIconId(id: string): string {
  return Object.prototype.hasOwnProperty.call(FINE_NOTES_LUCIDE_SVGS, id) ? `fn-icon-${id}` : id;
}

export function setFineNotesIcon(el: HTMLElement, id: string): void {
  obsidianSetIcon(el, fnIconId(id));
}

/** A 24-unit drawing for the welcome notebook's saved toolbar illustration. */
export function toolbarIconMarkup(id: string): string | null {
  if (Object.prototype.hasOwnProperty.call(FINE_NOTES_LUCIDE_SVGS, id)) {
    return `<g transform="scale(0.24)">${FINE_NOTES_LUCIDE_SVGS[id]}</g>`;
  }
  return getIcon(id)?.innerHTML ?? null;
}

function drawPart(doc: Document, [tag, attrs, children]: IconPart): SVGElement {
  const element = doc.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
  for (const child of children ?? []) element.append(drawPart(doc, child));
  return element;
}

export function svgFromPack(
  key: string,
  size = 24,
  cls?: string,
  doc: Document = activeDocument,
): SVGElement | null {
  if (!Object.prototype.hasOwnProperty.call(POPOVER_GLYPHS, key)) return null;
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  for (const [name, value] of Object.entries(OUTLINE)) svg.setAttribute(name, value);
  for (const part of POPOVER_GLYPHS[key]) svg.append(drawPart(doc, part));
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("aria-hidden", "true");
  if (cls) svg.setAttribute("class", cls);
  return svg;
}

export function registerFineNotesIcons(): void {
  if (typeof addIcon !== "function") return;
  for (const [id, svg] of Object.entries(FINE_NOTES_LUCIDE_SVGS)) {
    addIcon(`fn-icon-${id}`, svg);
  }
  for (const [id, svg] of Object.entries(FINE_NOTES_CUSTOM_SVGS)) {
    addIcon(id, svg);
  }
}

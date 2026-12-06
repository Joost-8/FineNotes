/**
 * Whole-box text style (0.5): what the Text tool's options pill edits, what a
 * new box is created with, and the rule for storing it on a box.
 *
 * The storage rule is contracts/api.md §3 and §6: an optional style key holds
 * a real, non-default value or it is **absent**. `false`, `"left"`, `"sans"`,
 * the default line height and "no fill" are all spelled by deleting the key,
 * so a box styled back to the default is identical to one never styled, and a
 * box written before 0.5 needs no migration.
 *
 * Styles are whole-box for now. Per-word formatting would keep this type as
 * the box's base style and add styled runs over it; see text-commands.ts.
 *
 * Pure: no DOM, no Obsidian.
 */

import {
  TEXT_ALIGNS,
  TEXT_FONTS,
  TEXT_FONT_STACKS,
  type TextAlign,
  type TextBorder,
  type TextFont,
} from "./document";
import { cleanFamily, familyStack } from "./text-family";
import { standInFaceOf } from "./font-catalogue";
import { t } from "../i18n/translate";

/** Line height of a box with no `lineHeight`, as a multiple of its font size (§6). */
export const DEFAULT_LINE_HEIGHT = 1.25;
export const MIN_LINE_HEIGHT = 0.8;
export const MAX_LINE_HEIGHT = 3;

/**
 * Smallest font size a box keeps. `serialize.ts` raises anything smaller to
 * this on load, so offering a smaller size would change on the next open.
 */
export const MIN_TEXT_SIZE = 12;

/**
 * Narrowest a box that does not fit its text keeps: `serialize.ts` widens
 * anything narrower to this on load, so an importer must not write one.
 */
export const MIN_TEXT_BOX_WIDTH = 80;
/** The loader raises a fixed height to this (`normalizeTextBox`). */
export const MIN_TEXT_BOX_HEIGHT = 24;
export const MAX_TEXT_SIZE = 400;

/** The size dropdown. 22 is the size every box was created at before 0.5. */
export const TEXT_SIZES: readonly number[] = [
  12, 14, 16, 18, 20, 22, 24, 28, 32, 36, 48, 64, 72, 96,
];

/** Line spacing choices. 1.25 is the default, and is stored as no key at all. */
export const LINE_HEIGHTS: readonly number[] = [1, 1.15, DEFAULT_LINE_HEIGHT, 1.5, 2];

/**
 * Box fills: soft, light tints any ink colour reads on. Hex only, because the
 * value reaches a style attribute (contracts/api.md §6).
 */
export const TEXT_FILLS: readonly string[] = [
  "#fff3b0",
  "#ffe0c2",
  "#ffd6de",
  "#d6ecff",
  "#d8f5dd",
  "#e8defc",
  "#ececec",
];

/**
 * Border widths the menu offers, page px. Each is inside the loader's range
 * ({@link MAX_BORDER_WIDTH}), so a box reopens with the width it was given.
 */
export const TEXT_BORDER_WIDTHS: ReadonlyArray<{ label: string; width: number }> = [
  {
    get label() {
      return t("surface.border.thin");
    },
    width: 1,
  },
  {
    get label() {
      return t("surface.border.medium");
    },
    width: 2,
  },
  {
    get label() {
      return t("surface.border.thick");
    },
    width: 4,
  },
];

/** Widest border a box keeps, page px; a wider stored one is dropped as corrupt. */
export const MAX_BORDER_WIDTH = 50;

/** The radius the menu's "Rounded corners" sets, page px. */
export const TEXT_CORNER_RADIUS = 12;

/** Largest corner radius a box keeps, page px; a larger stored one is dropped as corrupt. */
export const MAX_CORNER_RADIUS = 500;

/** Menu names for the typefaces, shown in their own face. */
export const TEXT_FONT_LABELS: Readonly<Record<TextFont, string>> = {
  get sans() {
    return t("surface.textFont.sans");
  },
  get serif() {
    return t("surface.textFont.serif");
  },
  times: "Times",
  get mono() {
    return t("surface.textFont.mono");
  },
  verdana: "Verdana",
  trebuchet: "Trebuchet",
};

export const TEXT_ALIGN_LABELS: Readonly<Record<TextAlign, string>> = {
  get left() {
    return t("surface.textAlign.left");
  },
  get center() {
    return t("surface.textAlign.center");
  },
  get right() {
    return t("surface.textAlign.right");
  },
  get justify() {
    return t("surface.textAlign.justify");
  },
};

/** Everything a text box's look is made of: the 0.5 style keys plus colour and size. */
export interface TextStyle {
  color: string;
  fontSize: number;
  font?: TextFont;
  /** A family by name, over `font` where the device has it (`text-family.ts`). */
  family?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  align?: TextAlign;
  lineHeight?: number;
  fill?: string;
  border?: TextBorder;
  radius?: number;
  padding?: number;
  caps?: true;
  /** The text is Markdown, drawn formatted at rest (discussion #107). */
  markdown?: true;
}

/**
 * A change to some of a style's keys. A default value — `false`, `"left"`,
 * `"sans"`, {@link DEFAULT_LINE_HEIGHT}, or `null` for the fill — removes the
 * key. An invalid value is ignored, never clamped onto a valid neighbour.
 */
export interface TextStylePatch {
  color?: string;
  fontSize?: number;
  font?: TextFont;
  /** A family by name (`cleanFamily`); `null` goes back to `font` alone. */
  family?: string | null;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  align?: TextAlign;
  lineHeight?: number;
  fill?: string | null;
  /**
   * The border's width; `null` removes the border. Given to a box with no
   * border, the border takes `borderColor`, else the text colour.
   */
  borderWidth?: number | null;
  /** The border's colour. Given to a box with no border, it adds a thin one. */
  borderColor?: string;
  /** Corner radius, page px; `null` squares the corners. */
  radius?: number | null;
  /** Extra room round the text, page px; `null` or 0 takes it away. */
  padding?: number | null;
  /** Show the text in capitals. */
  caps?: boolean;
  /** Read the text as Markdown. */
  markdown?: boolean;
}

/** The style a Text tool starts with, and "Reset to default" returns to. */
export const DEFAULT_TEXT_STYLE: Readonly<TextStyle> = { color: "#1a1a1a", fontSize: 22 };

const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/** `#rgb`, `#rgba`, `#rrggbb` or `#rrggbbaa` — the only colours a patch accepts. */
export function isHexColor(value: unknown): value is string {
  return typeof value === "string" && HEX_COLOR.test(value);
}

/**
 * A text size to one decimal, inside the sizes the loader keeps: what a
 * lasso resize or the size slider stores, so the size menu never shows a
 * long tail of digits.
 */
export function roundTextSize(size: number): number {
  return Math.min(MAX_TEXT_SIZE, Math.max(MIN_TEXT_SIZE, Math.round(size * 10) / 10));
}

/** The size slider's positions, end to end. */
export const SIZE_SLIDER_STEPS = 1000;

/**
 * The text size at slider position `t` (0 to {@link SIZE_SLIDER_STEPS}):
 * logarithmic from the smallest size to the largest, so each part of the
 * slider changes the size by the same proportion and the small sizes, where
 * most text is, get room. To one decimal.
 */
export function sizeAtSlider(t: number): number {
  const f = Math.min(1, Math.max(0, t / SIZE_SLIDER_STEPS));
  return roundTextSize(MIN_TEXT_SIZE * (MAX_TEXT_SIZE / MIN_TEXT_SIZE) ** f);
}

/** The slider position that shows `size` (the inverse of {@link sizeAtSlider}). */
export function sliderAtSize(size: number): number {
  const s = Math.min(MAX_TEXT_SIZE, Math.max(MIN_TEXT_SIZE, size));
  return Math.round(
    (Math.log(s / MIN_TEXT_SIZE) / Math.log(MAX_TEXT_SIZE / MIN_TEXT_SIZE)) * SIZE_SLIDER_STEPS,
  );
}

function isTextSize(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= MIN_TEXT_SIZE &&
    value <= MAX_TEXT_SIZE
  );
}

function isLineHeight(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= MIN_LINE_HEIGHT &&
    value <= MAX_LINE_HEIGHT
  );
}

/** A border width the loader keeps: finite, above 0, at most {@link MAX_BORDER_WIDTH}. */
export function isBorderWidth(value: unknown): value is number {
  return (
    typeof value === "number" && Number.isFinite(value) && value > 0 && value <= MAX_BORDER_WIDTH
  );
}

/** A corner radius the loader keeps: finite, above 0, at most {@link MAX_CORNER_RADIUS}. */
export function isCornerRadius(value: unknown): value is number {
  return (
    typeof value === "number" && Number.isFinite(value) && value > 0 && value <= MAX_CORNER_RADIUS
  );
}

/**
 * A stored border, or `undefined` when it is not one: a width out of range or
 * a colour that is not hex drops the whole border rather than inventing half
 * of it.
 */
export function normalizeBorder(raw: unknown): TextBorder | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const { width, color } = raw as Record<string, unknown>;
  return isBorderWidth(width) && isHexColor(color) ? { width, color } : undefined;
}

/** A flag is stored as `true` or not at all. */
function setFlag(
  target: TextStyle,
  key: "bold" | "italic" | "underline" | "strike",
  value: boolean | undefined,
): void {
  if (value === true) target[key] = true;
  else if (value === false) delete target[key];
}

/**
 * Apply `patch` to `target` in place — a style, or a `TextBoxElement`, which
 * carries the same keys. Defaults delete their key; invalid values are ignored.
 */
export function applyTextStyle(target: TextStyle, patch: TextStylePatch): void {
  if (isHexColor(patch.color)) target.color = patch.color;
  if (isTextSize(patch.fontSize)) target.fontSize = patch.fontSize;
  if (patch.font !== undefined && TEXT_FONTS.includes(patch.font)) {
    if (patch.font === "sans") delete target.font;
    else target.font = patch.font;
  }
  if (patch.family === null) delete target.family;
  else {
    const family = cleanFamily(patch.family);
    if (family !== undefined) target.family = family;
  }
  setFlag(target, "bold", patch.bold);
  setFlag(target, "italic", patch.italic);
  setFlag(target, "underline", patch.underline);
  setFlag(target, "strike", patch.strike);
  if (patch.align !== undefined && TEXT_ALIGNS.includes(patch.align)) {
    if (patch.align === "left") delete target.align;
    else target.align = patch.align;
  }
  if (isLineHeight(patch.lineHeight)) {
    if (Math.abs(patch.lineHeight - DEFAULT_LINE_HEIGHT) < 1e-9) delete target.lineHeight;
    else target.lineHeight = patch.lineHeight;
  }
  if (patch.fill === null) delete target.fill;
  else if (isHexColor(patch.fill)) target.fill = patch.fill;
  applyBorder(target, patch);
  if (patch.radius === null) delete target.radius;
  else if (isCornerRadius(patch.radius)) target.radius = patch.radius;
  if (patch.padding === null || patch.padding === 0) delete target.padding;
  else if (isTextPadding(patch.padding)) target.padding = patch.padding;
  if (patch.caps === true) target.caps = true;
  else if (patch.caps === false) delete target.caps;
  if (patch.markdown === true) target.markdown = true;
  else if (patch.markdown === false) delete target.markdown;
}

/**
 * Named text styles, GoodNotes' "one default" grown into a set: each is a
 * patch of font, size, weight, case and spacing, leaving the colour and the
 * box (fill, border) as they are. Picked from the Text tool's Style menu.
 */
export interface TextPreset {
  id: string;
  name: string;
  patch: TextStylePatch;
}

export const TEXT_PRESETS: readonly TextPreset[] = [
  {
    id: "title",
    get name() {
      return t("surface.textPreset.title");
    },
    patch: {
      font: "serif",
      family: null,
      fontSize: 44,
      bold: true,
      italic: false,
      caps: false,
      markdown: false,
      lineHeight: 1.15,
    },
  },
  {
    id: "heading",
    get name() {
      return t("surface.textPreset.heading");
    },
    patch: {
      font: "sans",
      family: null,
      fontSize: 30,
      bold: true,
      italic: false,
      caps: false,
      markdown: false,
      lineHeight: 1.15,
    },
  },
  {
    id: "subheading",
    get name() {
      return t("surface.textPreset.subheading");
    },
    patch: {
      font: "sans",
      family: null,
      fontSize: 22,
      bold: true,
      italic: false,
      caps: false,
      markdown: false,
      lineHeight: 1.25,
    },
  },
  {
    id: "body",
    get name() {
      return t("surface.textPreset.body");
    },
    patch: {
      font: "sans",
      family: null,
      fontSize: 18,
      bold: false,
      italic: false,
      caps: false,
      markdown: false,
      lineHeight: DEFAULT_LINE_HEIGHT,
    },
  },
  {
    id: "caption",
    get name() {
      return t("surface.textPreset.caption");
    },
    patch: {
      font: "sans",
      family: null,
      fontSize: 14,
      bold: false,
      italic: true,
      caps: false,
      markdown: false,
      lineHeight: 1.25,
    },
  },
  {
    id: "label",
    get name() {
      return t("surface.textPreset.label");
    },
    patch: {
      font: "sans",
      family: null,
      fontSize: 12,
      bold: true,
      italic: false,
      caps: true,
      markdown: false,
      lineHeight: 1.25,
    },
  },
  {
    // Markdown mode (discussion #107) as a style of its own: Body's look,
    // the text read as Markdown. Raw while typed, formatted once let go.
    id: "markdown",
    get name() {
      return t("surface.textPreset.markdown");
    },
    patch: {
      font: "sans",
      family: null,
      fontSize: 18,
      bold: false,
      italic: false,
      caps: false,
      markdown: true,
      lineHeight: DEFAULT_LINE_HEIGHT,
    },
  },
];

/**
 * The preset a style matches (font, size, weight, slant and case all equal),
 * if any. A Markdown box is "Markdown" whatever its look: the mode is what
 * the name tells.
 */
export function presetOf(style: TextStyle): TextPreset | undefined {
  if (style.markdown === true) return TEXT_PRESETS.find((preset) => preset.id === "markdown");
  return TEXT_PRESETS.find((preset) => !changesTextStyle(style, preset.patch));
}

/** The most padding a box keeps, page px. */
export const MAX_TEXT_PADDING = 120;

/** The padding choices the Text tool offers, page px (0 is none). */
export const TEXT_PADDINGS: ReadonlyArray<{ label: string; padding: number }> = [
  {
    get label() {
      return t("surface.padding.none");
    },
    padding: 0,
  },
  {
    get label() {
      return t("surface.padding.small");
    },
    padding: 4,
  },
  {
    get label() {
      return t("surface.padding.medium");
    },
    padding: 10,
  },
  {
    get label() {
      return t("surface.padding.large");
    },
    padding: 18,
  },
];

/** The border widths the Text tool offers, page px, past the thin ones. */
export const TEXT_BORDER_CHOICES: readonly number[] = [1, 2, 4, 8, 16];

/** The corner radii the Text tool offers, page px (0 is square). */
export const TEXT_CORNER_CHOICES: ReadonlyArray<{ label: string; radius: number }> = [
  {
    get label() {
      return t("surface.corner.square");
    },
    radius: 0,
  },
  {
    get label() {
      return t("surface.corner.small");
    },
    radius: 6,
  },
  {
    get label() {
      return t("surface.corner.medium");
    },
    radius: 12,
  },
  {
    get label() {
      return t("surface.corner.large");
    },
    radius: 24,
  },
];

/** A padding the loader keeps: finite, above 0, at most {@link MAX_TEXT_PADDING}. */
export function isTextPadding(value: unknown): value is number {
  return (
    typeof value === "number" && Number.isFinite(value) && value > 0 && value <= MAX_TEXT_PADDING
  );
}

/** A box's text as it is shown: in capitals when the box says so. */
export function shownCase(text: string, style: Pick<TextStyle, "caps">): string {
  return style.caps === true ? text.toUpperCase() : text;
}

function applyBorder(target: TextStyle, patch: TextStylePatch): void {
  if (patch.borderWidth === null) {
    delete target.border;
    return;
  }
  const width = isBorderWidth(patch.borderWidth) ? patch.borderWidth : undefined;
  const color = isHexColor(patch.borderColor) ? patch.borderColor : undefined;
  if (width === undefined && color === undefined) return;
  // A new object every time: an undo snapshot may hold the old one.
  target.border = {
    width: width ?? target.border?.width ?? TEXT_BORDER_WIDTHS[0].width,
    color: color ?? target.border?.color ?? target.color,
  };
}

/** Just the style of a box (or of any style), absent keys left absent. */
export function textStyleOf(source: TextStyle): TextStyle {
  const style: TextStyle = { color: source.color, fontSize: source.fontSize };
  if (source.font !== undefined) style.font = source.font;
  if (source.family !== undefined) style.family = source.family;
  if (source.bold === true) style.bold = true;
  if (source.italic === true) style.italic = true;
  if (source.underline === true) style.underline = true;
  if (source.strike === true) style.strike = true;
  if (source.align !== undefined) style.align = source.align;
  if (source.lineHeight !== undefined) style.lineHeight = source.lineHeight;
  if (source.fill !== undefined) style.fill = source.fill;
  if (source.border !== undefined) style.border = { ...source.border };
  if (source.radius !== undefined) style.radius = source.radius;
  if (source.padding !== undefined) style.padding = source.padding;
  if (source.caps === true) style.caps = true;
  if (source.markdown === true) style.markdown = true;
  return style;
}

/** A copy of `style` with `patch` applied. */
export function withTextStyle(style: TextStyle, patch: TextStylePatch): TextStyle {
  const next = textStyleOf(style);
  applyTextStyle(next, patch);
  return next;
}

/** A stable fingerprint of a style: equal looks, equal keys. */
export function textStyleKey(style: TextStyle): string {
  const s = textStyleOf(style);
  return [
    s.color,
    s.fontSize,
    s.font ?? "sans",
    s.family ?? "",
    s.bold ? "b" : "",
    s.italic ? "i" : "",
    s.underline ? "u" : "",
    s.strike ? "s" : "",
    s.align ?? "left",
    s.lineHeight ?? DEFAULT_LINE_HEIGHT,
    s.fill ?? "",
    s.border ? `${s.border.width}/${s.border.color}` : "",
    s.radius ?? 0,
    s.padding ?? 0,
    s.caps ? "C" : "",
    s.markdown ? "M" : "",
  ].join("|");
}

/** Whether applying `patch` to `style` would change how it looks. */
export function changesTextStyle(style: TextStyle, patch: TextStylePatch): boolean {
  return textStyleKey(style) !== textStyleKey(withTextStyle(style, patch));
}

/** The patch that takes any style back to {@link DEFAULT_TEXT_STYLE}. */
export function resetTextStylePatch(): TextStylePatch {
  return {
    color: DEFAULT_TEXT_STYLE.color,
    fontSize: DEFAULT_TEXT_STYLE.fontSize,
    font: "sans",
    family: null,
    bold: false,
    italic: false,
    underline: false,
    strike: false,
    align: "left",
    lineHeight: DEFAULT_LINE_HEIGHT,
    fill: null,
    borderWidth: null,
    radius: null,
    padding: null,
    caps: false,
  };
}

/**
 * A style read back from plugin settings, which a user or a sync conflict
 * may have edited: anything malformed falls back to the default.
 */
export function sanitizeTextStyle(raw: unknown): TextStyle {
  const style: TextStyle = { ...DEFAULT_TEXT_STYLE };
  if (typeof raw !== "object" || raw === null) return style;
  const r = raw as Record<string, unknown>;
  applyTextStyle(style, {
    color: typeof r.color === "string" ? r.color : undefined,
    fontSize: typeof r.fontSize === "number" ? r.fontSize : undefined,
    font: typeof r.font === "string" ? (r.font as TextFont) : undefined,
    family: typeof r.family === "string" ? r.family : undefined,
    bold: r.bold === true ? true : undefined,
    italic: r.italic === true ? true : undefined,
    underline: r.underline === true ? true : undefined,
    strike: r.strike === true ? true : undefined,
    align: typeof r.align === "string" ? (r.align as TextAlign) : undefined,
    lineHeight: typeof r.lineHeight === "number" ? r.lineHeight : undefined,
    fill: typeof r.fill === "string" ? r.fill : undefined,
    radius: typeof r.radius === "number" ? r.radius : undefined,
    padding: typeof r.padding === "number" ? r.padding : undefined,
    caps: r.caps === true ? true : undefined,
    markdown: r.markdown === true ? true : undefined,
  });
  const border = normalizeBorder(r.border);
  if (border) style.border = border;
  return style;
}

/** A style's line height as a multiple of its font size. */
export function lineHeightOf(style: Pick<TextStyle, "lineHeight">): number {
  return isLineHeight(style.lineHeight) ? style.lineHeight : DEFAULT_LINE_HEIGHT;
}

/** The typeface a style names, `"sans"` when absent or unknown. */
export function fontOf(style: Pick<TextStyle, "font">): TextFont {
  const font = style.font;
  return font !== undefined && TEXT_FONTS.includes(font) ? font : "sans";
}

/**
 * CSS / canvas font-family list for a style: its `family`, if it names one,
 * then the stand-in FineNotes can fetch for that family (font-catalogue.ts;
 * skipped by the browser until it is loaded), then its typeface's. A real
 * family list, never `var(--…)`: canvas string properties do not resolve
 * CSS variables.
 */
export function fontFamilyOf(style: Pick<TextStyle, "font" | "family">): string {
  const typeface = TEXT_FONT_STACKS[fontOf(style)];
  const standIn = standInFaceOf(style.family);
  return familyStack(style.family, standIn ? `"${standIn}", ${typeface}` : typeface);
}

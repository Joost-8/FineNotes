/**
 * The colour picker every colour choice opens: pen, highlighter, shapes,
 * text, a text box's fill, and the lasso's recolour. A grid of common
 * colours, the recent custom ones, and a custom colour picked as Notability
 * does: a saturation-by-brightness square, a hue slider, the hex value and a
 * button that adds it.
 *
 * Nothing in it takes focus. The text popovers are used while a text box is
 * being edited, and a focusable slider or field would blur the box: the edit
 * would end, the keyboard drop, and the colour land on the next new box
 * instead of this one. So the square and the slider are drawn and driven by
 * pointer events, every press cancels its default, and the hex value is
 * shown, not typed.
 *
 * The eyedropper button hands the pick to the host (`onEyedropper`), which
 * arms the page's eyedropper (`./eyedropper`): iPad WebKit has no
 * EyeDropper API, so the page samples itself. It is a button like the
 * others, so it takes no focus either.
 */

import { setIcon } from "obsidian";

import { t } from "../i18n/translate";
import {
  COMMON_COLORS,
  type Hsv,
  type Rgb,
  contrastMark,
  hexToRgb,
  hsvToRgb,
  parseCssRgb,
  parseHexColor,
  rgbToHex,
  rgbToHsv,
  sameColor,
  swatchRim,
} from "../model/colors";

export interface ColorPickerOptions {
  /** The colour chosen now; `null` for none (a box without fill). */
  current: string | null;
  /** Offer "none" first (a text box's fill). */
  allowNone?: boolean;
  /** Colours to offer after the common ones (e.g. soft fills, the user's own palette). */
  extra?: readonly string[];
  /** Recent custom colours, newest first. */
  recent: readonly string[];
  /** The notebook's palette: a row of its own above the common colours. */
  notebook?: readonly string[];
  /** A swatch or "none" was tapped. */
  onPick: (color: string | null) => void;
  /** A custom colour was chosen with its add button. The host records it as recent. */
  onCustom: (color: string) => void;
  /** Open the custom colour at once. */
  customOpen?: boolean;
  /** How a button is activated; a `click` listener unless the host says otherwise. */
  tap?: TapBinder;
  /**
   * Pick a colour from the page instead. Offered (an eyedropper button)
   * only when the host can: it arms the page and reports the colour itself.
   */
  onEyedropper?: () => void;
  /**
   * Take the colour the picker opened from out of its row (the pen's), as
   * GoodNotes' picker can. Offered only when the host passes it.
   */
  onDelete?: () => void;
  /**
   * How the page shows ink of a colour (on dark pages, `shownColor`). The
   * swatches are drawn so; what is picked is still the true colour.
   */
  shown?: (color: string) => string;
}

/**
 * Wire `run` to a button being activated. Over the page a Pencil tap never
 * becomes a `click` (the surface cancels its touches), so a picker placed
 * there is handed the host's pointer-driven binder instead.
 */
export type TapBinder = (button: HTMLElement, run: () => void) => void;

const clickTap: TapBinder = (button, run) => button.addEventListener("click", run);

/** The four dots on the "back to the common colours" button, as Notability's. */
const PRESET_DOTS = ["#fcc419", "#fa5252", "#40c057", "#228be6"] as const;

/** Fill `body` with the picker. */
export function renderColorPicker(body: HTMLElement, options: ColorPickerOptions): void {
  body.addClass("goodobsidian-color-picker");
  noFocus(body);

  const tap = options.tap ?? clickTap;
  const shown = options.shown ?? ((color: string) => color);
  // Everything the custom colour replaces while it shows.
  const presets: HTMLElement[] = [];
  const offered: string[] = [];
  const notebook = (options.notebook ?? []).flatMap((c) => parseHexColor(c) ?? []);
  if (notebook.length > 0) {
    presets.push(
      body.createDiv({ cls: "goodobsidian-popover-label", text: t("toolbar.color.thisNotebook") }),
    );
    const row = body.createDiv({ cls: "goodobsidian-color-grid is-notebook" });
    presets.push(row);
    for (const hex of notebook) {
      if (offered.includes(hex)) continue;
      offered.push(hex);
      swatch(row, hex, shown(hex), sameColor(hex, options.current), tap, () => options.onPick(hex));
    }
  }
  // Row 1: 7 neutrals ordered dark-to-light, followed by 3 full rows of 7 chromatic hues.
  const neutrals = body.createDiv({ cls: "goodobsidian-color-grid" });
  presets.push(neutrals);
  if (options.allowNone) {
    const none = swatch(neutrals, null, null, options.current === null, tap, () =>
      options.onPick(null),
    );
    none.addClass("is-none");
    none.setAttribute("aria-label", t("toolbar.color.none"));
    none.setAttribute("title", t("toolbar.color.none"));
  }
  const neutralRow = options.allowNone
    ? ["#000000", "#1a1a1a", "#495057", "#868e96", "#ced4da", "#ffffff"]
    : ["#000000", "#1a1a1a", "#495057", "#6c757d", "#868e96", "#ced4da", "#ffffff"];
  for (const color of neutralRow) {
    const hex = parseHexColor(color);
    if (!hex || offered.includes(hex)) continue;
    offered.push(hex);
    swatch(neutrals, hex, shown(hex), sameColor(hex, options.current), tap, () => options.onPick(hex));
  }
  const grid = body.createDiv({ cls: "goodobsidian-color-grid" });
  presets.push(grid);
  for (const color of COMMON_COLORS.slice(5)) {
    const hex = parseHexColor(color);
    if (!hex || offered.includes(hex)) continue;
    offered.push(hex);
    swatch(grid, hex, shown(hex), sameColor(hex, options.current), tap, () => options.onPick(hex));
  }

  const extras = (options.extra ?? []).flatMap((c) => parseHexColor(c) ?? []);
  const recent = [...extras, ...options.recent].filter(
    (c, i, all) => !offered.includes(c) && all.indexOf(c) === i,
  );
  if (recent.length > 0) {
    presets.push(
      body.createDiv({ cls: "goodobsidian-popover-label", text: t("toolbar.color.recent") }),
    );
    const row = body.createDiv({ cls: "goodobsidian-color-grid is-recent" });
    presets.push(row);
    for (const color of recent) {
      swatch(row, color, shown(color), sameColor(color, options.current), tap, () =>
        options.onPick(color),
      );
    }
  }

  const foot = body.createDiv({ cls: "goodobsidian-color-picker-foot" });
  presets.push(foot);
  const toggle = foot.createEl("button", {
    cls: "goodobsidian-color-custom-toggle clickable-icon",
    text: t("toolbar.color.customLink"),
  });
  if (options.onEyedropper) eyedropperButton(foot, tap, options.onEyedropper);
  if (options.onDelete) {
    // A word, not a symbol: it removes something (CLAUDE.md, "show more by showing less").
    const remove = foot.createEl("button", {
      cls: "goodobsidian-color-delete clickable-icon",
      text: t("common.delete"),
      attr: { "aria-label": t("toolbar.color.deleteFromRow") },
    });
    tap(remove, options.onDelete);
  }
  const mixer = body.createDiv();
  const open = (custom: boolean): void => {
    body.toggleClass("is-custom", custom);
    for (const el of presets) el.toggleClass("is-hidden", custom);
    mixer.toggleClass("is-hidden", !custom);
  };
  tap(toggle, () => open(true));
  renderColorMixer(
    mixer,
    options.current,
    options.onCustom,
    tap,
    () => open(false),
    options.onEyedropper,
  );
  open(options.customOpen === true);
  // Dark pages draw ink in another shade than the one picked: said once, where
  // a colour is chosen, so the shade on the page is no surprise (FineNotes#186).
  if (options.shown !== undefined && offered.some((c) => !sameColor(shown(c), c))) {
    const note = body.createDiv({ cls: "goodobsidian-color-note" });
    setIcon(note.createSpan({ cls: "goodobsidian-color-note-icon" }), "moon");
    note.createSpan({ text: t("notebooks.features.darkShade") });
  }
}

/**
 * The custom colour on its own, starting at `initial`: its title (and, with
 * `onBack`, a button back to the common colours), the saturation-by-
 * brightness square, the hue slider, the hex value, and a button showing the
 * colour that hands it to `onUse`. With `onEyedropper`, an eyedropper in
 * the title row picks from the page instead.
 */
export function renderColorMixer(
  mixer: HTMLElement,
  initial: string | null,
  onUse: (color: string) => void,
  tap: TapBinder = clickTap,
  onBack?: () => void,
  onEyedropper?: () => void,
): void {
  mixer.addClass("goodobsidian-color-mixer");
  noFocus(mixer);
  // Kept as hue, saturation and value, not re-read from the hex: dragging
  // to white or black must not lose the hue.
  const hsv: Hsv = rgbToHsv(hexToRgb(initial ?? "") ?? { r: 0, g: 0, b: 0 });

  const head = mixer.createDiv({ cls: "goodobsidian-color-mixer-head" });
  head.createDiv({ cls: "goodobsidian-popover-title", text: t("toolbar.color.custom") });
  if (onEyedropper) eyedropperButton(head, tap, onEyedropper);
  if (onBack) {
    const back = head.createEl("button", {
      cls: "goodobsidian-color-presets clickable-icon",
      attr: { "aria-label": t("toolbar.color.common"), title: t("toolbar.color.common") },
    });
    // The dots are colours, not chrome: values, like a swatch's.
    for (const dot of PRESET_DOTS) {
      back.createSpan({ cls: "goodobsidian-color-presets-dot" }).setCssStyles({ background: dot });
    }
    tap(back, onBack);
  }

  const square = mixer.createDiv({ cls: "goodobsidian-color-sv" });
  square.setAttribute("role", "slider");
  square.setAttribute("aria-label", t("toolbar.color.saturationBrightness"));
  const handle = square.createDiv({ cls: "goodobsidian-color-sv-handle" });
  drag(square, (x, y) => {
    hsv.s = x;
    hsv.v = 1 - y;
    sync();
  });

  const hueRow = mixer.createDiv({ cls: "goodobsidian-color-channel is-hue" });
  const hueTrack = hueRow.createDiv({ cls: "goodobsidian-color-track goodobsidian-color-hue" });
  hueTrack.setAttribute("role", "slider");
  hueTrack.setAttribute("aria-label", t("toolbar.color.hue"));
  hueTrack.setAttribute("aria-valuemin", "0");
  hueTrack.setAttribute("aria-valuemax", "360");
  const hueThumb = hueTrack.createDiv({ cls: "goodobsidian-color-thumb" });
  const hueDot = hueThumb.createSpan({ cls: "goodobsidian-color-thumb-dot" });
  drag(hueTrack, (x) => {
    // 360° is red again: keep the far end on magenta-red, not a jump to 0.
    hsv.h = Math.min(359.9, x * 360);
    sync();
  });

  const foot = mixer.createDiv({ cls: "goodobsidian-color-mixer-foot" });
  const field = foot.createDiv({ cls: "goodobsidian-color-hexfield" });
  field.createSpan({ text: "#" });
  const hexLabel = field.createSpan({ cls: "goodobsidian-color-hex" });
  const use = foot.createEl("button", {
    cls: "goodobsidian-color-use clickable-icon",
    attr: { "aria-label": t("toolbar.color.use"), title: t("toolbar.color.use") },
  });
  const preview = use.createSpan({ cls: "goodobsidian-color-preview" });
  setIcon(use, "circle-plus");
  // setIcon replaces the button's content; the preview goes back under the icon.
  use.prepend(preview);

  const sync = (): void => {
    const hex = rgbToHex(hsvToRgb(hsv));
    const hue = Math.round(hsv.h);
    square.setCssProps({ "--gob-hue": String(hue) });
    handle.setCssStyles({ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%` });
    square.setAttribute(
      "aria-valuetext",
      t("toolbar.color.saturationBrightnessValue", {
        saturation: Math.round(hsv.s * 100),
        brightness: Math.round(hsv.v * 100),
      }),
    );
    hueThumb.setCssStyles({ left: `${(hsv.h / 360) * 100}%` });
    hueTrack.setAttribute("aria-valuenow", String(hue));
    // The thumb holds the pure hue; the preview is the colour itself.
    hueDot.setCssStyles({ background: rgbToHex(hsvToRgb({ h: hsv.h, s: 1, v: 1 })) });
    preview.setCssStyles({ background: hex });
    // The "+" over it, dark or white, whichever reads on the colour.
    use.setCssStyles({ color: contrastMark(hex) });
    hexLabel.setText(hex.slice(1).toUpperCase());
  };
  tap(use, () => onUse(rgbToHex(hsvToRgb(hsv))));
  sync();
}

/**
 * Report where on `area` the pointer is, as fractions (0–1) across and
 * down, from press to release. The press cancels its default, so nothing
 * takes focus.
 */
function drag(area: HTMLElement, onValue: (x: number, y: number) => void): void {
  let active: number | null = null;
  const report = (event: PointerEvent): void => {
    const box = area.getBoundingClientRect();
    if (box.width <= 0) return;
    const x = Math.max(0, Math.min(1, (event.clientX - box.left) / box.width));
    const y = box.height > 0 ? Math.max(0, Math.min(1, (event.clientY - box.top) / box.height)) : 0;
    onValue(x, y);
  };
  area.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    active = event.pointerId;
    try {
      area.setPointerCapture(event.pointerId);
    } catch {
      // A synthetic pointer cannot be captured; moves still arrive while over the area.
    }
    report(event);
  });
  area.addEventListener("pointermove", (event) => {
    if (event.pointerId === active) report(event);
  });
  const end = (event: PointerEvent): void => {
    if (event.pointerId === active) active = null;
  };
  area.addEventListener("pointerup", end);
  area.addEventListener("pointercancel", end);
}

/** The eyedropper: hands the pick to the page (see the file comment). */
function eyedropperButton(parent: HTMLElement, tap: TapBinder, run: () => void): HTMLElement {
  const button = parent.createEl("button", {
    cls: "goodobsidian-color-eyedropper clickable-icon",
    attr: {
      "aria-label": t("toolbar.color.pickFromPage"),
      title: t("toolbar.color.pickFromPage"),
    },
  });
  setIcon(button, "pipette");
  tap(button, run);
  return button;
}

/** A round swatch of `color`, drawn in `shown`; `null` is "none", drawn crossed out. */
function swatch(
  parent: HTMLElement,
  color: string | null,
  shown: string | null,
  active: boolean,
  tap: TapBinder,
  onPick: () => void,
): HTMLButtonElement {
  const button = parent.createEl("button", { cls: "goodobsidian-color-swatch clickable-icon" });
  const disc = button.createSpan({ cls: "goodobsidian-color-disc" });
  // The disc *is* the colour: a value, not chrome.
  if (shown) disc.setCssStyles({ background: shown });
  if (color) {
    button.setAttribute("aria-label", color);
    button.setAttribute("title", color.toUpperCase());
  }
  button.toggleClass("is-active", active);
  button.setAttribute("aria-pressed", String(active));
  if (active && color) {
    disc.setCssStyles({ color: contrastMark(shown ?? color) });
    setIcon(disc, "check");
  }
  applySwatchRim(button, shown, parent);
  tap(button, onPick);
  return button;
}

/** Menu backgrounds read in this task, per surface: one render reads each once. */
const surfaceBackgrounds = new WeakMap<HTMLElement, Rgb | null>();

function surfaceBackground(el: HTMLElement, surface: HTMLElement | null): Rgb | null {
  const key = surface ?? el.parentElement;
  if (!key) return null;
  if (surfaceBackgrounds.has(key)) return surfaceBackgrounds.get(key) ?? null;
  const doc = el.ownerDocument;
  const win = doc.defaultView;
  let bg: Rgb | null = null;
  if (win) {
    let node: HTMLElement | null = key;
    while (node && node !== doc.documentElement) {
      const parsed = parseCssRgb(win.getComputedStyle(node).backgroundColor);
      if (parsed && parsed.a >= 0.25) {
        bg = parsed;
        break;
      }
      node = node.parentElement;
    }
  }
  surfaceBackgrounds.set(key, bg);
  // A render is synchronous: the next one (a theme change) reads afresh.
  queueMicrotask(() => surfaceBackgrounds.delete(key));
  return bg;
}

/**
 * Inspect the computed background of the menu/pill `surface` sits inside and
 * add `.is-rim-light` or `.is-rim-dark` to `el` when `color` blends into it.
 */
export function applySwatchRim(
  el: HTMLElement,
  color: string | null,
  surface?: HTMLElement | null,
): void {
  el.removeClass("is-rim-light");
  el.removeClass("is-rim-dark");
  if (!color) return;
  let bg = surfaceBackground(el, surface ?? null);
  if (!bg) {
    const dark = el.ownerDocument.body?.hasClass("theme-dark") ?? false;
    bg = dark ? { r: 30, g: 30, b: 30 } : { r: 255, g: 255, b: 255 };
  }
  const rim = swatchRim(color, bg);
  if (rim === "light") el.addClass("is-rim-light");
  else if (rim === "dark") el.addClass("is-rim-dark");
}

/** No press inside the picker may move focus (see the file comment). */
function noFocus(el: HTMLElement): void {
  const keep = (event: Event): void => event.preventDefault();
  el.addEventListener("pointerdown", keep);
  el.addEventListener("mousedown", keep);
}

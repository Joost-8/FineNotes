/**
 * Makes or changes a saved pen, from the settings' "Pens and shortcuts"
 * (FineNotes#24): the pen's stroke on a strip of paper, then its type, its
 * width and its colour, the stroke following every change.
 *
 *   New pen                                   ✕
 *   [ ~~~~ the stroke, in its ink, on paper ~~~~ ]
 *   (fountain) (ball) (brush) (calligraphy) (highlighter) (laser)
 *   ───────────●──────────────             [4]
 *   ● ● ● ● ● ● ●   (the colour picker every colour choice opens)
 *   Same as pen 3                (only while it is)
 *                               [Cancel] [Add]
 *
 * A laser (FineNotes#374) has four widths and no field, its Hold switch where
 * the field is, and its glowing trail in the preview.
 *
 * It hands the pen back; the settings tab saves it.
 */

import { type App, Modal } from "obsidian";
import { t } from "../i18n/translate";
import { relativeLuminance } from "../model/cover";
import {
  SAVED_PEN_NAMES,
  SAVED_PEN_TYPES,
  type SavedPen,
  duplicateIndex,
  savedPenLabel,
  withPenType,
} from "../model/saved-pens";
import { LASER_PEN } from "../model/saved-laser";
import { scaleFor, typedWidth, widthNumber } from "../model/width-scale";
import { renderColorPicker } from "./color-picker";
import { DialogKeyboard } from "./dialog-keyboard";
import { onEnterKey } from "./enter-key";
import { penGlyph } from "./pen-glyph-svg";
import { laserHoldSwitch, savedPenSample } from "./laser-pen-ui";
import { dragRange } from "./range-drag";
import { WidthRange } from "./width-range";

export interface SavedPenModalOptions {
  /** The pen the dialog starts from: the one being changed, or a draft for a new one. */
  pen: SavedPen;
  /** Which saved pen this is (0-based), or null for a new one. */
  index: number | null;
  /** Every saved pen now, so a pen that is saved already can be told. */
  pens: readonly SavedPen[];
  /** How opaque the page draws the highlighter (the settings' Highlighter opacity, 0–1). */
  highlighterAlpha: number;
  /** Recent custom colours, newest first, and the user's own palette. */
  recent: readonly string[];
  palette: readonly string[];
  /** A custom colour was made: the host remembers it as recent. */
  onCustomColor?: (color: string) => void;
  onSave: (pen: SavedPen) => void;
}

/** The preview strip's size when it has not been laid out yet (the stylesheet's), px. */
const PREVIEW_FALLBACK = { width: 360, height: 56 };

export class SavedPenModal extends Modal {
  private readonly keyboard: DialogKeyboard;
  private pen: SavedPen;

  constructor(
    app: App,
    private readonly options: SavedPenModalOptions,
  ) {
    super(app);
    this.pen = { ...options.pen };
    this.keyboard = new DialogKeyboard(this.modalEl);
  }

  override onOpen(): void {
    const { index } = this.options;
    this.modalEl.addClass("goodobsidian-dialog", "goodobsidian-pen-modal");
    this.titleEl.setText(
      index === null
        ? t("toolbar.savedPen.newPen")
        : t("toolbar.savedPen.pen", { number: index + 1 }),
    );
    const body = this.contentEl;
    body.addClass("goodobsidian-pen-modal-body");

    const preview = body.createDiv({ cls: "goodobsidian-size-preview goodobsidian-pen-preview" });
    preview.setAttribute("role", "img");

    const types = body.createDiv({ cls: "goodobsidian-pen-modal-types" });
    types.setAttribute("role", "radiogroup");
    types.setAttribute("aria-label", t("toolbar.savedPen.penType"));
    const kinds: ReadonlyArray<SavedPen["type"]> = [...SAVED_PEN_TYPES, LASER_PEN];
    const typeButtons = kinds.map((type) => {
      const button = types.createEl("button", {
        cls: "goodobsidian-pen-modal-type clickable-icon",
      });
      button.setAttribute("role", "radio");
      const name = type === LASER_PEN ? t("toolbar.tool.laserPointer") : SAVED_PEN_NAMES[type];
      button.setAttribute("aria-label", name);
      button.setAttribute("title", name);
      button.addEventListener("click", () => {
        this.pen = withPenType(this.pen, type);
        show();
      });
      return { type, button };
    });

    const widthRow = body.createDiv({ cls: "goodobsidian-pen-modal-width" });
    // The pen pill's width slider, as its width popover draws it.
    const range = widthRow.createDiv({ cls: "goodobsidian-width-slider" }).createEl("input", {
      cls: "goodobsidian-width-range",
      type: "range",
    });
    dragRange(range);
    range.setAttribute("aria-label", t("toolbar.savedPen.width"));
    const steps = new WidthRange(range);
    const readout = widthRow.createDiv({ cls: "goodobsidian-width-readout" });
    const field = readout.createEl("input", {
      cls: "goodobsidian-width-field goodobsidian-pen-modal-number",
      type: "text",
    });
    field.setAttribute("inputmode", "decimal");
    field.setAttribute("enterkeyhint", "done");
    field.setAttribute("autocomplete", "off");
    field.setAttribute("spellcheck", "false");
    field.setAttribute("aria-label", t("toolbar.savedPen.width"));
    this.keyboard.watch(field, widthRow);
    const syncHold = laserHoldSwitch(widthRow, () => {
      this.pen = { ...this.pen, hold: this.pen.hold === false };
      show();
    });
    range.addEventListener("input", () => {
      this.pen = { ...this.pen, size: steps.width() };
      show();
    });
    const typed = (): void => {
      if (this.pen.type === LASER_PEN) return;
      const scale = scaleFor(this.pen.type);
      const width = typedWidth(scale, field.value, this.pen.size);
      field.toggleClass("is-invalid", width === null);
      if (width === null) return;
      this.pen = withPenType({ ...this.pen, size: width }, this.pen.type);
      field.value = widthNumber(scale, this.pen.size);
      show();
    };
    field.addEventListener("change", typed);
    onEnterKey(field, typed);

    const colors = body.createDiv({ cls: "goodobsidian-pen-modal-colors" });
    const drawColors = (): void => {
      colors.empty();
      renderColorPicker(colors, {
        current: this.pen.color,
        // The user's own colours, and the pen's colour if it is none of the offered ones.
        extra: [...this.options.palette, this.pen.color],
        recent: this.options.recent,
        onPick: (color) => {
          if (!color) return;
          this.pen = { ...this.pen, color };
          drawColors();
          show();
        },
        onCustom: (color) => {
          this.options.onCustomColor?.(color);
          this.pen = { ...this.pen, color };
          drawColors();
          show();
        },
      });
    };
    drawColors();

    const hint = body.createDiv({ cls: "goodobsidian-pen-modal-hint" });

    const actions = body.createDiv({ cls: "goodobsidian-ask-actions" });
    const cancel = actions.createEl("button", { text: t("common.cancel") });
    cancel.addEventListener("click", () => this.close());
    const save = actions.createEl("button", {
      cls: "mod-cta",
      text: index === null ? t("toolbar.savedPen.add") : t("common.save"),
    });
    save.addEventListener("click", () => {
      if (save.disabled) return;
      const pen = { ...this.pen };
      this.close();
      this.options.onSave(pen);
    });

    /** Everything that shows the pen, after any change to it. */
    const show = (): void => {
      const pen = this.pen;
      preview.empty();
      const width = preview.clientWidth || PREVIEW_FALLBACK.width;
      const height = preview.clientHeight || PREVIEW_FALLBACK.height;
      const laser = pen.type === LASER_PEN;
      preview.append(
        savedPenSample(pen, width, height, this.options.highlighterAlpha, body.ownerDocument),
      );
      preview.setAttribute("aria-label", savedPenLabel(pen));
      preview.toggleClass("is-highlighter", pen.type === "highlighter");
      // Ink that would vanish into white paper is shown on dark paper.
      // A laser glows over dark paper, as it shows best.
      preview.toggleClass("is-light-ink", laser || relativeLuminance(pen.color) > 0.75);
      for (const { type, button } of typeButtons) {
        button.empty();
        button.append(penGlyph(type, pen.color, body.ownerDocument));
        const on = type === pen.type;
        button.toggleClass("is-active", on);
        button.setAttribute("aria-checked", String(on));
      }
      const number = steps.show(scaleFor(pen.type), pen.size);
      readout.toggleClass("is-hidden", laser);
      syncHold(pen.hold !== false);
      widthRow.toggleClass("is-laser", laser);
      if (!laser && body.ownerDocument.activeElement !== field) field.value = number;
      field.removeClass("is-invalid");
      const same = duplicateIndex(this.options.pens, pen, index ?? -1);
      hint.setText(same >= 0 ? t("toolbar.savedPen.sameAs", { number: same + 1 }) : "");
      hint.toggleClass("is-hidden", same < 0);
      save.disabled = same >= 0;
    };
    show();
  }

  override onClose(): void {
    this.keyboard.end();
    this.contentEl.empty();
  }
}

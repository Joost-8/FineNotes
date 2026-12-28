/**
 * The fill colours a table's bar opens (DOM): Row or Column, then the colour
 * picker every colour choice uses, offering soft tints and "none". What is
 * picked goes to the row or the column of the cell being typed in, and the
 * panel stays open, so colours can be tried in turn.
 *
 * It opens above the bar where there is room, else below the table, so it
 * does not cover the rows it colours. Nothing in it takes the focus: typing goes on in the cell.
 */

import { sameColor } from "../model/colors";
import { type FillAxis, TABLE_FILL_COLORS, fillBase } from "../model/table-fill";
import { t } from "../i18n/translate";
import { renderColorPicker } from "./color-picker";
import { onTap } from "./selection-bar";

/** What the panel shows for the cell being typed in. */
export interface TableFillState {
  /** The fills of the cell's row and column, as kept; `null` for none. */
  row: string | null;
  col: string | null;
  /** The user's recent custom colours and the notebook's palette. */
  recent: readonly string[];
  notebook: readonly string[];
  /** How the page shows a colour's tint. */
  shown: (color: string) => string;
}

/** A colour was picked (`null`: none); `custom`: one the user mixed. */
export type OnTableFill = (axis: FillAxis, color: string | null, custom: boolean) => void;

export class TableFillPanel {
  readonly root: HTMLElement;
  private axis: FillAxis = "row";
  private state: TableFillState | null = null;
  /** What is drawn, to draw again only when it changes. */
  private key = "";
  /** From the bar's top to the table's foot, CSS px; 0 with the bar under the cell. */
  private foot = 0;

  constructor(
    private readonly bar: HTMLElement,
    private readonly button: HTMLElement,
    private readonly onFill: OnTableFill,
  ) {
    this.root = bar.createDiv({ cls: "goodobsidian-table-fills is-hidden" });
  }

  get open(): boolean {
    return !this.root.hasClass("is-hidden");
  }

  toggle(open = !this.open): void {
    this.root.toggleClass("is-hidden", !open);
    this.button.toggleClass("is-active", open);
    this.button.setAttribute("aria-expanded", String(open));
    this.key = "";
    if (open) this.render();
  }

  /** The cell or its table changed; `foot`: from the bar's top to the table's foot, CSS px. */
  update(state: TableFillState, foot: number): void {
    this.state = state;
    const moved = foot !== this.foot;
    this.foot = foot;
    if (!this.open) return;
    this.render();
    if (moved && this.root.hasClass("is-under")) this.dropUnder();
  }

  private render(): void {
    const state = this.state;
    if (!state) return;
    const current = fillBase(this.axis === "row" ? state.row : state.col);
    // With how a tint looks, so dark pages turning on redraws them.
    const key = JSON.stringify([
      this.axis,
      current,
      state.recent,
      state.notebook,
      state.shown("#228be6"),
    ]);
    if (key === this.key) return;
    this.key = key;
    this.root.empty();
    const axes = this.root.createDiv({ cls: "goodobsidian-segmented" });
    const choice = (axis: FillAxis, text: string): void => {
      const button = axes.createEl("button", { cls: "clickable-icon", text });
      button.dataset.axis = axis;
      button.toggleClass("is-active", axis === this.axis);
      button.setAttribute("aria-pressed", String(axis === this.axis));
      onTap(button, () => {
        this.axis = axis;
        this.render();
      });
    };
    choice("row", t("surface.table.rowWord"));
    choice("col", t("surface.table.columnWord"));
    const pick = (color: string | null, custom: boolean): void => {
      if (color === null ? current !== null : !sameColor(color, current)) {
        this.onFill(this.axis, color, custom);
      }
    };
    renderColorPicker(this.root.createDiv(), {
      current,
      allowNone: true,
      common: TABLE_FILL_COLORS,
      recent: state.recent,
      notebook: state.notebook,
      tint: state.shown,
      onPick: (color) => pick(color, false),
      onCustom: (color) => pick(color, true),
      tap: (button, run) => onTap(button as HTMLButtonElement, run),
    });
    this.place();
  }

  /** Above the bar, else below the table, wherever it is all in sight; else right under the bar. */
  private place(): void {
    const view = this.bar.closest(".goodobsidian-scroll")?.getBoundingClientRect();
    const bar = this.bar.getBoundingClientRect();
    const need = this.root.offsetHeight + PANEL_GAP_PX;
    const above = bar.top - (view?.top ?? 0) >= need;
    // The keyboard covers the foot of the view.
    const seen = this.bar.ownerDocument.defaultView?.visualViewport;
    const end = Math.min(view?.bottom ?? Infinity, seen ? seen.offsetTop + seen.height : Infinity);
    const under = !above && this.foot > 0 && end - (bar.top + this.foot) >= need;
    this.root.toggleClass("is-above", above);
    this.root.toggleClass("is-under", under);
    if (under) this.dropUnder();
    else this.root.setCssStyles({ top: "" });
  }

  private dropUnder(): void {
    this.root.setCssStyles({ top: `${this.foot + GAP_PX}px` });
  }
}

/** The panel's gap to the bar or the table, CSS px (styles.css has it too). */
const GAP_PX = 6;
/** That gap, and room kept to the view's edge. */
const PANEL_GAP_PX = GAP_PX + 6;

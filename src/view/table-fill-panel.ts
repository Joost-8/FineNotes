/**
 * The fill colours a table's bar opens (DOM): Row or Column, then the colour
 * picker every colour choice uses, offering soft tints and "none". What is
 * picked goes to the row or the column of the cell being typed in, and the
 * panel stays open, so colours can be tried in turn.
 *
 * Where it goes is `table-fill-place.ts`. Nothing in it takes the focus:
 * typing goes on in the cell.
 */

import { sameColor } from "../model/colors";
import { type FillAxis, TABLE_FILL_COLORS, fillBase } from "../model/table-fill";
import { t } from "../i18n/translate";
import { renderColorPicker } from "./color-picker";
import { keyboardHeight } from "./keyboard";
import { onTap } from "./selection-bar";
import { FILL_PANEL_GAP_PX, chooseFillPanel } from "./table-fill-place";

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
  private underTable = false;

  constructor(
    private readonly bar: HTMLElement,
    private readonly button: HTMLElement,
    private readonly onFill: OnTableFill,
  ) {
    this.root = bar.createDiv({ cls: "goodobsidian-table-fills is-hidden" });
    // The custom colour is taller than the swatches it replaces.
    if (typeof ResizeObserver !== "undefined") {
      new ResizeObserver(() => this.place()).observe(this.root);
    }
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
    const was = this.foot;
    this.foot = foot;
    if (!this.open) return;
    this.render();
    if (foot === was) return;
    // Following the table's foot needs no measuring, which a pinch has no time for.
    if (foot > 0 && this.underTable) this.setTop(foot + FILL_PANEL_GAP_PX);
    else if (foot === 0 || was === 0) this.place();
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

  /** Put the panel where all of it is in sight: it changed size, or the keyboard did. */
  place(): void {
    if (!this.open) return;
    const win = this.bar.ownerDocument.defaultView;
    if (!win) return;
    const view = this.bar.closest(".goodobsidian-scroll")?.getBoundingClientRect();
    const bar = this.bar.getBoundingClientRect();
    const square = this.root.querySelector<HTMLElement>(".goodobsidian-color-sv");
    // Measured as it is with room, then lower where that is not enough.
    this.root.removeClass("is-low");
    this.root.setCssProps({ "--gob-sv-less": "0px" });
    const seen = win.visualViewport;
    const spot = chooseFillPanel(
      {
        top: view?.top ?? 0,
        end: Math.min(
          view?.bottom ?? win.innerHeight,
          seen ? seen.offsetTop + seen.height : win.innerHeight,
          win.innerHeight - keyboardHeight(),
        ),
        barTop: bar.top,
        barHeight: bar.height,
        foot: this.foot,
        height: this.root.offsetHeight,
        give: Math.max(0, (square?.offsetHeight ?? 0) - LEAST_SQUARE_PX),
      },
      () => {
        const width = (view?.right ?? win.innerWidth) - bar.left - FILL_PANEL_GAP_PX;
        if (width < LEAST_LOW_PX) return null;
        this.root.setCssProps({ "--gob-fills-room": `${width}px` });
        this.root.addClass("is-low");
        return this.root.offsetHeight;
      },
    );
    this.underTable = spot.underTable;
    this.root.setCssProps({ "--gob-sv-less": `${spot.less}px` });
    this.setTop(spot.top);
  }

  private setTop(top: number): void {
    this.root.setCssStyles({ top: `${Math.round(top)}px` });
  }
}

/** The custom colour's square is never lower than this, CSS px. */
const LEAST_SQUARE_PX = 72;
/** The low layout's two columns need this much width, CSS px. */
const LEAST_LOW_PX = 340;

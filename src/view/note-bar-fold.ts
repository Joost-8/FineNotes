/**
 * The text note's bar in a narrow pane: buttons it has no room for go into
 * its ⋯, the ones used least first, as a notebook's bar does.
 */

import { Menu } from "obsidian";
import { onWindowMoved, watchSize } from "./host-window";

/** What leaves the bar, first to last. The list, Aa, the pen, undo and the search stay. */
export const FOLD_ORDER = [
  "calculator",
  "full",
  "home",
  "ask",
  "table",
  "picture",
  "share",
  "kind:check",
  "new",
  "contents",
  "redo",
] as const;

/** How many of `count` have to go for the rest to fit; `fits(n)` with the first n gone. */
export function foldCount(count: number, fits: (gone: number) => boolean): number {
  for (let gone = 0; gone < count; gone++) if (fits(gone)) return gone;
  return count;
}

export interface FoldedAct {
  icon: string;
  label: string;
  act: () => void;
}

export class BarFold {
  private readonly stops: Array<() => void>;
  private folded: string[] = [];
  private width = -1;

  constructor(
    private readonly bar: HTMLElement,
    private readonly more: HTMLElement,
    private readonly button: (id: string) => HTMLElement | undefined,
    private readonly act: (id: string) => FoldedAct | undefined,
  ) {
    this.stops = [
      watchSize(bar, () => {
        if (bar.clientWidth !== this.width) this.fit();
      }),
      onWindowMoved(bar, () => this.fit()),
    ];
  }

  destroy(): void {
    for (const stop of this.stops) stop();
  }

  /** Put away what does not fit now: after a resize, or when a button came or went. */
  fit(): void {
    this.width = this.bar.clientWidth;
    if (this.width === 0) return;
    const ids = FOLD_ORDER.filter((id) => {
      const button = this.button(id);
      return button !== undefined && !button.hasClass("is-hidden");
    });
    const show = (gone: number): void => {
      ids.forEach((id, i) => this.button(id)?.toggleClass("is-folded", i < gone));
      this.more.toggleClass("is-hidden", gone === 0);
    };
    const room = (): boolean => {
      const style = this.bar.win.getComputedStyle(this.bar);
      const px = (value: string): number => parseFloat(value) || 0;
      const groups = Array.from(this.bar.children) as HTMLElement[];
      const used = groups.reduce((sum, group) => sum + group.offsetWidth, 0);
      const gaps = px(style.columnGap) * (groups.length - 1);
      const inner = this.bar.clientWidth - px(style.paddingLeft) - px(style.paddingRight);
      return used + gaps <= inner + 1;
    };
    const fits = (gone: number): boolean => {
      show(gone);
      return room();
    };
    this.bar.removeClass("is-tight");
    const gone = foldCount(ids.length, fits);
    show(gone);
    // Nothing left to put away: the search field gives way.
    this.bar.toggleClass("is-tight", !room());
    this.folded = ids.slice(0, gone);
  }

  /** Where a menu of button `id` opens: at the button, or at ⋯ while it is in there. */
  anchor(id: string): HTMLElement | undefined {
    return this.folded.includes(id) ? this.more : this.button(id);
  }

  openMenu(): void {
    const menu = new Menu();
    // In the bar's own order, not the order they left it.
    const shown = this.folded
      .map((id) => ({ id, button: this.button(id) }))
      .sort((a, b) =>
        a.button && b.button && a.button.compareDocumentPosition(b.button) & 4 ? -1 : 1,
      );
    for (const { id, button } of shown) {
      const act = this.act(id);
      if (!act) continue;
      menu.addItem((item) =>
        item
          .setTitle(act.label)
          .setIcon(act.icon)
          .setDisabled((button as HTMLButtonElement | undefined)?.disabled === true)
          .onClick(() => act.act()),
      );
    }
    const rect = this.more.getBoundingClientRect();
    menu.showAtPosition({ x: rect.left, y: rect.bottom + 6 }, this.bar.doc);
  }
}

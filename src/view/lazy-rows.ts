/**
 * A long list's rows, filled in as they come near the part being shown: a
 * search of a big book lists hundreds of pages, and filling every row on
 * every key held the main thread (discussion #400).
 */

import { winOf } from "./host-window";

/** Rows filled at once: more than a screen shows. */
const FIRST = 12;
/** An unfilled row's height, about what a filled one takes, so the scroll bar is near right. */
const PENDING_PX = 96;

export class LazyRows {
  private made = 0;
  private observer: IntersectionObserver | null = null;
  private readonly pending = new Map<Element, () => void>();

  constructor(private readonly list: HTMLElement) {}

  /** The list is made again, or closed: nothing waits any more. */
  restart(): void {
    this.made = 0;
    this.observer?.disconnect();
    this.observer = null;
    this.pending.clear();
  }

  /** A row of the list, in order: filled now, or when it is nearly in view. */
  add(row: HTMLElement, fill: () => void): void {
    const Observer = winOf(this.list).IntersectionObserver ?? window.IntersectionObserver;
    if (this.made++ < FIRST || typeof Observer === "undefined") {
      fill();
      return;
    }
    row.setCssStyles({ minHeight: `${PENDING_PX}px` });
    this.pending.set(row, () => {
      row.setCssStyles({ minHeight: "" });
      fill();
    });
    this.observer ??= new Observer(
      (entries) => {
        for (const entry of entries) if (entry.isIntersecting) this.fill(entry.target);
      },
      { root: this.list, rootMargin: "600px 0px" },
    );
    this.observer.observe(row);
  }

  private fill(row: Element): void {
    const fill = this.pending.get(row);
    this.pending.delete(row);
    this.observer?.unobserve(row);
    fill?.();
  }
}

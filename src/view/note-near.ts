/**
 * Which handwriting sections of a text note are on the screen or close to
 * it. Only those hold a canvas: a year of notes has hundreds, and an iPad
 * gives a page a few hundred MB for all of them together.
 */

import { onWindowMoved, watchSize, winOf } from "./host-window";

/** How far past the screen a section is still drawn, as a share of the pane's height. */
const AHEAD = 1;

export interface NearSection {
  readonly el: HTMLElement;
  /** Whether the section keeps its drawing on a canvas. */
  setNear(near: boolean): void;
}

export class NearSections {
  private observer!: IntersectionObserver;
  private readonly sections = new Map<Element, NearSection>();
  private readonly stops: Array<() => void>;
  private looking = false;

  constructor(private readonly pane: HTMLElement) {
    this.watch();
    this.stops = [
      // An observer works by its own window's clock: one for the window the note is in now.
      onWindowMoved(pane, () => {
        this.observer.disconnect();
        this.watch();
      }),
      // Its tab shown again: the ink is there in the same frame.
      watchSize(pane, () => this.look()),
    ];
  }

  private watch(): void {
    const { IntersectionObserver: Observer } = winOf(this.pane);
    this.observer = new Observer(
      (entries) => {
        for (const entry of entries) {
          this.sections.get(entry.target)?.setNear(entry.isIntersecting);
        }
      },
      { root: this.pane, rootMargin: `${AHEAD * 100}% 0px` },
    );
    for (const el of this.sections.keys()) this.observer.observe(el);
  }

  add(section: NearSection): void {
    this.sections.set(section.el, section);
    this.observer.observe(section.el);
  }

  remove(section: NearSection): void {
    this.sections.delete(section.el);
    this.observer.unobserve(section.el);
  }

  /** Look once what runs now is done and before it is painted: a note just opened, jumped in or unfolded. */
  soon(): void {
    if (this.looking) return;
    this.looking = true;
    void Promise.resolve().then(() => {
      this.looking = false;
      this.look();
    });
  }

  private look(): void {
    const pane = this.pane.getBoundingClientRect();
    if (pane.height === 0) return;
    const room = pane.height * AHEAD;
    for (const section of this.sections.values()) {
      const rect = section.el.getBoundingClientRect();
      if (rect.bottom > pane.top - room && rect.top < pane.bottom + room) section.setNear(true);
    }
  }

  stop(): void {
    for (const stop of this.stops) stop();
    this.observer.disconnect();
    this.sections.clear();
  }
}

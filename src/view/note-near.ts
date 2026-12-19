/**
 * Which handwriting sections of a text note are on the screen or close to
 * it. Only those hold a canvas: a year of notes has hundreds, and an iPad
 * gives a page a few hundred MB for all of them together.
 */

/** How far past the screen a section is still drawn, as a share of the pane's height. */
const AHEAD = 1;

export interface NearSection {
  readonly el: HTMLElement;
  /** Whether the section keeps its drawing on a canvas. */
  setNear(near: boolean): void;
}

export class NearSections {
  private readonly observer: IntersectionObserver;
  private readonly sections = new Map<Element, NearSection>();

  constructor(private readonly pane: HTMLElement) {
    const { IntersectionObserver: Observer } = pane.win as Window & {
      IntersectionObserver: typeof IntersectionObserver;
    };
    this.observer = new Observer(
      (entries) => {
        for (const entry of entries) {
          this.sections.get(entry.target)?.setNear(entry.isIntersecting);
        }
      },
      { root: pane, rootMargin: `${AHEAD * 100}% 0px` },
    );
  }

  add(section: NearSection): void {
    this.sections.set(section.el, section);
    this.observer.observe(section.el);
  }

  remove(section: NearSection): void {
    this.sections.delete(section.el);
    this.observer.unobserve(section.el);
  }

  /** Look now instead of after the next frame: a note just opened, or jumped in, shows its ink at once. */
  look(): void {
    const pane = this.pane.getBoundingClientRect();
    if (pane.height === 0) return;
    const room = pane.height * AHEAD;
    for (const section of this.sections.values()) {
      const rect = section.el.getBoundingClientRect();
      if (rect.bottom > pane.top - room && rect.top < pane.bottom + room) section.setNear(true);
    }
  }

  stop(): void {
    this.observer.disconnect();
    this.sections.clear();
  }
}

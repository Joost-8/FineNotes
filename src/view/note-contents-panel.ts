/**
 * A text note's Contents: its headings under the bar's button, the one being
 * read marked. A tap goes there and closes it.
 */

import { shownText } from "../model/note-links";
import { headingDepths, noteHeadings } from "../model/note-contents";
import type { TextNote } from "../model/text-note";

export interface ContentsHost {
  note(): TextNote;
  /** The block at the top of what is on screen. */
  reading(): number;
  /** Go to the heading with this block id: the note may have changed while the list was open. */
  goTo(id: string): void;
  closed(): void;
}

export class NoteContents {
  private panel: HTMLElement | null = null;

  constructor(
    private readonly parent: HTMLElement,
    private readonly host: ContentsHost,
  ) {}

  get isOpen(): boolean {
    return this.panel !== null;
  }

  contains(target: Node | null): boolean {
    return this.panel?.contains(target) ?? false;
  }

  toggle(anchor: HTMLElement, label: string): void {
    if (this.panel) this.close();
    else this.open(anchor, label);
  }

  close(): void {
    if (!this.panel) return;
    this.panel.remove();
    this.panel = null;
    this.host.closed();
  }

  private open(anchor: HTMLElement, label: string): void {
    const panel = this.parent.createDiv({
      cls: "finenotes-note-contents",
      attr: { role: "menu", "aria-label": label },
    });
    this.panel = panel;
    const view = this.parent.getBoundingClientRect();
    const at = anchor.getBoundingClientRect();
    panel.setCssProps({ "--fn-contents-y": `${at.bottom - view.top + 8}px` });
    const headings = noteHeadings(this.host.note());
    const depths = headingDepths(headings);
    const reading = this.host.reading();
    let now: HTMLElement | null = null;
    headings.forEach((heading, i) => {
      const row = panel.createEl("button", {
        cls: "clickable-icon finenotes-note-contents-row",
        text: shownText(heading.text),
        attr: { type: "button", role: "menuitem", "data-depth": String(Math.min(depths[i], 5)) },
      });
      row.addEventListener("pointerdown", (event) => event.preventDefault());
      row.addEventListener("click", () => {
        this.close();
        this.host.goTo(heading.id);
      });
      if (heading.index <= reading) now = row;
    });
    (now as HTMLElement | null)?.addClass("is-active");
    (now as HTMLElement | null)?.scrollIntoView({ block: "nearest" });
    // Under its button, inside the note's pane.
    const left = Math.min(at.left - view.left, view.width - panel.offsetWidth - 8);
    panel.setCssProps({ "--fn-contents-x": `${Math.max(8, left)}px` });
  }
}

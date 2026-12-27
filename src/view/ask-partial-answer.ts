/** An answer while it is written: drawn again as its words come in, a few times a second. */

import { type App, Component, MarkdownRenderer } from "obsidian";
import { withoutPageLinks } from "../recognition/ask-page-links";
import { showableMarkdown } from "../recognition/partial-markdown";

/** Between two drawings, ms: smooth to read, and light with a long answer. */
const EVERY_MS = 120;

export class PartialAnswer {
  private wanted = "";
  private shown = "";
  private timer = 0;
  private stopped = false;
  /** What the last drawing made, let go with the next. */
  private made: Component | null = null;

  constructor(
    private readonly app: App,
    private readonly parent: Component,
    private readonly el: HTMLElement,
    private readonly sourcePath: string,
    /** More of it is on screen. */
    private readonly drawn: () => void,
  ) {}

  show(text: string): void {
    this.wanted = text;
    if (this.timer === 0) this.timer = window.setTimeout(() => void this.draw(), 0);
  }

  stop(): void {
    this.stopped = true;
    window.clearTimeout(this.timer);
    if (this.made) this.parent.removeChild(this.made);
    this.made = null;
  }

  private async draw(): Promise<void> {
    const markdown = withoutPageLinks(showableMarkdown(this.wanted));
    if (markdown !== this.shown) {
      this.shown = markdown;
      const made = this.parent.addChild(new Component());
      // Beside the old one until it is whole, so nothing flickers.
      const next = createDiv();
      await MarkdownRenderer.render(this.app, markdown, next, this.sourcePath, made);
      if (this.stopped) {
        this.parent.removeChild(made);
        return;
      }
      this.el.replaceChildren(...Array.from(next.childNodes));
      if (this.made) this.parent.removeChild(this.made);
      this.made = made;
      this.drawn();
    }
    const seen = this.wanted;
    this.timer = window.setTimeout(() => {
      this.timer = 0;
      if (this.wanted !== seen) this.show(this.wanted);
    }, EVERY_MS);
  }
}

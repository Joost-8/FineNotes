/**
 * Links and formulas on a text note's page (`model/note-links.ts` finds
 * them). A line keeps every character it has in the file: what a link hides
 * and a formula's source are only made to take no room, and the formula is
 * drawn by the element round them. So reading the line back, the caret and
 * undo work as in any other text. Where the caret is, the source shows.
 */

import { equationLayout } from "../canvas/equation-paint";
import { layoutToSvg, svgUrl } from "../canvas/math-svg";
import { findMarks, lineFormula, markOpenAt, type TextMark } from "../model/note-links";
import { wordsOutsideCode } from "../model/note-code";
import type { TextBlock } from "../model/text-note";
import { offsetOf, textLength } from "./note-dom";

/** Formulas are laid out at this size and sized in ems: one picture fits every kind of line. */
const SIZE = 20;

export function marksOfLine(block: TextBlock): TextMark[] {
  return block.kind === "mono" ? [] : findMarks(wordsOutsideCode(block));
}

let measuring: CanvasRenderingContext2D | null = null;

/** Draw a formula's element: its picture is a mask, so it has the text's colour in any theme. */
function dress(el: HTMLElement): void {
  measuring ??= createEl("canvas").getContext("2d");
  if (!measuring) return;
  const layout = equationLayout(measuring, el.dataset.fnTarget ?? "", SIZE);
  const { svg, width, height, depth } = layoutToSvg(layout);
  el.setCssProps({
    "--fn-formula": svgUrl(svg),
    "--fn-formula-w": `${(width / SIZE).toFixed(3)}em`,
    "--fn-formula-h": `${(height / SIZE).toFixed(3)}em`,
    "--fn-formula-d": `${(-depth / SIZE).toFixed(3)}em`,
  });
}

/** Formulas are set another way now (the file for print quality came): draw them all again. */
export function dressFormulas(root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>(".finenotes-note-formula").forEach(dress);
}

/** `text` (which starts `at` characters into its line) appended, its links and formulas marked. */
export function appendMarked(
  holder: HTMLElement,
  text: string,
  at: number,
  marks: readonly TextMark[],
): void {
  let i = 0;
  for (const mark of marks) {
    const from = Math.max(0, mark.from - at);
    const to = Math.min(text.length, mark.to - at);
    if (to <= from || to <= i) continue;
    if (from > i) holder.appendText(text.slice(i, from));
    const attr = { "data-fn-kind": mark.kind, "data-fn-target": mark.target };
    i = to;
    if (mark.kind === "formula") {
      // One half bold: its source stays in view.
      if (from !== mark.from - at || to !== mark.to - at) {
        holder.appendText(text.slice(from, to));
        continue;
      }
      const el = holder.createSpan({ cls: "finenotes-note-formula", attr });
      if (mark.display) el.addClass("is-display");
      el.createSpan({ cls: "finenotes-note-syntax", text: text.slice(from, to) });
      dress(el);
      continue;
    }
    const cls = mark.kind === "escape" ? "finenotes-note-escape" : "finenotes-note-link";
    const el = holder.createSpan({ cls, attr });
    const shown = mark.shown ?? mark;
    const start = Math.min(to, Math.max(from, shown.from - at));
    const end = Math.min(to, Math.max(start, shown.to - at));
    if (start > from)
      el.createSpan({ cls: "finenotes-note-syntax", text: text.slice(from, start) });
    if (end > start) el.appendText(text.slice(start, end));
    if (to > end) el.createSpan({ cls: "finenotes-note-syntax", text: text.slice(end, to) });
  }
  if (i < text.length) holder.appendText(text.slice(i));
}

/** Whether the line is one formula and nothing else: it is centred, larger. */
export function isFormulaLine(block: TextBlock, marks: readonly TextMark[]): boolean {
  return block.kind === "body" && lineFormula(wordsOutsideCode(block), marks) !== null;
}

/** Whether the page's marks still hold the text they are for: a key may have landed inside one. */
export function marksIntact(line: HTMLElement, text: string, marks: readonly TextMark[]): boolean {
  const drawn = Array.from(line.querySelectorAll("[data-fn-target]"), (el) => el.textContent ?? "");
  return drawn.join("") === marks.map((m) => text.slice(m.from, m.to)).join("");
}

function markEls(line: HTMLElement): HTMLElement[] {
  return Array.from(line.querySelectorAll<HTMLElement>("[data-fn-target]"));
}

/** The one line whose marks may show their source: where the caret is. */
export class OpenMarks {
  private line: HTMLElement | null = null;

  /** The caret is `caret` characters into `line`; null: nowhere in the text. */
  at(line: HTMLElement | null, block: TextBlock | null, caret: number): void {
    if (this.line && this.line !== line) {
      for (const el of markEls(this.line)) el.removeClass("is-open");
      this.line.removeClass("has-open-mark");
    }
    this.line = line?.dataset.marks ? line : null;
    if (!line || !block || !this.line) return;
    const open = markOpenAt(marksOfLine(block), caret);
    for (const el of markEls(line)) {
      const start = offsetOf(line, el, 0);
      const inside = open !== null && start >= open.from && start + textLength(el) <= open.to;
      el.toggleClass("is-open", inside);
    }
    line.toggleClass("has-open-mark", open !== null);
  }
}

/** The link or formula under the pointer, while it does not show its source; else null. */
export function closedMarkAt(root: HTMLElement, target: EventTarget | null): HTMLElement | null {
  const node = target as Node | null;
  const el = node?.instanceOf(Element) ? node.closest("[data-fn-target]") : null;
  if (!el?.instanceOf(HTMLElement) || !root.contains(el) || el.hasClass("is-open")) return null;
  return el.dataset.fnKind === "escape" ? null : el;
}

/**
 * The rows of the search sidebar's list (`search-panel.ts`). A row made new
 * costs the browser its style and layout: 150 of them on every key held the
 * main thread 0.5 to 1 s on a laptop slowed 4x, and again for every few PDF
 * pages read (discussion #400). So only what fills the list is made, the
 * rest as it is scrolled, and a new search rewrites the rows there are; a
 * row that reads the same is not touched at all.
 */

import { setIcon } from "obsidian";
import { t } from "../i18n/translate";
import type { SourceKind } from "../search/notebook-search";
import type { SearchResult } from "../search/search-results";
import { onTap } from "./selection-bar";

/** Rows made at once: a tall tablet's list; more as it is scrolled or stepped near its end. */
export const ROW_BATCH = 30;

const KIND_ICONS: Record<SourceKind, string> = {
  handwriting: "pen-line",
  text: "type",
  pdf: "file-text",
};

function kindLabel(kind: SourceKind): string {
  if (kind === "handwriting") return t("view.search.kindHandwriting");
  if (kind === "text") return t("view.search.kindText");
  return t("view.search.kindPdf");
}

interface Row {
  el: HTMLElement;
  kindEl: HTMLElement;
  words: HTMLElement;
  page: HTMLElement;
  kind: SourceKind | null;
  /** The text shown, to leave alone what reads the same. */
  shown: string | null;
  current: boolean;
  result: SearchResult;
}

export class SearchRows {
  /** Every row made; the first `count` are in the list. */
  private readonly pool: Row[] = [];
  private count = 0;

  constructor(
    private readonly list: HTMLElement,
    private readonly choose: (result: SearchResult) => void,
  ) {}

  /** Rows in the list. */
  get length(): number {
    return this.count;
  }

  el(at: number): HTMLElement | undefined {
    return at < this.count ? this.pool[at]?.el : undefined;
  }

  /** Show the first `count` of `results`, before any other row of the list. */
  show(results: readonly SearchResult[], count: number, current: number | null): void {
    const end = Math.min(count, results.length);
    for (let i = end; i < this.count; i++) this.pool[i].el.detach();
    this.count = Math.min(this.count, end);
    while (this.count < end) this.add(results[this.count]);
    for (let i = 0; i < end; i++) {
      this.write(this.pool[i], results[i]);
      this.setCurrent(this.pool[i], i === current);
    }
  }

  /** Row `at` is the current one, and no other. */
  mark(at: number | null): void {
    for (let i = 0; i < this.count; i++) this.setCurrent(this.pool[i], i === at);
  }

  /** One more row in the list, after the last: one made before, or a new one. */
  private add(result: SearchResult): void {
    const at = this.count;
    this.pool[at] ??= this.make(result);
    const after = at > 0 ? this.pool[at - 1].el.nextSibling : this.list.firstChild;
    this.list.insertBefore(this.pool[at].el, after);
    this.count++;
  }

  private make(result: SearchResult): Row {
    const el = createEl("button", {
      cls: "goodobsidian-searchpanel-row clickable-icon",
      attr: { type: "button", role: "option", "aria-selected": "false" },
    });
    const kindEl = el.createSpan({ cls: "goodobsidian-searchpanel-kind", attr: { role: "img" } });
    const words = el.createSpan({ cls: "goodobsidian-searchpanel-snippet" });
    const page = el.createSpan({ cls: "goodobsidian-searchpanel-page" });
    const row: Row = {
      el,
      kindEl,
      words,
      page,
      kind: null,
      shown: null,
      current: false,
      result,
    };
    // The list may be written again under a press: it chooses what was pressed.
    let pressed: SearchResult | null = null;
    el.addEventListener("pointerdown", () => (pressed = row.result), { capture: true });
    onTap(el, () => this.choose(pressed ?? row.result));
    for (const type of ["pointerleave", "pointercancel"] as const) {
      el.addEventListener(type, () => (pressed = null));
    }
    return row;
  }

  private write(row: Row, result: SearchResult): void {
    row.result = result;
    if (row.kind !== result.kind) {
      row.kind = result.kind;
      row.kindEl.setAttribute("aria-label", kindLabel(result.kind));
      setIcon(row.kindEl, KIND_ICONS[result.kind]);
    }
    const { before, match, after } = result.snippet;
    const shown = JSON.stringify([result.pageIndex, before, match, after]);
    if (row.shown === shown) return;
    row.shown = shown;
    row.words.setText(before);
    row.words.createSpan({ cls: "goodobsidian-searchpanel-match", text: match });
    row.words.appendText(after);
    row.page.setText(String(result.pageIndex + 1));
    row.page.setAttribute("aria-label", t("view.search.page", { page: result.pageIndex + 1 }));
  }

  private setCurrent(row: Row, current: boolean): void {
    if (row.current === current) return;
    row.current = current;
    row.el.toggleClass("is-current", current);
    row.el.setAttribute("aria-selected", String(current));
  }
}

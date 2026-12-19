/**
 * Finding in the open text note: while the bar's search field holds words,
 * every place the note has them is lit, and a pill under the field says
 * which one is shown, steps to the others and can replace them. It goes when
 * the field is emptied.
 */

import { setIcon } from "obsidian";
import { t, type TextKey } from "../i18n/translate";
import type { TextNote } from "../model/text-note";
import { canReplace, findInNote, firstFrom, replaceHits, type NoteHit } from "../search/note-find";
import { onEnterKey } from "./enter-key";
import { winOf } from "./host-window";

export interface NoteFindHost {
  note(): TextNote | null;
  /** The block at the top of what is on screen. */
  topBlock(): number;
  /** The note is being drawn in, and whether the pen is down: a search waits for it to rest. */
  pen(): "down" | "drawing" | null;
  /** Light these hits (none: put the light out), and show the one that is current. */
  show(hits: readonly NoteHit[], current: number, query: string, scroll: boolean): void;
  /** The note with words replaced: one step to undo. */
  change(next: TextNote): void;
  /** The replace field opened or closed: the iPad keyboard needs to know it. */
  replaceField(field: HTMLInputElement): void;
}

/** Typing pauses this long before the note is searched again. */
const PAUSE_MS = 160;
/** While drawing, longer: the next letter is on its way. */
const PEN_PAUSE_MS = 1200;

export class NoteFind {
  private readonly el: HTMLElement;
  private readonly count: HTMLElement;
  private readonly row: HTMLElement;
  private readonly field: HTMLInputElement;
  private readonly buttons: Record<"up" | "down" | "replace" | "one" | "all", HTMLButtonElement>;
  /** The field's words as typed: a space at an end means the end of a word, when replacing. */
  private query = "";
  private hits: readonly NoteHit[] = [];
  private at = 0;
  private timer = 0;

  constructor(
    parent: HTMLElement,
    private readonly host: NoteFindHost,
  ) {
    this.el = parent.createDiv({ cls: "finenotes-note-found is-hidden" });
    const pill = this.el.createDiv({ cls: "finenotes-note-found-row" });
    this.count = pill.createSpan({
      cls: "finenotes-note-found-count",
      attr: { role: "status" },
    });
    this.row = this.el.createDiv({ cls: "finenotes-note-found-row is-hidden" });
    this.field = this.row.createEl("input", {
      cls: "finenotes-note-found-field",
      attr: {
        type: "text",
        placeholder: t("notebooks.note.find.with"),
        "aria-label": t("notebooks.note.find.with"),
        autocomplete: "off",
        spellcheck: "false",
      },
    });
    this.buttons = {
      up: this.button(pill, "chevron-up", "notebooks.note.find.previous", () => this.step(-1)),
      down: this.button(pill, "chevron-down", "notebooks.note.find.next", () => this.step(1)),
      replace: this.button(pill, "replace", "notebooks.note.find.replaceWords", () =>
        this.openReplace(this.row.hasClass("is-hidden")),
      ),
      one: this.button(this.row, null, "notebooks.note.find.replace", () => this.replace(false)),
      all: this.button(this.row, null, "notebooks.note.find.replaceAll", () => this.replace(true)),
    };
    onEnterKey(this.field, () => this.replace(false));
    this.field.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        this.openReplace(false);
      }
    });
    host.replaceField(this.field);
  }

  /** The field holds words: the note is searched. */
  get active(): boolean {
    return this.query !== "";
  }

  destroy(): void {
    winOf(this.el).clearTimeout(this.timer);
  }

  /** What the search field holds now. */
  setQuery(query: string): void {
    const next = query.trim() === "" ? "" : query;
    if (next === this.query) return;
    const fresh = this.query === "";
    this.query = next;
    if (next === "") {
      winOf(this.el).clearTimeout(this.timer);
      this.openReplace(false);
      this.el.addClass("is-hidden");
      this.hits = [];
      this.host.show([], 0, "", false);
      return;
    }
    this.later(() => this.search(fresh ? "here" : "first"));
  }

  /** Whether these are still what is lit: a reading made for them may come late. */
  shows(hits: readonly NoteHit[]): boolean {
    return this.hits === hits;
  }

  /** The note changed (typed in, undone, read again): the places may have moved. */
  noteChanged(): void {
    if (!this.active) return;
    const act = (): void => {
      if (this.host.pen() === "down") this.later(act, PEN_PAUSE_MS);
      else this.search("keep");
    };
    this.later(act, this.host.pen() ? PEN_PAUSE_MS : PAUSE_MS);
  }

  /** Another note is in the view: searched from its start. */
  noteLoaded(): void {
    if (this.active) this.later(() => this.search("first"));
  }

  /** Show the next place, or the one before; round at the ends. */
  step(by: 1 | -1): void {
    const { length } = this.hits;
    if (length === 0) return;
    this.at = (this.at + by + length) % length;
    this.paint(true);
  }

  private later(act: () => void, pause = PAUSE_MS): void {
    const win = winOf(this.el);
    win.clearTimeout(this.timer);
    this.timer = win.setTimeout(act, pause);
  }

  private search(start: "here" | "first" | "keep"): void {
    const note = this.host.note();
    if (!note) return;
    const was = this.hits[this.at];
    this.hits = findInNote(note, this.query);
    const from = start === "keep" && was ? was.block : this.host.topBlock();
    // Kept, it stays the same one in the count: what changed was beside it.
    if (start !== "keep" || this.at >= this.hits.length) this.at = firstFrom(this.hits, from);
    this.paint(start !== "keep");
  }

  /** `replaced`: how many Replace all just did, said in place of the count. */
  private paint(scroll: boolean, replaced = 0): void {
    const { hits } = this;
    this.el.removeClass("is-hidden");
    this.count.setText(
      replaced > 0
        ? t("notebooks.note.find.replaced", { count: replaced })
        : hits.length === 0
          ? t("notebooks.note.find.none")
          : t("notebooks.note.find.count", { at: this.at + 1, count: hits.length }),
    );
    const { up, down, replace, one, all } = this.buttons;
    up.disabled = down.disabled = hits.length < 2;
    const none = !hits.some(canReplace);
    replace.disabled = none;
    all.disabled = none;
    one.disabled = !canReplace(hits[this.at]);
    this.host.show(hits, this.at, this.query, scroll);
  }

  private openReplace(open: boolean): void {
    this.row.toggleClass("is-hidden", !open);
    this.buttons.replace.toggleClass("is-active", open);
    if (open) this.field.focus();
  }

  private replace(all: boolean): void {
    const note = this.host.note();
    const button = all ? this.buttons.all : this.buttons.one;
    if (!note || button.disabled) return;
    // Searched again first: a letter typed a moment ago has moved the places.
    const hits = findInNote(note, this.query);
    this.hits = hits;
    this.at = Math.min(this.at, Math.max(0, hits.length - 1));
    const which = all ? hits : hits.slice(this.at, this.at + 1);
    const done = replaceHits(note, which, this.field.value);
    if (done.count === 0) {
      this.paint(false);
      return;
    }
    this.host.change(done.note);
    winOf(this.el).clearTimeout(this.timer);
    this.hits = findInNote(done.note, this.query);
    // Past what was just written, which may hold the words again.
    const { value } = this.field;
    const next = all ? 0 : this.hits.findIndex((hit) => isPast(hit, which[0], value.length));
    this.at = Math.max(0, next);
    this.paint(!all, all ? done.count : 0);
  }

  private button(
    parent: HTMLElement,
    icon: string | null,
    label: TextKey,
    act: () => void,
  ): HTMLButtonElement {
    const button = parent.createEl("button", {
      cls: "clickable-icon finenotes-note-found-button",
      attr: { type: "button" },
    });
    if (icon) {
      setIcon(button, icon);
      button.setAttribute("aria-label", t(label));
    } else {
      button.addClass("is-text");
      button.setText(t(label));
    }
    // The caret stays in the field it is in, and the iPad keeps its keyboard.
    button.addEventListener("pointerdown", (event) => event.preventDefault());
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", act);
    return button;
  }
}

/** Whether `hit` comes after the `length` letters written where `from` was. */
function isPast(hit: NoteHit, from: NoteHit, length: number): boolean {
  if (hit.block !== from.block) return hit.block > from.block;
  if (hit.kind === "cell" && from.kind === "cell") {
    if (hit.row !== from.row) return hit.row > from.row;
    if (hit.column !== from.column) return hit.column > from.column;
  }
  return hit.kind === "ink" || from.kind === "ink" || hit.start >= from.start + length;
}

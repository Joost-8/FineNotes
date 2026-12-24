/**
 * Home's one line about flashcards: how many are due today, Study, and a ⋯
 * to put it off or away. Nothing at all when nothing is due.
 */

import { Menu, Notice, setIcon } from "obsidian";
import { t, tn } from "../i18n/translate";
import type { Flashcards } from "./flashcards";

const LATER_MS = 3 * 3_600_000;
/** How often the line looks at the clock: a snooze runs out, or the day turns, while Home is open. */
const LOOK_MS = 60_000;

/** The lines that follow their store, by the element they are in: Home paints itself anew often. */
const following = new WeakMap<HTMLElement, () => void>();

/** Paints the line into `parent`, and keeps it right for as long as it is on screen. */
export function flashcardsLine(parent: HTMLElement, store: Flashcards): void {
  following.get(parent)?.();
  const el = parent.createDiv({ cls: "goodobsidian-cards-home" });
  let count = -1;
  const paint = (): void => {
    if (!el.isConnected && count >= 0) return stop();
    const { onHome, snoozedUntil } = store.choices;
    const now = store.loaded && onHome && snoozedUntil <= Date.now() ? store.today().length : 0;
    // Unchanged: a button painted anew under a finger loses its tap.
    if (now === count) return;
    count = now;
    el.empty();
    el.toggleClass("is-hidden", count === 0);
    if (count > 0) line(el, store, count);
  };
  const timer = window.setInterval(paint, LOOK_MS);
  const unsubscribe = store.subscribe(paint);
  const stop = (): void => {
    window.clearInterval(timer);
    unsubscribe();
    following.delete(parent);
  };
  following.set(parent, stop);
  paint();
  void store.load();
}

function line(el: HTMLElement, store: Flashcards, count: number): void {
  setIcon(el.createSpan({ cls: "goodobsidian-cards-icon" }), "layers");
  const words = el.createDiv({ cls: "goodobsidian-cards-words" });
  words.createSpan({ cls: "goodobsidian-cards-front", text: tn("flashcards.count", count) });
  // At some 20 seconds a card.
  const minutes = Math.max(1, Math.ceil(count / 3));
  words.createSpan({
    cls: "goodobsidian-cards-note",
    text: ` · ${t("flashcards.minutes", { minutes })}`,
  });
  const study = el.createEl("button", {
    cls: "goodobsidian-cards-button clickable-icon",
    text: t("flashcards.study"),
    attr: { type: "button" },
  });
  study.addEventListener("click", () => store.openToday());
  const more = el.createEl("button", {
    cls: "goodobsidian-cards-more clickable-icon",
    attr: { type: "button", "aria-label": t("flashcards.options"), "aria-haspopup": "menu" },
  });
  setIcon(more, "more-horizontal");
  more.addEventListener("click", (event) => {
    const menu = new Menu();
    const item = (title: string, icon: string, run: () => void): void => {
      menu.addItem((entry) => entry.setTitle(title).setIcon(icon).onClick(run));
    };
    item(t("flashcards.allNotebooks"), "layers", () => store.open(null));
    item(t("flashcards.laterToday"), "clock", () =>
      store.choose({ snoozedUntil: Date.now() + LATER_MS }),
    );
    item(t("flashcards.notToday"), "calendar", () => store.notToday());
    item(t("flashcards.hideFromHome"), "eye-off", () => {
      store.choose({ onHome: false });
      new Notice(t("flashcards.hidden"));
    });
    menu.showAtMouseEvent(event);
  });
}

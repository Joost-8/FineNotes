/**
 * The cards window: a notebook's cards with New card, today's cards of every
 * notebook, or the notebooks that have cards. Studying, writing a card and
 * Make with AI are shown inside it.
 */

import { Component, MarkdownRenderer, Modal, setIcon } from "obsidian";
import { t, tn } from "../i18n/translate";
import type { Flashcard } from "../model/flashcards/deck";
import { MOST_PAGES, type PageChoice, chosenPages } from "../model/flashcards/page-choice";
import { nowOf } from "../model/flashcards/reviews";
import { AGAIN, GRADES, type Grade } from "../model/flashcards/schedule";
import { StudyRun, spanOf } from "../model/flashcards/study";
import { textAvailability } from "../recognition/ai-menu-model";
import { targetLabel } from "../recognition/ai-client";
import { ConfirmModal } from "../ui/confirm-modal";
import { DialogKeyboard } from "./dialog-keyboard";
import type { FlashcardMaker, MakeKind } from "./flashcard-maker";
import { type CardSet, type Flashcards, PER_DAY, type StudyNotebook } from "./flashcards";
import { switchRow } from "./switch-row";

export type CardsPanel =
  | { kind: "all" }
  | { kind: "today" }
  | { kind: "notebook"; notebook: StudyNotebook }
  /** Make with AI alone: the window goes when it is done. */
  | { kind: "make"; notebook: StudyNotebook };

/** A card being written: new, or `id` in `deck` being changed. */
interface Draft {
  id?: string;
  deck?: string;
  front: string;
  back: string;
  added: number;
}

export class FlashcardsModal extends Modal {
  private readonly keyboard: DialogKeyboard;
  /** What draws Markdown; a new one for each paint. */
  private drawn = new Component();
  private stops: (() => void)[] = [];
  private run: StudyRun | null = null;
  private draft: Draft | null = null;
  /** The card file opened from the list of all. */
  private picked: string | null = null;
  private making = false;

  constructor(
    private readonly store: Flashcards,
    private readonly panel: CardsPanel,
  ) {
    super(store.plugin.app);
    this.keyboard = new DialogKeyboard(this.modalEl);
    this.making = panel.kind === "make";
  }

  override onOpen(): void {
    this.modalEl.addClass("goodobsidian-dialog", "goodobsidian-cards");
    this.stops = [
      this.store.subscribe(() => {
        // What is being written or checked stays as it is.
        if (!this.draft && !this.maker?.pending && !this.making) this.paint();
      }),
    ];
    const maker = this.maker;
    if (maker) this.stops.push(maker.subscribe(() => this.makerMoved(maker)));
    for (const [key, press] of [
      [" ", () => this.reveal()],
      ...GRADES.map((grade) => [String(grade), () => this.grade(grade)] as const),
    ] as const) {
      this.scope.register([], key, () => (this.draft || !press() ? undefined : false));
    }
    this.paint();
    void this.store.load().then(() => {
      if (this.panel.kind === "today") this.run ??= new StudyRun(this.store.today());
      // A guide written while the notebook was closed goes in now.
      if (this.notebook) maker?.place(this.notebook);
      if (!this.draft && !this.making) this.paint();
    });
  }

  override onClose(): void {
    for (const stop of this.stops) stop();
    this.keyboard.end();
    this.drawn.unload();
    this.contentEl.empty();
  }

  // --- What is shown ------------------------------------------------------------------

  private get notebook(): StudyNotebook | null {
    return "notebook" in this.panel ? this.panel.notebook : null;
  }

  private get maker(): FlashcardMaker | null {
    const path = this.notebook?.path() ?? null;
    return path === null ? null : this.store.maker(path);
  }

  /** The cards shown: the open notebook's, or those picked from the list. */
  private get deck(): CardSet | null {
    const path = this.notebook?.path() ?? null;
    if (path !== null) return this.store.setOfNote(path);
    return this.store.decks.find((deck) => deck.path === this.picked) ?? null;
  }

  private paint(): void {
    this.drawn.unload();
    this.drawn = new Component();
    this.drawn.load();
    const scrolled = this.contentEl.scrollTop;
    this.contentEl.empty();
    const maker = this.maker;
    if (this.draft) {
      this.titleEl.setText(
        this.draft.id === undefined ? t("flashcards.new") : t("flashcards.edit"),
      );
      this.paintEditor(this.draft);
    } else if (this.run) {
      this.titleEl.setText(t("flashcards.study"));
      this.paintStudy(this.run);
    } else if (maker && this.notebook && (this.making || maker.pending)) {
      const checking = maker.step.kind === "checking";
      this.titleEl.setText(checking ? t("flashcards.make.check") : t("flashcards.make"));
      this.paintMaker(maker, this.notebook);
    } else {
      this.titleEl.setText(this.deck?.title ?? t("flashcards.title"));
      if (!this.store.loaded || this.panel.kind === "today")
        this.contentEl.createDiv({ cls: "goodobsidian-cards-note", text: t("flashcards.loading") });
      else if (this.notebook || this.picked !== null) this.paintCards();
      else this.paintNotebooks();
    }
    this.contentEl.scrollTop = scrolled;
  }

  private button(
    parent: HTMLElement,
    text: string,
    run: () => void,
    look: { main?: boolean; icon?: string; enabled?: boolean } = {},
  ): HTMLButtonElement {
    const button = parent.createEl("button", {
      cls: `goodobsidian-cards-button clickable-icon${look.main ? " mod-cta" : ""}`,
      attr: { type: "button" },
    });
    if (look.icon) setIcon(button.createSpan({ cls: "goodobsidian-cards-icon" }), look.icon);
    button.createSpan({ text });
    button.disabled = look.enabled === false;
    button.addEventListener("click", run);
    return button;
  }

  private actions(): HTMLElement {
    return this.contentEl.createDiv({ cls: "goodobsidian-cards-actions" });
  }

  private words(parent: HTMLElement, text: string, cls: string): void {
    const el = parent.createDiv({ cls: `${cls} markdown-rendered` });
    // Its lines stay lines; in a code block they are already.
    const kept = text.includes("```") ? text : text.replace(/\n/g, "  \n");
    void MarkdownRenderer.render(this.app, kept, el, "", this.drawn);
  }

  private empty(title: string, hint: string): HTMLElement {
    const el = this.contentEl.createDiv({ cls: "goodobsidian-cards-empty" });
    setIcon(el.createDiv({ cls: "goodobsidian-cards-emptyicon" }), "layers");
    el.createDiv({ cls: "goodobsidian-cards-emptytitle", text: title });
    el.createDiv({ cls: "goodobsidian-cards-note", text: hint });
    return el.createDiv({ cls: "goodobsidian-cards-actions" });
  }

  // --- All notebooks --------------------------------------------------------------------

  private paintNotebooks(): void {
    const decks = this.store.decks.filter((deck) => deck.cards.length > 0);
    if (decks.length === 0) {
      this.empty(t("flashcards.noneTitle"), t("flashcards.noneHint"));
      return;
    }
    const today = this.store.today();
    const top = this.actions();
    if (today.length > 0)
      this.button(
        top,
        t("flashcards.studyCount", { count: today.length }),
        () => this.study(today),
        { main: true },
      );
    top.createSpan({
      cls: "goodobsidian-cards-note",
      text: today.length > 0 ? t("flashcards.todayAll") : t("flashcards.allDoneToday"),
    });
    const list = this.contentEl.createDiv({ cls: "goodobsidian-cards-list" });
    for (const deck of decks) {
      const row = list.createEl("button", {
        cls: "goodobsidian-cards-deck clickable-icon",
        attr: { type: "button" },
      });
      const name = row.createDiv({ cls: "goodobsidian-cards-words" });
      name.createDiv({ cls: "goodobsidian-cards-front", text: deck.title });
      const twice = decks.some((other) => other !== deck && other.title === deck.title);
      const folder = deck.path.split("/").slice(0, -1).join("/");
      const count = tn("flashcards.count", deck.cards.length);
      name.createDiv({
        cls: "goodobsidian-cards-note",
        text: twice && folder !== "" ? `${count} · ${folder}` : count,
      });
      const waiting = deck.paused || deck.orphan ? 0 : this.store.waiting(deck).length;
      row.createSpan({
        cls: `goodobsidian-cards-when${waiting > 0 ? " is-waiting" : ""}`,
        text: deck.paused
          ? t("flashcards.paused")
          : deck.orphan
            ? t("flashcards.orphan")
            : waiting > 0
              ? t("flashcards.toStudy", { count: waiting })
              : t("flashcards.doneToday"),
      });
      setIcon(row.createSpan({ cls: "goodobsidian-cards-icon" }), "chevron-right");
      row.addEventListener("click", () => {
        this.picked = deck.path;
        this.paint();
      });
    }
    this.paintHomeChoices();
  }

  private paintHomeChoices(): void {
    const { onHome, perDay } = this.store.choices;
    const box = this.contentEl.createDiv({ cls: "goodobsidian-cards-options" });
    switchRow(box, t("flashcards.homeSwitch"), onHome, (on) =>
      this.store.choose({ onHome: on, snoozedUntil: 0 }),
    );
    const row = box.createDiv({ cls: "goodobsidian-cards-perday" });
    row.createSpan({ text: t("flashcards.perDay") });
    this.segments(
      row,
      t("flashcards.perDay"),
      PER_DAY.map((n) => [n, String(n)]),
      perDay,
      (n) => this.store.choose({ perDay: n }),
    );
  }

  private segments<T>(
    parent: HTMLElement,
    label: string,
    options: readonly (readonly [T, string])[],
    value: T,
    pick: (value: T) => void,
  ): void {
    const well = parent.createDiv({
      cls: "goodobsidian-segmented",
      attr: { role: "group", "aria-label": label },
    });
    for (const [option, text] of options) {
      const on = option === value;
      const button = well.createEl("button", {
        text,
        cls: on ? "is-active" : "",
        attr: { type: "button", "aria-pressed": String(on) },
      });
      button.addEventListener("click", () => pick(option));
    }
  }

  // --- A notebook's cards -----------------------------------------------------------------

  private paintCards(): void {
    const { deck, notebook } = this;
    const cards = deck?.cards ?? [];
    const canMake =
      notebook !== null && textAvailability(this.store.plugin.aiSetup()).enabled
        ? () => {
            this.making = true;
            this.paint();
          }
        : null;
    const write = (): void => this.write({ front: "", back: "", added: 0 });
    if (this.picked !== null) this.backRow();
    if (cards.length === 0) {
      const row = this.empty(
        t("flashcards.emptyTitle"),
        canMake ? t("flashcards.emptyHintAi") : t("flashcards.emptyHint"),
      );
      if (canMake)
        this.button(row, t("flashcards.make"), canMake, { main: true, icon: "sparkles" });
      if (notebook) this.button(row, t("flashcards.new"), write, { main: !canMake });
      return;
    }
    if (!deck) return;
    const waiting = this.store.waiting(deck);
    const top = this.actions();
    if (waiting.length > 0)
      this.button(
        top,
        t("flashcards.studyCount", { count: waiting.length }),
        () => this.study(waiting),
        { main: true },
      );
    this.button(top, t("flashcards.new"), write);
    if (canMake) this.button(top, t("flashcards.make"), canMake, { icon: "sparkles" });
    const file = notebook ? null : this.store.notebookFile(deck);
    if (file)
      this.button(top, t("flashcards.openNotebook"), () => {
        this.close();
        void this.store.openNotebook(file);
      });
    const count = tn("flashcards.count", cards.length);
    top.createSpan({
      cls: "goodobsidian-cards-note",
      text: waiting.length > 0 ? count : `${count} · ${t("flashcards.allDoneToday")}`,
    });
    const list = this.contentEl.createDiv({ cls: "goodobsidian-cards-list" });
    for (const card of cards) this.cardRow(list, deck, card);
    const box = this.contentEl.createDiv({ cls: "goodobsidian-cards-options" });
    switchRow(
      box,
      t("flashcards.pause"),
      deck.paused,
      (on) => void this.store.pause(deck.path, on),
    );
    box.createDiv({ cls: "goodobsidian-cards-note", text: t("flashcards.pauseHint") });
  }

  private backRow(): void {
    this.button(
      this.actions(),
      t("flashcards.allNotebooks"),
      () => {
        this.picked = null;
        this.paint();
      },
      { icon: "chevron-left" },
    );
  }

  private cardRow(list: HTMLElement, deck: CardSet, card: Flashcard): void {
    const row = list.createDiv({ cls: "goodobsidian-cards-card" });
    const words = row.createEl("button", {
      cls: "goodobsidian-cards-words clickable-icon",
      attr: { type: "button" },
    });
    words.createDiv({ cls: "goodobsidian-cards-front", text: card.front });
    words.createDiv({ cls: "goodobsidian-cards-back", text: card.back });
    words.addEventListener("click", () => this.edit(deck, card));
    const side = row.createDiv({ cls: "goodobsidian-cards-side" });
    side.createDiv({ cls: "goodobsidian-cards-when", text: this.when(card) });
    const index = this.pageIndex(card);
    if (index >= 0) {
      const link = side.createEl("button", {
        cls: "goodobsidian-cards-page clickable-icon",
        text: t("flashcards.page", { page: index + 1 }),
        attr: { type: "button" },
      });
      link.addEventListener("click", () => this.showPage(deck, card));
    }
    const bin = row.createEl("button", {
      cls: "goodobsidian-cards-bin clickable-icon",
      attr: { type: "button", "aria-label": t("flashcards.delete") },
    });
    setIcon(bin, "trash-2");
    bin.addEventListener("click", () => void this.remove(deck, card));
  }

  private when(card: Flashcard): string {
    const days = this.store.reviews.daysLeft(card.id, nowOf(new Date()));
    if (days === null) return t("flashcards.due.new");
    if (days === 0) return t("flashcards.due.today");
    return days === 1
      ? t("flashcards.due.tomorrow")
      : t("flashcards.due.in", { span: spanText(days) });
  }

  private async remove(deck: CardSet, card: Flashcard): Promise<void> {
    const sure = await ConfirmModal.confirm(this.app, {
      title: t("flashcards.deleteTitle"),
      message: card.front,
      cta: t("common.delete"),
      warning: true,
    });
    if (sure) await this.store.remove(deck.path, card.id);
  }

  // --- The page a card was made on ------------------------------------------------------------

  /** The index of its page in the open notebook, -1 without one. */
  private pageIndex(card: Flashcard): number {
    return card.page === undefined ? -1 : (this.notebook?.pageIds().indexOf(card.page) ?? -1);
  }

  private canShowPage(deck: CardSet, card: Flashcard): boolean {
    if (card.page === undefined) return false;
    return this.notebook ? this.pageIndex(card) >= 0 : this.store.notebookFile(deck) !== null;
  }

  private showPage(deck: CardSet, card: Flashcard): void {
    const index = this.pageIndex(card);
    const file = this.notebook ? null : this.store.notebookFile(deck);
    this.close();
    if (index >= 0) this.notebook?.goToPage(index);
    else if (file) void this.store.openNotebook(file, card.page);
  }

  // --- Writing a card ---------------------------------------------------------------------------

  private write(draft: Draft): void {
    this.draft = draft;
    this.paint();
  }

  private edit(deck: CardSet, card: Flashcard): void {
    this.write({ id: card.id, deck: deck.path, front: card.front, back: card.back, added: 0 });
  }

  private field(parent: HTMLElement, label: string, value: string, set: (text: string) => void) {
    const row = parent.createEl("label", { cls: "goodobsidian-cards-field" });
    row.createSpan({ text: label });
    const field = row.createEl("textarea", { attr: { rows: "3" } });
    field.value = value;
    field.addEventListener("input", () => set(field.value));
    this.keyboard.watch(field, row);
    return field;
  }

  private paintEditor(draft: Draft): void {
    const isNew = draft.id === undefined;
    const front = this.field(this.contentEl, t("flashcards.question"), draft.front, (text) => {
      draft.front = text;
      look();
    });
    this.field(this.contentEl, t("flashcards.answer"), draft.back, (text) => {
      draft.back = text;
      look();
    });
    const page = isNew ? this.notebook?.current() : undefined;
    if (page !== undefined)
      this.contentEl.createDiv({
        cls: "goodobsidian-cards-note",
        text: t("flashcards.madeOn", { page: page + 1 }),
      });
    const row = this.actions();
    const done = (): void => {
      this.draft = null;
      this.paint();
    };
    const save = this.button(
      row,
      t("common.save"),
      () => void this.save(draft).then((saved) => saved && done()),
      { main: true },
    );
    const another = isNew
      ? this.button(row, t("flashcards.saveAnother"), () => {
          void this.save(draft).then((saved) => {
            if (saved) this.write({ front: "", back: "", added: draft.added + 1 });
          });
        })
      : null;
    this.button(row, draft.added > 0 ? t("common.done") : t("common.cancel"), done);
    if (draft.added > 0)
      row.createSpan({
        cls: "goodobsidian-cards-note",
        text: t("flashcards.added", { count: draft.added }),
      });
    const look = (): void => {
      const whole = draft.front.trim() !== "" && draft.back.trim() !== "";
      save.disabled = !whole;
      if (another) another.disabled = !whole;
    };
    look();
    front.focus();
  }

  /** Whether the card was saved; the editor stays otherwise, its words kept. */
  private saving = false;
  private async save({ id, deck, front, back }: Draft): Promise<boolean> {
    // A second tap while it is written makes no second card.
    if (this.saving) return false;
    this.saving = true;
    try {
      if (id !== undefined && deck !== undefined)
        return await this.store.edit(deck, id, front, back);
      const { notebook } = this;
      if (notebook) {
        const path = notebook.path();
        const page = notebook.pageIds()[notebook.current()];
        const card = { front, back, ...(page === undefined ? {} : { page }) };
        return path !== null && (await this.store.add(path, [card]));
      }
      const shown = this.deck;
      return shown !== null && (await this.store.addTo(shown, { front, back }));
    } finally {
      this.saving = false;
    }
  }

  // --- Studying -----------------------------------------------------------------------------------

  private study(cards: readonly string[]): void {
    this.run = new StudyRun(cards);
    this.paint();
  }

  /** Each returns whether the key was for it. */
  private reveal(): boolean {
    if (!this.run?.current || this.run.shown) return false;
    this.run.shown = true;
    this.paint();
    return true;
  }

  private grade(grade: Grade): boolean {
    const { run } = this;
    const card = run?.current;
    if (!run?.shown || card === undefined) return false;
    run.answered(grade, this.store.answer(card, grade));
    this.paint();
    return true;
  }

  private undo(): void {
    const last = this.run?.undo();
    if (last) this.store.undo(last.card, last.at);
    this.paint();
  }

  private paintStudy(run: StudyRun): void {
    // Deleted since, here or on another device: asked no more.
    while (run.current !== undefined && !this.store.card(run.current)) run.drop(run.current);
    const found = run.current === undefined ? null : this.store.card(run.current);
    if (!found) {
      this.paintFinished(run);
      return;
    }
    const { card, deck } = found;
    const top = this.contentEl.createDiv({ cls: "goodobsidian-cards-progress" });
    top.createEl("progress", { attr: { max: String(run.total), value: String(run.done) } });
    top.createSpan({ text: t("flashcards.progress", { done: run.done, total: run.total }) });
    const face = this.contentEl.createDiv({ cls: "goodobsidian-cards-face" });
    face.createDiv({ cls: "goodobsidian-cards-note", text: deck.title });
    this.words(face, card.front, "goodobsidian-cards-asked");
    if (run.shown) this.words(face, card.back, "goodobsidian-cards-answer");
    const small = this.contentEl.createDiv({ cls: "goodobsidian-cards-actions is-small" });
    this.button(small, t("common.undo"), () => this.undo(), {
      icon: "undo-2",
      enabled: run.canUndo,
    });
    this.button(small, t("flashcards.edit"), () => this.edit(deck, card), { icon: "pencil" });
    if (run.shown && this.canShowPage(deck, card))
      this.button(small, t("flashcards.showInNotes"), () => this.showPage(deck, card), {
        icon: "file-text",
      });
    if (!run.shown) {
      const show = this.button(this.contentEl, t("flashcards.show"), () => this.reveal(), {
        main: true,
      });
      show.addClass("goodobsidian-cards-show");
      return;
    }
    const grades = this.contentEl.createDiv({ cls: "goodobsidian-cards-grades" });
    const days = this.store.reviews.choices(card.id, nowOf(new Date()));
    const names = [
      t("flashcards.grade.again"),
      t("flashcards.grade.hard"),
      t("flashcards.grade.good"),
      t("flashcards.grade.easy"),
    ];
    GRADES.forEach((grade, i) => {
      const when = grade === AGAIN ? t("flashcards.soon") : spanText(days[i]);
      const button = grades.createEl("button", {
        cls: "goodobsidian-cards-grade clickable-icon",
        attr: {
          type: "button",
          "data-grade": String(grade),
          "aria-label": t("flashcards.gradeLabel", { grade: names[i], when }),
        },
      });
      button.createSpan({ text: names[i] });
      button.createSpan({ cls: "goodobsidian-cards-note", text: when });
      button.addEventListener("click", () => this.grade(grade));
    });
  }

  private paintFinished(run: StudyRun): void {
    const row = this.empty(
      run.done === 0 ? t("flashcards.nothingNow") : tn("flashcards.finished", run.done),
      t("flashcards.finishedHint"),
    );
    if (run.canUndo) this.button(row, t("flashcards.undoLast"), () => this.undo());
    this.button(
      row,
      t("common.done"),
      () => {
        if (this.panel.kind === "today") this.close();
        this.run = null;
        this.paint();
      },
      { main: true },
    );
  }

  // --- Make with AI --------------------------------------------------------------------------------

  private makerMoved(maker: FlashcardMaker): void {
    // A guide alone has nothing to check: the notebook shows it.
    if (!maker.pending && maker.guidePage !== null && maker.message === "" && this.making) {
      this.showGuide(maker.guidePage);
      return;
    }
    if (!this.draft && !this.run) this.paint();
  }

  private showGuide(page: number): void {
    this.close();
    this.notebook?.goToPage(page - 1);
  }

  /** Back to the notebook's cards, or away when the window was opened for this. */
  private leaveMaker(): void {
    this.making = false;
    if (this.panel.kind === "make") this.close();
    else this.paint();
  }

  private paintMaker(maker: FlashcardMaker, notebook: StudyNotebook): void {
    if (maker.message !== "")
      this.contentEl.createDiv({
        cls: "goodobsidian-cards-message",
        text: maker.message,
        attr: { role: "status" },
      });
    if (maker.step.kind === "choosing") this.paintChoosing(maker, notebook);
    else if (maker.step.kind === "working")
      this.paintWorking(maker, maker.step.done, maker.step.total);
    else this.paintChecking(maker, notebook);
  }

  private part(name: string): HTMLElement {
    const el = this.contentEl.createDiv({ cls: "goodobsidian-cards-part" });
    el.createDiv({ cls: "goodobsidian-cards-partname", text: name });
    return el;
  }

  private paintChoosing(maker: FlashcardMaker, notebook: StudyNotebook): void {
    const count = notebook.pageIds().length;
    const current = notebook.current() + 1;
    const choose = (change: Partial<PageChoice>): void => {
      maker.choice = { ...maker.choice, ...change };
    };
    if (count === 1) choose({ kind: "current" });
    if (maker.choice.kind !== "some") choose({ from: current, to: Math.min(count, current + 9) });
    const pages = this.part(t("flashcards.make.pages"));
    const kinds: [PageChoice["kind"], string][] = [
      ["current", t("flashcards.page", { page: current })],
    ];
    if (count > 1)
      kinds.push(["some", t("flashcards.make.some")], ["all", t("flashcards.make.all", { count })]);
    this.segments(pages, t("flashcards.make.pages"), kinds, maker.choice.kind, (kind) => {
      choose({ kind });
      this.paint();
    });
    if (maker.choice.kind === "some") {
      const row = pages.createDiv({ cls: "goodobsidian-cards-range" });
      const number = (label: string, key: "from" | "to"): void => {
        const field = row.createEl("input", {
          type: "number",
          attr: { min: "1", max: String(count), "aria-label": label },
        });
        field.value = String(maker.choice[key]);
        field.addEventListener("input", () => {
          choose({ [key]: Number(field.value) });
          say();
        });
        this.keyboard.watch(field, row);
      };
      number(t("flashcards.make.from"), "from");
      row.createSpan({ text: "–" });
      number(t("flashcards.make.to"), "to");
      row.createSpan({
        cls: "goodobsidian-cards-note",
        text: t("flashcards.make.of", { count }),
      });
    }
    if (count > MOST_PAGES && maker.choice.kind !== "current")
      pages.createDiv({
        cls: "goodobsidian-cards-note",
        text: t("flashcards.make.most", { count: MOST_PAGES }),
      });

    const offered = this.store.makeKinds(notebook);
    if (!offered.includes(maker.make)) maker.make = offered[0];
    if (offered.length > 1) {
      const names: Record<MakeKind, string> = {
        cards: t("flashcards.title"),
        guide: t("flashcards.make.guide"),
        both: t("flashcards.make.both"),
      };
      this.segments(
        this.part(t("flashcards.make.what")),
        t("flashcards.make.what"),
        offered.map((kind) => [kind, names[kind]]),
        maker.make,
        (kind) => {
          maker.make = kind;
          this.paint();
        },
      );
    }
    const wishes = this.field(
      this.contentEl,
      t("flashcards.make.instructions"),
      maker.wishes,
      (text) => (maker.wishes = text),
    );
    wishes.placeholder = t("flashcards.make.instructionsHint");
    wishes.rows = 2;

    const row = this.actions();
    this.button(row, t("flashcards.make.go"), () => void maker.start(notebook), {
      main: true,
      icon: "sparkles",
    });
    this.button(row, t("common.cancel"), () => this.leaveMaker());
    const sends = this.contentEl.createDiv({ cls: "goodobsidian-cards-note" });
    const after = {
      cards: t("flashcards.make.afterCards"),
      guide: t("flashcards.make.afterGuide"),
      both: t("flashcards.make.afterBoth"),
    }[maker.make];
    const say = (): void => {
      const sent = chosenPages(maker.choice, current, count).length;
      const target = targetLabel(this.store.plugin.textAiConfig());
      sends.setText(`${tn("flashcards.make.sends", sent, { target })} ${after}`);
    };
    say();
  }

  private paintWorking(maker: FlashcardMaker, done: number, total: number): void {
    const guide = maker.make !== "cards" && total > 0;
    const el = this.contentEl.createDiv({ cls: "goodobsidian-cards-empty" });
    setIcon(el.createDiv({ cls: "goodobsidian-cards-emptyicon is-working" }), "loader-2");
    el.createDiv({
      cls: "goodobsidian-cards-emptytitle",
      text: guide ? t("flashcards.make.writingGuide") : t("flashcards.make.makingCards"),
    });
    const where =
      total === 0
        ? t("flashcards.make.guideOn", { page: maker.guidePage ?? 0 })
        : guide && done >= total
          ? t("flashcards.make.joining")
          : total === 1
            ? t("flashcards.make.reading")
            : t("flashcards.make.done", { done, total });
    el.createDiv({ cls: "goodobsidian-cards-note", text: where, attr: { role: "status" } });
    if (maker.cards.length > 0)
      el.createDiv({
        cls: "goodobsidian-cards-note",
        text: tn("flashcards.make.soFar", maker.cards.length),
      });
    el.createDiv({ cls: "goodobsidian-cards-note", text: t("flashcards.make.closeHint") });
    this.button(el, t("flashcards.make.stop"), () => maker.stop());
  }

  private paintChecking(maker: FlashcardMaker, notebook: StudyNotebook): void {
    const guide = maker.guidePage;
    if (guide !== null) {
      const row = this.contentEl.createDiv({ cls: "goodobsidian-cards-guide" });
      setIcon(row.createSpan({ cls: "goodobsidian-cards-icon" }), "book-open");
      const words = row.createDiv({ cls: "goodobsidian-cards-words" });
      words.createDiv({ text: t("flashcards.make.guideOn", { page: guide }) });
      words.createDiv({
        cls: "goodobsidian-cards-note",
        text: t("flashcards.make.guideWait"),
      });
      this.button(row, t("flashcards.make.showGuide"), () => this.showGuide(guide));
    }
    this.contentEl.createDiv({
      cls: "goodobsidian-cards-note",
      text: t("flashcards.make.checkHint"),
    });
    for (const card of maker.cards) {
      const box = this.contentEl.createDiv({ cls: "goodobsidian-cards-made" });
      this.field(box, t("flashcards.question"), card.front, (text) => {
        card.front = text;
        look();
      }).rows = 2;
      this.field(box, t("flashcards.answer"), card.back, (text) => {
        card.back = text;
        look();
      }).rows = 2;
      if (card.number !== undefined)
        box.createDiv({
          cls: "goodobsidian-cards-note",
          text: t("flashcards.page", { page: card.number }),
        });
      switchRow(box, t("flashcards.make.keep"), card.on, (on) => {
        card.on = on;
        box.toggleClass("is-off", !on);
        look();
      });
      box.toggleClass("is-off", !card.on);
    }
    const row = this.actions();
    row.addClass("is-foot");
    const save = this.button(
      row,
      "",
      () => {
        const path = notebook.path();
        if (path === null || this.saving) return;
        this.saving = true;
        void maker
          .save(path)
          .then((saved) => {
            if (!saved) return;
            // With a guide made along with them: the notebook, at the guide.
            if (guide !== null) this.showGuide(guide);
            else this.leaveMaker();
          })
          .finally(() => (this.saving = false));
      },
      { main: true },
    );
    const look = (): void => {
      const count = maker.chosen.length;
      save.setText(tn("flashcards.make.save", count));
      save.disabled = count === 0;
    };
    look();
    this.button(row, t("flashcards.make.discard"), () => {
      void ConfirmModal.confirm(this.app, {
        title: t("flashcards.make.discardTitle"),
        message: t("flashcards.make.discardText"),
        cta: t("flashcards.make.discard"),
        warning: true,
      }).then((sure) => {
        if (!sure) return;
        maker.discard();
        this.leaveMaker();
      });
    });
  }
}

/** "1 day", "12 days", "3 months", "1.5 years". */
function spanText(days: number): string {
  const { count, unit } = spanOf(days);
  return tn(`flashcards.span.${unit}`, count);
}

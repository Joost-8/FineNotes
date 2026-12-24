/**
 * Flashcards: every notebook's cards and what was answered, read from their
 * files and written back (`model/flashcard-files.ts` says where,
 * `model/flashcards/` how). Home's line, the cards window and studying all
 * read this one.
 */

import { type App, Notice, type Plugin, type TAbstractFile, TFile } from "obsidian";
import { t } from "../i18n/translate";
import {
  carriedDeck,
  deckNamedAfter,
  deckOf,
  deckTitle,
  isDeckFile,
  isReviewLog,
  notebookOf,
  notebookTitle,
} from "../model/flashcard-files";
import { randomId } from "../model/device-pages-writer";
import { inkFileSuffix } from "../model/new-notebook";
import {
  type Flashcard,
  addCard,
  editCard,
  isCardFile,
  readDeck,
  removeCard,
  setPaused,
} from "../model/flashcards/deck";
import { Reviews, nowOf, reviewLine, tomorrowOf, undoLine } from "../model/flashcards/reviews";
import type { Grade } from "../model/flashcards/schedule";
import type { AiSetup } from "../recognition/ai-menu-model";
import type { AiVendorConfig } from "../recognition/ai-client";
import type { KeySlot } from "../recognition/audio-request";
import type { ChatImage } from "../recognition/ai-chat";
import { errorMessage } from "../util/errors";
import { readCardFiles } from "./card-files";
import { FlashcardMaker, type MakeKind } from "./flashcard-maker";
import { FlashcardsModal } from "./flashcards-modal";
import { ReviewLogs } from "./review-logs";

/** An open notebook, as the cards window and Make with AI use it. */
export interface StudyNotebook {
  /** The notebook's path; null once it is closed. */
  path: () => string | null;
  pageIds: () => string[];
  /** Zero-based index of the page being read. */
  current: () => number;
  goToPage: (index: number) => void;
  /** Pictures of pages (indexes) and the numbers they have. */
  pictures: (indexes: readonly number[]) => Promise<{ images: ChatImage[]; pageNumbers: number[] }>;
  /** Whether pages can be added (not on a single page, a board or a practice sheet). */
  takesPages: () => boolean;
  /** Puts a study guide after the last page; the index of its first page, null when it cannot. */
  addGuide: (guide: string) => number | null;
}

/** What the plugin does for the cards. */
export interface FlashcardsPlugin extends Plugin {
  isInkFile(file: TFile): boolean;
  textAiConfig(): AiVendorConfig;
  aiSetup(): AiSetup;
  confirmAiSend(
    target: { vendor: KeySlot; baseUrl: string },
    action: string,
    what: string,
  ): Promise<boolean>;
  openSettingsTab(): void;
}

/** A notebook's cards as read from their file. */
export interface CardSet {
  path: string;
  title: string;
  /** Its notebook is gone: the file stays, but its cards are not due. */
  orphan: boolean;
  cards: Flashcard[];
  paused: boolean;
}

/** This device's choices about the cards on Home. */
export interface CardChoices {
  onHome: boolean;
  /** Cards a day from Home; a notebook's own Study has no limit. */
  perDay: number;
  /** Home says nothing until then, ms since 1970. */
  snoozedUntil: number;
}

export const PER_DAY = [10, 20, 30, 50, 100] as const;
const CHOICES_KEY = "finenotes-flashcards";
/** How long file changes gather before the cards are read again. */
const REREAD_MS = 400;

const byPath = (a: CardSet, b: CardSet): number =>
  a.path.localeCompare(b.path, undefined, { numeric: true });

export class Flashcards {
  decks: CardSet[] = [];
  reviews = new Reviews();
  loaded = false;
  private readonly app: App;
  private readonly listeners = new Set<() => void>();
  private readonly makers = new Map<string, FlashcardMaker>();
  /** Goes up with every change here or on disk: a read that began before it is done again. */
  private changes = 0;
  private reading: Promise<void> | null = null;
  private stale = true;
  private timer = 0;
  private readonly logs: ReviewLogs;

  constructor(readonly plugin: FlashcardsPlugin) {
    this.app = plugin.app;
    this.logs = new ReviewLogs(this.app);
    const { vault } = this.app;
    const touched = (file: TAbstractFile, oldPath = file.path): void => {
      const ours = (path: string): boolean => isDeckFile(path) || isReviewLog(path);
      if (ours(file.path) || ours(oldPath)) this.reread();
    };
    // A notebook that comes or goes takes its cards in or out of what is due.
    const listed = (file: TAbstractFile, oldPath = file.path): void => {
      const notebook = file instanceof TFile && this.plugin.isInkFile(file);
      if (notebook || inkFileSuffix(oldPath)) this.reread();
      else touched(file, oldPath);
    };
    plugin.registerEvent(vault.on("create", (file) => listed(file)));
    plugin.registerEvent(vault.on("modify", (file) => touched(file)));
    plugin.registerEvent(vault.on("delete", (file) => listed(file)));
    plugin.registerEvent(
      vault.on("rename", (file, oldPath) => {
        listed(file, oldPath);
        this.follow(file, oldPath);
      }),
    );
    plugin.register(() => window.clearTimeout(this.timer));
  }

  /** Called after anything changed; returns how to stop. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private changed(): void {
    for (const listener of [...this.listeners]) listener();
  }

  // --- The window -------------------------------------------------------------------

  /** The cards of `notebook`, or the notebooks that have cards. */
  open(notebook: StudyNotebook | null): void {
    new FlashcardsModal(this, notebook ? { kind: "notebook", notebook } : { kind: "all" }).open();
  }

  /** Make with AI in `notebook`. */
  openMake(notebook: StudyNotebook): void {
    new FlashcardsModal(this, { kind: "make", notebook }).open();
  }

  /** Today's cards of every notebook. */
  openToday(): void {
    new FlashcardsModal(this, { kind: "today" }).open();
  }

  // --- Reading ------------------------------------------------------------------------

  private reread(): void {
    this.stale = true;
    this.changes++;
    // Nobody looks at the cards: they are read when somebody does.
    if (this.listeners.size === 0) return;
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.load(), REREAD_MS);
  }

  /** Reads the card files and every device's answers, when they changed since the last time. */
  load(): Promise<void> {
    if (!this.stale) return Promise.resolve();
    this.reading ??= this.read().finally(() => (this.reading = null));
    return this.reading;
  }

  private async read(): Promise<void> {
    const { vault } = this.app;
    let began: number;
    let texts: Map<string, string | null>;
    let logs: string[];
    do {
      await this.logs.settled();
      began = this.changes;
      texts = await readCardFiles(this.app, (path) => this.isNotebook(path));
      logs = await Promise.all(
        vault
          .getFiles()
          .filter((file) => isReviewLog(file.path))
          // Gone or unreadable meanwhile: read again when it is back.
          .map((file) => vault.cachedRead(file).catch(() => "")),
      );
    } while (this.changes !== began);
    const notebooks = this.notebooks();
    const decks = [...texts].flatMap(([path, text]) =>
      text === null ? [] : [this.setOf(path, text, notebooks)],
    );
    const reviews = Reviews.read([...logs, this.logs.unsaved()]);
    // Mostly what was just written here: painting the same again would take a tap away.
    const same =
      this.loaded &&
      reviews.key() === this.reviews.key() &&
      JSON.stringify(decks.sort(byPath)) === JSON.stringify(this.decks);
    this.decks = decks.sort(byPath);
    this.reviews = reviews;
    this.stale = false;
    this.loaded = true;
    if (!same) this.changed();
  }

  private isNotebook(path: string): boolean {
    const file = this.app.vault.getFileByPath(path);
    return file !== null && this.plugin.isInkFile(file);
  }

  private notebooks(): string[] {
    const files = this.app.vault.getFiles().filter((file) => this.plugin.isInkFile(file));
    return files.map((file) => file.path);
  }

  private setOf(path: string, text: string, notebooks = this.notebooks()): CardSet {
    const orphan = notebookOf(path, notebooks) === null;
    return { path, title: deckTitle(path), orphan, ...readDeck(text) };
  }

  /** The paths among `files` that hold flashcards; until they are read, those with the name for it. */
  filesOf(files: readonly TFile[]): string[] {
    const named = files.map((file) => file.path).filter(isDeckFile);
    if (!this.loaded) return named;
    const known = new Set(this.decks.map((deck) => deck.path));
    return named.filter((path) => known.has(path));
  }

  // --- Asking -------------------------------------------------------------------------

  private deckPath(note: string): string {
    return deckOf(note, this.filesOf(this.app.vault.getFiles()));
  }

  setOfNote(note: string): CardSet | null {
    const path = this.deckPath(note);
    return this.decks.find((deck) => deck.path === path) ?? null;
  }

  card(id: string): { card: Flashcard; deck: CardSet } | null {
    for (const deck of this.decks) {
      const card = deck.cards.find((one) => one.id === id);
      if (card) return { card, deck };
    }
    return null;
  }

  /** Today's cards of every notebook that is there and not paused, within the daily limit. */
  today(): string[] {
    const cards = this.decks
      .filter((deck) => !deck.paused && !deck.orphan)
      .flatMap((deck) => deck.cards);
    const ids = [...new Set(cards.map((card) => card.id))];
    return this.reviews.queue(ids, nowOf(new Date()), this.choices.perDay).cards;
  }

  /** All of one notebook's cards that are due or new. */
  waiting(deck: CardSet): string[] {
    return this.reviews.queue(
      deck.cards.map((card) => card.id),
      nowOf(new Date()),
    ).cards;
  }

  /** The file of the notebook a card file belongs to. */
  notebookFile(deck: CardSet): TFile | null {
    const path = notebookOf(deck.path, this.notebooks());
    return path === null ? null : this.app.vault.getFileByPath(path);
  }

  /** Opens `file` in a tab, on the page with this id when there is one. */
  async openNotebook(file: TFile, pageId?: string): Promise<void> {
    const leaf = this.app.workspace.getLeaf("tab");
    await leaf.openFile(file);
    if (pageId === undefined) return;
    // The notebook is there a moment after its tab.
    for (let tries = 0; tries < 50; tries++) {
      const view = leaf.view as { studyNotebook?: () => StudyNotebook };
      const notebook = view.studyNotebook?.();
      const index = notebook?.pageIds().indexOf(pageId) ?? -1;
      if (notebook && index >= 0) return notebook.goToPage(index);
      await new Promise((done) => window.setTimeout(done, 100));
    }
  }

  // --- Cards --------------------------------------------------------------------------

  /**
   * Changes a card file as it is on disk now, so an edit made elsewhere since
   * it was read is kept. A note of the user's own with that name is left as it
   * is. False when it could not, after saying why.
   */
  private async change(path: string, edit: (text: string) => string | null): Promise<boolean> {
    const { vault } = this.app;
    const name = path.slice(path.lastIndexOf("/") + 1);
    let next: string | null = null;
    let foreign = false;
    try {
      const file = vault.getFileByPath(path);
      if (file) {
        await vault.process(file, (text) => {
          foreign = text.trim() !== "" && !isCardFile(text, true);
          next = foreign ? null : edit(text);
          return next ?? text;
        });
      } else {
        next = edit("");
        if (next !== null) await vault.create(path, next);
      }
    } catch (error) {
      new Notice(t("flashcards.notSaved", { why: errorMessage(error, "") }));
      return false;
    }
    if (next === null) {
      new Notice(t(foreign ? "flashcards.ownNote" : "flashcards.gone", { file: name }));
      return false;
    }
    this.changes++;
    this.decks = [...this.decks.filter((deck) => deck.path !== path), this.setOf(path, next)].sort(
      byPath,
    );
    this.changed();
    return true;
  }

  /** Adds cards to the file of the notebook at `note`, made with its first card. */
  add(note: string, cards: readonly Omit<Flashcard, "id">[]): Promise<boolean> {
    return this.change(this.deckPath(note), (text) =>
      cards.reduce(
        (all, card) => addCard(all, notebookTitle(note), { ...card, id: randomId() }),
        text,
      ),
    );
  }

  /** Adds a card to a card file opened from the list of all. */
  addTo(deck: CardSet, card: Omit<Flashcard, "id">): Promise<boolean> {
    return this.change(deck.path, (text) => addCard(text, deck.title, { ...card, id: randomId() }));
  }

  edit(deck: string, id: string, front: string, back: string): Promise<boolean> {
    return this.change(deck, (text) => editCard(text, id, front, back));
  }

  remove(deck: string, id: string): Promise<boolean> {
    return this.change(deck, (text) => removeCard(text, id));
  }

  pause(deck: string, paused: boolean): Promise<boolean> {
    return this.change(deck, (text) => setPaused(text, paused));
  }

  // --- Answers ------------------------------------------------------------------------

  /** Records an answer; when it was given, to take it back by. */
  answer(id: string, grade: Grade): number {
    const at = Date.now();
    this.reviews.add(id, at, grade);
    this.log(reviewLine(id, at, grade));
    return at;
  }

  undo(id: string, at: number): void {
    this.reviews.undo(id, at);
    this.log(undoLine(id, at));
  }

  /** Adds a line to this device's own log. */
  private log(line: string): void {
    this.changes++;
    this.logs.add(line);
    this.changed();
  }

  // --- Made by the AI service -----------------------------------------------------------

  /** A notebook's cards in the making, kept until they are saved or discarded. */
  maker(note: string): FlashcardMaker {
    let maker = this.makers.get(note);
    if (!maker) this.makers.set(note, (maker = new FlashcardMaker(this)));
    return maker;
  }

  makeKinds(notebook: StudyNotebook): MakeKind[] {
    return notebook.takesPages() ? ["cards", "guide", "both"] : ["cards"];
  }

  // --- Following the notebook --------------------------------------------------------------

  /** A renamed or moved notebook takes its card file along. */
  private follow(file: TAbstractFile, oldPath: string): void {
    const maker = this.makers.get(oldPath);
    if (maker) {
      this.makers.delete(oldPath);
      this.makers.set(file.path, maker);
    }
    if (!(file instanceof TFile) || !this.plugin.isInkFile(file)) return;
    const { vault } = this.app;
    const move = carriedDeck(oldPath, file.path, (at) => vault.getAbstractFileByPath(at) !== null);
    const deck = move && vault.getFileByPath(move.from);
    if (deck) void this.carry(deck, file);
  }

  /**
   * Gives the card file the name and folder of its notebook. The notebook's
   * own folder may be getting its new name at this very moment, and either
   * move can miss the other: looked at again until the two are together.
   */
  private async carry(deck: TFile, note: TFile): Promise<void> {
    const { vault, fileManager } = this.app;
    let failed: unknown;
    for (const wait of [0, 100, 500, 2000]) {
      await new Promise((done) => window.setTimeout(done, wait));
      const target = deckNamedAfter(note.path);
      if (deck.path === target || vault.getFileByPath(deck.path) !== deck) return;
      const taken = vault.getAbstractFileByPath(target);
      if (taken && taken !== deck && target.toLowerCase() !== deck.path.toLowerCase()) return;
      try {
        if (!isCardFile(await vault.cachedRead(deck), true)) return;
        await fileManager.renameFile(deck, deckNamedAfter(note.path));
        failed = undefined;
      } catch (error) {
        failed = error;
      }
    }
    if (failed) console.error("FineNotes: the flashcards did not follow their notebook", failed);
  }

  // --- Home ---------------------------------------------------------------------------------

  get choices(): CardChoices {
    let kept: Partial<CardChoices> = {};
    try {
      const raw: unknown = this.app.loadLocalStorage(CHOICES_KEY);
      if (typeof raw === "string") kept = (JSON.parse(raw) ?? {}) as Partial<CardChoices>;
    } catch {
      // Unreadable: as they are at first.
    }
    const { onHome, perDay, snoozedUntil } = kept;
    return {
      onHome: onHome !== false,
      perDay: typeof perDay === "number" && perDay >= 1 ? perDay : 20,
      snoozedUntil: typeof snoozedUntil === "number" ? snoozedUntil : 0,
    };
  }

  choose(change: Partial<CardChoices>): void {
    this.app.saveLocalStorage(CHOICES_KEY, JSON.stringify({ ...this.choices, ...change }));
    this.changed();
  }

  /** Nothing more on Home until four in the morning, when a new day of study starts. */
  notToday(): void {
    this.choose({ snoozedUntil: tomorrowOf(new Date()) });
  }
}

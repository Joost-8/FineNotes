/**
 * What the AI service makes of one notebook's pages: flashcards, a study
 * guide, or both. Cards wait here until they are saved or discarded, also
 * when the window is closed meanwhile; nothing is saved before. A guide goes
 * on pages after the last one as soon as it is written.
 */

import { t } from "../i18n/translate";
import { type PageChoice, chosenPages } from "../model/flashcards/page-choice";
import type { ChatImage } from "../recognition/ai-chat";
import { type AiVendorConfig, askOnce, targetLabel } from "../recognition/ai-client";
import {
  CARDS_SYSTEM,
  CARD_PAGES_AT_ONCE,
  cardsFromGuide,
  cardsQuestion,
  readCards,
} from "../recognition/flashcard-prompt";
import {
  GUIDE_PAGES_AT_ONCE,
  GUIDE_SYSTEM,
  guideQuestion,
  joinGuide,
} from "../recognition/study-guide-prompt";
import { errorMessage } from "../util/errors";
import type { Flashcards, StudyNotebook } from "./flashcards";

export type MakeKind = "cards" | "guide" | "both";

/** A suggested card, as the user changes it. */
export interface MadeCard {
  front: string;
  back: string;
  /** The page it is from: its id, and its number when it was made. */
  page?: string;
  number?: number;
  /** Saved with the others; off: left out. */
  on: boolean;
}

export type MakeStep =
  | { kind: "choosing" }
  /** `done` of `total` pages sent and answered; `total` 0: the cards of a guide, whose pages are read. */
  | { kind: "working"; done: number; total: number }
  | { kind: "checking" };

const ready = (card: MadeCard): boolean =>
  card.on && card.front.trim() !== "" && card.back.trim() !== "";

export class FlashcardMaker {
  step: MakeStep = { kind: "choosing" };
  cards: MadeCard[] = [];
  /** What went wrong, or that there was nothing to make. */
  message = "";
  make: MakeKind = "cards";
  choice: PageChoice = { kind: "current", from: 1, to: 1 };
  wishes = "";
  /** The page (from 1) the guide that was just made starts on. */
  guidePage: number | null = null;
  /** A guide that could not go in yet: its notebook was closed meanwhile. */
  private unplaced: string | null = null;
  /** The run under way; another object, or null, once it was stopped. */
  private run: object | null = null;
  /** The service agreed to for this run: a switch in the settings waits for the next one. */
  private service: AiVendorConfig | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly store: Flashcards) {}

  /** Called when the step or the message changes; returns how to stop. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private show(step: MakeStep): void {
    this.step = step;
    for (const listener of [...this.listeners]) listener();
  }

  /** Whether it shows without being asked for: at work, or cards to look at. */
  get pending(): boolean {
    return this.step.kind !== "choosing";
  }

  get chosen(): MadeCard[] {
    return this.cards.filter(ready);
  }

  /** Sends the pages, some at a time, and shows what comes back. */
  async start(notebook: StudyNotebook): Promise<void> {
    if (this.run) return;
    const numbers = chosenPages(this.choice, notebook.current() + 1, notebook.pageIds().length);
    if (numbers.length === 0) return;
    const run = (this.run = {});
    this.message = "";
    this.guidePage = null;
    const live = (): boolean => this.run === run;
    try {
      const { plugin } = this.store;
      const what = t("flashcards.make.consentWhat");
      const service = plugin.textAiConfig();
      if (!(await plugin.confirmAiSend(service, t("flashcards.make"), what))) return;
      if (!live()) return;
      this.service = service;
      this.show({ kind: "working", done: 0, total: numbers.length });
      if (this.make === "cards") await this.makeCards(notebook, numbers, live);
      else await this.makeGuide(notebook, numbers, live);
    } catch (error) {
      if (!live()) return;
      const why = errorMessage(error, "");
      this.message =
        this.guidePage === null
          ? why
          : t("flashcards.make.guideNoCards", { page: this.guidePage, why });
    } finally {
      if (live()) this.finish();
    }
  }

  /** Stops; the cards that came are kept, an answer still to come is not looked at. */
  stop(): void {
    if (this.run) this.finish();
  }

  private finish(): void {
    this.run = null;
    this.show({ kind: this.cards.length > 0 ? "checking" : "choosing" });
  }

  private agreed(): AiVendorConfig {
    if (!this.service) throw new Error("No AI service was agreed to for this run.");
    return this.service;
  }

  private ask(system: string, text: string, images: ChatImage[] = []) {
    return askOnce(this.agreed(), system, { role: "user", text, images });
  }

  /** The questions there are cards for, in the notebook's file and here. */
  private known(notebook: StudyNotebook): string[] {
    const path = notebook.path();
    const saved = path === null ? [] : (this.store.setOfNote(path)?.cards ?? []);
    return [...saved, ...this.cards].map((card) => card.front);
  }

  private async makeCards(
    notebook: StudyNotebook,
    numbers: readonly number[],
    live: () => boolean,
  ): Promise<void> {
    await this.store.load();
    const ids = notebook.pageIds();
    const known = this.known(notebook);
    let made = 0;
    for (let at = 0; at < numbers.length; at += CARD_PAGES_AT_ONCE) {
      if (notebook.path() === null) {
        this.message = t("flashcards.make.closed");
        return;
      }
      const asking = numbers.slice(at, at + CARD_PAGES_AT_ONCE);
      const { images, pageNumbers } = await notebook.pictures(asking.map((n) => n - 1));
      if (!live()) return;
      if (images.length > 0) {
        const answer = await this.ask(
          CARDS_SYSTEM,
          cardsQuestion(pageNumbers, this.wishes, known),
          images,
        );
        if (!live()) return;
        const fresh = this.take(answer, pageNumbers, known, ids);
        known.push(...fresh);
        made += fresh.length;
      }
      this.show({
        kind: "working",
        done: Math.min(at + CARD_PAGES_AT_ONCE, numbers.length),
        total: numbers.length,
      });
    }
    if (made === 0 && this.message === "") this.message = t("flashcards.make.noNew");
  }

  /** The cards of an answer, added to those to check; their questions. */
  private take(
    answer: { text: string; cutOff: boolean },
    pages: readonly number[],
    known: readonly string[],
    ids: readonly string[],
  ): string[] {
    const cards = readCards(answer.text, pages, known);
    if (cards === null) {
      const label = targetLabel(this.agreed());
      throw new Error(t("flashcards.make.notCards", { label }));
    }
    for (const { front, back, page: number } of cards) {
      const page = number === undefined ? undefined : ids[number - 1];
      this.cards.push({
        front,
        back,
        on: true,
        ...(number === undefined ? {} : { number }),
        ...(page === undefined ? {} : { page }),
      });
    }
    if (answer.cutOff) this.message = t("flashcards.make.cutCards");
    return cards.map((card) => card.front);
  }

  /** The guide, and with "both" the cards made from it: the pages go to the service once. */
  private async makeGuide(
    notebook: StudyNotebook,
    numbers: readonly number[],
    live: () => boolean,
  ): Promise<void> {
    const both = this.make === "both";
    const ids = notebook.pageIds();
    const guide = await this.writeGuide(notebook, numbers, live);
    if (guide === null || !live()) return;
    if (guide.cutOff) this.message = t("flashcards.make.cutGuide");
    this.unplaced = guide.text;
    if (!this.place(notebook)) throw new Error(t("flashcards.make.notPlaced"));
    if (!both) return;
    this.show({ kind: "working", done: 0, total: 0 });
    await this.store.load();
    const known = this.known(notebook);
    const answer = await this.ask(CARDS_SYSTEM, cardsFromGuide(guide.text, this.wishes, known));
    if (!live()) return;
    if (this.take(answer, numbers, known, ids).length === 0 && this.message === "")
      this.message = t("flashcards.make.noNew");
  }

  /** The guide's text; null when it was stopped. */
  private async writeGuide(
    notebook: StudyNotebook,
    numbers: readonly number[],
    live: () => boolean,
  ): Promise<{ text: string; cutOff: boolean } | null> {
    const parts: string[] = [];
    let cutOff = false;
    // The one answer is the guide itself, not notes for it.
    const whole = numbers.length <= GUIDE_PAGES_AT_ONCE;
    for (let at = 0; at < numbers.length; at += GUIDE_PAGES_AT_ONCE) {
      if (notebook.path() === null) throw new Error(t("flashcards.make.closed"));
      const asking = numbers.slice(at, at + GUIDE_PAGES_AT_ONCE);
      const { images, pageNumbers } = await notebook.pictures(asking.map((n) => n - 1));
      if (!live()) return null;
      if (images.length > 0) {
        const answer = await this.ask(
          GUIDE_SYSTEM,
          guideQuestion(pageNumbers, whole, this.wishes),
          images,
        );
        if (!live()) return null;
        parts.push(answer.text);
        cutOff ||= answer.cutOff;
      }
      this.show({
        kind: "working",
        done: Math.min(at + GUIDE_PAGES_AT_ONCE, numbers.length),
        total: numbers.length,
      });
    }
    if (parts.length === 0) throw new Error(t("flashcards.make.unread"));
    if (whole) return { text: parts[0], cutOff };
    const joined = await this.ask(GUIDE_SYSTEM, joinGuide(parts, this.wishes));
    return { text: joined.text, cutOff: cutOff || joined.cutOff };
  }

  /** Puts a guide that waits on pages of `notebook`; false when there is none or it could not. */
  place(notebook: StudyNotebook): boolean {
    if (this.unplaced === null || notebook.path() === null) return false;
    const index = notebook.addGuide(this.unplaced);
    if (index === null) return false;
    this.unplaced = null;
    this.guidePage = index + 1;
    return true;
  }

  /** Saves the chosen cards to the file of the notebook at `note`; false when that failed. */
  async save(note: string): Promise<boolean> {
    const cards = this.chosen.map(({ front, back, page }) => ({
      front,
      back,
      ...(page === undefined ? {} : { page }),
    }));
    if (!(await this.store.add(note, cards))) return false;
    this.discard();
    return true;
  }

  discard(): void {
    this.cards = [];
    this.message = "";
    this.guidePage = null;
    this.show({ kind: "choosing" });
  }
}

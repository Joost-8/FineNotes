/**
 * One Ask AI conversation, owned by the notebook's view rather than the
 * dialog, so closing the dialog loses nothing: the chat, a question still
 * waiting for its answer, the half-typed draft and the pages picked are all
 * here when it opens again. The dialog only draws this and listens for
 * `onChange`.
 *
 * Pages: the user picks up to `ASK_MAX_PAGES`, starting with the page being
 * read. A question sends the images of the picked pages the conversation has
 * not seen yet, so pages can be added mid-chat; pages already sent stay in
 * the history.
 *
 * Saving is optional and can be switched either way at any time: on, the chat
 * is written to the notebook's AI chats folder after every answer; off, a file
 * it already wrote is removed. A saved chat can be loaded back; its questions
 * have no images then (they are not stored), so the next follow-up renders
 * the same pages again before it is sent.
 *
 * No DOM, no Obsidian, no network: everything with a side effect is a
 * dependency, so the whole conversation is testable.
 */

import {
  ASK_MAX_PAGES,
  type ChatFile,
  type ChatImage,
  type ChatTurn,
  buildAskFirstTurn,
} from "./ai-chat";
import { attachRefusal } from "./ask-attachments";
import type { AskUsage } from "./ask-usage";
import type { SavedChat } from "./ask-chat-file";
import { english, t, tn } from "../i18n/translate";
import { errorMessage } from "../util/errors";

export interface AskPagesResult {
  images: ChatImage[];
  /** 1-based, in the same order as `images`. */
  pageNumbers: number[];
  totalPages: number;
}

export interface AskSessionDeps {
  /** The notebook's vault path, for a saved chat's link back. */
  notebookPath: () => string;
  /** The one-time consent. False = the user declined. */
  confirm: () => Promise<boolean>;
  /** Render these 1-based pages; pages with nothing on them are left out. */
  preparePages: (pageNumbers: readonly number[]) => Promise<AskPagesResult>;
  /**
   * Send the conversation; resolves to the answer's markdown and what was
   * done in the notebook on the way (Claude's tools). `onStatus` says what
   * is happening meanwhile ("Reading page 3…").
   */
  ask: (
    turns: readonly ChatTurn[],
    onStatus: (status: string) => void,
    /** The answer's words so far, where they come in as they are written. */
    onText: (text: string) => void,
  ) => Promise<{
    text: string;
    shown?: string;
    actions?: readonly string[];
    notes?: readonly string[];
    /** For each action, the number of what it changed in the notebook, or null. */
    changes?: readonly (number | null)[];
    usage?: AskUsage;
  }>;
  /** Write the chat; `path` is where it was written before (null the first time). Resolves to its path. */
  save: (chat: SavedChat, path: string | null) => Promise<string>;
  /** Remove a saved chat's file. */
  unsave: (path: string) => Promise<void>;
  /** Read an attached file from the vault again (a reloaded chat's); null when it is gone. */
  readFile: (path: string) => Promise<ChatFile | null>;
  now: () => Date;
}

/** What Ask AI asks before it changes something of the user's: a setting, with its value now and the new one. */
export interface AskPermit {
  title: string;
  from: string;
  to: string;
  /** What it does, in a line. */
  line?: string;
}

/** A question sent and not yet answered, or one that failed. */
export interface AskOutstanding {
  question: string;
  /** What is happening, for the dots ("Reading pages 2, 3…"); "" while waiting for the answer. */
  status: string;
  /** Set when it failed. */
  error?: string;
  /** The answer as far as it is written. */
  partial?: string;
  /** What the user has to say yes or no to first. */
  permit?: AskPermit;
}

export class AskSession {
  /** Oldest first; only answered questions are in it. */
  turns: ChatTurn[] = [];
  draft = "";
  outstanding: AskOutstanding | null = null;
  /** Whether this chat is to be kept in the AI chats folder. */
  save: boolean;
  /** Where it is saved, once written. */
  savedPath: string | null = null;
  /** 1-based, ascending: the pages picked for the next question. */
  selected: number[];
  /** The notebook's page count, for the line naming the pages and for saving. */
  totalPages: number;
  /** Files attached to the next question. */
  attachments: ChatFile[] = [];
  /** The page picker's list of the notebook's PDFs was closed; it stays closed. */
  pdfListClosed = false;
  /**
   * A new chat starts with the page being read picked; false (the setting
   * "Attach the page", FineNotes discussion #107) starts it with none.
   */
  attachPage: boolean;
  /**
   * An endless board (FineNotes#46): its one page is sent with every
   * question, as the screen shows it then (`preparePages` renders what is
   * in view), so there is nothing to pick and nothing already sent.
   */
  readonly screen: boolean;
  private created: string | null = null;
  /** Bumped by every new chat, so an answer to an old one is dropped. */
  private generation = 0;
  private readonly listeners = new Set<() => void>();
  private answerPermit: ((yes: boolean) => void) | null = null;

  constructor(
    private readonly deps: AskSessionDeps,
    options: {
      page: number;
      totalPages: number;
      save: boolean;
      attachPage?: boolean;
      screen?: boolean;
    },
  ) {
    this.totalPages = options.totalPages;
    this.save = options.save;
    this.attachPage = options.attachPage !== false;
    this.screen = options.screen === true;
    this.selected = this.startPages(options.page);
  }

  /** What a new chat on `page` starts with picked. */
  private startPages(page: number): number[] {
    if (this.screen) return [1];
    return this.attachPage && page >= 1 && page <= this.totalPages ? [page] : [];
  }

  get busy(): boolean {
    return this.outstanding !== null && this.outstanding.error === undefined;
  }

  /** Nothing asked yet, and nothing on its way. */
  get empty(): boolean {
    return this.turns.length === 0 && this.outstanding === null;
  }

  /** 1-based pages whose images the conversation already has. */
  get sentPages(): Set<number> {
    return new Set(this.turns.flatMap((turn) => turn.pages ?? []));
  }

  /** Files the conversation already has. */
  get sentFiles(): ChatFile[] {
    return this.turns.flatMap((turn) => [...(turn.files ?? [])]);
  }

  /** Attach `file` to the next question; resolves to why it cannot be, or null once it is. */
  /** Which chat this is: a new chat or a loaded one gets another number. */
  get chatId(): number {
    return this.generation;
  }

  attach(file: ChatFile): string | null {
    const refusal = attachRefusal(file, [...this.attachments, ...this.sentFiles]);
    if (refusal) return refusal;
    this.attachments = [...this.attachments, file];
    this.changed();
    return null;
  }

  /**
   * Attach `file` to the next question in place of the pages picked for it
   * (the lasso's Ask AI sends the selection, not its whole page): pages the
   * chat already has stay picked. Resolves to why it cannot be, or null.
   */
  attachInstead(file: ChatFile): string | null {
    const refusal = attachRefusal(file, [...this.attachments, ...this.sentFiles]);
    if (refusal) return refusal;
    const sent = this.sentPages;
    this.selected = this.selected.filter((p) => sent.has(p));
    this.attachments = [...this.attachments, file];
    this.changed();
    return null;
  }

  /** Take a file off the next question. */
  detach(file: ChatFile): void {
    const next = this.attachments.filter((f) => f !== file);
    if (next.length === this.attachments.length) return;
    this.attachments = next;
    this.changed();
  }

  /** Call `listener` on every change; returns the unsubscribe. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private changed(): void {
    for (const listener of [...this.listeners]) listener();
  }

  /**
   * Pick these pages (1-based) for the next question: in range, no repeats,
   * ascending, at most `ASK_MAX_PAGES` (the first ones given win).
   */
  setSelection(pages: readonly number[]): void {
    const valid = pages.filter((p) => Number.isInteger(p) && p >= 1 && p <= this.totalPages);
    const next = [...new Set(valid)].slice(0, ASK_MAX_PAGES).sort((a, b) => a - b);
    if (next.length === this.selected.length && next.every((p, i) => p === this.selected[i])) {
      return;
    }
    this.selected = next;
    this.changed();
  }

  /** Add or remove one page; adding past the limit does nothing. */
  togglePage(page: number): void {
    if (this.selected.includes(page)) {
      this.setSelection(this.selected.filter((p) => p !== page));
    } else if (this.selected.length < ASK_MAX_PAGES) {
      this.setSelection([...this.selected, page]);
    }
  }

  /** The notebook gained or lost pages: keep the selection in range. */
  setTotalPages(total: number): void {
    if (total === this.totalPages) return;
    this.totalPages = total;
    this.setSelection(this.selected);
  }

  /**
   * Start over on `page` (with no page picked when `attachPage` is off).
   * The saved file of the old chat stays.
   */
  newChat(page: number): void {
    if (this.busy) return;
    this.generation++;
    this.turns = [];
    this.outstanding = null;
    this.savedPath = null;
    this.created = null;
    this.attachments = [];
    this.selected = this.startPages(page);
    this.changed();
  }

  /**
   * Before anything is asked or attached, the chat follows the page being
   * read: it starts as a new chat on `page` would. Once a file is attached,
   * what is picked is the user's (or the lasso's) and stays.
   */
  follow(page: number): void {
    if (!this.empty || this.attachments.length > 0) return;
    this.setSelection(this.startPages(page));
  }

  /** Continue a saved chat. The pages its questions sent stay picked. */
  load(chat: SavedChat, path: string): void {
    if (this.busy) return;
    this.generation++;
    this.turns = chat.turns.map((turn) => ({
      role: turn.role,
      text: turn.text,
      ...(turn.pages?.length ? { pages: [...turn.pages] } : {}),
      // Names only, for now: the next question reads them again (`withImages`).
      ...(turn.files?.length
        ? { files: turn.files.map((f) => ({ name: f.name, mimeType: "", path: f.path })) }
        : {}),
    }));
    this.outstanding = null;
    this.attachments = [];
    this.save = true;
    this.savedPath = path;
    this.created = chat.created || null;
    this.selected = [...this.sentPages]
      .filter((p) => p <= this.totalPages)
      .sort((a, b) => a - b)
      .slice(0, ASK_MAX_PAGES);
    this.changed();
  }

  /** Ask `question`; resolves once it is answered or has failed. */
  async send(question: string): Promise<void> {
    const text = question.trim();
    if (!text || this.busy) return;
    const generation = this.generation;
    const first = this.turns.length === 0;
    const sent = this.sentPages;
    const newPages = this.screen ? [...this.selected] : this.selected.filter((p) => !sent.has(p));
    const files = [...this.attachments];
    const reading = [
      ...(newPages.length ? [this.screen ? "the screen" : pagesPhrase(newPages)] : []),
      ...files.map((f) => f.name),
    ];
    this.outstanding = {
      question: text,
      status: reading.length ? t("ai.ask.reading", { items: listPhrase(reading) }) : "",
    };
    this.changed();
    const stale = (): boolean => generation !== this.generation;
    try {
      if (!(await this.deps.confirm())) {
        if (!stale()) {
          this.outstanding = null;
          this.changed();
        }
        return;
      }
      // The files are on their way: they leave the field now, not when the
      // answer comes. A question that fails gives them back for Try again.
      if (files.length && !stale()) {
        this.attachments = this.attachments.filter((f) => !files.includes(f));
        this.changed();
      }
      const history = await this.withImages();
      if (stale()) return;
      let turn: ChatTurn = { role: "user", text, shown: text };
      if (newPages.length) {
        const pages = await this.deps.preparePages(newPages);
        if (stale()) return;
        // Blank pages send nothing: the question goes on its own, as one
        // asked with no page picked does.
        if (pages.images.length > 0) turn = this.questionWithPages(text, pages, first);
        this.outstanding = { question: text, status: "" };
        this.changed();
      }
      if (files.length) turn = { ...turn, files };
      const on = (news: Partial<AskOutstanding>): void => {
        if (stale() || !this.outstanding || this.outstanding.error !== undefined) return;
        this.outstanding = { ...this.outstanding, ...news };
        this.changed();
      };
      const answer = await this.deps.ask(
        [...history, turn],
        (status) => on({ status }),
        (partial) => on({ partial, status: "" }),
      );
      if (stale()) return;
      const actions = answer.actions ?? [];
      // An answer is never empty in the history: the API refuses an empty turn.
      // What goes back to the model stays English (the tools' own results);
      // the chat shows the same in the interface's language.
      const answered = answer.text.trim();
      const changes = answer.changes ?? [];
      // The model is told which changes it made, by number, so a later question
      // can take them back (undo_changes); the chat shows them as controls.
      const said =
        (answered || answer.notes?.join("\n") || english("ai.ask.done")) +
        changesLine(changes, answer.notes ?? []);
      const shown = answer.shown?.trim() || answered || actions.join("\n") || t("ai.ask.done");
      this.created ??= this.deps.now().toISOString();
      // Only a question that was answered joins the history, so a failed one
      // can simply be asked again.
      this.turns = [
        ...history,
        turn,
        {
          role: "assistant",
          text: said,
          ...(shown !== said ? { shown } : {}),
          ...(actions.length ? { actions } : {}),
          ...(changes.some((id) => id !== null) ? { changes } : {}),
          ...(answer.usage ? { usage: answer.usage } : {}),
        },
      ];
      this.outstanding = null;
      this.changed();
      await this.persist();
    } catch (error) {
      if (stale()) return;
      this.attachments = [
        ...files.filter((f) => !this.attachments.includes(f)),
        ...this.attachments,
      ];
      this.outstanding = { question: text, status: "", error: errorMessage(error) };
      this.changed();
    }
  }

  /** Ask the user, in the chat, before something is changed; resolves to their answer. */
  permit(question: AskPermit): Promise<boolean> {
    if (!this.busy || !this.outstanding) return Promise.resolve(false);
    this.outstanding = { ...this.outstanding, permit: question };
    this.changed();
    return new Promise((resolve) => (this.answerPermit = resolve));
  }

  /** The user's yes or no to {@link permit}. */
  allow(yes: boolean): void {
    const answer = this.answerPermit;
    if (!answer) return;
    this.answerPermit = null;
    if (this.outstanding) {
      const { permit: _asked, ...rest } = this.outstanding;
      this.outstanding = rest;
    }
    answer(yes);
    this.changed();
  }

  /** Forget a failed question (its Try again resends it). */
  dismissError(): void {
    if (this.outstanding?.error === undefined) return;
    this.outstanding = null;
    this.changed();
  }

  /** Keep the chat in the AI chats folder, or stop keeping it (removing the file it wrote). */
  async setSave(save: boolean): Promise<void> {
    if (save === this.save) return;
    this.save = save;
    this.changed();
    if (save) {
      await this.persist();
    } else if (this.savedPath) {
      const path = this.savedPath;
      this.savedPath = null;
      this.changed();
      await this.deps.unsave(path);
    }
  }

  /** The chat as it would be saved, or null before its first answer. */
  snapshot(): SavedChat | null {
    if (this.turns.length === 0) return null;
    return {
      notebook: this.deps.notebookPath(),
      totalPages: this.totalPages,
      created: this.created ?? this.deps.now().toISOString(),
      turns: this.turns.map((turn) => ({
        role: turn.role,
        text: shownText(turn),
        ...(turn.pages?.length ? { pages: [...turn.pages] } : {}),
        ...(turn.files?.length
          ? {
              files: turn.files.map((f) => ({ name: f.name, ...(f.path ? { path: f.path } : {}) })),
            }
          : {}),
      })),
    };
  }

  private async persist(): Promise<void> {
    const chat = this.snapshot();
    if (!this.save || !chat) return;
    const generation = this.generation;
    const path = await this.deps.save(chat, this.savedPath);
    if (generation === this.generation && this.save) {
      this.savedPath = path;
      this.changed();
    }
  }

  /** A question carrying page images, with the line that names them. */
  private questionWithPages(question: string, pages: AskPagesResult, first: boolean): ChatTurn {
    const total = pages.totalPages || this.totalPages;
    if (this.screen) {
      const line = first
        ? "The image is what is on screen of an endless board (one large page that grows as it " +
          "is drawn on), as it was when this question was asked."
        : "Another image: what is on screen of the board now.";
      return {
        role: "user",
        text: `${line}

${question}`,
        shown: question,
        images: pages.images,
        pages: pages.pageNumbers,
      };
    }
    const text = first
      ? buildAskFirstTurn(question, pages.images, pages.pageNumbers, total).text
      : `${addedLine(pages.pageNumbers, total)}\n\n${question}`;
    return { role: "user", text, shown: question, images: pages.images, pages: pages.pageNumbers };
  }

  /**
   * The history with every question's images, rendering them again where the
   * chat was loaded from a file (which keeps no images).
   */
  private async withImages(): Promise<ChatTurn[]> {
    const missing = this.turns.some(
      (t) => (t.pages?.length && !t.images?.length) || t.files?.some((f) => !hasData(f)),
    );
    if (!missing) return this.turns;
    const rebuilt: ChatTurn[] = [];
    for (const [i, turn] of this.turns.entries()) {
      let next = turn;
      if (turn.pages?.length && !turn.images?.length) {
        const pages = await this.deps.preparePages(turn.pages);
        next = pages.images.length
          ? this.questionWithPages(shownText(turn), pages, i === 0)
          : { ...turn, text: shownText(turn) };
      }
      if (turn.files?.some((f) => !hasData(f))) {
        // A file from the vault is read again; one from the device, or one
        // that is gone, cannot be, and the question goes without it.
        const files: ChatFile[] = [];
        for (const file of turn.files) {
          if (hasData(file)) files.push(file);
          else if (file.path) {
            const read = await this.deps.readFile(file.path);
            if (read) files.push(read);
          }
        }
        next = { ...next, files };
      } else if (turn.files?.length) {
        next = { ...next, files: turn.files };
      }
      rebuilt.push(next);
    }
    this.turns = rebuilt;
    return rebuilt;
  }
}

/** Whether a file still holds its contents (a reloaded chat's hold only names). */
function hasData(file: ChatFile): boolean {
  return file.base64 !== undefined || file.text !== undefined;
}

/**
 * The line after an answer, for the model only, numbering what it changed in
 * the notebook: "[Your changes to the notebook in this answer: change 3:
 * Added …]". Empty when it changed nothing.
 */
export function changesLine(changes: readonly (number | null)[], notes: readonly string[]): string {
  const items = changes.flatMap((id, i) =>
    // Below zero: done outside the notebook, taken back only from the chat (`ask-deeds.ts`).
    id === null || id < 0 ? [] : [`change ${id}: ${(notes[i] ?? "").trim() || "a change"}`],
  );
  if (items.length === 0) return "";
  return `\n\n[Your changes to the notebook in this answer, ${items.join("; ")}]`;
}

/** "a", "a and b", "a, b and c". */
function listPhrase(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return t("ai.list.and", {
    head: items.slice(0, -1).join(", "),
    last: items[items.length - 1] ?? "",
  });
}

/** A turn as the user sees it: the question as typed, or the answer. */
export function shownText(turn: ChatTurn): string {
  return turn.shown ?? turn.text;
}

/** "page 3", "pages 2, 5 and 7". */
export function pagesPhrase(pages: readonly number[]): string {
  return tn("ai.ask.pagesPhrase", pages.length, { list: listPhrase(pages.map(String)) });
}

/** The line in front of a follow-up that brings more pages into the chat. */
function addedLine(pageNumbers: readonly number[], total: number): string {
  return pageNumbers.length === 1
    ? `Another image: page ${pageNumbers[0]} of ${total}.`
    : `More images: pages ${pageNumbers.join(", ")} of ${total}, in that order.`;
}

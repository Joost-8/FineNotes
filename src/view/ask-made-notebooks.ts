/**
 * The notebooks Ask AI made in a chat, which it may go on working in while
 * nobody has them open: their pages listed, pages added, papers changed.
 * Only those, and only while each is still as Ask AI left it: once the
 * person has opened and changed one it is theirs. Every edit, and the making
 * itself, can be taken back from the chat (`ask-deeds.ts`).
 */

import { type App, TFile, TFolder } from "obsidian";
import { t, tn } from "../i18n/translate";
import type { AttachmentFolders, InkDocument, Page } from "../model/document";
import { deckNamedAfter, isDeckFile } from "../model/flashcard-files";
import { type NotebookChoices, buildNewDocument, stripInkSuffix } from "../model/new-notebook";
import type { AskToolOutcome } from "../recognition/ai-client";
import type { NotebookWish } from "../recognition/ask-app-calls";
import type { AskDeeds } from "../recognition/ask-deeds";
import type { AskPageCall } from "../recognition/ask-page-calls";
import { type PageBook, addNewPages, changePapers, fillPage } from "../recognition/ask-pages";
import { type PaperWish, spanOf } from "../recognition/ask-paper";
import { NO_LOOK, ToldWords, listObjects, objectsText } from "../recognition/ask-sight";
import { errorMessage } from "../util/errors";
import { giveOwnPapers, ownPaperMissing } from "./ask-page-tools";
import { filesOfNotebook, madeNotebookState } from "./ask-made-state";
import { LibraryActions } from "./library-actions";
import { editClosedNotebook, notebookIsOpen, readClosedNotebook } from "./notebook-transaction";
import type { PaperEntry } from "../model/paper-library";

const failed = (text: string): AskToolOutcome => ({ text, isError: true });

/** What the plugin does for these. */
export interface MadeNotebooksHost {
  readonly app: App;
  paperWidth: () => number;
  isNotebook: (path: string) => boolean;
  /** The choices a notebook gets where the AI says nothing: the user's last ones. */
  choices: () => NotebookChoices;
  /** Makes the notebook `build` gives, without opening it; null when it could not. */
  create: (
    title: string,
    choices: NotebookChoices,
    folder: string | undefined,
    build: (
      heading: string,
      attachments: AttachmentFolders | undefined,
      folder: string,
    ) => Promise<InkDocument>,
  ) => Promise<TFile | null>;
  papers: () => Promise<PaperEntry[]>;
  templates: () => ReadonlySet<string>;
  /** Where pictures of a notebook without a folder of its own go. */
  images: () => string | undefined;
}

interface Made {
  path: string;
  /** The notebook as Ask AI left it (`ask-made-state.ts`); null when it could not be read then. */
  left: string | null;
  /** Which of its states that is: an edit is taken back only from the state it made. */
  state: object;
  /** A card file with its name that was there before it: the user's own, which outlives it. */
  cards: TFile | null;
}

/** A page of the call's `pages`, on other paper than the page before it. */
function hasPaper(wish: PaperWish): boolean {
  return [wish.paper, wish.own, wish.color, wish.size, wish.landscape].some((v) => v !== undefined);
}

const samePath = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

export class AskMadeNotebooks {
  private readonly made: Made[] = [];
  private readonly told = new ToldWords();

  constructor(
    private readonly host: MadeNotebooksHost,
    private readonly deeds: AskDeeds,
  ) {}

  /** `create_notebook`: one change, which taken back puts the notebook in the trash. */
  async create(
    wish: NotebookWish,
    besideFolder: string | undefined,
    answer: number,
  ): Promise<AskToolOutcome> {
    const { host } = this;
    // A paper that is not there is said before anything is made.
    const missing = await ownPaperMissing(host.papers, wish.pages);
    if (missing) return failed(`${missing} Nothing was made.`);
    const base = host.choices();
    const choices: NotebookChoices = {
      ...base,
      type: "notebook",
      cover: wish.cover ?? base.cover,
      coverColor: wish.coverColor ?? base.coverColor,
    };
    const notes: string[] = [];
    const decks = new Set(host.app.vault.getFiles().filter(({ path }) => isDeckFile(path)));
    let count = 1;
    const file = await host.create(
      wish.title,
      choices,
      wish.folder ?? besideFolder,
      async (heading, attachments, folder) => {
        const doc = buildNewDocument(choices, heading, attachments);
        const [first, ...rest] = wish.pages;
        if (first) {
          await giveOwnPapers(host.app, host.papers, wish.pages, {
            pages: doc.pages,
            notePath: `${folder ? `${folder}/` : ""}${heading}.notebook.md`,
            folder: attachments?.images ?? host.images(),
          });
          const book = this.book(doc);
          // The page it is made with is the first one asked for.
          const blank = doc.pages.length;
          if (hasPaper(first)) {
            const { done, text } = changePapers(book, [blank], first);
            if (done.length === 0) notes.push(text);
          }
          const page = doc.pages[blank - 1] as Page | undefined;
          if (page) fillPage(book, page, first);
          const { error } = addNewPages(book, rest, blank);
          if (error) notes.push(`Not every page was added: ${error}`);
        }
        count = doc.pages.length;
        return doc;
      },
    );
    if (!file) return failed("The notebook could not be made.");
    const entry: Made = {
      path: file.path,
      left: await this.state(file).catch(() => null),
      state: {},
      cards: [...decks].find(({ path }) => samePath(path, deckNamedAfter(file.path))) ?? null,
    };
    this.made.push(entry);
    let gone: { path: string; bytes: ArrayBuffer }[] = [];
    const change = this.deeds.record(
      answer,
      async () => {
        const now = this.file(entry);
        if (!now) return t("view.ask.notebookGone");
        const kept = await this.keep(now);
        // Looked at last, so that nothing written meanwhile goes with it. One that cannot
        // be read whole throws here, and stays.
        if (await this.notReady(entry, now)) return t("view.ask.undoNotebookUsed");
        gone = kept;
        const { app, isNotebook } = host;
        const actions = new LibraryActions(app, isNotebook, () => Promise.resolve(true));
        try {
          await actions.trash([{ path: now.path, folder: false }], entry.cards?.path);
        } catch (error) {
          // Half of it may be gone: what went comes back.
          await this.restore(kept);
          const back = this.file(entry);
          entry.left = back && (await this.state(back).catch(() => null));
          throw error;
        }
        return null;
      },
      async () => {
        if (this.file(entry)) return t("view.ask.redoNotebookTaken");
        await this.restore(gone);
        const back = this.file(entry);
        entry.left = back && (await this.state(back).catch(() => null));
        return null;
      },
    );
    const cover = choices.cover === "none" ? "" : ", the first its cover";
    return {
      text: [
        `Made the notebook ${file.path}, ${count} page${count === 1 ? "" : "s"}${cover}. It is not open; the user opens it from the notebook library, or from a link to one of its pages in your answer.`,
        ...notes,
      ].join("\n"),
      done: t("view.ask.doneNotebook", { name: stripInkSuffix(file.name) }),
      change,
    };
  }

  /** A page tool's call with `notebook`: one of those made here. */
  async run(call: AskPageCall & { notebook?: string }, answer: number): Promise<AskToolOutcome> {
    const asked = call.notebook ?? "";
    const entry = this.named(asked);
    const file = entry && this.file(entry);
    if (!entry) {
      return failed(
        `You made no notebook “${asked}” in this chat: only those you made here can be changed this way.`,
      );
    }
    if (!file) return failed(`${entry.path} is not there any more.`);
    const wrong = await this.notReady(entry, file);
    if (wrong) return failed(wrong);
    const doc = await this.read(file);
    const total = doc.pages.length;
    const name = stripInkSuffix(file.name);
    const within = (page: number): boolean => page <= total;
    const missing = failed(`${file.path} has ${total} page${total === 1 ? "" : "s"}.`);
    switch (call.tool) {
      case "read_objects": {
        const page = doc.pages[call.page - 1];
        if (!page) return missing;
        const listed = listObjects(page, NO_LOOK, new Set());
        this.told.told(page.id, listed);
        return { text: objectsText(call.page, page, listed, [], call.from) };
      }
      case "add_pages": {
        const after = call.after ?? total;
        if (after > total) return missing;
        const refused = await this.givePapers(call.pages, doc, file);
        if (refused) return failed(`${refused} Nothing was added.`);
        return this.edit(entry, file, answer, (book) => {
          const { first, count, error } = addNewPages(book, call.pages, after);
          if (count === 0) return failed(error ?? "No page was added.");
          return {
            text: [
              `Added ${spanOf(first, count)} to ${file.path}.`,
              ...(error ? [`The rest was not added: ${error}`] : []),
            ].join("\n"),
            done: tn("view.ask.doneAddPagesTo", count, { name }),
          };
        });
      }
      case "set_paper": {
        if (!call.pages.every(within)) return missing;
        const refused = await this.givePapers([call.wish], doc, file);
        if (refused) return failed(refused);
        return this.edit(entry, file, answer, (book) => {
          const { done, text } = changePapers(book, call.pages, call.wish);
          return done.length === 0
            ? failed(text)
            : { text, done: t("view.ask.donePaperIn", { name }) };
        });
      }
      default:
        return failed("That works only in the open notebook.");
    }
  }

  /** Whether the notebook at `path` was made here. */
  has(path: string): boolean {
    return this.made.some((m) => m.path === path);
  }

  private named(asked: string): Made | null {
    const plain = (path: string): string =>
      stripInkSuffix(path.slice(path.lastIndexOf("/") + 1)).toLowerCase();
    return (
      this.made.find((m) => m.path === asked || m.path === `${asked}.md`) ??
      // By its name: one with a folder of its own has a longer path than was asked for.
      [...this.made].reverse().find((m) => plain(m.path) === plain(asked)) ??
      null
    );
  }

  private file(entry: Made): TFile | null {
    const file = this.host.app.vault.getAbstractFileByPath(entry.path);
    return file instanceof TFile ? file : null;
  }

  private read(file: TFile): Promise<InkDocument> {
    return readClosedNotebook(this.host.app, file, this.host.paperWidth());
  }

  private state(file: TFile): Promise<string> {
    const { app, isNotebook, paperWidth } = this.host;
    return madeNotebookState(app, file, isNotebook, paperWidth());
  }

  /** Why Ask AI may not work in it now, or null; throws when it cannot be read. */
  private async notReady(entry: Made, file: TFile): Promise<string | null> {
    if (notebookIsOpen(this.host.app, file)) {
      return `${entry.path} is open: the user can ask there, in that notebook's own Ask AI.`;
    }
    const now = await this.state(file);
    // Opened while it was read: theirs too.
    return now === entry.left && !notebookIsOpen(this.host.app, file)
      ? null
      : `The user has changed ${entry.path} since you made it, so it is theirs: leave it as it is.`;
  }

  private book(doc: InkDocument): PageBook {
    return { doc, templates: this.host.templates(), apply: (command) => command.apply(doc) };
  }

  private givePapers(
    wishes: readonly PaperWish[],
    doc: InkDocument,
    file: TFile,
  ): Promise<string | null> {
    return giveOwnPapers(this.host.app, this.host.papers, wishes, {
      pages: doc.pages,
      notePath: file.path,
      folder: doc.folders?.images ?? this.host.images(),
    });
  }

  /** One edit, saved and kept to take back. */
  private async edit(
    entry: Made,
    file: TFile,
    answer: number,
    change: (book: PageBook) => AskToolOutcome,
  ): Promise<AskToolOutcome> {
    const was = entry.state;
    let before = "";
    let after = "";
    const outcome = await this.write(entry, file, (doc) => {
      before = JSON.stringify(doc.pages);
      const out = change(this.book(doc));
      after = JSON.stringify(doc.pages);
      return out;
    });
    if (typeof outcome === "string") return failed(outcome);
    if (outcome.isError) return outcome;
    const made = {};
    entry.state = made;
    const step = (from: object, to: object, pages: () => string) => async () => {
      const now = this.file(entry);
      if (!now) return t("view.ask.notebookGone");
      if (entry.state !== from) return t("view.ask.undoLaterFirst");
      const wrong = await this.notReady(entry, now);
      if (wrong) return t("view.ask.undoNotebookUsed");
      const done = await this.write(entry, now, (doc) => {
        doc.pages = JSON.parse(pages()) as Page[];
        return true;
      });
      if (typeof done === "string") return done;
      entry.state = to;
      return null;
    };
    const id = this.deeds.record(
      answer,
      step(made, was, () => before),
      step(was, made, () => after),
    );
    return { ...outcome, change: id };
  }

  /** Writes what `mutate` makes of it; resolves to its result, or to why it could not. */
  private async write<T extends object | true>(
    entry: Made,
    file: TFile,
    mutate: (doc: InkDocument) => T,
  ): Promise<T | string> {
    try {
      const { app } = this.host;
      const out = await editClosedNotebook(app, file, this.host.paperWidth(), mutate);
      // The edit is in: when it cannot be read back, nothing more is done in it.
      entry.left = await this.state(file).catch(() => null);
      return out;
    } catch (error) {
      return errorMessage(error);
    }
  }

  /** Every file of the notebook, to put back when its undo is undone. */
  private keep(file: TFile): Promise<{ path: string; bytes: ArrayBuffer }[]> {
    const { app, isNotebook } = this.host;
    return Promise.all(
      filesOfNotebook(app, file, isNotebook).files.map(async (f) => ({
        path: f.path,
        bytes: await app.vault.readBinary(f),
      })),
    );
  }

  /** Puts back those of `files` that are not there. */
  private async restore(files: readonly { path: string; bytes: ArrayBuffer }[]): Promise<void> {
    const { vault } = this.host.app;
    // The notebook's own note last: its pages are there when it is first read.
    for (const { path, bytes } of [...files].sort(
      (a, b) => Number(this.has(a.path)) - Number(this.has(b.path)),
    )) {
      if (vault.getAbstractFileByPath(path)) continue;
      const parts = path.split("/").slice(0, -1);
      for (let n = 1; n <= parts.length; n++) {
        const folder = parts.slice(0, n).join("/");
        if (!(vault.getAbstractFileByPath(folder) instanceof TFolder)) {
          await vault.createFolder(folder);
        }
      }
      await vault.createBinary(path, bytes);
    }
  }
}

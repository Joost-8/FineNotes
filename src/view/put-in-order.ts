/**
 * "Put in order" (its rules are in `recognition/put-in-order.ts`):
 * reads the notebooks, asks the AI, keeps the list the user answers, and does
 * and undoes the yes-rows through `library-order-files.ts`. One for the whole
 * plugin: closing the dialog keeps the list, and Undo outlives it.
 *
 * Nothing is sent before a tap that says so, and nothing is changed before a
 * yes and the tap on the button that says how many.
 */

import { Notice } from "obsidian";
import { t, tn } from "../i18n/translate";
import { baseName } from "../model/folder-notebook";
import {
  NOTEBOOKS_AT_ONCE,
  ORDER_SYSTEM,
  type OrderBook,
  type OrderLibrary,
  type OrderRow,
  type OrderStep,
  bookOf,
  changesIn,
  orderQuestion,
  planOrder,
  readOrderReply,
  undoOrder,
} from "../recognition/put-in-order";
import { errorMessage } from "../util/errors";
import {
  type OrderFiles,
  type OrderFound,
  type OrderItem,
  type OrderRun,
  type OrderScope,
  titleOf,
} from "./library-order-files";
import type { TextPage } from "./library-text";

/** Most notebooks looked at in one go: the last edited ones. */
export const MOST_NOTEBOOKS = 150;
/** Pages of a PDF nobody opened yet that are read of one notebook. */
const READ_PDF_PAGES = 12;
/** Runs that can be taken back. */
const MOST_RUNS = 10;
/** How long the notice with Undo stays, ms. */
const UNDO_NOTICE_MS = 10_000;

/** The AI service of the user's own. */
export interface LibraryAsk {
  /** Whether one is set up. */
  offered(): boolean;
  /** Its name, as the user knows it. */
  target(): string;
  /** The one-time consent before `action` sends `what`; the service agreed to, or null. */
  agree(action: string, what: string): Promise<AskService | null>;
}

/** Sends one question to the service the user agreed to, also when another is chosen since. */
export type AskService = (system: string, question: string) => Promise<string>;

/** Reads notebooks' pages; let go after a request. */
export interface PageReader {
  pages(item: OrderItem, readPdf: number): Promise<TextPage[] | null>;
  dispose(): void;
}

/** A suggestion, with the user's answer once there is one. */
export interface AnsweredRow {
  readonly row: OrderRow;
  yes: boolean | null;
}

export type OrderStage = "choosing" | "asking" | "checking" | "doing";

/** One notebook with what the AI suggests for it (a card on Home). */
export interface OneNotebook {
  readonly name: string | null;
  readonly folder: string | null;
  readonly found: OrderFound;
  readonly books: OrderBook[];
  readonly rows: OrderRow[];
}

/** What came of a run: `run` is what {@link PutInOrder.undo} takes back, if there is anything. */
export interface Outcome {
  changes: number;
  failed: string[];
  run: Done | null;
}

/** What was done, with what is still to take back. */
export interface Done extends OrderRun {
  back: OrderStep[];
}

const countOf = (steps: readonly OrderStep[]): number =>
  steps.reduce((sum, step) => sum + changesIn(step), 0);

/** A notice with an Undo button. */
export function undoNotice(text: string, undo: () => void): void {
  const notice = new Notice(
    createFragment((fragment) => {
      fragment.createSpan({ text });
      const button = fragment.createEl("button", {
        cls: "goodobsidian-notice-action clickable-icon",
        text: t("common.undo"),
      });
      button.addEventListener("click", () => {
        notice.hide();
        undo();
      });
    }),
    UNDO_NOTICE_MS,
  );
}

export class PutInOrder {
  stage: OrderStage = "choosing";
  /** Page titles too. */
  titles = true;
  rows: AnsweredRow[] = [];
  books: OrderBook[] = [];
  /** What went wrong, or that there is nothing to suggest. */
  message: string | null = null;
  /** Notebooks looked at, while asking. */
  looked = 0;
  found: OrderFound = NOTHING;
  private scope: OrderScope = { folder: "" };
  private ids = new Map<number, readonly string[]>();
  /** Set while asking: ends it, keeping what came. */
  private halt: (() => void) | null = null;
  private runs: Done[] = [];
  /** Files are changed by one run at a time. */
  private queue: Promise<unknown> = Promise.resolve();
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly files: OrderFiles,
    private readonly ai: LibraryAsk,
    private readonly reader: () => PageReader,
    /** These notebooks were answered for: no card needs to offer a name for them. */
    private readonly answered: (files: readonly string[]) => void,
    /** Shows an Undo; the plugin's notice unless a test looks on. */
    private readonly offerUndo: typeof undoNotice = undoNotice,
  ) {}

  /** Calls `listener` whenever something here changed; returns the unsubscribe. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private changed(): void {
    for (const listener of [...this.listeners]) listener();
  }

  /** Takes `scope` for the dialog; a list not answered yet comes first. */
  start(scope: OrderScope): void {
    if (this.stage !== "choosing") return;
    this.scope = scope;
    this.message = null;
    this.look();
    this.titles = this.found.items.length <= NOTEBOOKS_AT_ONCE;
    this.changed();
  }

  /** What the list is about, in the user's words. */
  get name(): string {
    const { scope } = this;
    if ("folder" in scope)
      return scope.folder === "" ? t("notebooks.home.all") : baseName(scope.folder);
    return scope.notebooks.length === 1
      ? titleOf(scope.notebooks[0])
      : tn("notebooks.order.notebooks", scope.notebooks.length);
  }

  get service(): string {
    return this.ai.target();
  }

  get yes(): OrderRow[] {
    return this.rows.filter((row) => row.yes === true).map(({ row }) => row);
  }

  /** How many changes Undo would take back; 0 when there is nothing. */
  get undoable(): number {
    return countOf(this.runs.at(-1)?.back ?? []);
  }

  private look(): void {
    this.found = this.files.find(this.scope, MOST_NOTEBOOKS);
  }

  // --- Asking ---------------------------------------------------------------

  async suggest(): Promise<void> {
    if (this.stage !== "choosing" || !this.ai.offered()) return;
    const ask = await this.ai.agree(t("notebooks.order.title"), t("notebooks.order.sendsWhat"));
    if (!ask) return;
    if (this.stage !== "choosing") return;
    this.look();
    const { items, library } = this.found;
    if (items.length === 0) return this.changed();
    this.message = null;
    this.rows = [];
    this.looked = 0;
    this.stage = "asking";
    this.books = items.map(({ path, loose }) => ({ path, loose, pages: [] }));
    this.ids = new Map();
    this.changed();
    let stopped = false;
    const halted = new Promise<null>((resolve) => {
      this.halt = () => {
        stopped = true;
        resolve(null);
      };
    });
    const { titles } = this;
    // A folder suggested for the first notebooks is there for the next.
    const known = { ...library, folders: [...library.folders] };
    const reader = this.reader();
    try {
      for (let from = 0; from < items.length && !stopped; from += NOTEBOOKS_AT_ONCE) {
        const part = [...items.keys()].slice(from, from + NOTEBOOKS_AT_ONCE);
        for (const i of part) {
          if (stopped) break;
          const pages = (await reader.pages(items[i], READ_PDF_PAGES)) ?? [];
          this.books[i].pages = numbered(pages);
          this.ids.set(
            i,
            pages.map((page) => page.id),
          );
        }
        if (stopped) break;
        const rows = await Promise.race([
          this.request(ask, this.books, part, known, titles),
          halted,
        ]);
        if (!rows) break;
        for (const row of rows) {
          if (row.kind === "folder" && !known.folders.includes(row.folder))
            known.folders.push(row.folder);
          this.rows.push({ row, yes: null });
        }
        this.looked = from + part.length;
        this.changed();
      }
    } catch (error) {
      this.message = errorMessage(error);
    } finally {
      this.halt = null;
      reader.dispose();
    }
    if (this.rows.length > 0) this.stage = "checking";
    else {
      this.stage = "choosing";
      if (!stopped) this.message ??= t("notebooks.order.nothing");
    }
    this.changed();
  }

  /** Stops asking; the suggestions that came are kept. */
  stop(): void {
    this.halt?.();
  }

  private async request(
    ask: AskService,
    books: readonly OrderBook[],
    asked: readonly number[],
    library: OrderLibrary,
    titles: boolean,
  ): Promise<OrderRow[]> {
    const reply = await ask(ORDER_SYSTEM, orderQuestion(books, asked, library, titles));
    const rows = readOrderReply(reply, books, asked, library);
    if (!rows) throw new Error(t("notebooks.order.unreadable", { target: this.ai.target() }));
    return titles ? rows : rows.filter((row) => row.kind !== "title");
  }

  /** What the AI suggests for the name and folder of one notebook; consent is the caller's. */
  async one(file: string, ask: AskService): Promise<OneNotebook> {
    const found = this.files.find({ notebooks: [file] }, 1);
    const item = found.items[0];
    if (!item) throw new Error(t("notebooks.order.gone", { name: titleOf(file) }));
    const reader = this.reader();
    try {
      const pages = numbered((await reader.pages(item, READ_PDF_PAGES)) ?? []);
      const books = [{ path: item.path, loose: item.loose, pages }];
      const rows = await this.request(ask, books, [0], found.library, false);
      let name: string | null = null;
      let folder: string | null = null;
      for (const row of rows) {
        if (row.kind === "name") name = row.name;
        else if (row.kind === "folder") folder = row.folder;
      }
      return { name, folder, found, books, rows };
    } finally {
      reader.dispose();
    }
  }

  // --- The answers -------------------------------------------------------------

  answer(row: AnsweredRow, yes: boolean | null): void {
    row.yes = yes;
    this.changed();
  }

  /** Yes to every one that has no answer yet. */
  yesToTheRest(): void {
    for (const row of this.rows) row.yes ??= true;
    this.changed();
  }

  discard(): void {
    if (this.stage !== "checking") return;
    this.rows = [];
    this.message = null;
    this.stage = "choosing";
    this.look();
    this.changed();
  }

  /** Whether `folder` still has to be made. */
  isNew(folder: string): boolean {
    return !this.found.library.folders.includes(folder);
  }

  // --- Doing it ------------------------------------------------------------------

  /** Does the yes-rows; whether all went well. What cannot be done is said, and the rest is done. */
  async apply(): Promise<boolean> {
    const chosen = this.yes;
    if (this.stage !== "checking" || chosen.length === 0) return false;
    this.stage = "doing";
    this.message = null;
    this.changed();
    const { found, books, ids } = this;
    this.answered(found.items.map((item) => item.file));
    try {
      const { changes, failed, run } = await this.carryOut(chosen, books, found, ids);
      if (failed.length > 0) this.message = failed.join("\n");
      else if (run) this.offerUndo(tn("notebooks.order.made", changes), () => void this.undo(run));
      return failed.length === 0;
    } catch (error) {
      this.message = errorMessage(error);
      return false;
    } finally {
      this.rows = [];
      this.stage = "choosing";
      this.look();
      this.changed();
    }
  }

  /** Does all that was suggested for one notebook: how much was done, and what went wrong. */
  async applyOne(one: OneNotebook): Promise<Outcome> {
    const done = await this.carryOut(one.rows, one.books, one.found, new Map());
    this.changed();
    return done;
  }

  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private carryOut(
    chosen: readonly OrderRow[],
    books: readonly OrderBook[],
    found: OrderFound,
    ids: ReadonlyMap<number, readonly string[]>,
  ): Promise<Outcome> {
    return this.inTurn(async () => {
      // As it is now: files can have come or gone while the list was open.
      const files = found.items.map((item) => item.file);
      const now = this.files.find({ notebooks: files }, Infinity);
      const there = new Map(now.items.map((item) => [item.file, item]));
      // Not there, or its folder became its own or stopped being that: planned for something else.
      const gone = new Set(
        found.items.flatMap(({ file, at, loose, path }, i) => {
          const item = there.get(file);
          return item && item.at === at && item.loose === loose && item.path === path ? [] : [i];
        }),
      );
      const steps = planOrder(
        books,
        now.library,
        chosen.filter((row) => !gone.has(row.book)),
      );
      const failed = [...new Set(chosen.map((row) => row.book))]
        .filter((book) => gone.has(book))
        .map((book) => t("notebooks.order.gone", { name: titleOf(files[book]) }));
      const run: OrderRun = {
        files: found.items.map((item) => item.at),
        at: files,
        loose: books.map((book) => book.loose),
        ids,
        refused: new Set(),
      };
      const done: OrderStep[] = [];
      await this.each(steps, run, failed, (step) => done.push(step));
      const changes = countOf(done);
      const back = undoOrder(books, done);
      if (changes === 0) {
        // Only folders were made, for notebooks that did not come: they go again.
        for (const step of back) await this.files.run(step, run);
        return { changes, failed, run: null };
      }
      const made: Done = { ...run, back };
      this.runs = [...this.runs, made].slice(-MOST_RUNS);
      return { changes, failed, run: made };
    });
  }

  /**
   * Runs `steps`; those of a notebook that failed once are left. Gives which
   * were left and can be tried again.
   */
  private async each(
    steps: readonly OrderStep[],
    run: OrderRun,
    failed: string[],
    did: (step: OrderStep) => void = () => undefined,
  ): Promise<OrderStep[]> {
    const left: OrderStep[] = [];
    const say = (why: string): void => {
      if (!failed.includes(why)) failed.push(why);
    };
    /** Notebooks no more is done to, and whether for good. */
    const skip = new Map<number, boolean>();
    const books = new Set(steps.flatMap((step) => bookOf(step) ?? []));
    const { busy, reopen } = await this.files.setAside(run, [...books]);
    try {
      for (const book of busy) {
        skip.set(book, false);
        say(t("notebooks.order.busy", { name: titleOf(run.at[book]) }));
      }
      for (const step of steps) {
        const book = bookOf(step);
        const over = book === null ? undefined : skip.get(book);
        // A folder that was made stays while something may still be in it.
        if (over === false || (step.kind === "removeFolder" && left.length > 0)) {
          left.push(step);
          continue;
        }
        // Titles are taken back wherever the notebook is by now.
        if (over && step.kind !== "untitle") continue;
        const failure = await this.files.run(step, run);
        if (!failure) {
          did(step);
          continue;
        }
        if (!failure.over) left.push(step);
        say(failure.why);
        if (book !== null) skip.set(book, failure.over);
      }
    } finally {
      await reopen();
    }
    return left;
  }

  /**
   * Takes back all `run` did (the last one, when none is given), once. What
   * cannot be now is said, and stays for another try if that can help.
   */
  undo(which?: Done): Promise<void> {
    return this.inTurn(async () => {
      const run = which ?? this.runs.at(-1);
      if (!run || !this.runs.includes(run)) return;
      const failed: string[] = [];
      run.back = await this.each(run.back, run, failed);
      this.message = failed.length > 0 ? failed.join("\n") : null;
      if (countOf(run.back) > 0) {
        this.offerUndo(failed.join("\n"), () => void this.undo(run));
      } else {
        this.runs = this.runs.filter((one) => one !== run);
        new Notice(this.message ?? t("notebooks.order.restored"));
      }
      if (this.stage === "choosing") this.look();
      this.changed();
    });
  }
}

const NOTHING: OrderFound = {
  items: [],
  more: 0,
  library: { folders: [], closed: [], within: "" },
};

function numbered(pages: readonly TextPage[]): OrderBook["pages"] {
  return pages.map(({ title, text }, i) => ({
    number: i + 1,
    text,
    ...(title === undefined ? {} : { title }),
  }));
}

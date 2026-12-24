/**
 * "Suggest name" on the card of a notebook that was just imported: the AI
 * suggests a better name and the folder it belongs in, there on the card.
 * Never a popup, and nothing is sent before the tap. Which cards have it is
 * `model/import-batches.ts`; what may be suggested, and how it is done and
 * undone, is Put in order's. Several notebooks brought in at once have one
 * line, on the first of them, that opens Put in order with those.
 */

import { type App, setIcon } from "obsidian";
import { t } from "../i18n/translate";
import { baseName } from "../model/folder-notebook";
import {
  type ImportBatch,
  offerOf,
  readBatches,
  withBatch,
  withoutFiles,
} from "../model/import-batches";
import { errorMessage } from "../util/errors";
import { type LibraryAsk, type OneNotebook, type PutInOrder, undoNotice } from "./put-in-order";

const KEPT_KEY = "finenotes-library-imported";
/** How long "No better name found" stays, ms. */
const NOTHING_MS = 4000;
/** An import that opens its notebook does so within this, ms: not the user's opening. */
const OWN_OPENING_MS = 3000;

export type SuggestState =
  | { kind: "idle" | "asking" | "nothing" }
  | { kind: "suggested"; one: OneNotebook }
  | { kind: "failed"; why: string };

const IDLE: SuggestState = { kind: "idle" };

export class ImportSuggest {
  /** Read when first asked for: the plugin makes this before it is loaded. */
  private kept: ImportBatch[] | null = null;
  private readonly states = new Map<string, SuggestState>();
  private opensItself: { file: string; until: number } | null = null;
  /** The lines on screen, and who draws the cards. */
  private readonly listeners = new Set<() => void>();
  private readonly offerListeners = new Set<() => void>();

  constructor(
    private readonly app: App,
    private readonly ai: LibraryAsk,
    private readonly order: () => PutInOrder,
    /** Opens Put in order with these notebooks. */
    private readonly openOrder: (files: string[]) => void,
  ) {}

  private get batches(): ImportBatch[] {
    return (this.kept ??= readBatches(this.app.loadLocalStorage(KEPT_KEY), Date.now()));
  }

  /** Calls `listener` when other cards may have a line than before; returns the unsubscribe. */
  onOffers(listener: () => void): () => void {
    this.offerListeners.add(listener);
    return () => this.offerListeners.delete(listener);
  }

  private changed(): void {
    for (const listener of [...this.listeners]) listener();
  }

  private keep(batches: ImportBatch[]): void {
    this.kept = batches;
    this.app.saveLocalStorage(KEPT_KEY, batches.length > 0 ? batches : null);
    this.changed();
    for (const listener of [...this.offerListeners]) listener();
  }

  /** These notebooks were brought in just now; `opening`: the import opens it itself. */
  came(files: readonly string[], opening = false): void {
    if (files.length === 0) return;
    if (opening) this.opensItself = { file: files[0], until: Date.now() + OWN_OPENING_MS };
    this.keep(withBatch(this.batches, files, Date.now()));
  }

  opened(file: string): void {
    const own = this.opensItself;
    if (own?.file === file && Date.now() < own.until) return;
    this.drop([file]);
  }

  /** No more offers for these. */
  drop(files: readonly string[]): void {
    if (!this.batches.some((batch) => batch.files.some((file) => files.includes(file)))) return;
    for (const file of files) this.states.delete(file);
    this.keep(withoutFiles(this.batches, files));
  }

  /** What the card of `file` offers a name for: itself, or the several it stands for. */
  offer(file: string): string[] {
    if (this.batches.length === 0 || !this.ai.offered()) return [];
    return offerOf(
      this.batches,
      file,
      Date.now(),
      (path) => this.app.vault.getFileByPath(path) !== null,
    );
  }

  stateOf(file: string): SuggestState {
    return this.states.get(file) ?? IDLE;
  }

  private set(file: string, state: SuggestState): void {
    this.states.set(file, state);
    this.changed();
  }

  /** The tap on the line. */
  async ask(file: string): Promise<void> {
    const files = this.offer(file);
    if (files.length > 1) return this.openOrder(files);
    if (this.stateOf(file).kind === "asking") return;
    const ask = await this.ai.agree(t("notebooks.suggest.name"), t("notebooks.suggest.sendsWhat"));
    if (!ask) return;
    this.set(file, { kind: "asking" });
    try {
      const one = await this.order().one(file, ask);
      // Opened, renamed or answered meanwhile.
      if (this.offer(file).length === 0) return void this.states.delete(file);
      if (one.rows.length > 0) return this.set(file, { kind: "suggested", one });
      this.set(file, { kind: "nothing" });
      window.setTimeout(() => this.drop([file]), NOTHING_MS);
    } catch (error) {
      this.set(file, { kind: "failed", why: errorMessage(error) });
    }
  }

  /** The ✓: renamed and moved, with an Undo in the notice. */
  async accept(file: string): Promise<void> {
    const state = this.stateOf(file);
    if (state.kind !== "suggested") return;
    this.set(file, { kind: "asking" });
    const { one } = state;
    const order = this.order();
    const { failed, run } = await order
      .applyOne(one)
      .catch((error: unknown) => ({ failed: [errorMessage(error)], run: null }));
    const why = failed.length > 0 ? failed.join("\n") : null;
    if (!run) return this.set(file, { kind: "failed", why: why ?? "" });
    this.drop([file]);
    const said =
      why ??
      (one.folder !== null
        ? t("notebooks.suggest.moved", {
            folder: baseName(one.folder) || t("notebooks.home.all"),
          })
        : t("notebooks.suggest.renamed", { name: one.name ?? "" }));
    undoNotice(said, () => void order.undo(run));
  }

  /** The line under "43 pages · just now" on a card; it follows its state by itself. */
  line(caption: HTMLElement, file: string): void {
    if (this.offer(file).length === 0) return;
    const el = caption.createDiv({ cls: "goodobsidian-library-suggest" });
    // A card opens on a tap and on Enter; its line does neither.
    for (const type of ["click", "keydown", "contextmenu"] as const)
      el.addEventListener(type, (event) => event.stopPropagation());
    let was: SuggestState | null = null;
    const paint = (): void => {
      const files = this.offer(file);
      const state = this.stateOf(file);
      if (files.length === 0) return el.remove();
      if (state === was) return;
      was = state;
      el.empty();
      this.paint(el, file, files.length, state);
    };
    const listener = (): void => {
      if (el.isConnected) paint();
      if (!el.isConnected) this.listeners.delete(listener);
    };
    this.listeners.add(listener);
    paint();
  }

  private paint(el: HTMLElement, file: string, count: number, state: SuggestState): void {
    if (state.kind === "suggested") return this.paintSuggested(el, file, state.one);
    if (state.kind === "asking" || state.kind === "nothing") {
      const asking = state.kind === "asking";
      el.createSpan({
        cls: "goodobsidian-library-suggest-said",
        attr: { role: "status" },
        text: t(asking ? "notebooks.suggest.looking" : "notebooks.suggest.nothing"),
      });
      return;
    }
    const failed = state.kind === "failed";
    const button = el.createEl("button", {
      cls: "clickable-icon goodobsidian-library-suggest-ask",
      attr: { type: "button" },
    });
    button.toggleClass("is-failed", failed);
    setIcon(button.createSpan(), failed ? "rotate-cw" : "sparkles");
    button.createSpan({
      text: failed
        ? state.why
        : count > 1
          ? t("notebooks.suggest.names", { count })
          : t("notebooks.suggest.name"),
    });
    button.addEventListener("click", () => void this.ask(file));
    // For several, the dialog that opens says it.
    if (count > 1) return;
    el.createDiv({
      cls: "goodobsidian-library-suggest-said",
      text: t("notebooks.suggest.sends", { target: this.ai.target() }),
    });
  }

  private paintSuggested(el: HTMLElement, file: string, one: OneNotebook): void {
    const words: string[] = [];
    if (one.name !== null) {
      words.push(one.name);
      el.createDiv({ cls: "goodobsidian-library-suggest-name", text: one.name });
    }
    if (one.folder !== null) {
      const folder = shownPath(one.folder);
      words.push(folder);
      el.createDiv({ cls: "goodobsidian-library-suggest-folder", text: folder });
    }
    const row = el.createDiv({ cls: "goodobsidian-library-suggest-answer" });
    const what = words.join(", ");
    answerButton(row, "yes", what).addEventListener("click", () => void this.accept(file));
    answerButton(row, "no", what).addEventListener("click", () => this.drop([file]));
  }
}

/** A folder's path as people read it; the top is Home's own list. */
export function shownPath(folder: string): string {
  return folder === "" ? t("notebooks.home.all") : folder.split("/").join(" › ");
}

/** A round ✓ or ×, named after what it answers. */
export function answerButton(
  parent: HTMLElement,
  answer: "yes" | "no",
  what: string,
): HTMLButtonElement {
  const button = parent.createEl("button", {
    cls: `clickable-icon goodobsidian-order-answer is-${answer}`,
    attr: { type: "button", "aria-label": t(`notebooks.order.${answer}`, { what }) },
  });
  setIcon(button, answer === "yes" ? "check" : "x");
  return button;
}

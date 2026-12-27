/**
 * Undo and redo for one open notebook. Each step is the {@link Command} that
 * made it, so a step costs what its edit changed and never a copy of the
 * document. Nothing here touches the DOM or Obsidian.
 */

import type { Command } from "./commands";
import type { InkDocument, Page } from "./document";
import { t } from "../i18n/translate";

/** How many steps back undo reaches before the oldest becomes permanent. */
const DEFAULT_LIMIT = 200;

export class History {
  /** Steps that can be undone, oldest first. */
  private readonly done: Command[] = [];
  /** Steps that were undone and can be redone, the next redo last. */
  private readonly undone: Command[] = [];

  /**
   * Called after anything changes what can be undone or redone, so a host
   * can grey out its Undo and Redo buttons. Not called for a no-op.
   */
  onChange: (() => void) | null = null;

  /**
   * Called with each command {@link push} records, once it is applied: how
   * a host keeps track of what one source of edits made (Ask AI's tools).
   */
  onPush: ((command: Command) => void) | null = null;

  /**
   * Asked after a {@link push} that added, removed or moved a page, with the
   * pages before and after: what has to follow them (links that name a page
   * by number) becomes part of the step.
   */
  follow: ((before: readonly Page[], after: readonly Page[]) => Command | null) | null = null;

  constructor(private readonly limit: number = DEFAULT_LIMIT) {}

  /**
   * Make a new edit: apply `command` and put it on top of the undo steps. A new
   * edit ends the redo branch, and past the limit the oldest step is kept for
   * good. A command that throws while applying is not recorded.
   */
  push(doc: InkDocument, command: Command): void {
    const pages = this.follow ? [...doc.pages] : null;
    command.apply(doc);
    // A step made only to make way for the next one (`Command.joinsNext`,
    // such as picking up over a join) is taken back together with it.
    const top = this.done[this.done.length - 1];
    if (top && baseOf(top).joinsNext === true && this.undone.length === 0) {
      this.done[this.done.length - 1] = new JoinedStep(top, command);
    } else {
      this.done.push(command);
    }
    if (this.done.length > this.limit) this.done.shift();
    this.undone.length = 0;
    if (pages && (pages.length !== doc.pages.length || pages.some((p, i) => p !== doc.pages[i]))) {
      const extra = this.follow?.(pages, doc.pages);
      if (extra) this.attach(doc, extra);
    }
    this.onPush?.(command);
    this.onChange?.();
  }

  /**
   * Make `commands` (oldest first) one step, named `label`, so one undo
   * takes them all back: Ask AI's answer, whatever tools it used. Only if
   * they are exactly the newest steps, with nothing to redo; returns false
   * and changes nothing otherwise (they stay steps of their own). Nothing is
   * run: the step holds the commands as they were applied.
   */
  group(commands: readonly Command[], label: string): boolean {
    const start = this.done.length - commands.length;
    if (commands.length < 2 || start < 0 || this.undone.length > 0) return false;
    if (commands.some((command, i) => baseOf(this.done[start + i]) !== command)) return false;
    const steps = this.done.splice(start);
    this.done.push(new GroupStep(label, steps));
    this.onChange?.();
    return true;
  }

  /**
   * Make `extra` part of the newest step, so one undo takes back both: what
   * an edit set off by itself, such as a board growing under new ink
   * (`model/board.ts`). Only onto a fresh step, with nothing to redo: added
   * under a redo branch, it would move the document out from under the
   * steps there. Returns false (and changes nothing) otherwise.
   */
  attach(doc: InkDocument, extra: Command): boolean {
    const top = this.done[this.done.length - 1];
    if (!top || this.undone.length > 0) return false;
    extra.apply(doc);
    this.done[this.done.length - 1] = new AttachedStep(top, extra);
    this.onChange?.();
    return true;
  }

  /** The newest step, or `null`: what {@link attach} would join. */
  get latest(): Command | null {
    return this.done[this.done.length - 1] ?? null;
  }

  /**
   * Take back `command` as if it had never been pushed — invert it and drop it
   * without a redo entry — but only if it is still the most recent command.
   * Returns false (and changes nothing) otherwise.
   */
  withdraw(doc: InkDocument, command: Command): boolean {
    const top = this.done[this.done.length - 1];
    if (!top || baseOf(top) !== command) return false;
    this.done.pop();
    top.invert(doc);
    this.onChange?.();
    return true;
  }

  /**
   * {@link withdraw} for several commands at once: take back `commands`
   * (oldest first) only if they are exactly the most recent ones, newest
   * inverted first. All or nothing — returns false and changes nothing if
   * anything else was pushed among or after them.
   */
  withdrawTail(doc: InkDocument, commands: readonly Command[]): boolean {
    const start = this.done.length - commands.length;
    if (commands.length === 0 || start < 0) return false;
    if (commands.some((command, i) => baseOf(this.done[start + i]) !== command)) return false;
    const steps = this.done.slice(start);
    this.done.length = start;
    for (let i = steps.length - 1; i >= 0; i--) steps[i].invert(doc);
    this.onChange?.();
    return true;
  }

  /**
   * As {@link withdraw}, but a step made only to make way for `command`
   * (`Command.joinsNext`) stays the newest one, still waiting for its use.
   */
  withdrawAlone(doc: InkDocument, command: Command): boolean {
    let top = this.done[this.done.length - 1];
    if (!top || baseOf(top) !== command) return false;
    this.done.pop();
    while (top instanceof AttachedStep) {
      top.extra.invert(doc);
      top = top.base;
    }
    if (top instanceof JoinedStep) {
      top.base.invert(doc);
      this.done.push(top.first);
    } else top.invert(doc);
    this.onChange?.();
    return true;
  }

  /** Whether `command` is the most recent one, so {@link withdraw} would take it back. */
  isLatest(command: Command): boolean {
    return this.done.length > 0 && baseOf(this.done[this.done.length - 1]) === command;
  }

  canUndo(): boolean {
    return this.done.length > 0;
  }

  canRedo(): boolean {
    return this.undone.length > 0;
  }

  /** Take back the newest step and return it, or `null` when there is none. */
  undo(doc: InkDocument): Command | null {
    return this.move(this.done, this.undone, (command) => command.invert(doc));
  }

  /** Make the last undone step again and return it, or `null` when there is none. */
  redo(doc: InkDocument): Command | null {
    return this.move(this.undone, this.done, (command) => command.apply(doc));
  }

  /** Forget every step, without running any. */
  clear(): void {
    this.done.length = 0;
    this.undone.length = 0;
    this.onChange?.();
  }

  /** Run the newest command of `from` and hand it over to `to`. */
  private move(from: Command[], to: Command[], run: (command: Command) => void): Command | null {
    const command = from.pop();
    if (!command) return null;
    run(command);
    to.push(command);
    this.onChange?.();
    return command;
  }
}

/**
 * A step with something attached to it ({@link History.attach}): it applies
 * as the step, then the extra, and inverts the other way round. It answers
 * to the step's name and page, so the history reads as before.
 */
export class AttachedStep implements Command {
  readonly label: string;
  readonly pageId?: string;
  readonly keepsReading?: boolean;

  constructor(
    readonly base: Command,
    readonly extra: Command,
  ) {
    this.label = base.label;
    this.pageId = base.pageId;
    this.keepsReading = base.keepsReading;
  }

  apply(doc: InkDocument): void {
    this.base.apply(doc);
    this.extra.apply(doc);
  }

  invert(doc: InkDocument): void {
    this.extra.invert(doc);
    this.base.invert(doc);
  }
}

/**
 * A step that made way for the next one (`joinsNext`) and that next one,
 * as one step that answers to the second's name: it is what was done.
 */
export class JoinedStep implements Command {
  readonly label: string;
  readonly pageId?: string;
  readonly keepsReading?: boolean;

  constructor(
    readonly first: Command,
    readonly base: Command,
  ) {
    this.label = base.label;
    this.pageId = base.pageId;
    this.keepsReading = base.keepsReading;
  }

  apply(doc: InkDocument): void {
    this.first.apply(doc);
    this.base.apply(doc);
  }

  invert(doc: InkDocument): void {
    this.base.invert(doc);
    this.first.invert(doc);
  }
}

/** Several steps as one ({@link History.group}), under a name of its own. */
export class GroupStep implements Command {
  readonly keepsReading: boolean;

  constructor(
    readonly label: string,
    readonly steps: readonly Command[],
  ) {
    this.keepsReading = steps.some((step) => step.keepsReading === true);
  }

  /** The page every step that names one agrees on; none when they differ. */
  get pageId(): string | undefined {
    const ids = new Set(this.steps.map((step) => step.pageId));
    const [only] = ids;
    return ids.size === 1 ? only : undefined;
  }

  apply(doc: InkDocument): void {
    for (const step of this.steps) step.apply(doc);
  }

  invert(doc: InkDocument): void {
    for (let i = this.steps.length - 1; i >= 0; i--) this.steps[i].invert(doc);
  }
}

/** The step a command was pushed as, under anything attached to it since. */
function baseOf(command: Command): Command {
  if (command instanceof JoinedStep) return baseOf(command.base);
  return command instanceof AttachedStep ? baseOf(command.base) : command;
}

/**
 * What the readout says after an undo or redo, naming the step by its
 * command's `label`, as Procreate's notice does: "Undid: Change shape
 * style", "Redid: Add page". A step with no label says only what happened.
 */
export function historyNotice(redo: boolean, label: string): string {
  const what = label.trim();
  if (what === "") return t(redo ? "surface.history.redid" : "surface.history.undid");
  return t(redo ? "surface.history.redidWhat" : "surface.history.undidWhat", { what });
}

/**
 * What Ask AI did outside the open notebook's pages: a notebook it made, a
 * page it added in that one, a setting it changed. Each can be taken back
 * from the chat, and made again. Numbered below zero, so a chat's list of
 * changes tells them from the notebook's own (`model/change-ledger`).
 *
 * PURE: no DOM, no Obsidian.
 */

import { t } from "../i18n/translate";
import { errorMessage } from "../util/errors";

/** What `undo_changes` says when the latest thing done was one of these. */
export const DEEDS_NOT_HERE =
  "Your latest changes were outside this notebook's pages (a notebook you made, a setting): undo_changes does not reach those. Tell the user to use the undo button beside them in this chat. To take back an earlier change to the pages, give its number.";

/** Resolves to why it could not be done, in the interface's language, or null once it is. */
export type DeedStep = () => Promise<string | null>;

interface Deed {
  answer: number;
  undo: DeedStep;
  redo: DeedStep;
  undone: boolean;
}

export class AskDeeds {
  private readonly deeds: Deed[] = [];
  /** One at a time: a second tap while a file is being written does nothing. */
  private busy = false;

  /** Keep what answer `answer` did; returns its number (−1, −2…). */
  record(answer: number, undo: DeedStep, redo: DeedStep): number {
    this.deeds.push({ answer, undo, redo, undone: false });
    return -this.deeds.length;
  }

  state(id: number): "applied" | "undone" | null {
    const deed = this.deeds[-id - 1];
    return deed ? (deed.undone ? "undone" : "applied") : null;
  }

  /** Take deed `id` back, or do it again; resolves to why it could not be, or null. */
  async toggle(id: number): Promise<string | null> {
    const deed = this.deeds[-id - 1];
    if (!deed || this.busy) return null;
    this.busy = true;
    try {
      const wrong = await (deed.undone ? deed.redo() : deed.undo());
      if (wrong === null) deed.undone = !deed.undone;
      return wrong;
    } catch (error) {
      // As it was: it can be tried again.
      return t(deed.undone ? "view.ask.redoFailed" : "view.ask.undoFailed", {
        message: errorMessage(error),
      });
    } finally {
      this.busy = false;
    }
  }

  /** The newest answer before `before` with a deed still in place; 0 when there is none. */
  latestAnswer(before: number): number {
    return Math.max(
      0,
      ...this.deeds.filter((d) => !d.undone && d.answer < before).map((d) => d.answer),
    );
  }
}

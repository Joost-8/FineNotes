/**
 * This device's log of answers, written twice: `<device>.reviews.jsonl`,
 * which other apps read, and a twin with the same lines as a note, which
 * every sync carries (`reviewLogsOf`). Whatever one of the two lacks, after a
 * write cut short or a file gone, it gets from the other at the next answer.
 */

import { type App, Notice } from "obsidian";
import { t } from "../i18n/translate";
import { REVIEWS_FOLDER, reviewLogsOf } from "../model/flashcard-files";
import { linesOf, withLines } from "../model/flashcards/reviews";
import { errorMessage } from "../util/errors";
import { deviceIdOf } from "./device-pages-session";
import { ensureFolder } from "./note-files";

export class ReviewLogs {
  /** Lines that are in neither file yet. */
  private readonly pending: string[] = [];
  /** The writes, one after another. */
  private writing: Promise<void> = Promise.resolve();

  constructor(private readonly app: App) {}

  /** When the writes so far are done. */
  settled(): Promise<void> {
    return this.writing;
  }

  /** The answers that could not be saved yet, as a log: tried again with the next one. */
  unsaved(): string {
    return this.pending.join("\n");
  }

  add(line: string): void {
    this.pending.push(line.trim());
    this.writing = this.writing
      .then(() => this.write())
      .catch((error: unknown) => {
        new Notice(t("flashcards.answerNotSaved", { why: errorMessage(error, "") }));
      });
  }

  private async write(): Promise<void> {
    const { vault } = this.app;
    const fresh = [...this.pending];
    // Written along with the answer before it.
    if (fresh.length === 0) return;
    const paths = reviewLogsOf(deviceIdOf(this.app));
    const [log, twin] = await Promise.all(
      paths.map(async (path) => {
        const file = vault.getFileByPath(path);
        return file ? vault.read(file).catch(() => "") : "";
      }),
    );
    const lines = log === twin ? fresh : linesOf([log, twin, ...fresh]);
    await ensureFolder(this.app, REVIEWS_FOLDER);
    const failed: unknown[] = [];
    for (const path of paths) {
      try {
        const file = vault.getFileByPath(path);
        if (file) await vault.process(file, (text) => withLines(text, lines));
        else await vault.create(path, withLines("", lines));
      } catch (error) {
        failed.push(error);
      }
    }
    if (failed.length === paths.length) throw failed[0];
    // One of the two is enough: the other gets it at the next answer.
    if (failed.length > 0)
      console.error("FineNotes: one of the review logs was not written", failed[0]);
    this.pending.splice(0, fresh.length);
  }
}

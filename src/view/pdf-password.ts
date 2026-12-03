/**
 * Opening PDFs locked with a password.
 *
 * Every `getDocument` in the plugin goes through {@link openPdf} (this
 * thread) or the worker's `onPassword` round trip (`pdf-worker.ts`), and
 * both ask {@link pdfPasswords} for the next password. It tries the ones
 * that opened a PDF before, then asks the user, one dialog at a time. A
 * password that opened a PDF is kept in Obsidian's keychain on this device,
 * never in the vault's files; without a keychain it is kept until Obsidian
 * closes. A PDF the user declined to unlock is not asked about again until
 * a notebook is opened again (`askAgain`).
 *
 * The source PDF is never changed: it stays locked on disk.
 */

import { t } from "../i18n/translate";
import type { SecretStorageLike } from "../recognition/key-store";
import {
  PasswordAttempt,
  isPasswordError,
  parsePasswords,
  rememberPassword,
} from "./pdf-password-book";

/** Keychain id: "lowercase alphanumeric with optional dashes". */
export const PDF_PASSWORDS_SECRET_ID = "finenotes-pdf-passwords";

/** A locked PDF that was not unlocked: cancelled, or nobody to ask. */
export class PdfLocked extends Error {
  constructor(label?: string) {
    super(label ? t("surface.pdf.locked", { path: label }) : t("surface.pdf.password.title"));
    this.name = "PdfLocked";
  }
}

/** Shows the password dialog; `null` when the user cancels. */
export type PasswordPrompt = (name: string | undefined, wrong: boolean) => Promise<string | null>;

/** What `onPassword` is called with: a password, or an Error to give up. */
type UpdatePassword = (password: string | Error) => void;

interface LoadingTaskLike<D> {
  promise: Promise<D>;
  onPassword?: ((update: UpdatePassword, reason: number) => void) | null;
}

/** One opening of one PDF, for a caller that hands pdf.js its passwords. */
export interface PdfUnlock {
  /** The password to hand pdf.js next, or `null` to give up. */
  next(reason: number): Promise<string | null>;
  /** True once it gave up: the open failed because the PDF is locked. */
  readonly gaveUp: boolean;
  /** The PDF opened: keep the password that opened it. */
  opened(): void;
  /** The opening is over, opened or not: let the next dialog show. */
  done(): void;
}

class PdfPasswords {
  private storage: SecretStorageLike | null = null;
  private memory: string[] = [];
  private prompt: PasswordPrompt | null = null;
  private readonly declined = new Set<string>();
  /** One dialog at a time; each asker waits for the one before. */
  private turn: Promise<unknown> = Promise.resolve();

  /** Where passwords are kept, and how to ask. Called once the plugin loads. */
  configure(storage: SecretStorageLike | null, prompt: PasswordPrompt | null): void {
    this.storage = storage;
    this.prompt = prompt;
  }

  /**
   * PDFs the user declined may be asked about again: every one (a notebook
   * opened), or the one called `label` (its locked page was tapped).
   */
  askAgain(label?: string): void {
    if (label === undefined) this.declined.clear();
    else this.declined.delete(label);
  }

  /** The kept passwords, most recent first. */
  kept(): string[] {
    if (!this.storage) return this.memory;
    try {
      return parsePasswords(this.storage.getSecret(PDF_PASSWORDS_SECRET_ID));
    } catch {
      return this.memory;
    }
  }

  private keep(password: string): void {
    const next = rememberPassword(this.kept(), password);
    this.memory = next;
    if (!this.storage) return;
    try {
      this.storage.setSecret(PDF_PASSWORDS_SECRET_ID, JSON.stringify(next));
    } catch {
      // Kept in memory for this session only.
    }
  }

  /**
   * One opening of the PDF called `label` (its vault path or file name,
   * shown in the dialog). `interactive: false` never asks: background reads
   * (search text, OCR) use what was kept, after any dialog already open.
   */
  unlock(label: string | undefined, interactive = true): PdfUnlock {
    const attempt = new PasswordAttempt(() => this.kept(), interactive && this.prompt !== null);
    let gaveUp = false;
    const giveUp = (): null => {
      gaveUp = true;
      return null;
    };
    // A typed password holds the turn until pdf.js has tried it, so the
    // next opening of the same PDF finds it kept instead of asking again.
    let release: (() => void) | null = null;
    const free = (): void => {
      release?.();
      release = null;
    };
    const holdTurn = (): Promise<void> =>
      new Promise((resolve) => {
        release = resolve;
      });
    const next = async (): Promise<string | null> => {
      // pdf.js asks again: the password typed last (if any) was wrong.
      free();
      let step = attempt.next();
      while (step.kind === "ask") {
        const wrong = step.wrong;
        if (label !== undefined && this.declined.has(label)) return giveUp();
        // Wait for any dialog already open: it may be for this same PDF.
        const typed = await this.inTurn(async () => {
          const again = attempt.next();
          if (again.kind !== "ask") return { value: again };
          if (label !== undefined && this.declined.has(label)) return { value: null };
          const answer = (await this.prompt?.(nameOf(label), wrong || again.wrong)) ?? null;
          if (answer === null) {
            if (label !== undefined) this.declined.add(label);
            return { value: null };
          }
          return { value: attempt.typed(answer), hold: holdTurn() };
        });
        if (typed === null) return giveUp();
        step = typed;
      }
      if (step.kind === "stop") {
        // Nobody to ask now; a dialog for this PDF may still be open.
        if (!interactive) {
          const after = await this.inTurn(async () => ({ value: attempt.next() }));
          if (after.kind === "try") return after.password;
        }
        return giveUp();
      }
      return step.password;
    };
    return {
      next: (reason: number) => {
        void reason; // Wrong or not: the attempt knows what it handed over last.
        return next();
      },
      get gaveUp() {
        return gaveUp;
      },
      opened: () => {
        const password = attempt.lastGiven;
        if (password !== null) this.keep(password);
        free();
      },
      done: free,
    };
  }

  /**
   * Run `work` once every earlier turn is over; its turn lasts until `hold`
   * (when it returns one) settles.
   */
  private inTurn<T>(work: () => Promise<{ value: T; hold?: Promise<void> }>): Promise<T> {
    const mine = this.turn.then(work, work);
    this.turn = mine.then(
      (result) => result.hold,
      () => undefined,
    );
    return mine.then((result) => result.value);
  }
}

/** The one password keeper every PDF opening shares. */
export const pdfPasswords = new PdfPasswords();

/** What names a PDF being imported: its vault path, or the name of a file from the device. */
export function pdfLabel(pdf: string | { name: string } | { move: { path: string } }): string {
  if (typeof pdf === "string") return pdf;
  return "name" in pdf ? pdf.name : pdf.move.path;
}

/** The file name to show for a vault path or name. */
function nameOf(label: string | undefined): string | undefined {
  if (label === undefined || label === "") return undefined;
  return label.split("/").pop() ?? label;
}

/**
 * Await a pdf.js loading task, unlocking it when the PDF has a password.
 * Rejects with {@link PdfLocked} when it stays locked. `label` names the PDF
 * (its vault path, or a file name); `interactive: false` never shows the
 * dialog.
 */
export async function openPdf<D>(
  task: LoadingTaskLike<D>,
  label?: string,
  interactive = true,
): Promise<D> {
  const unlock = pdfPasswords.unlock(label, interactive);
  task.onPassword = (update, reason) => {
    void unlock.next(reason).then(
      (password) => update(password ?? new PdfLocked(label)),
      () => update(new PdfLocked(label)),
    );
  };
  try {
    const doc = await task.promise;
    unlock.opened();
    return doc;
  } catch (error) {
    if (unlock.gaveUp || isPasswordError(error)) throw new PdfLocked(label);
    throw error;
  } finally {
    unlock.done();
  }
}

/** True for a PDF that stayed locked, from this thread or the worker. */
export function isPdfLocked(error: unknown): boolean {
  return error instanceof PdfLocked || isPasswordError(error);
}

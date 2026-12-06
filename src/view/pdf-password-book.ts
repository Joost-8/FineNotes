/**
 * Which password to hand pdf.js next when a PDF asks for one.
 *
 * A PDF locked with an open password makes pdf.js call `onPassword` (reason
 * 1: none given yet, 2: the last one was wrong) until it gets the right one
 * or is told to stop. The passwords that opened a PDF before are kept, most
 * recent first, and tried before the user is asked: one course's PDFs often
 * share one password, and a file that was renamed or imported again is the
 * same file. They are kept as a list, not per file, so a PDF read only as
 * bytes (importing, measuring) is unlocked the same way.
 *
 * PURE: no DOM, no Obsidian. `pdf-password.ts` does the asking and storing.
 */

/** How many passwords are kept. Each costs one key check (a few ms) on a locked PDF. */
export const KEPT_PASSWORDS = 20;

/** pdf.js's `PasswordResponses`: why `onPassword` was called. */
export const NEED_PASSWORD = 1;
export const INCORRECT_PASSWORD = 2;

/** The kept list read from storage; anything malformed reads as none. */
export function parsePasswords(stored: string | null | undefined): string[] {
  if (!stored) return [];
  try {
    const value: unknown = JSON.parse(stored);
    if (!Array.isArray(value)) return [];
    const out: string[] = [];
    for (const item of value) {
      if (typeof item === "string" && item !== "" && !out.includes(item)) out.push(item);
      if (out.length === KEPT_PASSWORDS) break;
    }
    return out;
  } catch {
    return [];
  }
}

/** `list` with `password` first (moved there if it was in it), capped. */
export function rememberPassword(list: readonly string[], password: string): string[] {
  if (password === "") return [...list];
  return [password, ...list.filter((kept) => kept !== password)].slice(0, KEPT_PASSWORDS);
}

/** True for pdf.js's "this PDF needs a password" (also after a structured clone). */
export function isPasswordError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { name?: unknown }).name === "PasswordException"
  );
}

/** What to do with one `onPassword` call. */
export type PasswordStep =
  | { kind: "try"; password: string }
  /** Ask the user; `wrong` when the password they typed last did not open it. */
  | { kind: "ask"; wrong: boolean }
  | { kind: "stop" };

/**
 * One opening of one PDF. Every kept password is tried once, then the user
 * is asked (when `canAsk`), again after each wrong one, until they cancel.
 * The kept list is read on every step, so a password typed for another
 * opening of the same PDF meanwhile is tried before asking.
 */
export class PasswordAttempt {
  private readonly tried = new Set<string>();
  private typedLast = false;
  private given: string | null = null;

  constructor(
    private readonly kept: () => readonly string[],
    private readonly canAsk: boolean,
  ) {}

  /** The next step after pdf.js asked (again). */
  next(): PasswordStep {
    const wrong = this.typedLast;
    this.typedLast = false;
    for (const password of this.kept()) {
      if (this.tried.has(password)) continue;
      this.tried.add(password);
      this.given = password;
      return { kind: "try", password };
    }
    return this.canAsk ? { kind: "ask", wrong } : { kind: "stop" };
  }

  /** The user typed `password` after an "ask". */
  typed(password: string): PasswordStep {
    this.tried.add(password);
    this.typedLast = true;
    this.given = password;
    return { kind: "try", password };
  }

  /** The last password handed to pdf.js: once the PDF opened, the one to keep. */
  get lastGiven(): string | null {
    return this.given;
  }
}

/**
 * "Writing it in your style…": the hint pill while a corrected word is
 * rewritten in the writer's hand, with "Don't show again" (Joost,
 * 2026-12-04). It replaces the underline that used to show the work under
 * a word the writer had just put right.
 *
 * Shown only when the rewrite really runs: the writer model is on the
 * device and the writer copied enough practice lines (`WriteInHand.canWrite`).
 * It stays at least {@link NOTICE_MIN_MS}, so a quick rewrite does not
 * flash it.
 */

import { t } from "../i18n/translate";

/** The shortest time the notice shows, ms. */
export const NOTICE_MIN_MS = 2000;

/** How long after `now` a notice shown at `shownAt` may go. */
export function hideDelay(shownAt: number, now: number): number {
  return Math.max(0, shownAt + NOTICE_MIN_MS - now);
}

/** The hint pill it uses (`InkSurface`). */
export interface HintPill {
  showTextHint(
    text: string,
    onDismiss: () => void,
    onShow?: () => void,
    action?: { label: string; run: () => void },
  ): void;
  /** With `onlyFor`, only while the hint shown is the one with that `onDismiss`. */
  hideTextHint(onlyFor?: () => void): void;
}

export interface WritingNoticeHost {
  /** "Don't show again" was chosen. */
  off(): boolean;
  turnOff(): void;
}

/** Show the notice on `pill`; the function returned takes it away (after its shortest time). */
export function showWritingNotice(
  pill: HintPill,
  host: WritingNoticeHost,
  clock: { now(): number; later(run: () => void, ms: number): void } = {
    now: () => performance.now(),
    later: (run, ms) => window.setTimeout(run, ms),
  },
): () => void {
  if (host.off()) return () => {};
  let open = true;
  const dismissed = () => {
    open = false;
  };
  // Another hint may have taken the pill since (a tool's hint, a second
  // rewrite): only this one is taken away.
  const close = () => {
    if (!open) return;
    open = false;
    pill.hideTextHint(dismissed);
  };
  pill.showTextHint(t("ai.hand.writingInStyle"), dismissed, undefined, {
    label: t("ai.hand.dontShowAgain"),
    run: () => {
      open = false;
      host.turnOff();
    },
  });
  const shownAt = clock.now();
  return () => {
    if (!open) return;
    clock.later(close, hideDelay(shownAt, clock.now()));
  };
}

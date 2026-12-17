/**
 * When a lassoing Pencil flickers off the glass mid-loop (`KPAK9726.MP4`,
 * 2026-12-16): iPadOS reports light-pressure contact drops as brief
 * `pointerup`/`pointerdown` pairs, just as it did for writing (`pen-rejoin.ts`).
 *
 * Deferring a pen lasso's commit for {@link REJOIN_MS} lets a quick pen-down
 * within {@link REJOIN_PX} screen pixels carry the same lasso loop on instead
 * of cutting it into scraps. Mouse, touch, held-press menus, space-inserts,
 * and single-item picks still commit at once.
 */

import type { LassoMode, LassoPath, Pt } from "../canvas/lasso";
import type { PageBox } from "../canvas/page-layout";
import type { SpacePlan, SpaceTarget } from "../canvas/insert-space";
import type { BoardSpacePlan, SpaceAxis } from "../model/board-space";
import type { LineBlock } from "../canvas/writing-lines";
import { REJOIN_MS, REJOIN_PX, rejoinsStroke } from "./pen-rejoin";

export { REJOIN_MS, REJOIN_PX };

/** Structural `requestAnimationFrame` host so this module stays DOM-free. */
export interface RafHost {
  requestAnimationFrame?: (cb: () => void) => number;
  cancelAnimationFrame?: (id: number) => void;
}

/** A lasso being drawn, from pen-down to lift, on the page it started on. */
export interface LassoDraft {
  box: PageBox;
  mode: LassoMode;
  /** The freehand loop so far. */
  path: LassoPath;
  /** Page-local pen-down point, and where the pen is now (the rectangle's corners). */
  origin: Pt;
  to: Pt;
  /** The pen was held still long enough to open the Paste / Unlock bar instead. */
  held: boolean;
  /**
   * A by-line lasso that came down on a PDF's text, which it selects as the
   * pen drags (`startTextDrag`); `held` is set too, so the pen sweeps words.
   */
  textDrag?: true;
  /** Pointer kind that started the lasso, for cancel-as-flicker rejoin. */
  pointerType?: string;
  /** The page's lines, for a lasso selecting by line; empty otherwise. */
  lines: LineBlock[];
  /**
   * A by-line lasso that went down in the margin inserts space instead: the
   * line it started from, and how many lines the drag has opened so far.
   */
  space: { target: SpaceTarget; count: number; plan: SpacePlan | null; text: string } | null;
  /**
   * A by-line lasso on a board, which has no lines (discussion #276): it
   * inserts space from wherever it went down, down or right as the drag
   * first heads (`axis`, null until it has moved), and back to close it up.
   */
  boardSpace: {
    axis: SpaceAxis | null;
    amount: number;
    plan: BoardSpacePlan | null;
    text: string;
  } | null;
}

/** Minimal lasso draft fields checked before deferring or resuming a lift. */
export interface LassoDraftLike {
  box: { index: number };
  mode: LassoMode;
  held: boolean;
  pointerType?: string;
  to: Pt;
  path: { add(pt: Pt): boolean };
  space: unknown;
  boardSpace: unknown;
}

/** Where and when a pen lasso lifted, to match a quick follow-up pen-down. */
export interface LassoLiftSnapshot {
  t: number;
  boxIndex: number;
  pageId: string;
  mode: LassoMode;
  x: number;
  y: number;
}

/** Whether a lasso lift may wait out {@link REJOIN_MS} for a contact flicker. */
export function canDeferLassoLift(input: {
  pointerType?: string;
  mode: LassoMode;
  held: boolean;
  hasSpace: boolean;
  hasBoardSpace: boolean;
}): boolean {
  return (
    input.pointerType === "pen" &&
    !input.held &&
    !input.hasSpace &&
    !input.hasBoardSpace &&
    (input.mode === "freehand" || input.mode === "rect" || input.mode === "lines")
  );
}

/** Whether a new pen-down continues the just-lifted lasso instead of starting over. */
export function rejoinsLassoLift(
  lift: LassoLiftSnapshot,
  next: LassoLiftSnapshot,
  maxDistance: number,
): boolean {
  return (
    lift.boxIndex === next.boxIndex &&
    lift.pageId === next.pageId &&
    lift.mode === next.mode &&
    rejoinsStroke(next.t - lift.t, Math.hypot(next.x - lift.x, next.y - lift.y), maxDistance)
  );
}

export type LassoTimer = number;

/**
 * Holds a recently lifted pen lasso for {@link REJOIN_MS} so a Pencil contact
 * flicker can resume it, and coalesces lasso wet-layer redraws to one `rAF`.
 */
export class LassoRejoinGate<T extends LassoDraftLike> {
  private pending: (LassoLiftSnapshot & { draft: T; timer: LassoTimer }) | null = null;
  private frame = 0;

  constructor(
    private readonly schedule: (fn: () => void, ms: number) => LassoTimer = (fn, ms) =>
      window.setTimeout(fn, ms),
    private readonly cancel: (timer: LassoTimer) => void = (timer) => window.clearTimeout(timer),
    private readonly clock: () => number = () =>
      typeof performance !== "undefined" ? performance.now() : Date.now(),
  ) {}

  get hasPending(): boolean {
    return this.pending !== null;
  }

  /** Coalesce lasso redraws onto one animation frame (or draw synchronously if unavailable). */
  scheduleDraw(win: RafHost | null | undefined, draw: () => void): void {
    if (this.frame !== 0) return;
    if (typeof win?.requestAnimationFrame !== "function") {
      draw();
      return;
    }
    this.frame = win.requestAnimationFrame(() => {
      this.frame = 0;
      draw();
    });
  }

  /** Cancel any queued lasso redraw without drawing. */
  cancelDraw(win: RafHost | null | undefined): void {
    if (this.frame === 0) return;
    win?.cancelAnimationFrame?.(this.frame);
    this.frame = 0;
  }

  /** If a lasso redraw is queued, cancel the timer and run `draw` now. */
  flushDraw(win: RafHost | null | undefined, draw: () => void): void {
    if (this.frame === 0) return;
    this.cancelDraw(win);
    draw();
  }

  /** Hold `draft` for {@link REJOIN_MS}; if no pen-down rejoins, call `onExpire`. */
  defer(draft: T, snap: LassoLiftSnapshot, onExpire: (draft: T) => void): void {
    this.clear();
    const timer = this.schedule(() => {
      const held = this.pending;
      if (!held) return;
      this.pending = null;
      onExpire(held.draft);
    }, REJOIN_MS);
    this.pending = { ...snap, draft, timer };
  }

  /** Hold `draft` if it satisfies {@link canDeferLassoLift}; returns whether it was deferred. */
  deferIfEligible(
    draft: T,
    pointerType: string | undefined,
    pageId: string,
    onExpire: (draft: T) => void,
    t = this.clock(),
  ): boolean {
    const eligible = canDeferLassoLift({
      pointerType: pointerType ?? draft.pointerType,
      mode: draft.mode,
      held: draft.held,
      hasSpace: draft.space !== null,
      hasBoardSpace: draft.boardSpace !== null,
    });
    if (!eligible) return false;
    this.defer(
      draft,
      { t, boxIndex: draft.box.index, pageId, mode: draft.mode, x: draft.to.x, y: draft.to.y },
      onExpire,
    );
    return true;
  }

  /** Consume any held draft on pen-down, resuming it if close in time and space. */
  takeRejoin(next: LassoLiftSnapshot, maxDistance: number): { resumed: T } | { expired: T } | null {
    const held = this.pending;
    if (!held) return null;
    this.cancel(held.timer);
    this.pending = null;
    return rejoinsLassoLift(held, next, maxDistance)
      ? { resumed: held.draft }
      : { expired: held.draft };
  }

  /**
   * Consume any held draft on pen-down: if it rejoins, append `pt` (for
   * freehand), update `to`, invoke `onResume`, and return `true`; if it does
   * not rejoin, invoke `onExpire` and return `false`.
   */
  tryRejoin(
    boxIndex: number,
    pageId: string,
    mode: LassoMode,
    pointerType: string | undefined,
    pt: Pt,
    maxDistance: number,
    onResume: (draft: T) => void,
    onExpire: (draft: T) => void,
    t = this.clock(),
  ): boolean {
    if (pointerType !== "pen") {
      this.flush(onExpire);
      return false;
    }
    const gate = this.takeRejoin({ t, boxIndex, pageId, mode, x: pt.x, y: pt.y }, maxDistance);
    if (!gate) return false;
    if ("expired" in gate) {
      onExpire(gate.expired);
      return false;
    }
    if (gate.resumed.mode === "freehand") gate.resumed.path.add(pt);
    gate.resumed.to = { x: pt.x, y: pt.y };
    onResume(gate.resumed);
    return true;
  }

  /** Commit any held draft immediately (e.g. tool change, pan, or pinch). */
  flush(onExpire: (draft: T) => void): void {
    const held = this.pending;
    if (!held) return;
    this.cancel(held.timer);
    this.pending = null;
    onExpire(held.draft);
  }

  /** Drop any held draft and queued redraw without committing (reload or destroy). */
  clear(win?: RafHost | null): boolean {
    this.cancelDraw(win);
    const held = this.pending;
    if (!held) return false;
    this.cancel(held.timer);
    this.pending = null;
    return true;
  }
}

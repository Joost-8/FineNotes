/**
 * The Cover tape tool's gesture (`model/cover-tape`): a drag lays a strip
 * from where it started to where it lifts, its height the pill's, made level
 * or upright when nearly so; in freehand mode along the drag; over a PDF's
 * text one strip a line. A tap shows a tape there through, or covers it
 * again.
 *
 * A circle, oval or box drawn freehand and held still at its end is filled
 * (discussion #612): the pen's own gesture for a shape (Pen gestures › Make
 * shapes), with the same times and the same reading of the stroke. It stays
 * a hold because going round and round is also how an area is covered; with
 * the pen's Make shapes on lift, tape follows that too.
 */

import { type TextLayout, selectText } from "../canvas/pdf-text";
import { HOLD_MS, HOLD_RADIUS } from "../constants";
import { followPen, shapePivot } from "../ink/shape-geometry";
import { recognizeAtZoom } from "../ink/shape-recognizer";
import {
  FREEHAND_TAPE_HOOK,
  FREEHAND_TAPE_SMOOTHING,
  FREEHAND_TAPE_TOLERANCE,
  MIN_TAPE_LENGTH,
  freehandTapePoints,
  tapeColorOf,
  tapeHeightOf,
  tapeModeOf,
  tapePoints,
} from "../model/cover-tape";
import type { ShapeKind, Stroke } from "../model/document";
import { filledTape } from "../model/tape-shape";
import { textTapeStrokes } from "../model/tape-text";
import type { SnapMode } from "../settings-data";

/** A point, page px. */
interface Pt {
  x: number;
  y: number;
}

/** What the tool needs of the surface it draws on; `Box` is the surface's own name for a page. */
export interface TapeToolHost<Box> {
  /** The tool's settings, as the pill has them, and when the pen makes shapes. */
  settings(): {
    tapeMode?: unknown;
    tapeHeight?: unknown;
    tapeColor?: unknown;
    snapMode: SnapMode;
    /** How sharp a corner is, 0..1 (Pen gestures). */
    curvature: number;
  };
  /** The PDF text a straight tape coming down at `at` snaps to; null for none. */
  textAt(box: Box, at: Pt): TextLayout | null;
  /** A length on the screen at fit zoom, in page px now. */
  atFitZoom(px: number): number;
  /** Times the page is shown larger than at fit. */
  zoom(): number;
  /** How far from a line's text a drag still selects it, page px at fit zoom. */
  textSlop: number;
  /** How far from level a strip is still made level, page px at fit zoom. */
  levelRise: number;
  /** How long a still pen must have been when the platform cancels it, to count as held, ms. */
  cancelFloor: number;
  /** Show these tapes under the pen; none clears them. */
  draw(box: Box, tapes: readonly Stroke[]): void;
  /** Lay these tapes, as one undo step. */
  lay(box: Box, tapes: readonly Stroke[]): void;
  /** A tap at `at`. */
  tap(box: Box, at: Pt): void;
  now(): number;
}

/** A tape being dragged out. */
export interface TapeDrag {
  /** Where it started and where the pen is. */
  from: Pt;
  to: Pt;
  /** Every point the pen passed, for a freehand tape. */
  path: Pt[] | null;
  /** The PDF text a straight one snaps to. */
  text: TextLayout | null;
}

/** A shape the drag was read as, and how the pen holds it. */
interface HeldShape {
  kind: ShapeKind;
  pts: number[];
  pivot: Pt;
  from: Pt;
}

export class TapeTool<Box> {
  private drag: TapeDrag | null = null;
  private shape: HeldShape | null = null;
  /** Where the pen came to rest, and when; null while no hold is watched for. */
  private rest: { at: Pt; t: number } | null = null;
  private timer = 0;

  constructor(private readonly host: TapeToolHost<Box>) {}

  down(box: Box, at: Pt): void {
    this.reset();
    const freehand = tapeModeOf(this.host.settings().tapeMode) === "freehand";
    // A freehand tape follows the pen: only a straight one snaps to text.
    this.drag = {
      from: at,
      to: at,
      path: freehand ? [at] : null,
      text: freehand ? null : this.host.textAt(box, at),
    };
    if (freehand && this.host.settings().snapMode !== "disabled") this.watch(box, at);
  }

  move(box: Box, points: readonly Pt[]): void {
    const { drag } = this;
    const last = points[points.length - 1];
    if (!drag || !last) return;
    drag.to = last;
    if (!this.shape) {
      drag.path?.push(...points);
      const { rest } = this;
      const still = this.host.atFitZoom(HOLD_RADIUS);
      if (rest && Math.hypot(last.x - rest.at.x, last.y - rest.at.y) > still) {
        rest.at = last;
        rest.t = this.host.now();
      }
    }
    this.host.draw(box, this.drafts(drag));
  }

  /** The pen lifted at `end`; null when the platform cancelled it, which iOS does to ordinary lifts. */
  up(box: Box, end: Pt | null): void {
    const { drag, rest } = this;
    if (!drag) return;
    if (end) {
      drag.to = end;
      if (!this.shape) drag.path?.push(end);
    }
    if (rest && !this.shape) {
      const held = this.host.now() - rest.t >= (end ? HOLD_MS : this.host.cancelFloor);
      if (held || this.host.settings().snapMode === "auto") this.read(rest.at, held);
    }
    const drafts = this.drafts(drag, true);
    this.reset();
    this.host.draw(box, []);
    if (drafts.length === 0) this.host.tap(box, drag.from);
    else this.host.lay(box, drafts);
  }

  /** Forget the drag, and what it would have laid. */
  reset(): void {
    if (this.timer !== 0) window.clearTimeout(this.timer);
    this.timer = 0;
    this.rest = null;
    this.shape = null;
    this.drag = null;
  }

  /**
   * The tapes a drag lays: the shape it was held as, filled; one per line of
   * its `text` it runs over (`model/tape-text.ts`); or else the one tape,
   * straight or freehand. Empty for a tap.
   */
  drafts(drag: TapeDrag, final = false): Stroke[] {
    const plain = this.plain(drag, final);
    if (!plain) return [];
    const { shape } = this;
    if (shape) {
      const pts = followPen(shape.kind, shape.pts, shape.pivot, shape.from, drag.to);
      const filled = filledTape(shape.kind, pts, plain.size);
      return [filled ? { ...plain, ...filled } : plain];
    }
    const { from, to, text } = drag;
    const slop = this.host.atFitZoom(this.host.textSlop);
    const selection = text ? selectText(text, from, to, slop) : null;
    if (!selection) return [plain];
    let n = 0;
    const snapped = textTapeStrokes(selection.rects, plain.color, () => `tape-draft${++n}`);
    return snapped.length > 0 ? snapped : [plain];
  }

  /**
   * The tape along the drag, or null for a tap: from `from` to `to`, or
   * along its `path` (simplified as it is laid, `final`; a draft keeps every
   * point).
   */
  private plain(drag: TapeDrag, final: boolean): Stroke | null {
    const { host } = this;
    const settings = host.settings();
    const size = tapeHeightOf(settings.tapeHeight);
    const least = host.atFitZoom(MIN_TAPE_LENGTH);
    const pts = drag.path
      ? freehandTapePoints(drag.path, final ? host.atFitZoom(FREEHAND_TAPE_TOLERANCE) : 0, least, {
          radius: size * FREEHAND_TAPE_SMOOTHING,
          hook: host.atFitZoom(FREEHAND_TAPE_HOOK),
          lift: final,
        })
      : tapePoints(drag.from, drag.to, host.atFitZoom(host.levelRise), least);
    if (!pts) return null;
    return { id: "tape-draft", color: tapeColorOf(settings.tapeColor), size, tool: "tape", pts };
  }

  /** Watch for the pen resting: a still pen sends no moves, so a timer has to. */
  private watch(box: Box, at: Pt): void {
    this.rest = { at, t: this.host.now() };
    const wait = (ms: number): void => {
      this.timer = window.setTimeout(() => {
        this.timer = 0;
        const { rest, drag } = this;
        if (!rest || !drag) return;
        const left = HOLD_MS - (this.host.now() - rest.t);
        if (left > 1) return wait(left);
        if (this.read(rest.at, true)) this.host.draw(box, this.drafts(drag));
        // Not a shape yet: the pen may go on, and rest again.
        else wait(HOLD_MS);
      }, ms);
    };
    wait(HOLD_MS);
  }

  /** Read the drag as a shape that can be filled, held at `from`. False when it is none. */
  private read(from: Pt, held: boolean): boolean {
    const path = this.drag?.path;
    if (!path) return false;
    const { curvature, tapeHeight } = this.host.settings();
    const found = recognizeAtZoom(
      path.flatMap((p) => [p.x, p.y, 0.5]),
      this.host.zoom(),
      { held, curvatureThreshold: curvature },
    );
    const pivot = found && shapePivot(found.kind, found.pts);
    if (!found || !pivot || !filledTape(found.kind, found.pts, tapeHeightOf(tapeHeight))) {
      return false;
    }
    this.shape = { kind: found.kind, pts: found.pts, pivot, from };
    return true;
  }
}

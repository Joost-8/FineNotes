/**
 * The lasso in a text note's drawing: a loop round some strokes (or a tap on
 * one) picks them, and what is picked has a frame. Dragging inside the frame
 * moves it, a corner sizes it, and a shape on its own also has its sides or
 * its ends to pull. The geometry is `note-ink-edit.ts`.
 *
 * While ink is moved or sized it is painted once, on the note's one wet
 * layer, and the layer is moved: a long selection follows the pen for free.
 */

import { cornerScale, anchorCorner, minScaleForSide } from "../canvas/lasso";
import type { Pt } from "../ink/shape-side-resize";
import type { Bounds, Stroke } from "../model/document";
import {
  lassoed,
  mostScale,
  moveWithin,
  moved,
  pickHandles,
  pickedBounds,
  reshaped,
  scaled,
  strokeAt,
  type PickHandle,
} from "../model/note-ink-edit";
import { followed, joinsTo, landed, type Joins } from "../model/note-ink-join";

/** CSS px: how near a handle is grabbed, the frame's room round the ink, and a tap's reach. */
const HANDLE_REACH = 22;
const FRAME_ROOM = 8;
const TAP_REACH = 12;
/** A loop smaller than this is a tap; a drag shorter than {@link STILL} moves nothing. */
const TAP_SIZE = 8;
const STILL = 3;
/** The smallest a selection is sized to, its longer side in CSS px. */
const LEAST_SIDE = 12;

/** What the section lends the lasso. */
export interface InkPickHost {
  el: HTMLElement;
  /** CSS px per section unit. */
  zoom(): number;
  strokes(): readonly Stroke[];
  /** The note's wet layer, in this section. */
  wet(): HTMLCanvasElement | null;
  /** Draw these strokes on a layer. */
  paint(ctx: CanvasRenderingContext2D, strokes: readonly Stroke[]): void;
  /** Strokes left the still layer for the wet one, or came back: draw both again. */
  lifted(): void;
  /** What is picked changed. */
  changed(): void;
}

type Drag =
  | { kind: "move"; from: Pt; by: Pt }
  | { kind: "scale"; handle: PickHandle & { kind: "corner" }; off: Pt; k: number }
  | { kind: "shape"; handle: PickHandle; off: Pt; live: Stroke };

export class InkPick {
  private ids: ReadonlySet<string> = new Set();
  private loop: number[] | null = null;
  private drag: Drag | null = null;
  /** The drag has gone far enough to be one. */
  private going = false;
  private downAt: Pt = { x: 0, y: 0 };
  private box: Bounds | null = null;
  /** The lines that hold on to what is dragged: they follow it. */
  private joins: Joins = new Map();
  private el: HTMLElement | null = null;

  constructor(private readonly host: InkPickHost) {}

  get any(): boolean {
    return this.ids.size > 0;
  }

  /** The section goes: the wet layer, which it only borrowed, is left as it was. */
  destroy(): void {
    this.shift("none");
  }

  /** A press here takes hold of one of the handles. */
  grabs(at: Pt): boolean {
    return this.handleAt(at, HANDLE_REACH / this.host.zoom()) !== null;
  }

  get picked(): ReadonlySet<string> {
    return this.ids;
  }

  /** Strokes on the wet layer meanwhile: the still one leaves them out. */
  holds(id: string): boolean {
    return this.going && (this.ids.has(id) || this.joins.has(id));
  }

  set(ids: ReadonlySet<string>): void {
    if (ids.size === 0 && this.ids.size === 0) return;
    this.ids = ids;
    this.refresh();
    this.host.changed();
  }

  clear(): void {
    this.set(new Set());
  }

  /** The section's strokes changed (an undo, a sync): what is gone is picked no longer. */
  strokesChanged(): void {
    if (!this.any) return;
    const there = new Set(this.host.strokes().map((s) => s.id));
    const left = new Set([...this.ids].filter((id) => there.has(id)));
    if (left.size !== this.ids.size) this.set(left);
    else this.refresh();
  }

  // -------------------------------------------------------------- the pen

  down(at: Pt): void {
    this.downAt = at;
    this.going = false;
    this.joins = this.any ? joinsTo(this.host.strokes(), this.ids) : new Map();
    const reach = HANDLE_REACH / this.host.zoom();
    const handle = this.handleAt(at, reach);
    if (handle) {
      const off = { x: handle.at.x - at.x, y: handle.at.y - at.y };
      const lone = this.host.strokes().find((s) => this.ids.has(s.id));
      if (handle.kind === "corner") this.drag = { kind: "scale", handle, off, k: 1 };
      else if (lone) this.drag = { kind: "shape", handle, off, live: lone };
      return;
    }
    const b = this.frame();
    if (b && at.x >= b.minX && at.x <= b.maxX && at.y >= b.minY && at.y <= b.maxY) {
      this.drag = { kind: "move", from: at, by: { x: 0, y: 0 } };
      return;
    }
    this.clear();
    this.loop = [at.x, at.y];
  }

  /** The pen moved; returns how low the ink it carries now reaches, for the paper to follow. */
  move(at: Pt): number {
    const { loop, drag, box } = this;
    if (loop) {
      const n = loop.length;
      const step = 2 / this.host.zoom();
      if (Math.hypot(at.x - loop[n - 2], at.y - loop[n - 1]) >= step) loop.push(at.x, at.y);
      return 0;
    }
    if (!drag || !box) return 0;
    if (!this.going) {
      const far = Math.hypot(at.x - this.downAt.x, at.y - this.downAt.y);
      if (far * this.host.zoom() < STILL) return 0;
      this.going = true;
      this.host.lifted();
    }
    if (drag.kind === "move") {
      drag.by = moveWithin(box, at.x - drag.from.x, at.y - drag.from.y);
      return box.maxY + drag.by.y;
    }
    const to = { x: at.x + drag.off.x, y: at.y + drag.off.y };
    if (drag.kind === "scale") {
      const { corner } = drag.handle;
      const anchor = anchorCorner(box, corner);
      const least = minScaleForSide(box, LEAST_SIDE / this.host.zoom());
      drag.k = cornerScale(box, corner, to, least, mostScale(box, anchor));
      return anchor.y + Math.max(0, box.maxY - anchor.y) * drag.k;
    }
    const lone = this.host.strokes().find((s) => this.ids.has(s.id));
    const live = lone && reshaped(lone, drag.handle, to);
    if (live) {
      const { handle } = drag;
      // An end that comes near a shape lands on it.
      drag.live = handle.kind === "end" ? landed(this.host.strokes(), live, handle.end) : live;
    }
    return pickedBounds([drag.live], this.ids)?.maxY ?? 0;
  }

  /** The section's strokes with the drag done to them. */
  private dragged(drag: Drag, box: Bounds): Stroke[] {
    const strokes = this.host.strokes();
    const next =
      drag.kind === "move"
        ? moved(strokes, this.ids, drag.by)
        : drag.kind === "scale"
          ? scaled(strokes, this.ids, anchorCorner(box, drag.handle.corner), drag.k)
          : strokes.map((s) => (s.id === drag.live.id ? drag.live : s));
    return followed(strokes, next, this.joins);
  }

  /** The pen lifted: the section's strokes as they are now, or null when nothing changed. */
  up(): Stroke[] | null {
    const { loop, drag, box, going } = this;
    this.loop = null;
    this.drag = null;
    this.going = false;
    this.shift("none");
    const strokes = this.host.strokes();
    if (loop) {
      const zoom = this.host.zoom();
      const xs = loop.filter((_, i) => i % 2 === 0);
      const ys = loop.filter((_, i) => i % 2 === 1);
      const spread = (v: number[]): number => Math.max(...v) - Math.min(...v);
      if (Math.max(spread(xs), spread(ys)) * zoom < TAP_SIZE) {
        const hit = strokeAt(strokes, loop[0], loop[1], TAP_REACH / zoom);
        this.set(new Set(hit ? [hit] : []));
      } else this.set(lassoed(strokes, loop));
      return null;
    }
    if (!drag || !box || !going) {
      this.refresh();
      return null;
    }
    return this.dragged(drag, box);
  }

  /** The pen was taken away: as if it had never come down. */
  cancel(): void {
    this.loop = null;
    this.drag = null;
    this.going = false;
    this.shift("none");
    this.refresh();
  }

  // -------------------------------------------------------------- showing it

  /** Draw on the wet layer what the pen is at: the loop, or the ink it carries. */
  paint(ctx: CanvasRenderingContext2D): void {
    const zoom = this.host.zoom();
    const { loop, drag, box } = this;
    if (loop) {
      // A canvas cannot read a CSS variable: resolve it first.
      const style = this.host.el.win.getComputedStyle(this.host.el);
      ctx.strokeStyle = style.getPropertyValue("--interactive-accent").trim() || "#4c6ef5";
      ctx.lineWidth = 1.5 / zoom;
      ctx.setLineDash([6 / zoom, 4 / zoom]);
      ctx.beginPath();
      for (let i = 0; i < loop.length; i += 2) ctx.lineTo(loop[i], loop[i + 1]);
      ctx.stroke();
      ctx.setLineDash([]);
      return;
    }
    if (!drag || !this.going || !box) return;
    if (drag.kind === "shape" || this.joins.size > 0) {
      const now = this.dragged(drag, box).filter((s) => this.holds(s.id));
      this.host.paint(ctx, now);
      if (drag.kind === "shape") this.refresh([drag.live]);
      else this.follow();
      return;
    }
    this.host.paint(
      ctx,
      this.host.strokes().filter((s) => this.ids.has(s.id)),
    );
    this.follow();
  }

  /** The wet layer needs drawing again for this move of the pen, not only moving. */
  get redraws(): boolean {
    return this.drag === null || this.drag.kind === "shape" || this.joins.size > 0;
  }

  /** Move the painted layer and the frame to where the pen has the ink. */
  follow(): void {
    const { drag, box } = this;
    if (!drag || !box || !this.going) return;
    const zoom = this.host.zoom();
    // With lines in tow the layer is painted anew at each move, in its own place.
    const moves = this.joins.size === 0;
    if (drag.kind === "move") {
      const { x, y } = drag.by;
      if (moves) this.shift(`translate(${x * zoom}px, ${y * zoom}px)`);
      this.place(box, { x, y, k: 1 });
    } else if (drag.kind === "scale") {
      const { k } = drag;
      const anchor = anchorCorner(box, drag.handle.corner);
      const x = anchor.x * (1 - k);
      const y = anchor.y * (1 - k);
      if (moves) this.shift(`translate(${x * zoom}px, ${y * zoom}px) scale(${k})`);
      this.place(box, { x, y, k });
    }
  }

  /** The frame and its handles, where the ink is now. */
  refresh(strokes = this.host.strokes()): void {
    this.box = this.any ? pickedBounds(strokes, this.ids) : null;
    if (this.box) this.place(this.box, { x: 0, y: 0, k: 1 }, strokes);
    else {
      this.el?.remove();
      this.el = null;
    }
  }

  private shift(transform: string): void {
    this.host.wet()?.setCssProps({ "--fn-layer-move": transform });
  }

  /** The box round the ink with room to grab it by, section units. */
  private frame(box = this.box, k = 1): Bounds | null {
    if (!box) return null;
    const room = FRAME_ROOM / this.host.zoom() / k;
    return {
      minX: box.minX - room,
      minY: box.minY - room,
      maxX: box.maxX + room,
      maxY: box.maxY + room,
    };
  }

  private handles(strokes = this.host.strokes()): PickHandle[] {
    const frame = this.frame();
    return frame ? pickHandles(strokes, this.ids, frame, this.host.zoom()) : [];
  }

  private handleAt(at: Pt, reach: number): PickHandle | null {
    const frame = this.frame();
    if (!frame) return null;
    const inside = at.x > frame.minX && at.x < frame.maxX && at.y > frame.minY && at.y < frame.maxY;
    // Inside a small frame its middle still moves it: a handle has the quarter nearest to it.
    const near = inside
      ? Math.min(reach, Math.max(frame.maxX - frame.minX, frame.maxY - frame.minY) / 4)
      : reach;
    let best: PickHandle | null = null;
    let least = near;
    for (const handle of this.handles()) {
      const d = Math.hypot(handle.at.x - at.x, handle.at.y - at.y);
      if (d > least) continue;
      best = handle;
      least = d;
    }
    return best;
  }

  private place(
    box: Bounds,
    by: { x: number; y: number; k: number },
    strokes?: readonly Stroke[],
  ): void {
    const zoom = this.host.zoom();
    const b = this.frame(box, by.k);
    if (!b) return;
    this.el ??= this.host.el.createDiv({ cls: "finenotes-note-pick" });
    const at = (p: Pt): { x: number; y: number } => ({
      x: (p.x * by.k + by.x) * zoom,
      y: (p.y * by.k + by.y) * zoom,
    });
    const from = at({ x: b.minX, y: b.minY });
    const to = at({ x: b.maxX, y: b.maxY });
    this.el.setCssProps({
      "--fn-pick-x": `${from.x}px`,
      "--fn-pick-y": `${from.y}px`,
      "--fn-pick-w": `${to.x - from.x}px`,
      "--fn-pick-h": `${to.y - from.y}px`,
    });
    if (by.k !== 1 || by.x !== 0 || by.y !== 0) {
      // While it moves the frame alone says where it is.
      this.el.addClass("is-moving");
      return;
    }
    this.el.removeClass("is-moving");
    const handles = this.handles(strokes);
    // An end's handles are the line's own: a frame round a level line is a sliver.
    this.el.toggleClass(
      "is-line",
      handles.some((h) => h.kind === "end"),
    );
    while (this.el.childElementCount > handles.length) this.el.lastElementChild?.remove();
    while (this.el.childElementCount < handles.length) this.el.createDiv();
    handles.forEach((handle, i) => {
      const dot = this.el?.children[i] as HTMLElement;
      dot.className = `finenotes-note-pick-handle is-${handle.kind}`;
      const p = at(handle.at);
      const turn = handle.kind === "side" ? handle.angle + (handle.upright ? Math.PI / 2 : 0) : 0;
      dot.setCssProps({
        "--fn-handle-x": `${p.x - from.x}px`,
        "--fn-handle-y": `${p.y - from.y}px`,
        "--fn-handle-turn": `${turn}rad`,
      });
    });
  }
}

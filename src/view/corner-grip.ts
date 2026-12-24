/**
 * The curved line just outside a window's corner, by which it is sized. A
 * double tap (or Enter on it) gives the window its automatic size.
 *
 * - It stands beside its window in the same container, not in it: a window
 *   clips what hangs over its edge. The owner calls `place` whenever the
 *   window moves.
 * - The owner knows the limits (`model/window-size.ts`); this only tells how
 *   far the hand went since it came down, in client px.
 * - Its presses never reach the page behind.
 */

import { t } from "../i18n/translate";
import { docOf, winOf } from "./host-window";

const SVG_NS = "http://www.w3.org/2000/svg";
/** The box round the corner, px, and how far of it lies outside the window. */
const BOX = 52;
const OUT = 20;
/** The line's distance from the window's edge, px. */
const GAP = 5;
/** Less travel than this is a tap, px. */
const SLOP = 6;
/** Two taps this close, in ms and px, are one double tap. */
const DOUBLE_MS = 350;
const DOUBLE_PX = 24;

export interface WindowCorner {
  left: boolean;
  top: boolean;
}

export interface CornerGripOptions {
  /** Where the window itself is: the grip becomes a child of it. */
  container: HTMLElement;
  /** The window; its corner radius shapes the line. */
  windowEl: HTMLElement;
  /** Which corner; the bottom right one unless given. */
  corner?: WindowCorner;
  /** How far into the window it can be taken hold of, px; the window's own controls keep the rest. */
  inside?: number;
  /** Whether this press may size the window (a palm may not). */
  allow?: (event: PointerEvent) => boolean;
  /** A hand has it (the press has travelled). */
  onStart(): void;
  /** The hand's travel since it came down. */
  onMove(dx: number, dy: number): void;
  /** Let go of, or the system took the pointer away. */
  onEnd(): void;
  /** The automatic size is asked for. */
  onAutomatic(): void;
}

export class CornerGrip {
  readonly el: HTMLElement;
  private readonly line: SVGPathElement;
  private corner: WindowCorner;
  private box = { x: 0, y: 0, w: 0, h: 0 };
  private press: { id: number; x: number; y: number; held: boolean } | null = null;
  private lastTap: { at: number; x: number; y: number } | null = null;

  constructor(private readonly options: CornerGripOptions) {
    this.corner = options.corner ?? { left: false, top: false };
    const el = options.container.createDiv({ cls: "goodobsidian-corner-grip" });
    this.el = el;
    el.setAttribute("role", "button");
    el.setAttribute("tabindex", "0");
    el.setAttribute("aria-label", t("surface.floatingWindow.resize"));
    el.dataset.ignoreSwipe = "true";
    const doc = docOf(el);
    const svg = doc.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", `0 0 ${BOX} ${BOX}`);
    svg.setAttribute("width", `${BOX}`);
    svg.setAttribute("height", `${BOX}`);
    svg.setAttribute("aria-hidden", "true");
    this.line = doc.createElementNS(SVG_NS, "path");
    svg.appendChild(this.line);
    el.appendChild(svg);
    this.shape();
    this.install();
  }

  /** Whether a hand is sizing the window now. */
  get held(): boolean {
    return this.press?.held === true;
  }

  /** Stand at the corner of a window that lies at `box` in the container. */
  place(box: { x: number; y: number; w: number; h: number }): void {
    this.box = box;
    const { left, top } = this.corner;
    this.el.setCssStyles({
      left: `${left ? box.x - OUT : box.x + box.w + OUT - BOX}px`,
      top: `${top ? box.y - OUT : box.y + box.h + OUT - BOX}px`,
    });
  }

  /** Go to another corner (not while a hand has it). */
  setCorner(corner: WindowCorner): void {
    if (this.held || (corner.left === this.corner.left && corner.top === this.corner.top)) return;
    this.corner = corner;
    this.shape();
    this.place(this.box);
  }

  setHidden(on: boolean): void {
    this.el.toggleClass("is-hidden", on);
  }

  destroy(): void {
    this.press = null;
    this.el.remove();
  }

  /** The line for its corner and the window's radius, and where it can be taken hold of. */
  private shape(): void {
    const { left, top } = this.corner;
    const px = parseFloat(
      winOf(this.el).getComputedStyle(this.options.windowEl).borderTopLeftRadius,
    );
    // A nearly square corner still gets a line one can see.
    const r = Math.max(12, (Number.isFinite(px) ? px : 0) + GAP);
    const c = OUT - GAP + r;
    const at = (x: number, y: number): string =>
      `${(left ? x : BOX - x).toFixed(2)} ${(top ? y : BOX - y).toFixed(2)}`;
    const on = (degrees: number): string => {
      const a = (degrees * Math.PI) / 180;
      return at(c + r * Math.cos(a), c + r * Math.sin(a));
    };
    // Seen from the top left, the arc runs clockwise; one mirroring turns it round.
    this.line.setAttribute("d", `M ${on(192)} A ${r} ${r} 0 0 ${left === top ? 1 : 0} ${on(258)}`);
    const deep = OUT + (this.options.inside ?? 8);
    const corners: Array<[number, number]> = [
      [0, 0],
      [BOX, 0],
      [BOX, deep],
      [deep, deep],
      [deep, BOX],
      [0, BOX],
    ];
    const band = corners.map(([x, y]) => `${left ? x : BOX - x}px ${top ? y : BOX - y}px`);
    this.el.setCssStyles({
      clipPath: `polygon(${band.join(", ")})`,
      cursor: left === top ? "nwse-resize" : "nesw-resize",
    });
  }

  private install(): void {
    const { el, options } = this;
    el.addEventListener("pointerdown", (event) => {
      if (this.press || event.button > 0) return;
      if (options.allow && !options.allow(event)) return;
      event.preventDefault();
      try {
        el.setPointerCapture(event.pointerId);
      } catch {
        // A synthetic pointer has nothing to capture.
      }
      this.press = { id: event.pointerId, x: event.clientX, y: event.clientY, held: false };
    });
    el.addEventListener("pointermove", (event) => {
      const press = this.press;
      if (!press || event.pointerId !== press.id) return;
      const dx = event.clientX - press.x;
      const dy = event.clientY - press.y;
      if (!press.held) {
        if (Math.hypot(dx, dy) < SLOP) return;
        press.held = true;
        this.lastTap = null;
        el.addClass("is-held");
        options.onStart();
      }
      options.onMove(dx, dy);
    });
    const lift = (event: PointerEvent): void => {
      const press = this.press;
      if (!press || event.pointerId !== press.id) return;
      this.press = null;
      el.removeClass("is-held");
      if (press.held) {
        // The window's look may have changed its corners meanwhile.
        this.shape();
        options.onEnd();
      } else if (event.type === "pointerup") this.tap(event);
    };
    el.addEventListener("pointerup", lift);
    el.addEventListener("pointercancel", lift);
    el.addEventListener("lostpointercapture", lift);
    el.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      options.onAutomatic();
    });
    const stop = (event: Event): void => event.stopPropagation();
    for (const type of [
      "pointerdown",
      "pointermove",
      "pointerup",
      "wheel",
      "touchstart",
      "touchmove",
      "contextmenu",
      "keydown",
    ]) {
      el.addEventListener(type, stop);
    }
  }

  private tap(event: PointerEvent): void {
    const last = this.lastTap;
    const near =
      last !== null &&
      event.timeStamp - last.at < DOUBLE_MS &&
      Math.hypot(event.clientX - last.x, event.clientY - last.y) < DOUBLE_PX;
    this.lastTap = near ? null : { at: event.timeStamp, x: event.clientX, y: event.clientY };
    if (near) this.options.onAutomatic();
  }
}

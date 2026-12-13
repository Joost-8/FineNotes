/**
 * Shared timings for the chrome's motion, and the one question every
 * animation asks first. The numbers are GoodNotes', measured frame by frame
 * (research/goodnotes-smoothness): short, and only on chrome — the page
 * itself never animates into place except by gliding.
 */

import { type Spring, springEasing } from "./springs";

/** The page sidebar sliding in or out, and the page gliding beside it. */
export const PANEL_SLIDE_MS = 200;

/** A box in client px. */
export interface ClientBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * The notebook view as it was on screen, for the page overview to fly the
 * page being read into its place (`PageSidebar.setOverview`).
 */
export interface PageSnapshot {
  /** The pane's layers (desk, paper, ink) composited, in device px. */
  image: HTMLCanvasElement;
  /** Where the pane and the page being read were. */
  pane: ClientBox;
  page: ClientBox;
  /** The desk around the page, to fill where the page was lifted from. */
  desk: string;
}

/**
 * Whether FineNotes draws for an e-ink screen (`model/eink.ts`), set by the
 * plugin. There every animation is a slow, ghosting redraw of the panel,
 * so the chrome holds still as if the system asked for less motion.
 */
let einkStill = false;

/** Hold every animation still, or let them move again (the E-ink screen setting). */
export function setEinkStill(still: boolean): void {
  einkStill = still;
}

/**
 * Whether the person asked the system for less motion, or the screen is
 * e-ink. `win` is the window asking: a popout's own, or the main one.
 */
export function prefersReducedMotion(win: Window = window): boolean {
  return einkStill || win.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

/** Whether this browser runs CSS `linear()` easings (Safari 17.2, Chrome 113). */
let linearEasing: boolean | null = null;

/**
 * `spring` as an easing this browser can run, for a Web Animation: the
 * `linear()` trace (`springs.ts`), else `fallback`, one of the old
 * cubic-bézier tokens.
 */
export function springCurve(spring: Spring, fallback: string): string {
  linearEasing ??=
    typeof CSS !== "undefined" &&
    typeof CSS.supports === "function" &&
    CSS.supports("transition-timing-function", "linear(0, 1)");
  return linearEasing ? springEasing(spring) : fallback;
}

/** Read the panel's current rendered horizontal translation (px) from its computed transform. */
export function currentTranslateX(el: HTMLElement): number {
  const transform = el.ownerDocument.defaultView?.getComputedStyle(el).transform;
  if (!transform || transform === "none") return 0;
  const m2d = transform.match(/^matrix\(([^)]+)\)$/);
  if (m2d) {
    const parts = m2d[1].split(",").map(Number);
    return Number.isFinite(parts[4]) ? parts[4] : 0;
  }
  const m3d = transform.match(/^matrix3d\(([^)]+)\)$/);
  if (m3d) {
    const parts = m3d[1].split(",").map(Number);
    return Number.isFinite(parts[12]) ? parts[12] : 0;
  }
  return 0;
}

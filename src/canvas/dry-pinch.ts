/**
 * GPU-composited pinch transform for the dry canvas.
 *
 * While a pinch zoom is in flight (`isTransient`), repainting the whole dry
 * canvas on every frame forces a full 2D canvas blit + WebKit IOSurface commit
 * 60–120 times per second, dropping ~20 % of frames on iPad and stalling
 * WebKit's frame commit for 1–2 s during rapid alternating pinches.
 *
 * Instead, while the already-painted dry canvas (with its overscan) still
 * covers the entire viewport after scaling from `shown.scale` to `now.scale`,
 * we move and scale it purely with CSS `transform` (`translate3d` + `scale`),
 * doing zero 2D canvas work. When a pinch-out reaches the canvas edge, this
 * returns `null` so the renderer repaints once and re-anchors.
 *
 * PURE: no DOM, no Obsidian.
 */

export interface DryPinchView {
  scrollY: number;
  originX: number;
  scale: number;
}

export interface DryPinchTransform {
  x: number;
  y: number;
  scale: number;
}

/** Sub-pixel tolerance for edge coverage checks, CSS px. */
const EDGE_EPS = 0.5;

/**
 * Exact CSS transform (`transform-origin: 0 0`, applied on a dry canvas whose
 * `left`/`top` sit at `-overscan.x`/`-overscan.y`) that maps the picture
 * painted at `shown` onto the viewport `now`, or `null` if the scaled canvas
 * no longer covers the full viewport `[0..screen.width] x [0..screen.height]`.
 */
export function pinchDryTransform(
  shown: DryPinchView,
  now: DryPinchView,
  screen: { width: number; height: number },
  overscan: { x: number; y: number },
): DryPinchTransform | null {
  if (!(shown.scale > 0) || !(now.scale > 0)) return null;
  if (!(screen.width > 0) || !(screen.height > 0)) return null;
  const ratio = now.scale / shown.scale;
  if (!Number.isFinite(ratio) || ratio <= 0) return null;
  const mx = overscan.x;
  const my = overscan.y;
  // A layout point (lx, ly) was painted on the dry canvas at CSS offset:
  //   cx = lx * shown.scale + shown.originX
  //   cy = (ly - shown.scrollY) * shown.scale
  // With canvas CSS top-left at (-mx, -my) and transform-origin 0 0:
  //   screenX = -mx + tx + cx * ratio  ==  lx * now.scale + now.originX
  //   screenY = -my + ty + cy * ratio  ==  (ly - now.scrollY) * now.scale
  const x = mx + now.originX - shown.originX * ratio;
  const y = my + (shown.scrollY - now.scrollY) * now.scale;
  const left = -mx + x;
  const top = -my + y;
  const right = left + (screen.width + 2 * mx) * ratio;
  const bottom = top + (screen.height + 2 * my) * ratio;
  if (
    left > EDGE_EPS ||
    top > EDGE_EPS ||
    right < screen.width - EDGE_EPS ||
    bottom < screen.height - EDGE_EPS
  ) {
    return null;
  }
  return { x, y, scale: ratio };
}

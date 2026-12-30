/**
 * Which lines and dots of a repeating ruling to draw, and how many at once.
 *
 * A tile shows a few hundred page px, and an endless board is up to 67,200 px
 * a side. Drawing the whole page's dots in every tile made one path of
 * 200,000 arcs at 16 blocks, and Chrome then dropped that path and all that
 * was drawn after it, without an error: tiles came out as plain paper, with
 * neither dots nor ink (FineNotes#618). So only what the painted region shows
 * is drawn, and never more than {@link DOTS_PER_FILL} dots in one path.
 *
 * Pure: no DOM. Page px throughout.
 */

/** The part of the page being painted, page px. */
export interface RulingRegion {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** The most dots laid down as one path. The path that was dropped held 200,000. */
export const DOTS_PER_FILL = 5000;

/** A page with no more dots than this always shows each of them. */
export const DOTS_ALWAYS_SHOWN = 100_000;

/**
 * On a page with more, dots nearer each other than this many rule weights
 * are thinned. A weight is half a device px where a page is drawn small, so
 * that is 4 device px: closer, they run together into a grey.
 */
const THIN_UNDER_WEIGHTS = 8;

/**
 * The positions `start`, `start + pitch`, … before `length` that lie within
 * `pad` of `from`..`to`; all of them without a range. Counted from `start`
 * whatever the range, so two tiles agree on where a line is.
 */
export function rulingSteps(
  start: number,
  pitch: number,
  length: number,
  from = -Infinity,
  to = Infinity,
  pad = 0,
): number[] {
  const out: number[] = [];
  if (!(pitch > 0) || !Number.isFinite(length)) return out;
  const first = Number.isFinite(from) ? Math.max(0, Math.ceil((from - pad - start) / pitch)) : 0;
  for (let i = first; ; i++) {
    const at = start + i * pitch;
    if (!(at < length) || at > to + pad) return out;
    out.push(at);
  }
}

/**
 * Every how many dots one is drawn, each way: 1, and on a page of very many
 * dots drawn small, the power of two that keeps them apart. Decided by the
 * page and the weight, never by the region, so all tiles of a page agree.
 */
export function dotStride(pitch: number, width: number, height: number, weight: number): number {
  if (!(pitch > 0) || !((width / pitch) * (height / pitch) > DOTS_ALWAYS_SHOWN)) return 1;
  let stride = 1;
  while (pitch * stride < THIN_UNDER_WEIGHTS * weight && pitch * stride < Math.max(width, height)) {
    stride *= 2;
  }
  return stride;
}

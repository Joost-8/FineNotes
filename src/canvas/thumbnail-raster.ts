/** Pure decisions for sidebar PDF thumbnail scale and off-screen job cancellation. */

export interface ThumbnailJobLike {
  path: string;
  page: number;
  background: boolean;
  area?: unknown;
  thumbnail?: boolean;
}

/**
 * Resolution scale (`deviceScale`) for a thumbnail or preview PDF raster:
 * honours an explicitly configured scale (`VaultBackdropRenderer.setDeviceScale`)
 * when higher than the canvas's own display density so sidebar thumbnails stay
 * sharp instead of dropping to `quantiseScale(thumbWidth * dpr / pageWidth)`.
 */
export function thumbnailPdfScale(
  configuredScale: number | null,
  targetScale: number | undefined,
  quantise: (scale: number) => number,
): number {
  if (configuredScale !== null) {
    return Math.max(configuredScale, quantise(targetScale ?? configuredScale));
  }
  return quantise(targetScale ?? 1);
}

/** Whether `job` is a background sidebar thumbnail render rather than a page view render. */
export function isThumbnailJob(
  job: Pick<ThumbnailJobLike, "background" | "area" | "thumbnail">,
): boolean {
  return job.background && (job.thumbnail === true || !job.area);
}

/** Whether a thumbnail render has scrolled out of the visible `path:page` set and should cancel. */
export function shouldCancelThumbnail(
  job: ThumbnailJobLike,
  visible: ReadonlySet<string>,
): boolean {
  return isThumbnailJob(job) && !visible.has(`${job.path}:${job.page}`);
}

/**
 * Intermediate halving pyramid steps for downsampling `srcW`x`srcH` into a
 * `dstW`x`dstH` thumbnail so WebKit's 2x2 bilinear sampler keeps crisp edges
 * instead of skipping rows when shrinking more than ~2x in one pass.
 */
export function downsampleSteps(
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
): Array<{ width: number; height: number }> {
  const steps: Array<{ width: number; height: number }> = [];
  if (!(
    Number.isFinite(srcW) &&
    Number.isFinite(srcH) &&
    Number.isFinite(dstW) &&
    Number.isFinite(dstH) &&
    srcW > 0 &&
    srcH > 0 &&
    dstW > 0 &&
    dstH > 0
  )) {
    return steps;
  }
  if (srcW <= dstW * 1.6 && srcH <= dstH * 1.6) return steps;
  let w = srcW;
  let h = srcH;
  while (w > dstW * 2 || h > dstH * 2) {
    w = Math.max(dstW, Math.ceil(w / 2));
    h = Math.max(dstH, Math.ceil(h / 2));
    if (w === dstW && h === dstH) break;
    steps.push({ width: w, height: h });
  }
  return steps;
}

/**
 * Order visible thumbnails so items inside the viewport always paint and request
 * ahead of off-screen margin items, sorted by proximity to the viewport.
 */
export function orderVisibleThumbnails<T>(
  items: ReadonlyArray<{ item: T; inViewport: boolean; distance: number }>,
): T[] {
  const inside: T[] = [];
  const margin: Array<{ item: T; distance: number; order: number }> = [];
  for (let i = 0; i < items.length; i++) {
    const entry = items[i];
    if (entry.inViewport) inside.push(entry.item);
    else margin.push({ item: entry.item, distance: entry.distance, order: i });
  }
  margin.sort((a, b) => a.distance - b.distance || a.order - b.order);
  for (const entry of margin) inside.push(entry.item);
  return inside;
}

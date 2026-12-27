/**
 * Which cards on Home offer "Suggest name": the notebooks brought in by an
 * import in the last day, until they are opened, renamed, moved or answered.
 * Kept on this device, by path: a rename makes it another path, and the offer
 * is gone. Files brought in together are one batch, with one offer.
 *
 * Pure: no DOM, no Obsidian.
 */

/** How long an offer stays, ms. */
export const OFFER_LIFE_MS = 86_400_000;

export interface ImportBatch {
  /** When it was brought in, ms. */
  date: number;
  files: string[];
}

/** What was kept, without what is too old or is not a batch. */
export function readBatches(raw: unknown, now: number): ImportBatch[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item: unknown): ImportBatch[] => {
    const { date, files } = (item ?? {}) as { date?: unknown; files?: unknown };
    if (typeof date !== "number" || !Array.isArray(files)) return [];
    const paths = files.filter((path): path is string => typeof path === "string");
    return paths.length > 0 && fresh(date, now) ? [{ date, files: paths }] : [];
  });
}

/** Not over a day old; nor from a clock that was ahead. */
function fresh(date: number, now: number): boolean {
  return Math.abs(now - date) < OFFER_LIFE_MS;
}

export function withBatch(
  batches: readonly ImportBatch[],
  files: readonly string[],
  now: number,
): ImportBatch[] {
  const kept = withoutFiles(batches, files).filter((batch) => fresh(batch.date, now));
  return files.length > 0 ? [...kept, { date: now, files: [...files] }] : kept;
}

export function withoutFiles(
  batches: readonly ImportBatch[],
  files: readonly string[],
): ImportBatch[] {
  return batches
    .map((batch) => ({ ...batch, files: batch.files.filter((file) => !files.includes(file)) }))
    .filter((batch) => batch.files.length > 0);
}

/**
 * What the card of `file` offers: the notebooks to ask about, itself alone,
 * or, on the first card of several, all of them. Empty for any other card.
 * `there`: whether a notebook is still at that path.
 */
export function offerOf(
  batches: readonly ImportBatch[],
  file: string,
  now: number,
  there: (path: string) => boolean,
): string[] {
  const batch = batches.find((one) => one.files.includes(file) && fresh(one.date, now));
  if (!batch || !there(file)) return [];
  const files = batch.files.filter(there);
  return files[0] === file ? files : [];
}

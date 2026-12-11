/**
 * My covers: the pictures the user has used as a notebook cover, remembered
 * as vault paths so one can be chosen again from the cover choices without
 * going back to the image menu. Kept in the plugin's settings (one short
 * list per device's settings file, like the library's stars); a picture
 * whose file is gone is skipped where the list is shown.
 *
 * Pure: no DOM, no Obsidian.
 */

/** The most pictures kept: the oldest go first. */
export const MAX_MY_COVERS = 24;

/** `raw` as a list of distinct, non-empty paths (a hand-edited settings file is not trusted). */
export function cleanMyCovers(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item === "string" && item.length > 0) seen.add(item);
    if (seen.size >= MAX_MY_COVERS) break;
  }
  return [...seen];
}

/** `list` with `path` first (newest first), once, and at most {@link MAX_MY_COVERS} long. */
export function rememberCover(list: readonly string[], path: string): string[] {
  if (!path) return [...list];
  return [path, ...list.filter((p) => p !== path)].slice(0, MAX_MY_COVERS);
}

/** `list` without `path`. */
export function forgetCover(list: readonly string[], path: string): string[] {
  return list.filter((p) => p !== path);
}

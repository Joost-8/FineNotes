/**
 * Home's foldable sections at the top (Continue, Recent): which are folded,
 * kept on this device, and how their headings are laid out. Folded
 * headings that follow one another share one row, so two folded sections
 * take the height of one line (discussion #425).
 *
 * Pure: no DOM, no Obsidian.
 */

/** The sections at the top of Home that fold, in the order Home shows them. */
export const HOME_FOLD_SECTIONS = ["continue", "recent"] as const;
export type HomeFoldSection = (typeof HOME_FOLD_SECTIONS)[number];

/** The folded sections, read from what was stored (anything else is ignored). */
export function foldedOf(raw: unknown): HomeFoldSection[] {
  let list: unknown = raw;
  if (typeof raw === "string") {
    try {
      list = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list)) return [];
  return HOME_FOLD_SECTIONS.filter((s) => list.includes(s));
}

/** `folded` with `section` folded or opened again, in Home's order. */
export function toggleFold(
  folded: readonly HomeFoldSection[],
  section: HomeFoldSection,
): HomeFoldSection[] {
  const next = folded.includes(section)
    ? folded.filter((s) => s !== section)
    : [...folded, section];
  return HOME_FOLD_SECTIONS.filter((s) => next.includes(s));
}

/** One heading row: folded sections that follow one another, or one open section. */
export interface FoldRun<T> {
  sections: T[];
  folded: boolean;
}

/**
 * `shown` (the sections on the page, in order) as heading rows: neighbouring
 * folded sections join one row; an open section stands alone, with its
 * content under it.
 */
export function foldRuns<T>(shown: readonly T[], isFolded: (section: T) => boolean): FoldRun<T>[] {
  const runs: FoldRun<T>[] = [];
  for (const section of shown) {
    const folded = isFolded(section);
    const last = runs[runs.length - 1];
    if (folded && last?.folded) last.sections.push(section);
    else runs.push({ sections: [section], folded });
  }
  return runs;
}

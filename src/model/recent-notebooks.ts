/**
 * The notebooks an empty tab offers: the ones touched last, edited or read,
 * whichever is later. Pure; `empty-tab-home-button.ts` draws them.
 */
import type { LastPages } from "./last-page";
import { isHidden } from "./library-hidden";
import { notebookName } from "./notebook-info";

/** As many as fit under Home in a tab without pushing Obsidian's own actions away. */
export const EMPTY_TAB_RECENTS = 5;

export interface RecentNotebook {
  path: string;
  name: string;
  /** It has a tab already: choosing it goes there. */
  open: boolean;
}

export function recentNotebooks(
  notebooks: readonly { path: string; edited: number }[],
  read: LastPages,
  open: ReadonlySet<string>,
  hidden: readonly string[] = [],
  count = EMPTY_TAB_RECENTS,
): RecentNotebook[] {
  const last = (one: { path: string; edited: number }): number =>
    Math.max(one.edited, read[one.path]?.at ?? 0);
  return notebooks
    .filter(({ path }) => !isHidden(hidden, path))
    .map((one) => ({ path: one.path, name: notebookName(one.path), at: last(one) }))
    .sort((a, b) => b.at - a.at || a.name.localeCompare(b.name))
    .slice(0, count)
    .map(({ path, name }) => ({ path, name, open: open.has(path) }));
}

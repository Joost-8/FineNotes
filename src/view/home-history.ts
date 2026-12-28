/**
 * Home's folders in the tab's own history, so Obsidian's Back (the arrow, a
 * mouse's back button, Android's back gesture) goes to the folder before
 * instead of leaving Home (discussion #612). Obsidian mobile's back closes an
 * open menu or dialog first, then a drawer, and only then asks the tab's
 * history; an empty one leaves the app, as it always did.
 *
 * Opening a folder adds a step (`LibraryView.setState`). Going up is Back as
 * far as the folder was come through, and adds none: Home's top level never
 * leads back down. A Home restored inside a folder (Obsidian keeps no tab's
 * history over a restart) gets the folders above it as its steps.
 *
 * Pure: no DOM, no Obsidian.
 */

/** A step of a tab's history, as Obsidian keeps it (`WorkspaceLeaf.history`, not in its API). */
interface HistoryStep {
  state?: { type?: unknown; state?: { folder?: unknown } };
}

/** The parts of a tab's history used here. */
export interface TabHistory {
  backHistory: readonly HistoryStep[];
  forwardHistory?: readonly HistoryStep[];
  go(steps: number): unknown;
}

/** A tab's history, or null where Obsidian has none in that shape. */
export function tabHistoryOf(leaf: unknown): TabHistory | null {
  const history = (leaf as { history?: Partial<TabHistory> } | null)?.history;
  if (!history || !Array.isArray(history.backHistory) || typeof history.go !== "function")
    return null;
  return history as TabHistory;
}

/** The folders above `folder`, the top of Home first: "A/B" has "" and "A". */
export function foldersAbove(folder: string): string[] {
  if (folder === "") return [];
  const parts = folder.split("/");
  return parts.map((_, i) => parts.slice(0, i).join("/"));
}

/** `folder`, or the nearest one above it that is still there: Back can name one since deleted. */
export function nearestFolder(folder: string, exists: (path: string) => boolean): string {
  if (folder === "" || exists(folder)) return folder;
  return (
    foldersAbove(folder)
      .reverse()
      .find((path) => path === "" || exists(path)) ?? ""
  );
}

/** Whether `folder` holds `inner` ("" is the top of Home and holds every folder). */
export function isFolderAbove(folder: string, inner: string): boolean {
  if (folder === inner) return false;
  return folder === "" || inner.startsWith(`${folder}/`);
}

/**
 * How many steps back Home (`type`) showed `folder` on the way to where it is
 * now, or 0 when it did not: steps of another view end the search.
 */
export function stepsBackTo(history: readonly HistoryStep[], type: string, folder: string): number {
  for (let i = history.length - 1; i >= 0; i--) {
    const view = history[i].state;
    if (view?.type !== type) return 0;
    if ((view.state?.folder ?? "") === folder) return history.length - i;
  }
  return 0;
}

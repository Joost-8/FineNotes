import { type App, FileView, type TFile, type WorkspaceLeaf } from "obsidian";
import { type RecentNotebook, recentNotebooks } from "../model/recent-notebooks";
import { loadLastPages } from "./last-pages-store";

/** The leaf in the main area that shows the file at `path`. */
function leafOf(app: App, path: string): WorkspaceLeaf | null {
  let found: WorkspaceLeaf | null = null;
  app.workspace.iterateRootLeaves((leaf) => {
    if (openPath(leaf) === path) found ??= leaf;
  });
  return found;
}

/** Also of a tab restored at launch and not looked at yet, whose view is not made. */
function openPath(leaf: WorkspaceLeaf): string | undefined {
  if (leaf.view instanceof FileView) return leaf.view.file?.path;
  const file = leaf.getViewState().state?.file;
  return typeof file === "string" ? file : undefined;
}

/** The notebooks touched last on this device, from the files' own times and where each was left. */
export function recentOnDevice(
  app: App,
  isNotebook: (file: TFile) => boolean,
  hidden: readonly string[],
): RecentNotebook[] {
  const open = new Set<string>();
  app.workspace.iterateRootLeaves((leaf) => {
    const path = openPath(leaf);
    if (path !== undefined) open.add(path);
  });
  const notebooks = app.vault
    .getMarkdownFiles()
    .filter(isNotebook)
    .map((file) => ({ path: file.path, edited: file.stat.mtime }));
  return recentNotebooks(notebooks, loadLastPages(app), open, hidden);
}

/** To the tab it has, and the empty one goes; else in the empty tab. False when it is gone. */
export async function openRecent(app: App, path: string, empty: WorkspaceLeaf): Promise<boolean> {
  const open = leafOf(app, path);
  if (open) {
    await app.workspace.revealLeaf(open);
    empty.detach();
    return true;
  }
  const file = app.vault.getFileByPath(path);
  if (file) await empty.openFile(file);
  return file !== null;
}

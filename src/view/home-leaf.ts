import type { Workspace, WorkspaceLeaf, WorkspaceSplit } from "obsidian";

/**
 * A new tab for Home: the first of the row the user is in, so it stands where
 * a way back is looked for. Anywhere without a row of tabs, a tab as usual.
 *
 * Asked of the workspace itself rather than by its classes: a host without
 * rows of its own (a test, another shell) then just opens a tab.
 */
export function newHomeLeaf(workspace: Workspace): WorkspaceLeaf {
  const made = workspace as Partial<Pick<Workspace, "createLeafInParent" | "getMostRecentLeaf">>;
  if (!made.createLeafInParent || !made.getMostRecentLeaf) return workspace.getLeaf("tab");
  const row = workspace.getMostRecentLeaf(workspace.rootSplit)?.parent;
  // In a row of tabs; the root itself is a split, where a leaf would be a pane beside it.
  if (!row || (row as unknown) === workspace.rootSplit) return workspace.getLeaf("tab");
  // Typed for a split, but a row of tabs is a parent like any other.
  return workspace.createLeafInParent(row as unknown as WorkspaceSplit, 0);
}

import { type Workspace, type WorkspaceLeaf, type WorkspaceSplit, WorkspaceTabs } from "obsidian";

/**
 * A new tab for Home: the first of the row the user is in, so it stands where
 * a way back is looked for. Anywhere without a row of tabs, a tab as usual.
 */
export function newHomeLeaf(workspace: Workspace): WorkspaceLeaf {
  const row = workspace.getMostRecentLeaf(workspace.rootSplit)?.parent;
  if (!(row instanceof WorkspaceTabs)) return workspace.getLeaf("tab");
  // Typed for a split, but a row of tabs is a parent like any other.
  return workspace.createLeafInParent(row as unknown as WorkspaceSplit, 0);
}

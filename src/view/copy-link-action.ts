/**
 * Copy link in the "…" menu of a selection (discussion #571): low in it, the
 * last of the plain rows, below what changes the selection and never near
 * the top (design ruling, 2026-12-21). Pure.
 */

import type { Bounds } from "../model/document";
import type { SpotElements } from "../model/spot-link";
import type { SelectionAction } from "./selection-bar-model";

/** What a copied link is to: a place on page `index`, and what is selected there. */
export interface SpotSource {
  index: number;
  /** Page px. */
  bounds: Bounds;
  /** The selected elements; none for PDF text. */
  elements?: SpotElements;
  /** The words selected, when they need no reading. */
  text?: string;
}

/** The menu groups Copy link joins, the first one there is: a link's own rows (Open, Remove) come last. */
const GROUPS = ["link", "edit", "press-text"];

/**
 * `actions` with Copy link in, as the last row of its group. A menu without
 * such a group gets it as a group of its own, at the end.
 */
export function withCopyLink(
  actions: readonly SelectionAction[],
  label: string,
  run: () => void,
): SelectionAction[] {
  // Rows of buttons and swatches (Flip, Arrange, colours) are no place for it.
  const groups = actions
    .filter((a) => (a.menu ?? "row") === "row" && a.segment === undefined && !a.swatches)
    .map((a) => a.menuGroup ?? a.group);
  const group = GROUPS.find((name) => groups.includes(name)) ?? "copy-link";
  // Last in the list is last in its group.
  return [...actions, { id: "copy-link", icon: "link", label, group, run }];
}

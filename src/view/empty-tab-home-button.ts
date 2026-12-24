import { setIcon, type WorkspaceLeaf } from "obsidian";
import { ICON_LIBRARY } from "../constants";
import { t } from "../i18n/translate";
import type { RecentNotebook } from "../model/recent-notebooks";

interface Drawn {
  /** What the row shows, to leave it alone while that is the same. */
  key: string;
  els: HTMLElement[];
}

/**
 * On Obsidian's empty tab (what its + opens, and what is left after closing
 * the last tab): Home, then the notebooks touched last, so one of those is a
 * single tap away. A tick marks one that has a tab already.
 */
export class EmptyTabHomeButton {
  private destroyed = false;
  private readonly rows = new Map<HTMLElement, Drawn>();

  constructor(
    private readonly openLibrary: (leaf: WorkspaceLeaf) => void,
    private readonly recents: () => readonly RecentNotebook[],
    private readonly openNotebook: (path: string, leaf: WorkspaceLeaf) => void,
  ) {}

  sync(empties: readonly { leaf: WorkspaceLeaf; el: HTMLElement }[]): void {
    if (this.destroyed) return;
    const lists = new Map<HTMLElement, WorkspaceLeaf>();
    for (const { leaf, el } of empties) {
      const list = el.querySelector<HTMLElement>(".empty-state-action-list");
      if (list) lists.set(list, leaf);
    }
    // Looked up only while there is an empty tab to show them on.
    const recents = lists.size > 0 ? this.recents() : [];
    const key = JSON.stringify(recents);
    for (const [list, drawn] of this.rows) {
      const whole = drawn.els.every((el) => el.parentElement === list);
      if (lists.has(list) && whole && drawn.key === key) continue;
      for (const el of drawn.els) el.remove();
      this.rows.delete(list);
    }
    for (const [list, leaf] of lists) {
      if (this.rows.has(list)) continue;
      const home = t("notebooks.home.heading");
      const els = [
        action(list, "goodobsidian-empty-home", ICON_LIBRARY, home, () => this.openLibrary(leaf)),
        ...recents.map(({ path, name, open }) => {
          const go = () => this.openNotebook(path, leaf);
          const el = action(list, "goodobsidian-empty-recent", "notebook-pen", name, go);
          if (open) {
            setIcon(el.createSpan({ cls: "text-button-icon" }), "check");
            el.setAttribute("aria-label", t("notebooks.emptyTab.goTo", { name }));
          }
          return el;
        }),
      ];
      // First: the way back to one's notebooks comes before the generic actions.
      list.prepend(...els);
      this.rows.set(list, { key, els });
    }
  }

  destroy(): void {
    this.destroyed = true;
    for (const { els } of this.rows.values()) for (const el of els) el.remove();
    this.rows.clear();
  }
}

/** Built as Obsidian builds its own actions here (a pill with an icon and a label, 1.15). */
function action(
  list: HTMLElement,
  cls: string,
  icon: string,
  name: string,
  go: () => void,
): HTMLElement {
  const el = list.createDiv({
    cls: `text-icon-button tappable mod-pill empty-state-action ${cls}`,
    attr: { role: "button", tabindex: "0", "aria-label": name },
  });
  setIcon(el.createSpan({ cls: "text-button-icon" }), icon);
  el.createSpan({ cls: "text-button-label", text: name });
  el.addEventListener("click", go);
  el.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    go();
  });
  return el;
}

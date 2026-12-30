/**
 * The list behind the caret beside the eraser's Clear page (discussion
 * #612): a tick for each kind of object on the page, and a button that names
 * what it takes. Nothing is cleared before that button is tapped. What each
 * kind holds is `model/clear-kinds.ts`.
 */

import { currentLanguage, t } from "../i18n/translate";
import { type ClearChoice, type ClearKind, INK_CLEAR_KINDS } from "../model/clear-kinds";
import { joinNames } from "../model/sponsors";
import { iconOrText } from "./icon-or-text";

/** Each kind's name: the lasso's words where it has one. */
export function clearKindLabel(kind: ClearKind): string {
  switch (kind) {
    case "highlighter":
      return t("toolbar.tool.highlighter");
    case "tape":
      return t("toolbar.tool.coverTape");
    case "stickyNotes":
      return t("toolbar.tool.stickyNotes");
    case "equations":
      return t("toolbar.eraser.kindEquations");
    default:
      return t(`toolbar.lasso.filter.${kind}`);
  }
}

/**
 * Fill the popover for `choice`. The ink on the page starts ticked, as Clear
 * page takes it; `clear` gets the kinds ticked when the button is tapped.
 */
export function renderClearKinds(
  body: HTMLElement,
  choice: ClearChoice,
  clear: (kinds: ReadonlySet<ClearKind>) => void,
): void {
  body.empty();
  body.createDiv({ cls: "goodobsidian-popover-label", text: t("toolbar.eraser.clearChoose") });
  const { kinds, locked, layer } = choice;
  const ticked = new Set(kinds.filter((kind) => INK_CLEAR_KINDS.has(kind)));
  if (kinds.length > 0) {
    const list = body.createDiv({ cls: "goodobsidian-switch-list goodobsidian-clear-kinds" });
    // A long list keeps three rows in sight in a low pane.
    list.toggleClass("is-long", kinds.length > 3);
    for (const kind of kinds) {
      tickRow(list, clearKindLabel(kind), ticked.has(kind), (on) => {
        if (on) ticked.add(kind);
        else ticked.delete(kind);
        name();
      });
    }
  }
  const nothing =
    layer === "hidden"
      ? t("toolbar.eraser.clearLayerHidden")
      : layer === "shown"
        ? t("toolbar.eraser.clearNothingLayer")
        : t("toolbar.eraser.clearNothing");
  const hint = kinds.length === 0 ? nothing : "";
  const stays = locked ? t("toolbar.eraser.clearLocked") : "";
  for (const text of [hint, stays]) {
    if (text) body.createDiv({ cls: "goodobsidian-popover-hint", text });
  }
  if (kinds.length === 0) return;

  const button = body.createEl("button", { cls: "goodobsidian-clear-kinds-go" });
  iconOrText(button.createSpan({ cls: "goodobsidian-clear-kinds-icon" }), "trash-2", "");
  const words = button.createSpan();
  const name = (): void => {
    const names = kinds.filter((kind) => ticked.has(kind)).map(clearKindLabel);
    button.disabled = names.length === 0;
    // Every kind of a long list by name would fill the popover: one word says it.
    if (names.length === 0) words.setText(t("toolbar.eraser.clearNone"));
    else if (names.length === kinds.length && names.length > 3)
      words.setText(t("toolbar.eraser.clearAll"));
    else
      words.setText(t("toolbar.eraser.clearKinds", { kinds: joinNames(names, currentLanguage()) }));
  };
  name();
  button.addEventListener("click", () => clear(new Set(ticked)));
}

/** One kind: its name, and a circle that is ticked or empty. The whole row is the control. */
function tickRow(
  parent: HTMLElement,
  label: string,
  on: boolean,
  change: (on: boolean) => void,
): void {
  const row = parent.createEl("button", {
    cls: "goodobsidian-switch-row goodobsidian-clear-kind clickable-icon",
    attr: { role: "checkbox", "aria-label": label },
  });
  row.createSpan({ cls: "goodobsidian-switch-label", text: label });
  const mark = row.createSpan({ cls: "goodobsidian-clear-kind-mark" });
  const show = (): void => {
    row.toggleClass("is-on", on);
    row.setAttribute("aria-checked", String(on));
    iconOrText(mark, on ? "circle-check" : "circle", "");
  };
  show();
  row.addEventListener("click", () => {
    on = !on;
    show();
    change(on);
  });
}

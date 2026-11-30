// A row of a switch list, shared by the toolbar's popovers.

/**
 * One row of a switch list: the label, and an iOS-style switch on the
 * right. The whole row is the control, 44 px tall, so a finger finds it.
 */
export function switchRow(
  parent: HTMLElement,
  label: string,
  on: boolean,
  onChange: (on: boolean) => void,
): HTMLButtonElement {
  const row = parent.createEl("button", {
    cls: "goodobsidian-switch-row clickable-icon",
    attr: { role: "switch", "aria-checked": String(on), "aria-label": label },
  });
  row.createSpan({ cls: "goodobsidian-switch-label", text: label });
  row.createSpan({ cls: "goodobsidian-switch" }).createSpan({ cls: "goodobsidian-switch-thumb" });
  row.toggleClass("is-on", on);
  // The row keeps its own state: a popover that does not redraw after a
  // change (the table picker's Header row) still shows the flip, and a
  // second tap flips it back rather than sending the same value again. It
  // reads its state from its class, so `setSwitch` from elsewhere is kept.
  row.addEventListener("click", () => {
    const next = !row.hasClass("is-on");
    setSwitch(row, next);
    onChange(next);
  });
  return row;
}

/** Shows a switch row as on or off, for a change made elsewhere (a hotkey, another control). */
export function setSwitch(row: HTMLElement, on: boolean): void {
  row.toggleClass("is-on", on);
  row.setAttribute("aria-checked", String(on));
}

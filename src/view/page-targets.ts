/** What an event on the page landed on: a text box, a button, a menu or field over it. */

export function onTextBox(target: EventTarget | null): boolean {
  return (target as Element | null)?.closest(".goodobsidian-page-textbox") != null;
}

export function onSelectionMenu(target: EventTarget | null): boolean {
  return (target as Element | null)?.closest(".goodobsidian-selection-menu") != null;
}

/** A control space presses (a toolbar or menu button). */
export function isButtonLike(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.closest !== "function") return false;
  return el.closest("button, [role='button'], a[href]") !== null;
}

/** Whether an event's target takes typing of its own: a field, or anything editable. */
export function isEditable(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== "string") return false;
  return el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
}

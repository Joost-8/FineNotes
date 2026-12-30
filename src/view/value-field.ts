/**
 * The number over a slider as a field that can be typed, as the pen's width
 * popover has it: Return or leaving the field takes the number, Escape puts
 * the old one back. A press on another control of `panel` takes it too: those
 * keep the focus in the field (`dragRange`, the toolbar's `keepFocus`), and
 * the keyboard with it, so nothing moves under the finger.
 */

import { onEnterKey } from "./enter-key";

export interface ValueFieldOptions {
  /** What the number is, for the field's name. */
  label: string;
  /** What stands after it ("mm"); may be empty. */
  unit: string;
  /** The number now, as text. */
  text: () => string;
  /** Take what was typed; `false` when it is no number. */
  take: (typed: string) => boolean;
}

export interface ValueField {
  input: HTMLInputElement;
  /** Show the number again, unless one is being typed. */
  sync: () => void;
  /** Take a number still being typed (the panel closes). */
  finish: () => void;
}

export function valueField(
  panel: HTMLElement,
  head: HTMLElement,
  options: ValueFieldOptions,
): ValueField {
  const readout = head.createDiv({ cls: "goodobsidian-width-readout" });
  const input = readout.createEl("input", {
    cls: "goodobsidian-width-field",
    type: "text",
    attr: {
      inputmode: "decimal",
      enterkeyhint: "done",
      spellcheck: "false",
      autocomplete: "off",
      "aria-label": options.label,
    },
  });
  readout.createSpan({ cls: "goodobsidian-value-unit", text: options.unit });

  /** Typed in since the number was last shown. */
  let typing = false;
  const show = (): void => {
    typing = false;
    input.removeClass("is-invalid");
    input.value = options.text();
  };
  const take = (): boolean => {
    // Untouched, it stays exactly what it was, whatever the text rounds away.
    if (!typing || input.value.trim() === options.text()) {
      show();
      return true;
    }
    if (!options.take(input.value)) return false;
    show();
    return true;
  };
  const finish = (): void => {
    if (!take()) show();
  };

  input.addEventListener("input", () => {
    typing = true;
    input.removeClass("is-invalid");
  });
  onEnterKey(input, () => {
    // No number: it stays, marked, to be put right.
    if (take()) input.blur();
    else input.addClass("is-invalid");
  });
  input.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    // Only the number is given up; the panel stays.
    event.preventDefault();
    event.stopPropagation();
    show();
    input.blur();
  });
  input.addEventListener("blur", finish);
  panel.addEventListener(
    "pointerdown",
    (event) => {
      if (typing && event.target !== input) finish();
    },
    true,
  );
  show();
  return {
    input,
    sync: () => {
      if (!typing) show();
    },
    finish,
  };
}

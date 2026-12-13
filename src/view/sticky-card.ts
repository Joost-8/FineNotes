import { setIcon } from "obsidian";
import { t } from "../i18n/translate";
import { readCard, writeCard, cardRuns, splitCardPaste } from "../model/sticky-card";
import { DialogKeyboard } from "./dialog-keyboard";
import { onTap } from "./selection-bar";

const cards = new WeakMap<
  HTMLElement,
  { show: (title: string, body: string) => void; edit: () => void; el: HTMLElement }
>();

export function cardChoice(parent: HTMLElement, choose: () => void) {
  const button = parent.createEl("button", {
    cls: "clickable-icon",
    attr: { "aria-label": t("toolbar.sticky.card") },
  });
  setIcon(button, "notebook-pen");
  onTap(button, choose);
  return button;
}

export function focusCard(input: HTMLTextAreaElement): boolean {
  const card = input.parentElement && cards.get(input.parentElement);
  if (!card) return false;
  card.edit();
  return true;
}

export function syncCard(
  root: HTMLElement,
  input: HTMLTextAreaElement,
  scale: number,
  locked: boolean,
) {
  const data = readCard(input.value);
  let card = cards.get(root);
  if (!data) {
    if (card) {
      card.el.remove();
      cards.delete(root);
      root.removeClass("has-sticky-card", "is-card-folded");
      input.removeAttribute("tabindex");
    }
    return;
  }
  if (!card) {
    card = mountCard(root, input);
    cards.set(root, card);
  }
  const shrink = Math.min(1, (14 * scale) / 16);
  card.el.setCssStyles({
    fontSize: String(Math.max(16, 14 * scale)) + "px",
    width: String(100 / shrink) + "%",
    height: String(100 / shrink) + "%",
    transform: "scale(" + String(shrink) + ")",
  });
  card.el.toggleClass("is-locked", locked);
  card.show(data.title, data.body);
}

function mountCard(root: HTMLElement, input: HTMLTextAreaElement) {
  root.addClass("has-sticky-card");
  input.tabIndex = -1;
  const el = root.createDiv({
    cls: "goodobsidian-sticky-card",
    attr: { "data-ignore-swipe": "true" },
  });
  const head = el.createDiv({ cls: "goodobsidian-card-head" });
  const title = head.createEl("input", {
    attr: {
      dir: "auto",
      "aria-label": t("toolbar.sticky.title"),
      placeholder: t("toolbar.sticky.title"),
    },
  });
  const fold = head.createEl("button", { cls: "clickable-icon" });
  const preview = el.createDiv({ cls: "goodobsidian-card-preview", attr: { dir: "auto" } });
  const body = el.createEl("textarea", {
    attr: {
      dir: "auto",
      "aria-label": t("toolbar.sticky.body"),
      placeholder: t("toolbar.sticky.body"),
    },
  });
  const keyboard = new DialogKeyboard(el);
  keyboard.watch(title, head);
  keyboard.watch(body, body);
  const toggle = (closed: boolean) => {
    el.toggleClass("is-folded", closed);
    root.toggleClass("is-card-folded", closed);
    fold.setAttribute("aria-label", closed ? t("toolbar.sticky.expand") : t("toolbar.sticky.fold"));
    setIcon(fold, closed ? "chevron-down" : "chevron-up");
  };
  toggle(false);
  onTap(fold, () => {
    title.blur();
    body.blur();
    toggle(!el.hasClass("is-folded"));
  });
  function paint() {
    preview.empty();
    for (const run of cardRuns(body.value)) preview.createEl(run.tag, { text: run.text });
  }
  function save() {
    if (el.hasClass("is-locked")) return;
    input.value = writeCard(title.value, body.value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }
  function edit() {
    if (el.hasClass("is-locked")) return;
    toggle(false);
    (title.value ? body : title).focus({ preventScroll: true });
  }
  const tools = el.createDiv({ cls: "goodobsidian-card-tools" });
  for (const [icon, label, mark] of [
    ["bold", t("toolbar.text.bold"), "**"],
    ["italic", t("toolbar.text.italic"), "*"],
    ["highlighter", t("toolbar.tool.highlighter"), "=="],
  ] as const) {
    const button = tools.createEl("button", {
      cls: "clickable-icon",
      attr: { "aria-label": label },
    });
    setIcon(button, icon);
    onTap(button, () => {
      if (body.readOnly) return;
      const start = body.selectionStart,
        end = body.selectionEnd;
      const selection = body.value.slice(start, end);
      body.setRangeText(mark + selection + mark, start, end);
      body.focus({ preventScroll: true });
      body.setSelectionRange(start + mark.length, end + mark.length);
      save();
    });
  }
  title.addEventListener("paste", (event) => {
    if (title.readOnly || title.value || body.value) return;
    const raw = event.clipboardData?.getData("text/plain");
    if (!raw) return;
    event.preventDefault();
    const data = splitCardPaste(raw);
    title.value = data.title;
    body.value = data.body;
    paint();
    save();
  });
  const fields: HTMLElement[] = [title, body];
  for (const field of fields) {
    field.addEventListener("input", save);
    field.addEventListener("pointerdown", (event) => event.stopPropagation());
    field.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.isComposing) return;
      if (event.key === "Escape") field.blur();
      if (field === title && event.key === "Enter") {
        event.preventDefault();
        body.focus({ preventScroll: true });
      }
    });
  }
  body.addEventListener("focus", () => el.addClass("is-writing"));
  body.addEventListener("blur", () => {
    el.removeClass("is-writing");
    paint();
  });
  preview.addEventListener("click", edit);
  return {
    el,
    edit,
    show: (name: string, text: string) => {
      title.readOnly = body.readOnly = el.hasClass("is-locked");
      if (title.value !== name) title.value = name;
      if (body.value !== text) {
        body.value = text;
        paint();
      }
    },
  };
}

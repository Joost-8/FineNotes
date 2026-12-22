/**
 * Where a link in a text note goes: one field for a web address or a note's
 * name, with the vault's notes that match under it. Return takes it.
 */

import { type App, Modal, Platform, Setting } from "obsidian";
import { rankNames } from "../model/note-links";
import { t } from "../i18n/translate";
import { DialogKeyboard } from "./dialog-keyboard";
import { onEnterKey } from "./enter-key";

export interface NoteLinkOptions {
  /** Where the link goes now; "" for a new one. */
  to: string;
  names: readonly string[];
  /** What puts the link in, once the dialog has gone; null when nothing answers to what was typed. */
  link(to: string): (() => void) | null;
}

export class NoteLinkModal extends Modal {
  private readonly keyboard: DialogKeyboard;
  private wrong: HTMLElement | null = null;

  constructor(
    app: App,
    private readonly options: NoteLinkOptions,
  ) {
    super(app);
    this.keyboard = new DialogKeyboard(this.modalEl);
  }

  override onOpen(): void {
    this.modalEl.addClass("goodobsidian-dialog");
    this.titleEl.setText(t("notebooks.note.link"));
    const field = this.contentEl.createEl("input", {
      type: "text",
      cls: "goodobsidian-rename-input",
      attr: {
        placeholder: t("notebooks.note.linkTo"),
        "aria-label": t("notebooks.note.linkTo"),
        enterkeyhint: "done",
        autocapitalize: "off",
        autocorrect: "off",
        spellcheck: "false",
      },
    });
    field.value = this.options.to;
    const list = this.contentEl.createDiv({ cls: "finenotes-note-link-names" });
    this.wrong = this.contentEl.createDiv({
      cls: "finenotes-note-link-wrong is-hidden",
      text: t("notebooks.note.linkUnknown"),
    });
    const draw = (): void => {
      list.empty();
      this.wrong?.addClass("is-hidden");
      const query = field.value.trim();
      if (query === "" || /[/:]/.test(query)) return;
      for (const name of rankNames(this.options.names, query, 5)) {
        const row = list.createEl("button", {
          cls: "clickable-icon finenotes-note-link-name",
          text: name,
          attr: { type: "button" },
        });
        row.addEventListener("click", () => this.submit(name));
      }
    };
    field.addEventListener("input", draw);
    draw();
    onEnterKey(field, () => this.submit(field.value));
    this.keyboard.watch(field, field);
    new Setting(this.contentEl).addButton((button) =>
      button
        .setButtonText(t("common.done"))
        .setCta()
        .onClick(() => this.submit(field.value)),
    );
    if (!Platform.isMobile) {
      field.focus();
      field.select();
    }
  }

  override onClose(): void {
    this.keyboard.end();
    this.contentEl.empty();
  }

  private submit(to: string): void {
    const put = this.options.link(to.trim());
    if (!put) {
      this.wrong?.removeClass("is-hidden");
      return;
    }
    // Closing puts the selection back where it was: the link comes after that.
    this.close();
    put();
  }
}

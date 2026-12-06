/**
 * The password dialog for a locked PDF: its file name, one field, Open.
 * Built like the API key dialog (`api-key-modal.ts`), with its classes.
 * Resolves to the typed password, or `null` once closed without one.
 */

import { type App, Modal, Setting } from "obsidian";
import { t } from "../i18n/translate";
import type { SecretStorageLike } from "../recognition/key-store";
import { onEnterKey } from "./enter-key";
import { pdfPasswords } from "./pdf-password";

/**
 * Let PDFs ask for their passwords in `app`, and keep them in its keychain
 * when it has one (as API keys are: `key-store.ts`).
 */
export function setUpPdfPasswords(app: App): void {
  const storage = app.secretStorage as SecretStorageLike | undefined;
  const keychain =
    storage && typeof storage.getSecret === "function" && typeof storage.setSecret === "function"
      ? storage
      : null;
  const where = keychain ? t("settings.key.whereKeychain") : null;
  pdfPasswords.configure(keychain, (name, wrong) =>
    new PdfPasswordModal(app, name, wrong, where).ask(),
  );
}

export class PdfPasswordModal extends Modal {
  private answer: string | null = null;
  private settle: ((password: string | null) => void) | null = null;

  constructor(
    app: App,
    private readonly name: string | undefined,
    private readonly wrong: boolean,
    /** One line on where the password is kept; none when it is not kept. */
    private readonly where: string | null,
  ) {
    super(app);
  }

  /** Open the dialog and wait for its answer. */
  ask(): Promise<string | null> {
    return new Promise((resolve) => {
      this.settle = resolve;
      this.open();
    });
  }

  override onOpen(): void {
    this.modalEl.addClass("goodobsidian-dialog");
    this.titleEl.setText(this.name ?? t("surface.pdf.password.title"));
    this.contentEl.addClass("goodobsidian-key-modal");

    if (this.wrong) {
      // Obsidian's own red text; the muted line's class would outrank it.
      const p = this.contentEl.createEl("p", {
        cls: "mod-warning",
        text: t("surface.pdf.password.wrong"),
      });
      p.setAttribute("role", "alert");
    } else if (this.where) {
      this.contentEl.createEl("p", { cls: "goodobsidian-key-where", text: this.where });
    }

    const input = this.contentEl.createEl("input", {
      cls: "goodobsidian-key-input",
      type: "password",
      placeholder: t("surface.pdf.password.placeholder"),
    });
    input.setAttribute("autocomplete", "off");
    input.setAttribute("autocapitalize", "off");
    input.setAttribute("autocorrect", "off");
    input.spellcheck = false;
    // Named by the dialog's title: an aria-label would show as a tooltip over the field.
    this.titleEl.id ||= "goodobsidian-pdf-password-title";
    input.setAttribute("aria-labelledby", this.titleEl.id);

    const open = (): void => {
      // A password is taken as typed: spaces may be part of it.
      if (input.value === "") {
        input.focus();
        return;
      }
      this.answer = input.value;
      input.value = "";
      this.close();
    };
    onEnterKey(input, open);

    new Setting(this.contentEl)
      .addButton((button) => button.setButtonText(t("common.cancel")).onClick(() => this.close()))
      .addButton((button) =>
        button.setButtonText(t("surface.pdf.password.open")).setCta().onClick(open),
      );

    window.setTimeout(() => input.focus(), 0);
  }

  override onClose(): void {
    this.contentEl.empty();
    const settle = this.settle;
    this.settle = null;
    settle?.(this.answer);
  }
}

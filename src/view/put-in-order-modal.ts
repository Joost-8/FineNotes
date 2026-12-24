/**
 * Put in order's dialog (`put-in-order.ts`): what is looked at, the wait,
 * then the suggestions by notebook, each with a round yes and no. Closing it
 * keeps the list; opening it again shows it.
 */

import { type App, Modal, Setting, setIcon } from "obsidian";
import { t, tn } from "../i18n/translate";
import { baseName, parentPath } from "../model/folder-notebook";
import { answerButton, shownPath } from "./import-suggest";
import { type AnsweredRow, MOST_NOTEBOOKS, type PutInOrder } from "./put-in-order";

/** What is shown of a page beside the title suggested for it. */
const PAGE_WORDS = 90;

export class PutInOrderModal extends Modal {
  private stop: (() => void) | null = null;
  /** The list on screen, and what brings its answers up to date. */
  private listed: { rows: readonly AnsweredRow[]; refresh: () => void } | null = null;

  constructor(
    app: App,
    private readonly order: PutInOrder,
  ) {
    super(app);
  }

  override onOpen(): void {
    this.modalEl.addClass("goodobsidian-dialog", "goodobsidian-order-modal");
    this.stop = this.order.subscribe(() => this.paint());
    this.paint();
  }

  override onClose(): void {
    this.stop?.();
    this.stop = null;
    this.listed = null;
    this.contentEl.empty();
  }

  private paint(): void {
    const { order } = this;
    if (order.stage === "checking" && this.listed?.rows === order.rows) {
      this.listed.refresh();
      return;
    }
    this.listed = null;
    this.titleEl.setText(
      order.stage === "choosing"
        ? t("notebooks.order.title")
        : t("notebooks.order.titleOf", { name: order.name }),
    );
    this.contentEl.empty();
    if (order.message !== null)
      this.contentEl.createDiv({
        cls: "goodobsidian-order-message",
        attr: { role: "status" },
        text: order.message,
      });
    if (order.stage === "choosing") this.paintChoosing();
    else if (order.stage === "checking") this.paintList();
    else this.paintWait();
  }

  // --- Before -------------------------------------------------------------------

  private paintChoosing(): void {
    const { order, contentEl: el } = this;
    const { items, more } = order.found;
    const about = el.createDiv({ cls: "goodobsidian-order-about" });
    setIcon(about.createSpan({ cls: "goodobsidian-order-icon" }), "folder-open");
    const words = about.createDiv();
    words.createDiv({ cls: "goodobsidian-order-name", text: order.name });
    words.createDiv({
      cls: "goodobsidian-order-note",
      text:
        items.length === 0
          ? t("notebooks.order.none")
          : more > 0
            ? t("notebooks.order.lastEdited", { count: MOST_NOTEBOOKS })
            : tn("notebooks.order.notebooks", items.length),
    });
    el.createEl("p", { cls: "goodobsidian-order-explain", text: t("notebooks.order.explain") });
    new Setting(el).setName(t("notebooks.order.pageTitles")).addToggle((toggle) =>
      toggle.setValue(order.titles).onChange((on) => {
        order.titles = on;
      }),
    );
    el.createEl("p", {
      cls: "goodobsidian-order-note",
      text: t("notebooks.order.sends", { target: order.service }),
    });
    const buttons = new Setting(el);
    if (order.undoable > 0)
      buttons.addButton((button) =>
        button.setButtonText(t("notebooks.order.undoLast")).onClick(() => void order.undo()),
      );
    buttons.addButton((button) =>
      button
        .setButtonText(t("notebooks.order.suggest"))
        .setCta()
        .setDisabled(items.length === 0)
        .onClick(() => void order.suggest()),
    );
  }

  private paintWait(): void {
    const { order } = this;
    const wait = this.contentEl.createDiv({ cls: "goodobsidian-order-wait" });
    setIcon(wait.createSpan({ cls: "goodobsidian-order-spinner" }), "loader");
    if (order.stage !== "asking") return;
    const total = order.found.items.length;
    wait.createDiv({
      cls: "goodobsidian-order-note",
      attr: { role: "status" },
      text:
        total === 1
          ? t("notebooks.order.lookingAtOne")
          : t("notebooks.order.looked", { done: order.looked, total }),
    });
    new Setting(wait).addButton((button) =>
      button.setButtonText(t("notebooks.order.stop")).onClick(() => order.stop()),
    );
  }

  // --- The list ------------------------------------------------------------------

  private paintList(): void {
    const { order } = this;
    const list = this.contentEl.createDiv({ cls: "goodobsidian-order-list" });
    const refreshes: (() => void)[] = [];
    let card: HTMLElement | null = null;
    let of = -1;
    for (const row of order.rows) {
      if (!card || row.row.book !== of) {
        of = row.row.book;
        card = this.bookCard(list, order.books[of].path);
      }
      refreshes.push(this.line(card, row));
    }
    const foot = this.contentEl.createDiv();
    const paintFoot = (): void => {
      foot.empty();
      const yes = order.yes.length;
      const buttons = new Setting(foot).addButton((button) =>
        button.setButtonText(t("notebooks.order.discard")).onClick(() => order.discard()),
      );
      if (order.rows.some((row) => row.yes === null))
        buttons.addButton((button) =>
          button
            .setButtonText(
              yes === 0 ? t("notebooks.order.yesToAll") : t("notebooks.order.yesToRest"),
            )
            .onClick(() => order.yesToTheRest()),
        );
      buttons.addButton((button) =>
        button
          .setButtonText(tn("notebooks.order.make", yes))
          .setCta()
          .setDisabled(yes === 0)
          .onClick(() => void this.apply()),
      );
    };
    const refresh = (): void => {
      for (const one of refreshes) one();
      paintFoot();
    };
    refresh();
    this.listed = { rows: order.rows, refresh };
  }

  /** All went well: the notice with Undo says so. Else the dialog says what did not. */
  private async apply(): Promise<void> {
    if (await this.order.apply()) this.close();
  }

  private bookCard(list: HTMLElement, path: string): HTMLElement {
    const card = list.createDiv({ cls: "goodobsidian-order-book" });
    card.createDiv({ cls: "goodobsidian-order-name", text: baseName(path) });
    const folder = parentPath(path);
    if (folder !== "") card.createDiv({ cls: "goodobsidian-order-note", text: shownPath(folder) });
    return card;
  }

  /** One suggestion; returns what shows its answer as it is now. */
  private line(card: HTMLElement, answered: AnsweredRow): () => void {
    const { icon, label, text, note } = this.words(answered);
    const el = card.createDiv({ cls: "goodobsidian-order-row" });
    setIcon(el.createSpan({ cls: "goodobsidian-order-icon" }), icon);
    const words = el.createDiv({ cls: "goodobsidian-order-words" });
    words.createDiv({ cls: "goodobsidian-order-note", text: label });
    words.createDiv({ cls: "goodobsidian-order-what", text });
    if (note) words.createDiv({ cls: "goodobsidian-order-note is-page", text: note });
    const answers = [true, false].map((is) => {
      const button = answerButton(el, is ? "yes" : "no", text);
      // A tap on the answer given takes it back.
      button.addEventListener("click", () =>
        this.order.answer(answered, answered.yes === is ? null : is),
      );
      return { is, button };
    });
    return () => {
      el.toggleClass("is-refused", answered.yes === false);
      for (const { is, button } of answers) {
        button.toggleClass("is-on", answered.yes === is);
        button.setAttribute("aria-pressed", String(answered.yes === is));
      }
    };
  }

  private words({ row }: AnsweredRow): {
    icon: string;
    label: string;
    text: string;
    note?: string;
  } {
    if (row.kind === "name")
      return { icon: "pencil", label: t("notebooks.order.newName"), text: row.name };
    if (row.kind === "folder")
      return {
        icon: "folder-open",
        label: t(
          this.order.isNew(row.folder) ? "notebooks.order.toNewFolder" : "notebooks.order.toFolder",
        ),
        text: shownPath(row.folder),
      };
    const page = this.order.books[row.book].pages.find(({ number }) => number === row.page);
    return {
      icon: "file-text",
      label: t("notebooks.order.pageTitle", { page: row.page }),
      text: row.title,
      note: (page?.text ?? "").trim().slice(0, PAGE_WORDS),
    };
  }
}

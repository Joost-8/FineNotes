import { type App, Modal, Notice, Setting, type TFile, setIcon } from "obsidian";
import { allPages } from "../export/page-range";
import { DialogKeyboard } from "./dialog-keyboard";
import { PdfPageChoice, type PdfPagePreviews } from "./pdf-page-choice";
import { VaultFilePicker } from "./vault-file-picker";
import { errorMessage } from "../util/errors";
import { t, tn } from "../i18n/translate";
import type { ArrangedRoom, RoomChoice } from "../model/page-arrange";
import { NOTES_ROOMS, type NotesRoom } from "../model/page-margin";

/** Where the last PDF was picked from the vault (this session). */
const lastPdfFolder = { folder: "" };

/** The room for notes last chosen (this session): a deck is often imported lecture by lecture. */
let lastRoom: RoomChoice = "none";

/** What the Room for notes row offers: the presets and Arrange… (the editor, `arrange-modal.ts`). */
type RoomPick = NotesRoom | "arrange";

/** Each room's icon (the Margin popover's own) and name. */
const ROOMS: Record<RoomPick, { icon: string; label: () => string }> = {
  none: { icon: "square-slash", label: () => t("notebooks.pdfImport.roomNone") },
  beside: { icon: "panel-right", label: () => t("notebooks.pdfImport.roomBeside") },
  below: { icon: "panel-bottom", label: () => t("notebooks.pdfImport.roomBelow") },
  arrange: { icon: "proportions", label: () => t("notebooks.arrange.action") },
};

export interface PdfImportOptions {
  /**
   * Place the first chosen page on a sheet by hand: the arrangement and
   * paper, or null where the editor was closed (nothing is imported then).
   * Without it the row has no Arrange… icon.
   */
  arrange?: (firstPage: number, initial: ArrangedRoom | null) => Promise<ArrangedRoom | null>;
  /** A new notebook from the PDF: its summary, and Create where Import was. */
  create?: boolean;
  /**
   * Add page's Before / After / Last page chose where the pages go
   * (FineNotes#443): the summary does not say "after the current page".
   */
  placed?: boolean;
  /** The pages to look at under Selected pages; without them only the typed range. */
  previews?: PdfPagePreviews;
}

/** Import PDF › From vault: the vault's folders, the PDFs in them, search on top (vault-file-picker.ts). */
export class VaultPdfSuggestModal extends VaultFilePicker {
  constructor(app: App, pick: (file: TFile) => void) {
    super(
      app,
      {
        accepts: (path) => path.toLowerCase().endsWith(".pdf"),
        placeholder: t("notebooks.pdfImport.find"),
        empty: t("notebooks.pdfImport.none"),
        icon: "file-text",
        memory: lastPdfFolder,
      },
      pick,
    );
  }
}

/**
 * Import PDF: first how (`keepBeside` given): keep the PDF beside the notes
 * as a tab, or write on it, its pages added to the notes; then, for the
 * latter, which pages and whether they get room for notes beside or below
 * them (discussion #383), before any attachment is saved or notebook changed.
 */
export class PdfImportModal extends Modal {
  private choice: PdfPageChoice | null = null;
  private all = true;
  private room: RoomPick = typeof lastRoom === "string" ? lastRoom : "arrange";
  private arranged: ArrangedRoom | null = typeof lastRoom === "string" ? null : lastRoom;
  private busy = false;
  private keyboard: DialogKeyboard | null = null;

  constructor(
    app: App,
    private readonly name: string,
    private readonly total: number,
    private readonly insert: (indices: number[], room: RoomChoice) => Promise<boolean>,
    /** Keep it beside the notes as a tab instead; whether that was done. */
    private readonly keepBeside?: () => Promise<boolean>,
    private readonly options: PdfImportOptions = {},
  ) {
    super(app);
    // A kept arrangement is only offered where the editor is.
    if (!options.arrange && this.room === "arrange") this.room = "none";
  }

  /** Write on it's summary: where the pages go, unless Add page already chose that. */
  private summary(): string {
    const vars = { name: this.name, total: this.total };
    return this.options.placed
      ? t("notebooks.pdfImport.summaryPlaced", vars)
      : t("notebooks.pdfImport.summary", vars);
  }

  override onOpen(): void {
    this.titleEl.setText(
      t(this.options.create ? "notebooks.menu.newFromPdf" : "notebooks.pdfImport.title"),
    );
    this.modalEl.addClass("goodobsidian-dialog");
    // The question first; what Write on it does is said where its pages are picked.
    const summary = this.contentEl.createEl("p", {
      text:
        this.keepBeside || this.options.create
          ? tn("notebooks.pdfImport.size", this.total, { name: this.name })
          : this.summary(),
    });
    if (this.keepBeside) this.chooseHow(this.keepBeside, summary);
    else this.choosePages();
  }

  /** The one question: a tab beside the notes, or pages in them. */
  private chooseHow(keep: () => Promise<boolean>, summary: HTMLElement): void {
    const choices = this.contentEl.createDiv({ cls: "goodobsidian-pdf-import-choices" });
    const choice = (icon: string, title: string, info: string, cta: boolean): HTMLButtonElement => {
      const button = choices.createEl("button", {
        cls: "goodobsidian-pdf-import-choice clickable-icon",
      });
      button.toggleClass("mod-cta", cta);
      setIcon(button.createSpan({ cls: "goodobsidian-pdf-import-choice-icon" }), icon);
      const words = button.createSpan({ cls: "goodobsidian-pdf-import-choice-words" });
      words.createSpan({ cls: "goodobsidian-pdf-import-choice-title", text: title });
      words.createSpan({ cls: "goodobsidian-pdf-import-choice-info", text: info });
      return button;
    };
    const beside = choice(
      "panel-top",
      t("notebooks.pdfImport.keepBeside"),
      t("notebooks.pdfImport.keepBesideInfo"),
      true,
    );
    const write = choice(
      "file-pen-line",
      t("notebooks.pdfImport.writeOn"),
      t("notebooks.pdfImport.writeOnInfo"),
      false,
    );
    beside.addEventListener("click", () => {
      if (this.busy) return;
      this.busy = true;
      beside.disabled = true;
      keep()
        .then((done) => {
          if (done) this.close();
        })
        .catch(
          (error: unknown) =>
            new Notice(t("notebooks.pdfImport.failed", { reason: errorMessage(error) }), 8000),
        )
        .finally(() => {
          this.busy = false;
          beside.disabled = false;
        });
    });
    write.addEventListener("click", () => {
      if (this.busy) return;
      choices.remove();
      summary.setText(this.summary());
      this.choosePages();
    });
  }

  /** Which pages to write on: all, or those ticked or typed. */
  private choosePages(): void {
    this.keyboard = new DialogKeyboard(this.modalEl);
    const name = t("notebooks.pdfImport.pages");
    const row = new Setting(this.contentEl).setName(name);
    const choice = new PdfPageChoice(
      this.contentEl,
      this.total,
      this.options.previews,
      this.keyboard,
    );
    this.choice = choice;
    const seg = row.controlEl.createDiv({
      cls: "goodobsidian-segmented goodobsidian-pdf-import-scope",
    });
    seg.setAttribute("role", "radiogroup");
    seg.setAttribute("aria-label", name);
    const scopes = [
      { all: true, label: t("notebooks.pdfImport.allPages") },
      { all: false, label: t("notebooks.pdfImport.selectedPages") },
    ].map(({ all, label }) => {
      const button = seg.createEl("button", { cls: "clickable-icon", text: label });
      button.setAttribute("role", "radio");
      button.addEventListener("click", () => {
        if (this.busy) return;
        this.all = all;
        sync();
      });
      return { all, button };
    });
    const sync = (): void => {
      for (const { all, button } of scopes) {
        button.toggleClass("is-active", all === this.all);
        button.setAttribute("aria-checked", String(all === this.all));
      }
      this.modalEl.toggleClass("is-choosing-pages", !this.all && !!this.options.previews);
      choice.show(!this.all);
    };
    sync();
    this.chooseRoom();
    new Setting(this.contentEl)
      .addButton((button) =>
        button
          .setClass("clickable-icon")
          .setButtonText(
            t(this.options.create ? "notebooks.newNotebook.create" : "notebooks.pdfImport.import"),
          )
          .setCta()
          .onClick(async () => {
            if (this.busy) return;
            const result = this.all
              ? { ok: true as const, pages: allPages(this.total) }
              : choice.read();
            if (!result.ok) {
              new Notice(result.error);
              return;
            }
            this.busy = true;
            button.setDisabled(true);
            choice.lock(true);
            try {
              let room: RoomChoice;
              if (this.room === "arrange" && this.options.arrange) {
                // The editor first; closed without Done, nothing is imported.
                const arranged = await this.options.arrange(result.pages[0], this.arranged);
                if (!arranged) return;
                this.arranged = arranged;
                room = arranged;
              } else {
                room = this.room === "arrange" ? "none" : this.room;
              }
              lastRoom = room;
              if (await this.insert(result.pages, room)) this.close();
              else new Notice(t("notebooks.pdfImport.stopped"));
            } catch (error) {
              new Notice(t("notebooks.pdfImport.failed", { reason: errorMessage(error) }), 8000);
            } finally {
              this.busy = false;
              button.setDisabled(false);
              if (this.choice) choice.lock(false);
            }
          }),
      )
      .addButton((button) =>
        button
          .setClass("clickable-icon")
          .setButtonText(t("common.cancel"))
          .onClick(() => {
            if (!this.busy) this.close();
          }),
      );
  }
  /**
   * Room for notes: none, beside or below each page, as icons, the Margin
   * popover's own. The page grows by lined paper; ⋯ › Margin changes it later.
   */
  private chooseRoom(): void {
    const name = t("notebooks.pdfImport.room");
    const row = new Setting(this.contentEl).setName(name);
    const seg = row.controlEl.createDiv({ cls: "goodobsidian-segmented is-icons" });
    seg.setAttribute("role", "radiogroup");
    seg.setAttribute("aria-label", name);
    const picks: RoomPick[] = this.options.arrange ? [...NOTES_ROOMS, "arrange"] : [...NOTES_ROOMS];
    const buttons = picks.map((room) => {
      // `clickable-icon`: Obsidian pads every other button 20 px on the iPad.
      const button = seg.createEl("button", { cls: "clickable-icon" });
      button.setAttribute("role", "radio");
      button.setAttribute("aria-label", ROOMS[room].label());
      setIcon(button, ROOMS[room].icon);
      button.addEventListener("click", () => {
        this.room = room;
        sync();
      });
      return { room, button };
    });
    const sync = (): void => {
      for (const { room, button } of buttons) {
        button.toggleClass("is-active", room === this.room);
        button.setAttribute("aria-checked", String(room === this.room));
      }
    };
    sync();
  }

  override onClose(): void {
    this.keyboard?.end();
    this.choice?.destroy();
    this.choice = null;
    this.contentEl.empty();
  }
}

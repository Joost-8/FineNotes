import type { Modal } from "../fakes/obsidian";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  changes: [] as Array<(value: string) => void>,
  notices: [] as string[],
}));
vi.mock("obsidian", async () => {
  const fakes = await import("../fakes/obsidian");
  class Dropdown extends fakes.DropdownComponent {
    override onChange(handler: (value: string) => void): this {
      state.changes.push(handler);
      return this;
    }
  }
  return {
    ...fakes,
    Setting: class extends fakes.Setting {
      override addDropdown(build: (dropdown: Dropdown) => void): this {
        build(new Dropdown());
        return this;
      }
    },
    SuggestModal: class extends fakes.Modal {
      limit = 0;
      emptyStateText = "";
      inputEl = {
        value: "",
        inputs: 0,
        dispatchEvent(): void {
          this.inputs++;
        },
      };
      resultContainerEl = { scrollTop: 0 };
      setPlaceholder(): void {}
      selectSuggestion(value: unknown): void {
        this.close();
        (this as unknown as { onChooseSuggestion(v: unknown): void }).onChooseSuggestion(value);
      }
    },
    Notice: class {
      constructor(message: string) {
        state.notices.push(message);
      }
    },
  };
});
vi.mock("../../src/view/dialog-keyboard", () => ({
  DialogKeyboard: class {
    watch(): void {}
    start(): void {}
    end(): void {}
  },
}));
vi.mock("../../src/view/enter-key", () => ({ onEnterKey: () => undefined }));
import type { PdfImportOptions } from "../../src/view/pdf-import-modal";
const { PdfImportModal, VaultPdfSuggestModal } = await import("../../src/view/pdf-import-modal");
const { Setting } = await import("../fakes/obsidian");
beforeEach(() => {
  Setting.created.length = 0;
  state.changes.length = 0;
  state.notices.length = 0;
});
function open(insert = vi.fn(async (_pages: number[]) => true)) {
  const modal = new PdfImportModal({} as never, "Lecture.pdf", 6, insert);
  modal.open();
  return {
    modal: modal as unknown as InstanceType<typeof Modal>,
    insert,
    range: Setting.created[1],
    room: Setting.created[2],
    buttons: Setting.created[3],
  };
}
describe("PDF import dialog", () => {
  it("imports the whole file by default and hides the custom range", async () => {
    const { modal, insert, range, buttons } = open();
    expect(range.settingEl.hidden).toBe(true);
    await buttons.button("Import").click();
    expect(insert).toHaveBeenCalledWith([0, 1, 2, 3, 4, 5], "none");
    expect(modal.isOpen).toBe(false);
  });
  it("imports selected pages in entered order and deduplicates them", async () => {
    const { insert, range, buttons } = open();
    state.changes[0]("custom");
    expect(range.settingEl.hidden).toBe(false);
    await range.texts[0].type("5, 3-1, 5");
    await buttons.button("Import").click();
    expect(insert).toHaveBeenCalledWith([4, 2, 1, 0], "none");
  });
  it("rejects an invalid page before saving anything, and allows correction", async () => {
    const { modal, insert, range, buttons } = open();
    state.changes[0]("custom");
    await range.texts[0].type("7");
    await buttons.button("Import").click();
    expect(insert).not.toHaveBeenCalled();
    expect(state.notices[0]).toContain("no page 7");
    expect(modal.isOpen).toBe(true);
    await range.texts[0].type("2-3");
    await buttons.button("Import").click();
    expect(insert).toHaveBeenCalledWith([1, 2], "none");
  });
  it("cancel changes nothing", async () => {
    const { insert, modal, buttons } = open();
    await buttons.button("Cancel").click();
    expect(insert).not.toHaveBeenCalled();
    expect(modal.isOpen).toBe(false);
  });
  it("prevents duplicate imports while saving, and permits retry on failure", async () => {
    let finish!: (result: boolean) => void;
    const insert = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          finish = resolve;
        }),
    );
    const { modal, buttons } = open(insert);
    const first = buttons.button("Import").click();
    await buttons.button("Import").click();
    expect(insert).toHaveBeenCalledTimes(1);
    finish(false);
    await first;
    expect(modal.isOpen).toBe(true);
    const retry = buttons.button("Import").click();
    expect(insert).toHaveBeenCalledTimes(2);
    finish(true);
    await retry;
    expect(modal.isOpen).toBe(false);
  });
  it("keeps the dialog open and shows an attachment error", async () => {
    const { modal, buttons } = open(
      vi.fn(async () => {
        throw new Error("Disk full");
      }),
    );
    await buttons.button("Import").click();
    expect(modal.isOpen).toBe(true);
    expect(state.notices[0]).toContain("Disk full");
  });
  describe("Arrange… (the editor, from the Room for notes row)", () => {
    const ARRANGED = {
      arrangement: {
        sheet: { width: 1024, height: 1448 },
        frameShare: 0.7,
        alignX: 0.5,
        alignY: 0,
      },
      paper: "lined" as const,
    };
    function openArranging(arrange: NonNullable<PdfImportOptions["arrange"]>, create = false) {
      const insert = vi.fn(async (_pages: number[], _room: unknown) => true);
      const modal = new PdfImportModal({} as never, "Lecture.pdf", 6, insert, undefined, {
        arrange,
        create,
      });
      const first = Setting.created.length;
      modal.open();
      return {
        modal: modal as unknown as InstanceType<typeof Modal>,
        insert,
        range: Setting.created[first + 1],
        room: Setting.created[first + 2],
        buttons: Setting.created[first + 3],
      };
    }
    it("is a fourth icon, only where the editor is offered", async () => {
      const { room } = openArranging(vi.fn(async () => null));
      const choices = room.controlEl.children[0].children;
      expect(choices.map((b) => b.getAttribute("aria-label"))).toEqual([
        "None",
        "Beside each page",
        "Below each page",
        "Arrange…",
      ]);
    });
    it("opens the editor on the first chosen page, and imports with what it returned", async () => {
      const arrange = vi.fn(async () => ARRANGED);
      const { room, range, buttons, insert, modal } = openArranging(arrange);
      state.changes[0]("custom");
      await range.texts[0].type("4, 2");
      room.controlEl.children[0].children[3].dispatch("click");
      await buttons.button("Import").click();
      expect(arrange).toHaveBeenCalledWith(3, null);
      expect(insert).toHaveBeenCalledWith([3, 1], ARRANGED);
      expect(modal.isOpen).toBe(false);
      // The next dialog starts on the arrangement, and hands it back to the editor.
      const next = vi.fn(async () => null);
      const again = openArranging(next);
      const marks = again.room.controlEl.children[0].children.map((b) =>
        b.getAttribute("aria-checked"),
      );
      expect(marks).toEqual(["false", "false", "false", "true"]);
      await again.buttons.button("Import").click();
      expect(next).toHaveBeenCalledWith(0, ARRANGED);
      // Closing the editor without Done imports nothing and keeps the dialog.
      expect(again.insert).not.toHaveBeenCalled();
      expect(again.modal.isOpen).toBe(true);
      // Put the remembered room back for the tests after this one.
      again.room.controlEl.children[0].children[0].dispatch("click");
      await again.buttons.button("Import").click();
      expect(again.insert).toHaveBeenCalledWith([0, 1, 2, 3, 4, 5], "none");
    });
    it("as a new notebook says Create, and its title and summary are the notebook's", async () => {
      const { modal, buttons, insert } = openArranging(
        vi.fn(async () => null),
        true,
      );
      expect(modal.titleEl.text).toBe("New notebook from PDF");
      expect(Setting.created[0].settingEl).toBeDefined();
      await buttons.button("Create").click();
      expect(insert).toHaveBeenCalledWith([0, 1, 2, 3, 4, 5], "none");
    });
  });
  // Last in the file: the room chosen is remembered for the next dialog (discussion #383).
  it("asks for room for notes, none at first, and remembers the choice", async () => {
    const { room, buttons, insert } = open();
    const choices = room.controlEl.children[0].children;
    expect(choices.map((b) => b.getAttribute("aria-label"))).toEqual([
      "None",
      "Beside each page",
      "Below each page",
    ]);
    expect(choices.map((b) => b.getAttribute("aria-checked"))).toEqual(["true", "false", "false"]);
    choices[2].dispatch("click");
    expect(choices[2].getAttribute("aria-checked")).toBe("true");
    await buttons.button("Import").click();
    expect(insert).toHaveBeenCalledWith([0, 1, 2, 3, 4, 5], "below");
    const again = open();
    const marks = again.room.controlEl.children[0].children.map((b) =>
      b.getAttribute("aria-checked"),
    );
    expect(marks).toEqual(["false", "false", "true"]);
  });
  it("browses the vault's folders that hold PDFs, opens one in place, and takes a PDF", () => {
    const files = [
      { path: "Courses/Lecture.PDF", extension: "PDF" },
      { path: "Courses/notes.md", extension: "md" },
      { path: "scan.pdf", extension: "pdf" },
    ];
    const pick = vi.fn();
    const app = {
      vault: {
        getFiles: () => files,
        getFileByPath: (path: string) => files.find((f) => f.path === path) ?? null,
        getName: () => "Vault",
      },
    };
    const modal = new VaultPdfSuggestModal(app as never, pick);
    const shown = modal as unknown as Modal;
    modal.open();
    const kinds = (rows: Array<{ kind: string }>): string[] => rows.map((r) => r.kind);
    const root = modal.getSuggestions("");
    expect(kinds(root)).toEqual(["folder", "file"]);
    // A folder opens in the picker, which stays open, with a way back.
    modal.selectSuggestion(root[0], {} as never);
    expect(shown.isOpen).toBe(true);
    const inside = modal.getSuggestions("");
    expect(kinds(inside)).toEqual(["up", "file"]);
    // Typing searches every PDF, wherever it is.
    expect(modal.getSuggestions("scan").map((r) => r.kind === "file" && r.file.path)).toEqual([
      "scan.pdf",
    ]);
    modal.selectSuggestion(inside[1], {} as never);
    expect(shown.isOpen).toBe(false);
    expect(pick).toHaveBeenCalledWith(files[0]);
    // The next picker starts where this one took its PDF.
    const again = new VaultPdfSuggestModal(app as never, pick);
    expect(kinds(again.getSuggestions(""))).toEqual(["up", "file"]);
  });
});

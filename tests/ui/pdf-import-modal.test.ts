import type { Modal } from "../fakes/obsidian";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  grids: [] as Array<{ onTap: (index: number, extend: boolean) => void; ticked: number[] }>,
  notices: [] as string[],
}));
vi.mock("obsidian", async () => {
  const fakes = await import("../fakes/obsidian");
  return {
    ...fakes,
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
vi.mock("../../src/view/page-grid", () => ({
  PageGrid: class {
    ticked: number[] = [];
    constructor(
      _parent: unknown,
      _host: unknown,
      readonly onTap: (index: number, extend: boolean) => void,
    ) {
      state.grids.push(this);
    }
    repaint(): void {}
    setSelection(order: number[]): void {
      this.ticked = order;
    }
    destroy(): void {}
  },
}));
vi.mock("../../src/view/enter-key", () => ({ onEnterKey: () => undefined }));
import type { PdfImportOptions } from "../../src/view/pdf-import-modal";
const { PdfImportModal, VaultPdfSuggestModal } = await import("../../src/view/pdf-import-modal");
const { Setting } = await import("../fakes/obsidian");
beforeEach(() => {
  Setting.created.length = 0;
  state.grids.length = 0;
  state.notices.length = 0;
});
/** The dialog's page controls: the two choices, the range field, Select all and None. */
function pageControls(modal: unknown, pages: InstanceType<typeof Setting>) {
  const [all, some] = pages.controlEl.children[0].children;
  const box = (modal as InstanceType<typeof Modal>).contentEl.querySelector(
    ".goodobsidian-pdf-import-pages",
  );
  if (!box) throw new Error("no page chooser");
  const [selectAll, none, field] = box.children[0].children;
  const input = field as unknown as { value: string };
  return {
    box,
    selectAll,
    none,
    input,
    pick: (which: "all" | "some") => (which === "all" ? all : some).dispatch("click"),
    type: (value: string) => {
      input.value = value;
      field.dispatch("input");
    },
  };
}
function open(
  insert = vi.fn(async (_pages: number[]) => true),
  options: PdfImportOptions | undefined = undefined,
) {
  const modal = new PdfImportModal({} as never, "Lecture.pdf", 6, insert, undefined, options);
  modal.open();
  return {
    modal: modal as unknown as InstanceType<typeof Modal>,
    insert,
    pages: pageControls(modal, Setting.created[0]),
    room: Setting.created[1],
    buttons: Setting.created[2],
  };
}
describe("PDF import dialog", () => {
  it("imports the whole file by default and hides the custom range", async () => {
    const { modal, insert, pages, buttons } = open();
    expect(pages.box.hasClass("is-hidden")).toBe(true);
    await buttons.button("Import").click();
    expect(insert).toHaveBeenCalledWith([0, 1, 2, 3, 4, 5], "none");
    expect(modal.isOpen).toBe(false);
  });
  it("imports selected pages in entered order and deduplicates them", async () => {
    const { insert, pages, buttons } = open();
    pages.pick("some");
    expect(pages.box.hasClass("is-hidden")).toBe(false);
    pages.type("5, 3-1, 5");
    await buttons.button("Import").click();
    expect(insert).toHaveBeenCalledWith([4, 2, 1, 0], "none");
  });
  it("rejects an invalid page before saving anything, and allows correction", async () => {
    const { modal, insert, pages, buttons } = open();
    pages.pick("some");
    pages.type("7");
    await buttons.button("Import").click();
    expect(insert).not.toHaveBeenCalled();
    expect(state.notices[0]).toContain("no page 7");
    expect(modal.isOpen).toBe(true);
    pages.type("2-3");
    await buttons.button("Import").click();
    expect(insert).toHaveBeenCalledWith([1, 2], "none");
  });
  it("picks pages from the PDF's own pages, in the order they are tapped (#495)", async () => {
    const release = vi.fn();
    const sizes = Array.from({ length: 6 }, () => ({ width: 600, height: 800 }));
    const previews = { sizes, paint: vi.fn(async () => undefined), release };
    const { insert, pages, buttons } = open(undefined, { previews });
    // Nothing of the PDF is drawn until its pages are asked for.
    expect(state.grids).toHaveLength(0);
    pages.pick("some");
    const [grid] = state.grids;
    for (const page of [4, 0, 1]) grid.onTap(page, false);
    expect(pages.input.value).toBe("5, 1-2");
    grid.onTap(3, true);
    expect(pages.input.value).toBe("5, 1-4");
    // Typing ticks them too; half a range leaves them as they are.
    pages.type("2-3");
    expect(grid.ticked).toEqual([1, 2]);
    pages.type("2-3, x");
    expect(grid.ticked).toEqual([1, 2]);
    pages.none.dispatch("click");
    expect(grid.ticked).toEqual([]);
    await buttons.button("Import").click();
    expect(insert).not.toHaveBeenCalled();
    expect(state.notices).toHaveLength(1);
    pages.selectAll.dispatch("click");
    grid.onTap(2, false);
    // Back and forth keeps the choice, and the one grid.
    pages.pick("all");
    pages.pick("some");
    expect(state.grids).toHaveLength(1);
    // The previews' copy of the PDF is gone before the pages are saved.
    release.mockClear();
    insert.mockImplementationOnce(async () => {
      expect(release).toHaveBeenCalledTimes(1);
      expect(pages.box.hasClass("is-busy")).toBe(true);
      return false;
    });
    await buttons.button("Import").click();
    expect(insert).toHaveBeenCalledWith([0, 1, 3, 4, 5], "none");
    expect(pages.box.hasClass("is-busy")).toBe(false);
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
        pages: pageControls(modal, Setting.created[first]),
        room: Setting.created[first + 1],
        buttons: Setting.created[first + 2],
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
      const { room, pages, buttons, insert, modal } = openArranging(arrange);
      pages.pick("some");
      pages.type("4, 2");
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

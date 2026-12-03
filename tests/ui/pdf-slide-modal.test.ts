import type { TFile } from "obsidian";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_NOTEBOOK_CHOICES } from "../../src/model/new-notebook";
import { SLIDE_MAX_PAGES } from "../../src/model/slide-layout";
import type * as ObsidianFakes from "../fakes/obsidian";

const state = vi.hoisted(() => ({
  dropdowns: [] as Array<(value: string) => void>,
  templateOnActivate: undefined as unknown,
  previewDisposes: 0,
  previewCancels: 0,
  renderedPages: [] as number[],
  blurCalls: 0,
  keyboardEndCalls: 0,
  lastContent: null as ObsidianFakes.FakeEl | null,
  events: [] as string[],
  notices: [] as string[],
  trashedFiles: [] as string[],
  measuredSizes: [{ width: 1600, height: 900 }] as Array<{ width: number; height: number }>,
  renderSlidesMock: null as
    | ((opts: { notePath: string; stem: string }) => Promise<{
        slides: Array<{ path: string; width: number; height: number }>;
        created: TFile[];
      }>)
    | null,
}));

function makeCanvasExtras(el: ObsidianFakes.FakeEl) {
  const ctx = {
    save: vi.fn(),
    restore: vi.fn(),
    setTransform: vi.fn(),
    drawImage: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    setLineDash: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
  };
  return Object.assign(el, {
    width: 100,
    height: 140,
    getContext: () => ctx,
    getBoundingClientRect: () => ({
      left: 0,
      top: 0,
      right: 240,
      bottom: 320,
      width: 240,
      height: 320,
    }),
    hasPointerCapture: () => false,
    setPointerCapture: vi.fn(),
    releasePointerCapture: vi.fn(),
  });
}

vi.mock("obsidian", async () => {
  const fakes = await import("../fakes/obsidian");
  class RichEl extends fakes.FakeEl {
    readonly dataset: Record<string, string> = {};
    value = "";
    min = "";
    max = "";
    step = "";
    disabled = false;

    override createEl(
      tag: string,
      info?:
        | string
        | {
            cls?: string;
            text?: string;
            href?: string;
            type?: string;
            attr?: Record<string, string>;
          },
    ): ObsidianFakes.FakeEl {
      const child = new RichEl(tag, info);
      child.parent = this;
      this.children.push(child);
      if (typeof info === "object" && info?.attr) {
        for (const [k, v] of Object.entries(info.attr)) {
          child.setAttribute(k, v);
          if (k === "min") child.min = v;
          if (k === "max") child.max = v;
          if (k === "step") child.step = v;
          if (k === "value") child.value = v;
        }
      }
      if (tag === "canvas") makeCanvasExtras(child);
      if (tag === "input") {
        Object.assign(child, {
          blur: () => {
            state.blurCalls++;
            state.events.push("blur");
          },
          focus: () => undefined,
        });
      }
      return child;
    }
    override createDiv(
      info?:
        | string
        | {
            cls?: string;
            text?: string;
            href?: string;
            type?: string;
            attr?: Record<string, string>;
          },
    ): ObsidianFakes.FakeEl {
      return this.createEl("div", info);
    }
    override createSpan(
      info?:
        | string
        | {
            cls?: string;
            text?: string;
            href?: string;
            type?: string;
            attr?: Record<string, string>;
          },
    ): ObsidianFakes.FakeEl {
      return this.createEl("span", info);
    }
  }
  class Dropdown extends fakes.DropdownComponent {
    override onChange(handler: (value: string) => void): this {
      state.dropdowns.push(handler);
      return this;
    }
  }
  class RichModal extends fakes.Modal {
    override readonly modalEl = new RichEl("div", "modal");
    override readonly titleEl = this.modalEl.createDiv("modal-title");
    override readonly contentEl = this.modalEl.createDiv("modal-content");
    override open(): void {
      super.open();
      state.lastContent = this.contentEl;
    }
    override close(): void {
      state.events.push("modal.close");
      super.close();
    }
  }
  class RichSetting extends fakes.Setting {
    override readonly settingEl = new RichEl("div", "setting-item");
    override readonly infoEl = this.settingEl.createDiv("setting-item-info");
    override readonly nameEl = this.infoEl.createDiv("setting-item-name");
    override readonly descEl = this.infoEl.createDiv("setting-item-description");
    override readonly controlEl = this.settingEl.createDiv("setting-item-control");
    constructor(parent?: unknown) {
      super(parent);
      if (parent instanceof RichEl) {
        parent.children[parent.children.length - 1] = this.settingEl;
        this.settingEl.parent = parent;
      }
    }
    override addDropdown(build: (dropdown: Dropdown) => void): this {
      build(new Dropdown());
      return this;
    }
    override addText(build: (text: ObsidianFakes.TextComponent) => unknown): this {
      const text = new fakes.TextComponent();
      Object.assign(text.inputEl, {
        blur: () => {
          state.blurCalls++;
          state.events.push("blur");
        },
        focus: () => undefined,
      });
      this.texts.push(text);
      build(text);
      return this;
    }
  }
  return {
    ...fakes,
    FakeEl: RichEl,
    Modal: RichModal,
    Setting: RichSetting,
    Notice: class {
      constructor(message: unknown) {
        if (typeof message === "string") state.notices.push(message);
      }
      hide(): void {}
    },
  };
});

vi.mock("../../src/view/dialog-keyboard", () => ({
  DialogKeyboard: class {
    watch(): void {}
    update(): void {}
    start(): void {}
    end(): void {
      state.keyboardEndCalls++;
      state.events.push("keyboard.end");
    }
  },
}));
vi.mock("../../src/view/enter-key", () => ({
  onEnterKey: (el: ObsidianFakes.FakeEl, fn: () => void) => {
    el.addEventListener("keydown", (event: unknown) => {
      if ((event as { key?: string }).key === "Enter") fn();
    });
  },
}));
vi.mock("../../src/view/pdf-pages", () => ({
  measurePdfPages: async () => state.measuredSizes,
}));
vi.mock("../../src/view/template-picker", () => ({
  PaperControls: class {
    constructor(_el: unknown, _opts: unknown) {}
  },
  TemplateGrid: class {
    readonly el = { addClass: () => undefined };
    constructor(_el: unknown, opts: { onActivate?: unknown }) {
      state.templateOnActivate = opts.onActivate;
    }
    repaint(): void {}
  },
  paintTemplatePreview: (canvas: { width: number; height: number }) => {
    canvas.width = 240;
    canvas.height = 320;
  },
}));
vi.mock("../../src/view/pdf-slides", () => ({
  PdfSlidePreviewer: class {
    async renderPage(index: number) {
      state.renderedPages.push(index);
      return null;
    }
    cancelActive(): void {
      state.previewCancels++;
    }
    dispose(): Promise<void> {
      state.previewDisposes++;
      return Promise.resolve();
    }
  },
  SlideImportCancelled: class extends Error {
    override readonly name = "AbortError";
  },
  renderAndSavePdfSlides: async (
    _app: unknown,
    _bytes: unknown,
    pages: readonly number[],
    opts: { notePath: string; stem: string },
  ) => {
    if (state.renderSlidesMock) return state.renderSlidesMock(opts);
    return {
      slides: pages.map((p) => ({
        path: `Deck/Images/${opts.stem} page ${p + 1}.jpg`,
        width: 1600,
        height: 900,
      })),
      created: pages.map((p) => ({ path: `Deck/Images/${opts.stem} page ${p + 1}.jpg` }) as TFile),
    };
  },
  trashCreatedFiles: async (_app: unknown, files: readonly TFile[]) => {
    state.trashedFiles.push(...files.map((f) => f.path));
  },
}));

const { FakeEl, Setting } = await import("../fakes/obsidian");
const { PdfSlideImportModal, startPdfSlideImport } = await import("../../src/view/pdf-slide-modal");

type InputEl = ObsidianFakes.FakeEl & {
  value: string;
  disabled: boolean;
  dataset: Record<string, string>;
};

function openModal(pageCount: number) {
  const sizes = Array.from({ length: pageCount }, () => ({ width: 1600, height: 900 }));
  const onImport = vi.fn();
  const modal = new PdfSlideImportModal({} as never, {
    title: "Lecture 1",
    bytes: new ArrayBuffer(16),
    sizes,
    choices: { ...DEFAULT_NOTEBOOK_CHOICES },
    onImport,
  });
  modal.open();
  const content = modal.contentEl as unknown as ObsidianFakes.FakeEl;
  const importButton = content
    .findAll("mod-cta")
    .find((el) => el.tag === "button") as ObsidianFakes.FakeEl & { disabled?: boolean };
  const closeButton = content.find("goodobsidian-newnb-close")!;
  const canvas = content.find("goodobsidian-slide-import-canvas")!;
  const resetButton = content.find("goodobsidian-slide-import-reset") as ObsidianFakes.FakeEl & {
    disabled?: boolean;
  };
  const sizeSlider = content.find("goodobsidian-width-range") as InputEl;
  const rangeError = content.find("goodobsidian-field-error");
  const sizeReadout = content.find("goodobsidian-slide-import-size-value");
  const rangeSetting = Setting.created.find((s) =>
    s.settingEl.hasClass("goodobsidian-slide-import-range"),
  );
  return {
    modal,
    onImport,
    importButton,
    closeButton,
    canvas,
    resetButton,
    sizeSlider,
    rangeError,
    sizeReadout,
    rangeSetting,
  };
}

describe("PdfSlideImportModal", () => {
  beforeEach(() => {
    Setting.created.length = 0;
    state.dropdowns.length = 0;
    state.templateOnActivate = "unset";
    state.previewDisposes = 0;
    state.previewCancels = 0;
    state.renderedPages.length = 0;
    state.blurCalls = 0;
    state.keyboardEndCalls = 0;
    state.events.length = 0;
    state.notices.length = 0;
    state.trashedFiles.length = 0;
    state.measuredSizes = [{ width: 1600, height: 900 }];
    state.renderSlidesMock = null;

    vi.stubGlobal(
      "MutationObserver",
      class {
        observe(): void {}
        disconnect(): void {}
      },
    );
    vi.stubGlobal("window", {
      devicePixelRatio: 1,
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      requestAnimationFrame: (cb: FrameRequestCallback) => {
        cb(0);
        return 1;
      },
      cancelAnimationFrame: () => undefined,
      getComputedStyle: () => ({ color: "rgb(224, 49, 49)", getPropertyValue: () => "#e03131" }),
    });
    vi.stubGlobal("createEl", (tag: string) => {
      const el = new FakeEl(tag);
      return tag === "canvas" ? makeCanvasExtras(el) : el;
    });
    vi.stubGlobal("createFragment", () => new FakeEl("fragment"));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("uses dragRange + syncRangeFill, CSS-px drag hit area, suppresses locked-axis guides, and disables double-tap submit", () => {
    const { modal, onImport, importButton, sizeSlider, sizeReadout, canvas, resetButton } =
      openModal(4);
    expect(importButton.hasClass("clickable-icon")).toBe(true);
    expect(importButton.disabled).toBe(false);
    expect(canvas.style.maxWidth).toBe("min(100%, 184px)");
    expect(state.templateOnActivate).toBeUndefined();
    expect(sizeSlider.dataset.ignoreSwipe).toBe("true");
    expect(sizeSlider.style["--gob-range-fill"]).toBe("92%");
    expect(sizeReadout?.text).toBe("94 %");
    expect(resetButton.disabled).toBe(true);

    sizeSlider.value = "25";
    sizeSlider.dispatch("input");
    expect(sizeReadout?.text).toBe("25 %");
    expect(sizeSlider.style["--gob-range-fill"]).toBe("0%");

    canvas.dispatch("keydown", { key: "ArrowLeft" });
    expect(resetButton.disabled).toBe(false);
    resetButton.dispatch("click");
    expect(resetButton.disabled).toBe(true);

    // Slide at 25 % on 240x320 portrait preview is centered ~x=120,y=18,h~22: grabbing 18 CSS px below still hits!
    canvas.dispatch("pointerdown", {
      pointerId: 1,
      button: 0,
      pointerType: "touch",
      clientX: 120,
      clientY: 42,
    });
    canvas.dispatch("pointermove", { pointerId: 1, clientX: 60, clientY: 160 });
    canvas.dispatch("pointerup", { pointerId: 1 });
    expect(resetButton.disabled).toBe(false);

    // At 100 % width, X has zero slack; dragging vertically moves only Y and emits no X guides.
    sizeSlider.value = "100";
    sizeSlider.dispatch("input");
    const ctx = (
      canvas as unknown as {
        getContext: () => {
          strokeRect: ReturnType<typeof vi.fn>;
          moveTo: ReturnType<typeof vi.fn>;
          lineTo: ReturnType<typeof vi.fn>;
        };
      }
    ).getContext();
    ctx.moveTo.mockClear();
    ctx.lineTo.mockClear();
    canvas.dispatch("pointerdown", {
      pointerId: 2,
      button: 0,
      pointerType: "mouse",
      clientX: 120,
      clientY: 80,
    });
    canvas.dispatch("pointermove", { pointerId: 2, clientX: 120, clientY: 15 });
    // Center Y snap emits only horizontal guide(s) with matching Y coords (never vertical X guides).
    const moveCalls = ctx.moveTo.mock.calls as Array<[number, number]>;
    const lineCalls = ctx.lineTo.mock.calls as Array<[number, number]>;
    for (let i = 0; i < moveCalls.length; i++) {
      expect(moveCalls[i][1]).toBe(lineCalls[i][1]);
    }
    canvas.dispatch("pointerup", { pointerId: 2 });

    importButton.dispatch("click");
    expect(onImport).toHaveBeenCalledTimes(1);
    expect(onImport.mock.calls[0][0]).toMatchObject({
      pages: [0, 1, 2, 3],
      layout: { widthPercent: 100 },
    });
    // Blur + keyboard.end always happen strictly before modal.close().
    const closeAt = state.events.indexOf("modal.close");
    expect(closeAt).toBeGreaterThan(-1);
    expect(state.events.indexOf("blur")).toBeLessThan(closeAt);
    expect(state.events.indexOf("keyboard.end")).toBeLessThan(closeAt);
    expect(state.previewDisposes).toBe(1);
    expect((modal as unknown as ObsidianFakes.Modal).isOpen).toBe(false);
  });

  it("blurs Page range on Enter/Done without submitting and closes cleanly on Close button", () => {
    const { modal, onImport, closeButton, rangeSetting } = openModal(5);
    const input = rangeSetting!.texts[0].inputEl as unknown as ObsidianFakes.FakeEl;
    state.events.length = 0;
    state.blurCalls = 0;

    input.dispatch("keydown", { key: "Enter" });
    expect(state.blurCalls).toBe(1);
    expect(onImport).not.toHaveBeenCalled();

    closeButton.dispatch("click");
    const closeAt = state.events.indexOf("modal.close");
    expect(closeAt).toBeGreaterThan(-1);
    expect(state.events.indexOf("blur")).toBeLessThan(closeAt);
    expect(state.events.indexOf("keyboard.end")).toBeLessThan(closeAt);
    expect((modal as unknown as ObsidianFakes.Modal).isOpen).toBe(false);
  });

  it("enforces SLIDE_MAX_PAGES inside visible rangeSetting.descEl and omits All pages on huge PDFs", async () => {
    const hugeCount = SLIDE_MAX_PAGES + 50;
    const { importButton, rangeError, rangeSetting } = openModal(hugeCount);
    const input = rangeSetting!.texts[0].inputEl as unknown as ObsidianFakes.FakeEl;
    // "All pages" is omitted when PDF exceeds SLIDE_MAX_PAGES, keeping Page range and limit visible.
    expect(state.dropdowns).toHaveLength(0);
    expect(rangeSetting?.settingEl.hasClass("is-hidden")).toBe(false);
    expect(rangeSetting?.descEl.text).toContain(String(SLIDE_MAX_PAGES));
    expect(rangeError?.parentElement).toBe(rangeSetting?.descEl);
    expect(importButton.disabled).toBe(true);

    // Selecting more than SLIDE_MAX_PAGES keeps rangeRow visible so the error is never hidden.
    await rangeSetting!.texts[0].type(`1-${SLIDE_MAX_PAGES + 1}`);
    expect(rangeSetting?.settingEl.hasClass("is-hidden")).toBe(false);
    expect(rangeError?.hasClass("is-hidden")).toBe(false);
    expect(rangeError?.text).toContain(String(SLIDE_MAX_PAGES));
    expect(input.hasClass("is-invalid")).toBe(true);
    expect(importButton.disabled).toBe(true);

    await rangeSetting!.texts[0].type("1-10");
    expect(rangeSetting?.settingEl.hasClass("is-hidden")).toBe(false);
    expect(rangeError?.hasClass("is-hidden")).toBe(true);
    expect(input.hasClass("is-invalid")).toBe(false);
    expect(importButton.disabled).toBe(false);
  });

  it("rolls back slide images before folder cleanup on pre-create failure, preserves them when note exists, and reports pdfImport.failed", async () => {
    const order: string[] = [];
    let observedNotePath = "";

    const hostFailBeforeCreate = {
      app: {} as never,
      choices: () => ({ ...DEFAULT_NOTEBOOK_CHOICES }),
      rememberChoices: vi.fn(),
      createNotebook: vi.fn(async (_t, _c, _f, build, onRollback) => {
        await build("Heading [1/2]", undefined, "Notes", "Notes/Heading 1 2.notebook.md");
        await onRollback?.();
        order.push("folder-cleanup");
        return null;
      }),
    };
    state.renderSlidesMock = async (opts) => {
      observedNotePath = opts.notePath;
      return {
        slides: [{ path: "Notes/Heading 1 2 page 1.jpg", width: 1600, height: 900 }],
        created: [{ path: "Notes/Heading 1 2 page 1.jpg" } as TFile],
      };
    };

    await startPdfSlideImport(
      hostFailBeforeCreate,
      "Heading [1/2]",
      "Notes",
      async () => new ArrayBuffer(8),
    );
    const cta1 = state.lastContent!.findAll("mod-cta").find((el) => el.tag === "button")!;
    cta1.dispatch("click");
    await new Promise((r) => setTimeout(r, 10));

    expect(observedNotePath).toBe("Notes/Heading 1 2.notebook.md");
    expect(state.trashedFiles).toEqual(["Notes/Heading 1 2 page 1.jpg"]);
    expect(order).toEqual(["folder-cleanup"]);

    // When vault create fails with unexpected Error in build, shows pdfImport.failed notice (not pdfUnreadable).
    state.trashedFiles.length = 0;
    state.notices.length = 0;
    const hostUnexpectedErr = {
      app: {} as never,
      choices: () => ({ ...DEFAULT_NOTEBOOK_CHOICES }),
      rememberChoices: vi.fn(),
      createNotebook: vi.fn(async () => {
        throw new Error("Vault write blocked");
      }),
    };
    // 1-page PDF omits page-scope dropdown & range row cleanly and enables Import.
    const single = openModal(1);
    expect(single.rangeSetting).toBeUndefined();
    expect(single.importButton.disabled).toBe(false);
    single.modal.close();

    await startPdfSlideImport(hostUnexpectedErr, "Deck", "", async () => new ArrayBuffer(8));
    const cta2 = state.lastContent!.findAll("mod-cta").find((el) => el.tag === "button")!;
    cta2.dispatch("click");
    await new Promise((r) => setTimeout(r, 10));

    expect(state.notices.at(-1)).toContain("couldn't import PDF");

    // When note creation succeeds (non-null file returned), slide JPEGs remain intact.
    state.trashedFiles.length = 0;
    const hostOk = {
      app: {} as never,
      choices: () => ({ ...DEFAULT_NOTEBOOK_CHOICES }),
      rememberChoices: vi.fn(),
      createNotebook: vi.fn(async (_t, _c, _f, build) => {
        await build("Heading", undefined, "Notes", "Notes/Heading.notebook.md");
        return { path: "Notes/Heading.notebook.md" } as TFile;
      }),
    };
    await startPdfSlideImport(hostOk, "Deck", "Notes", async () => new ArrayBuffer(8));
    const cta3 = state.lastContent!.findAll("mod-cta").find((el) => el.tag === "button")!;
    cta3.dispatch("click");
    await new Promise((r) => setTimeout(r, 10));
    expect(state.trashedFiles).toEqual([]);
  });
});

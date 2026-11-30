/**
 * Combined folder Style popover (`src/view/folder-style-popover.ts`) and
 * in-place folder style updates in `LibraryView`: reuses FineNotes' colour
 * swatches and custom colour mixer, keeps a preview visible when needed, and
 * updates cards and rail rows live without closing or repainting.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FOLDER_COLORS, FOLDER_ICONS, type FolderStyles } from "../../src/model/library-style";

const setIconCalls: Array<{ el: unknown; icon: string }> = [];

vi.mock("obsidian", async () => {
  const fake = await import("./fake-obsidian");
  return {
    ...fake,
    setIcon: (el: FakeEl, icon: string) => {
      setIconCalls.push({ el, icon });
      el.attrs.set("data-icon", icon);
    },
  };
});

const { WorkspaceLeaf } = await import("./fake-obsidian");
const { FolderStylePopover } = await import("../../src/view/folder-style-popover");
const { LibraryView } = await import("../../src/view/library-view");
const { memoryVault } = await import("./memory-vault");

class FakeEl {
  readonly children: FakeEl[] = [];
  readonly classes = new Set<string>();
  readonly attrs = new Map<string, string>();
  readonly dataset: Record<string, string> = {};
  readonly styleMap = new Map<string, string>();
  readonly listeners = new Map<string, Array<(event: unknown) => void>>();
  parent: FakeEl | null = null;
  textContent = "";
  offsetWidth = 264;
  offsetHeight = 300;
  isConnected = true;
  rect = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
  readonly style = {
    setProperty: (k: string, v: string) => {
      this.styleMap.set(k, v);
    },
  };

  constructor(
    readonly tag: string,
    readonly ownerDocument: FakeDoc,
  ) {}

  private append(el: FakeEl): FakeEl {
    el.parent = this;
    this.children.push(el);
    return el;
  }

  prepend(el: FakeEl): void {
    el.parent = this;
    this.children.unshift(el);
  }

  createDiv(opts?: { cls?: string; text?: string; attr?: Record<string, string> }): FakeEl {
    return this.createEl("div", opts);
  }

  createSpan(opts?: { cls?: string; text?: string; attr?: Record<string, string> }): FakeEl {
    return this.createEl("span", opts);
  }

  createEl(
    tag: string,
    opts?: { cls?: string; text?: string; attr?: Record<string, string> },
  ): FakeEl {
    const el = new FakeEl(tag, this.ownerDocument);
    if (opts?.cls) {
      for (const c of opts.cls.split(/\s+/).filter(Boolean)) el.classes.add(c);
    }
    if (opts?.text !== undefined) el.textContent = opts.text;
    if (opts?.attr) {
      for (const [k, v] of Object.entries(opts.attr)) el.attrs.set(k, v);
    }
    return this.append(el);
  }

  setText(text: string): void {
    this.textContent = text;
  }

  addClass(c: string): void {
    this.classes.add(c);
  }

  removeClass(c: string): void {
    this.classes.delete(c);
  }

  toggleClass(c: string, on: boolean): void {
    if (on) this.classes.add(c);
    else this.classes.delete(c);
  }

  setAttribute(k: string, v: string): void {
    this.attrs.set(k, v);
  }

  setCssStyles(styles: Record<string, string>): void {
    for (const [k, v] of Object.entries(styles)) this.styleMap.set(k, v);
  }

  setCssProps(props: Record<string, string>): void {
    for (const [k, v] of Object.entries(props)) this.styleMap.set(k, v);
  }

  getBoundingClientRect() {
    return this.rect;
  }

  empty(): void {
    this.children.length = 0;
    this.attrs.delete("data-icon");
  }

  remove(): void {
    if (!this.parent) return;
    const idx = this.parent.children.indexOf(this);
    if (idx >= 0) this.parent.children.splice(idx, 1);
    this.parent = null;
  }

  contains(node: unknown): boolean {
    if (node === this) return true;
    return this.children.some((c) => c.contains(node));
  }

  addEventListener(type: string, fn: (event: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  click(): void {
    for (const fn of this.listeners.get("click") ?? []) fn({});
  }

  matchesSelector(selector: string): boolean {
    const classes = selector
      .split(".")
      .slice(1)
      .map((s) => s.trim())
      .filter(Boolean);
    return classes.length > 0 && classes.every((c) => this.classes.has(c));
  }

  querySelector<T = FakeEl>(selector: string): T | null {
    return (this.querySelectorAll<FakeEl>(selector)[0] as T | undefined) ?? null;
  }

  querySelectorAll<T = FakeEl>(selector: string): T[] {
    const out: FakeEl[] = [];
    const walk = (el: FakeEl): void => {
      for (const child of el.children) {
        if (child.matchesSelector(selector)) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out as unknown as T[];
  }
}

class FakeDoc {
  readonly listeners = new Map<string, Array<(event: unknown) => void>>();
  readonly defaultView: {
    innerWidth: number;
    innerHeight: number;
    setTimeout: typeof setTimeout;
    clearTimeout: typeof clearTimeout;
    addEventListener: (type: string, fn: (event: unknown) => void) => void;
    removeEventListener: (type: string, fn: (event: unknown) => void) => void;
  };
  readonly body: FakeEl;
  readonly winListeners = new Map<string, Array<(event: unknown) => void>>();

  constructor() {
    this.defaultView = {
      innerWidth: 1024,
      innerHeight: 768,
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      addEventListener: (type, fn) => {
        const list = this.winListeners.get(type) ?? [];
        list.push(fn);
        this.winListeners.set(type, list);
      },
      removeEventListener: (type, fn) => {
        const list = this.winListeners.get(type) ?? [];
        const idx = list.indexOf(fn);
        if (idx >= 0) list.splice(idx, 1);
      },
    };
    this.body = new FakeEl("body", this);
  }

  addEventListener(type: string, fn: (event: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, fn: (event: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    const idx = list.indexOf(fn);
    if (idx >= 0) list.splice(idx, 1);
  }

  dispatch(type: string, event: unknown): void {
    for (const fn of [...(this.listeners.get(type) ?? [])]) fn(event);
  }
}

beforeEach(() => {
  setIconCalls.length = 0;
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("FolderStylePopover", () => {
  it("reuses ColorPicker swatches, keeps colour on the inner disc, and stays open while switching", () => {
    const doc = new FakeDoc();
    const changes: Array<{ color?: string; icon?: string }> = [];
    const popover = new FolderStylePopover({
      name: "Maths",
      color: FOLDER_COLORS[0].color,
      icon: FOLDER_ICONS[0].id,
      anchor: { x: 300, y: 200 },
      doc: doc as unknown as Document,
      onChange: (change) => changes.push(change),
    });

    const el = popover.el as unknown as FakeEl;
    const swatches = el.querySelectorAll(".goodobsidian-color-swatch");
    const icons = el.querySelectorAll(".goodobsidian-folder-style-icon");
    expect(swatches).toHaveLength(FOLDER_COLORS.length);
    expect(icons).toHaveLength(FOLDER_ICONS.length);
    expect(swatches[0].classes.has("is-active")).toBe(true);
    expect(swatches[0].querySelector(".goodobsidian-color-disc")?.styleMap.get("background")).toBe(
      FOLDER_COLORS[0].color,
    );
    expect(icons[0].classes.has("is-active")).toBe(true);

    // Clicking the already-active colour is a no-op.
    swatches[0].click();
    expect(changes).toEqual([]);

    // Switching through several colours and icons fires each change and keeps the popover open.
    swatches[2].click();
    swatches[5].click();
    icons[3].click();
    icons[7].click();
    expect(changes).toEqual([
      { color: FOLDER_COLORS[2].color },
      { color: FOLDER_COLORS[5].color },
      { icon: FOLDER_ICONS[3].id },
      { icon: FOLDER_ICONS[7].id },
    ]);
    expect(popover.isOpen).toBe(true);
    expect(swatches[0].classes.has("is-active")).toBe(false);
    expect(swatches[5].classes.has("is-active")).toBe(true);
    expect(swatches[5].attrs.get("aria-pressed")).toBe("true");
    expect(icons[0].classes.has("is-active")).toBe(false);
    expect(icons[7].classes.has("is-active")).toBe(true);
    expect(icons[7].attrs.get("aria-pressed")).toBe("true");

    popover.close();
  });

  it("opens the shared custom colour mixer and adds a custom colour swatch without closing", () => {
    const doc = new FakeDoc();
    const changes: Array<{ color?: string; icon?: string }> = [];
    const popover = new FolderStylePopover({
      name: "Art",
      color: "#123456",
      anchor: { x: 300, y: 200 },
      doc: doc as unknown as Document,
      onChange: (change) => changes.push(change),
    });

    const el = popover.el as unknown as FakeEl;
    // Initial custom colour appears as an active swatch alongside the presets.
    const initialSwatches = el.querySelectorAll(".goodobsidian-color-swatch");
    expect(initialSwatches).toHaveLength(FOLDER_COLORS.length + 1);
    expect(initialSwatches[initialSwatches.length - 1].classes.has("is-active")).toBe(true);

    const customBtn = el.querySelector(".goodobsidian-color-custom-toggle")!;
    customBtn.click();
    expect(el.classes.has("is-custom")).toBe(true);
    expect(el.querySelector(".goodobsidian-color-mixer")).not.toBeNull();

    // Clicking the back-to-presets button returns to the Style view without closing.
    const backBtn = el.querySelector(".goodobsidian-color-presets")!;
    backBtn.click();
    expect(el.classes.has("is-custom")).toBe(false);
    expect(popover.isOpen).toBe(true);
    popover.close();
  });

  it("places itself beside the folder card when there is room", () => {
    const doc = new FakeDoc();
    const leftCard = doc.body.createDiv({ cls: "goodobsidian-library-card" });
    leftCard.rect = { left: 40, top: 480, right: 200, bottom: 640, width: 160, height: 160 };

    const leftPopover = new FolderStylePopover({
      name: "Left Folder",
      anchorEl: leftCard as unknown as HTMLElement,
      anchor: { x: 180, y: 630 },
      doc: doc as unknown as Document,
      onChange: () => undefined,
    });
    const leftPx = Number.parseInt(
      (leftPopover.el as unknown as FakeEl).styleMap.get("left") ?? "0",
      10,
    );
    expect(leftPx).toBeGreaterThanOrEqual(leftCard.rect.right);
    const leftPopoverEl = leftPopover.el as unknown as FakeEl;
    expect(
      leftPopoverEl.querySelector(".goodobsidian-folder-style-preview")?.classes.has("is-hidden"),
    ).toBe(true);
    leftPopover.close();

    const rightCard = doc.body.createDiv({ cls: "goodobsidian-library-card" });
    rightCard.rect = { left: 820, top: 480, right: 980, bottom: 640, width: 160, height: 160 };
    const rightPopover = new FolderStylePopover({
      name: "Right Folder",
      anchorEl: rightCard as unknown as HTMLElement,
      anchor: { x: 960, y: 630 },
      doc: doc as unknown as Document,
      onChange: () => undefined,
    });
    const rightPopoverEl = rightPopover.el as unknown as FakeEl;
    const rightLeftPx = Number.parseInt(rightPopoverEl.styleMap.get("left") ?? "0", 10);
    expect(rightLeftPx + rightPopoverEl.offsetWidth).toBeLessThanOrEqual(rightCard.rect.left);
    rightPopover.close();
  });

  it("keeps a live colour and icon preview in the header when the sheet covers the folder", () => {
    const doc = new FakeDoc();
    doc.defaultView.innerWidth = 320;
    doc.defaultView.innerHeight = 500;
    const card = doc.body.createDiv();
    card.rect = { left: 80, top: 170, right: 240, bottom: 330, width: 160, height: 160 };
    const popover = new FolderStylePopover({
      name: "Maths",
      anchorEl: card as unknown as HTMLElement,
      anchor: { x: 160, y: 250 },
      doc: doc as unknown as Document,
      onChange: () => undefined,
    });

    const el = popover.el as unknown as FakeEl;
    const preview = el.querySelector(".goodobsidian-folder-style-preview")!;
    expect(preview.classes.has("is-hidden")).toBe(false);
    expect(preview.attrs.get("data-icon")).toBe(FOLDER_ICONS[0].id);

    el.querySelectorAll(".goodobsidian-color-swatch")[1].click();
    expect(preview.styleMap.get("backgroundColor")).toBe(FOLDER_COLORS[1].color);

    const plain = FOLDER_ICONS.findIndex((option) => option.id === "folder");
    el.querySelectorAll(".goodobsidian-folder-style-icon")[plain].click();
    expect(preview.attrs.has("data-icon")).toBe(false);
    expect(popover.isOpen).toBe(true);
    popover.close();
  });

  it("ignores inside pointerdown and closes on outside pointerdown or Escape", () => {
    const doc = new FakeDoc();
    const onClose = vi.fn();
    const popover = new FolderStylePopover({
      name: "Notes",
      anchor: { x: 200, y: 150 },
      doc: doc as unknown as Document,
      onChange: () => undefined,
      onClose,
    });
    vi.runAllTimers();

    const el = popover.el as unknown as FakeEl;
    const swatch = el.querySelector(".goodobsidian-color-swatch")!;
    doc.dispatch("pointerdown", { target: swatch });
    expect(popover.isOpen).toBe(true);
    expect(onClose).not.toHaveBeenCalled();

    doc.dispatch("pointerdown", { target: doc.body });
    expect(popover.isOpen).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(doc.listeners.get("pointerdown")).toEqual([]);
    expect(doc.listeners.get("keydown")).toEqual([]);

    const second = new FolderStylePopover({
      name: "Notes",
      anchor: { x: 200, y: 150 },
      doc: doc as unknown as Document,
      onChange: () => undefined,
    });
    vi.runAllTimers();
    doc.dispatch("keydown", { key: "Escape", preventDefault: vi.fn() });
    expect(second.isOpen).toBe(false);
  });
});

describe("LibraryView in-place folder style update", () => {
  it("updates matching folder cards and rail rows in place (including custom hex) without paintNow", () => {
    const doc = new FakeDoc();
    const vault = memoryVault(["Science/Physics.notebook.md"]);
    const app = { ...vault.app, loadLocalStorage: () => null };
    let styles: FolderStyles = {};
    const host = {
      folderStyles: () => styles,
      setFolderStyles: (next: FolderStyles) => {
        styles = next;
      },
    };
    const view = new LibraryView(new WorkspaceLeaf(app) as never, host as never);
    const inside = view as unknown as {
      bodyEl: FakeEl;
      railEl: FakeEl;
      paintNow: () => void;
      styleFolder: (path: string, change: { color?: string; icon?: string }) => void;
    };

    const paintSpy = vi.fn();
    inside.paintNow = paintSpy;

    const bodyEl = doc.body.createDiv();
    const card = bodyEl.createDiv({ cls: "goodobsidian-library-card" });
    card.dataset.holdKey = "Science";
    const cover = card.createDiv({ cls: "goodobsidian-library-cover is-folder" });
    const front = cover.createDiv({ cls: "goodobsidian-library-folder-front" });

    const otherCard = bodyEl.createDiv({ cls: "goodobsidian-library-card" });
    otherCard.dataset.holdKey = "Other";
    const otherCover = otherCard.createDiv({ cls: "goodobsidian-library-cover is-folder" });
    otherCover.style.setProperty("--gob-folder", FOLDER_COLORS[0].color);

    const railEl = doc.body.createDiv();
    const railRow = railEl.createEl("button", { cls: "goodobsidian-library-rail-row" });
    railRow.dataset.folderPath = "Science";
    const railDot = railRow.createDiv({ cls: "goodobsidian-library-rail-dot" });

    inside.bodyEl = bodyEl;
    inside.railEl = railEl;

    inside.styleFolder("Science", { color: "#12ab34" });
    inside.styleFolder("Science", { icon: FOLDER_ICONS[3].id });

    expect(paintSpy).not.toHaveBeenCalled();
    expect(styles.Science).toEqual({
      color: "#12ab34",
      icon: FOLDER_ICONS[3].id,
    });
    expect(cover.styleMap.get("--gob-folder")).toBe("#12ab34");
    expect(front.attrs.get("data-icon")).toBe(FOLDER_ICONS[3].id);
    expect(railDot.styleMap.get("--gob-folder")).toBe("#12ab34");
    expect(otherCover.styleMap.get("--gob-folder")).toBe(FOLDER_COLORS[0].color);

    // Selecting Plain ("folder") clears the icon on the folder front.
    inside.styleFolder("Science", { icon: "folder" });
    expect(front.attrs.get("data-icon")).toBeUndefined();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { App, TFile } from "obsidian";
import { notices, resetFakes } from "./fake-obsidian";

const menuItems: Array<{ title: string; icon: string; onClick?: () => void }> = [];

vi.mock("obsidian", async () => {
  const fake = await import("./fake-obsidian");
  class RecordingMenu {
    addItem(
      cb: (item: {
        setTitle(title: string): unknown;
        setIcon(icon: string): unknown;
        setDisabled(disabled: boolean): unknown;
        setWarning(warning: boolean): unknown;
        onClick(fn: () => void): unknown;
      }) => void,
    ): this {
      const entry: { title: string; icon: string; onClick?: () => void } = { title: "", icon: "" };
      const item = {
        setTitle(title: string) {
          entry.title = title;
          return item;
        },
        setIcon(icon: string) {
          entry.icon = icon;
          return item;
        },
        setDisabled() {
          return item;
        },
        setWarning() {
          return item;
        },
        onClick(fn: () => void) {
          entry.onClick = fn;
          return item;
        },
      };
      cb(item);
      menuItems.push(entry);
      return this;
    }
    addSeparator(): this {
      return this;
    }
    showAtMouseEvent(): void {}
  }
  return { ...fake, Menu: RecordingMenu };
});

const { copyPageEmbed, runReadOnly } = await import("../../src/view/page-actions");
const { PageSidebar } = await import("../../src/view/page-sidebar");
const { blankPage, emptyDocument } = await import("../../src/model/document");
const { createInlineSketchPage } = await import("../../src/model/inline-sketch");

function fakeApp(generatedLink: string) {
  const generateMarkdownLink = vi.fn(() => generatedLink);
  const app = { fileManager: { generateMarkdownLink } } as unknown as App;
  const file = { path: "Notes.notebook.md", basename: "Notes.notebook" } as unknown as TFile;
  return { app, file, generateMarkdownLink };
}

beforeEach(() => {
  resetFakes();
  menuItems.length = 0;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("copyPageEmbed", () => {
  it("copies ![[...#id=hw-...]] and shows the Embed copied notice", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const { app, file, generateMarkdownLink } = fakeApp("[[Notes.notebook.md#id=hw-abc123]]");

    copyPageEmbed(app, file, "hw-abc123");
    await Promise.resolve();
    await Promise.resolve();

    expect(generateMarkdownLink).toHaveBeenCalledWith(file, "", "#id=hw-abc123");
    expect(writeText).toHaveBeenCalledWith("![[Notes.notebook.md#id=hw-abc123]]");
    expect(notices.map((n) => n.message)).toEqual(["Embed copied."]);
  });

  it("never double-prefixes !! when generateMarkdownLink already starts with !", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const { app, file } = fakeApp("![[Notes.notebook.md#id=hw-xyz789]]");

    copyPageEmbed(app, file, "hw-xyz789");
    await Promise.resolve();
    await Promise.resolve();

    expect(writeText).toHaveBeenCalledWith("![[Notes.notebook.md#id=hw-xyz789]]");
    expect(notices.map((n) => n.message)).toEqual(["Embed copied."]);
  });

  it("shows the clipboard-unavailable notice when writing fails", async () => {
    vi.stubGlobal("navigator", {
      clipboard: { writeText: () => Promise.reject(new Error("denied")) },
    });
    const { app, file } = fakeApp("[[Notes.notebook.md#id=hw-fail]]");

    copyPageEmbed(app, file, "hw-fail");
    await Promise.resolve();
    await Promise.resolve();

    expect(notices.map((n) => n.message)).toEqual(["FineNotes could not use the clipboard here."]);
  });
});

describe("runReadOnly", () => {
  it("copies embed for an inline sketch page and ignores normal pages", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    const { app, file } = fakeApp("[[Notes.notebook.md#id=hw-1]]");
    const doc = emptyDocument();
    doc.pages = [blankPage("p1"), createInlineSketchPage("hw-1")];

    expect(runReadOnly("copy-embed", app, file, doc, 0)).toBe(true);
    await Promise.resolve();
    expect(writeText).not.toHaveBeenCalled();

    expect(runReadOnly("copy-embed", app, file, doc, 1)).toBe(true);
    await Promise.resolve();
    expect(writeText).toHaveBeenCalledWith("![[Notes.notebook.md#id=hw-1]]");
  });
});

describe("PageSidebar page menu Copy embed", () => {
  function openSidebarMenu(pageId: string) {
    const doc = emptyDocument();
    doc.pages = [pageId.startsWith("hw-") ? createInlineSketchPage(pageId) : blankPage(pageId)];
    const onPageAction = vi.fn();
    const sidebar = Object.assign(Object.create(PageSidebar.prototype) as object, {
      doc,
      single: false,
      board: false,
      callbacks: { onPageAction },
    });
    const proto = PageSidebar.prototype as unknown as {
      showMenu: (index: number, event: MouseEvent, anchor: HTMLElement) => void;
    };
    proto.showMenu.call(sidebar, 0, {} as MouseEvent, {} as HTMLElement);
    return { onPageAction };
  }

  it("shows Copy embed right after Copy link to page for hw-... pages", () => {
    const { onPageAction } = openSidebarMenu("hw-sketch1");
    const titles = menuItems.map((i) => i.title);
    const linkIdx = titles.indexOf("Copy link to page");
    expect(linkIdx).toBeGreaterThan(-1);
    expect(titles[linkIdx + 1]).toBe("Copy embed");

    menuItems[linkIdx + 1].onClick?.();
    expect(onPageAction).toHaveBeenCalledWith("copy-embed", 0, expect.anything());
  });

  it("omits Copy embed on regular notebook pages", () => {
    openSidebarMenu("p1");
    expect(menuItems.map((i) => i.title)).not.toContain("Copy embed");
  });
});

import { describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => import("./fake-obsidian"));

const { MorePanel } = await import("../../src/view/more-panel");
import type { MorePanelActions, MorePanelPage } from "../../src/view/more-panel";

interface RecordedRow {
  icon: string;
  text: string;
  run: (button: HTMLElement) => void;
}

function fakeEl(): HTMLElement {
  const el = {
    createDiv: () => fakeEl(),
    createSpan: () => fakeEl(),
    createEl: () => fakeEl(),
  };
  return el as unknown as HTMLElement;
}

function renderMorePanel(pageOverrides: Partial<MorePanelPage>, copyEmbed = vi.fn()) {
  const rows: RecordedRow[] = [];
  const page: MorePanelPage = {
    index: 2,
    total: 5,
    bookmarked: false,
    titled: false,
    cover: false,
    single: false,
    clearable: true,
    ...pageOverrides,
  };
  const actions: MorePanelActions = {
    paintThumbnail: vi.fn(),
    toggleBookmark: vi.fn(),
    editTitle: vi.fn(),
    copyLink: vi.fn(),
    copyEmbed,
    duplicate: vi.fn(),
    changeTemplate: vi.fn(),
    goToPage: vi.fn(),
    clear: vi.fn(),
    remove: vi.fn(),
    toggleDarkPages: vi.fn(),
    showShortcuts: vi.fn(),
    copyHomeLink: vi.fn(),
  };
  const panel = Object.assign(Object.create(MorePanel.prototype) as object, {
    anchor: fakeEl(),
    body: fakeEl(),
    titleId: "test-more-title",
    page,
    actions,
    group: () => fakeEl(),
    row: (_parent: HTMLElement, spec: RecordedRow) => {
      rows.push(spec);
      return fakeEl();
    },
    goToRow: () => {},
    viewRows: () => {},
  });
  (MorePanel.prototype as unknown as { render: () => void }).render.call(panel);
  return { rows, copyEmbed };
}

describe("MorePanel Copy embed row", () => {
  it("shows Copy embed right after Copy link to page on hw-... pages and calls copyEmbed", () => {
    const { rows, copyEmbed } = renderMorePanel({ inlineSketch: true });
    const labels = rows.map((r) => r.text);
    const linkIdx = labels.indexOf("Copy link to page");
    expect(linkIdx).toBeGreaterThan(-1);
    expect(labels[linkIdx + 1]).toBe("Copy embed");

    rows[linkIdx + 1].run(fakeEl());
    expect(copyEmbed).toHaveBeenCalledWith(2);
  });

  it("hides Copy embed on regular notebook pages", () => {
    const { rows } = renderMorePanel({ inlineSketch: false });
    expect(rows.map((r) => r.text)).not.toContain("Copy embed");
  });
});

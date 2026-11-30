import { describe, expect, it, vi } from "vitest";
import { defaultLayout, essentialsLayout, normalizeLayout } from "../../src/view/toolbar-layout";

vi.mock("obsidian", () => import("./fake-obsidian"));
const { Toolbar } = await import("../../src/view/toolbar");

describe("More tools at narrow toolbar widths", () => {
  it("adds width-folded tools to the menu without changing their saved placements", () => {
    const layout = normalizeLayout({
      ...defaultLayout(),
      middle: ["pen", "guides", "image", "accessories"],
      off: ["pdf"],
    });
    const folded = new Set(["guides", "image", "pdf"]);
    const items = ["guides", "image", "ruler", "pdf"] as const;
    const toolbar: InstanceType<typeof Toolbar> = Object.assign(Object.create(Toolbar.prototype), {
      layoutNow: layout,
      preset: "own",
      itemRuns: new Map(items.map((id) => [id, vi.fn()])),
      barItems: new Map(
        items.map((id) => [
          id,
          {
            hasClass: (cls: string) => cls === "is-overflowed" && folded.has(id),
          },
        ]),
      ),
    });
    expect(toolbar.menuListed).toEqual(["image", "ruler", "guides"]);
    folded.clear();
    expect(toolbar.menuListed).toEqual(["ruler"]);
    expect(toolbar.layout).toBe(layout);
  });

  it("keeps the Essentials document actions in the notebook menu", () => {
    const toolbar: InstanceType<typeof Toolbar> = Object.assign(Object.create(Toolbar.prototype), {
      layoutNow: essentialsLayout(),
      preset: "essentials",
      itemRuns: new Map([["settings", vi.fn()]]),
      barItems: new Map([["settings", { hasClass: (cls: string) => cls === "is-overflowed" }]]),
    });
    expect(toolbar.menuListed).not.toContain("settings");
  });

  it("opens the existing Writing Guides controls with a switch when called from More tools", () => {
    let on = false;
    const body = { addClass: vi.fn() };
    const anchor = {};
    const toggle = vi.fn(() => {
      on = !on;
    });
    const render = vi.fn(() => vi.fn());
    const openPopover = vi.fn(() => body);
    const switchRow = vi.fn();
    const toolbar = Object.assign(Object.create(Toolbar.prototype) as Record<string, unknown>, {
      callbacks: {
        onWritingGuides: toggle,
        writingGuidesEnabled: () => on,
        renderWritingGuides: render,
      },
      openPopover,
      switchRow,
      keepPopoverInside: vi.fn(),
    });
    (toolbar.toggleGuidesPopover as (anchor: object, fromMore: boolean) => void)(anchor, true);
    expect(openPopover).toHaveBeenCalledWith("guides-menu", anchor);
    expect(render).toHaveBeenCalledWith(body, expect.any(Function));
    expect(switchRow).toHaveBeenCalledWith(body, expect.any(String), false, expect.any(Function));
    switchRow.mock.calls[0][3]();
    expect(on).toBe(true);
  });
});

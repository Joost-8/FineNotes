/**
 * styles.css — page and search sidebars float over the notebook canvas as
 * elevated rounded cards so zoomed pages flow seamlessly behind their edges
 * and shadows instead of being clipped by grey side columns.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { columnScrollRangeX } from "../../src/canvas/page-layout";

vi.mock("obsidian", () => import("./fake-obsidian"));
const { PageSidebar } = await import("../../src/view/page-sidebar");

const css = readFileSync(new URL("../../styles.css", import.meta.url), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

function ruleBody(exactSelector: string): string {
  const bodies: string[] = [];
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = match[1].split(",").map((s) => s.trim());
    if (selectors.includes(exactSelector)) bodies.push(match[2]);
  }
  return bodies.join("\n");
}

describe("sidebar floating-card appearance", () => {
  it("floats the page sidebar as an elevated card over the canvas", () => {
    const body = ruleBody(".goodobsidian-pagesidebar");
    expect(body).toMatch(/position:\s*absolute/);
    expect(body).toMatch(/top:\s*8px/);
    expect(body).toMatch(/bottom:\s*8px/);
    expect(body).toMatch(/left:\s*8px/);
    expect(body).toMatch(/border-radius:\s*var\(--gob-radius-l\)/);
    expect(body).toMatch(/box-shadow:\s*var\(--gob-shadow-float\)/);
  });

  it("keeps the closing page sidebar at the same floating inset", () => {
    const body = ruleBody(".goodobsidian-pagesidebar.is-closing");
    expect(body).toMatch(/top:\s*8px/);
    expect(body).toMatch(/bottom:\s*8px/);
    expect(body).toMatch(/left:\s*8px/);
  });

  it("resets card inset, radius, and shadow when the page sidebar expands to overview", () => {
    const body = ruleBody(".goodobsidian-pagesidebar.is-overview");
    expect(body).toMatch(/inset:\s*0/);
    expect(body).toMatch(/margin:\s*0/);
    expect(body).toMatch(/border-radius:\s*0/);
    expect(body).toMatch(/box-shadow:\s*none/);
  });

  it("floats the search sidebar as an elevated card over the canvas", () => {
    const body = ruleBody(".goodobsidian-searchpanel.is-sidebar");
    expect(body).toMatch(/position:\s*absolute/);
    expect(body).toMatch(/top:\s*8px/);
    expect(body).toMatch(/bottom:\s*8px/);
    expect(body).toMatch(/right:\s*8px/);
    expect(body).toMatch(/border-radius:\s*var\(--gob-radius-l\)/);
    expect(body).toMatch(/box-shadow:\s*var\(--gob-shadow-float\)/);
  });

  it("keeps the Overview spacer hidden when the page sidebar is floating", () => {
    const setCssStyles = vi.fn();
    const toggleClass = vi.fn();
    const sidebar = Object.create(PageSidebar.prototype) as Record<string, unknown>;
    sidebar.open = true;
    sidebar.overview = false;
    sidebar.tab = "pages";
    sidebar.el = {
      offsetWidth: 300,
      win: {
        getComputedStyle: () => ({ position: "absolute" }),
      },
      toggleClass: vi.fn(),
    };
    sidebar.spacer = { setCssStyles, toggleClass };
    sidebar.drag = { cancel: vi.fn() };
    sidebar.callbacks = {};
    sidebar.setSelecting = vi.fn();
    sidebar.syncChrome = vi.fn();
    sidebar.thumbs = [];
    sidebar.schedulePaint = vi.fn();
    sidebar.revealCurrent = vi.fn();

    (sidebar as { setOverview(on: boolean, animate?: boolean): void }).setOverview(true, false);
    expect(setCssStyles).toHaveBeenCalledWith({ width: "" });
    expect(toggleClass).toHaveBeenCalledWith("is-hidden", true);
  });

  it("centres pages in the open space beside floating sidebars when room allows, and overlaps when zoomed in", () => {
    const layout = {
      width: 640,
      height: 900,
      boxes: [{ index: 0, x: 20, y: 20, width: 600, height: 800 }],
    } as unknown as Parameters<typeof columnScrollRangeX>[0];

    // 1200 px pane, left sidebar 316 px -> 884 px clear space; 600 px page fits and shifts over.
    const fits = columnScrollRangeX(layout, 1, 1200, 316, 0);
    // Page centre (320) lands at clear-space centre (316 + 884/2 = 758) -> scrollX = 320 - 758 = -438.
    expect(fits).toEqual({ min: -438, max: -438 });

    // Both sidebars open (316 left, 336 right -> 548 px clear space) at scale 1.5 (900 px page):
    // too zoomed in to fit, so page overlaps under the floating cards and pans between clear edges.
    const zoomed = columnScrollRangeX(layout, 1.5, 1200, 316, 336);
    expect(zoomed.min).toBe(20 * 1.5 - 316);
    expect(zoomed.max).toBe(620 * 1.5 - (1200 - 336));
    expect(zoomed.min).toBeLessThan(zoomed.max);
  });
});

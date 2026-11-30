/**
 * The laser's key (L), a held key and Present put the default laser in
 * hand, never a saved laser that was in hand before (FineNotes#374): the
 * saved one comes from its own button or key 1-8.
 */

import { describe, expect, it, vi } from "vitest";
vi.mock("obsidian", () => import("./fake-obsidian"));
const { InkSurface } = await import("../../src/view/ink-surface");

describe("the laser's key gives the default laser", () => {
  it("puts a saved laser in hand down for the default one", () => {
    const toolState = {
      tool: "laser",
      laserFromTool: "pen",
      laserPen: { type: "laser", color: "#34c759", size: 3.6, hold: false, id: "las1" },
    };
    const tools: string[] = [];
    const s = Object.assign(Object.create(InkSurface.prototype) as object, {
      toolState,
      callbacks: { onToolChange: (tool: string) => tools.push(tool) },
      setTool: (tool: string) => tools.push(`set(${tool})`),
    }) as unknown as { takeTool(tool: string): void };
    s.takeTool("laser");
    expect(toolState).toMatchObject({ laserFromTool: null, laserPen: null });
    expect(tools).toEqual(["set(laser)", "laser"]);
  });
});

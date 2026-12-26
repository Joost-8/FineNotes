/** The pen's line style in the tool bar (discussion #604): kept per pen type, and set by a saved pen. */
import { describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => import("../fakes/obsidian"));

const { Toolbar, lineDashOf, penOfState } = await import("../../src/view/toolbar");
const { swoosh, sampleStroke } = await import("../../src/view/pen-glyphs");
type State = Parameters<typeof penOfState>[0];

interface Bar {
  setPenDash(dash: "dash" | "dot" | undefined): void;
  lineDash(): string | undefined;
  applySavedPen(pen: { type: string; color: string; size: number; dash?: string }): void;
  slotPen(slot: string): { dash?: string } | null;
}

function toolbar(practice = false): { bar: Bar; state: State; saved: unknown[] } {
  const saved: unknown[] = [];
  const state = { tool: "pen", penType: "ball", color: "#000000", size: 3 } as unknown as State;
  const bar = Object.assign(Object.create(Toolbar.prototype) as object, {
    state,
    practice,
    drawingTool: "pen",
    options: {},
    callbacks: {
      onColorChange: () => undefined,
      onSizeChange: () => undefined,
      onToolChange: () => undefined,
      onPressureToggle: () => undefined,
      pressureAllowed: () => true,
      onPenInks: (inks: unknown) => saved.push(structuredClone(inks)),
    },
    leaveToolFor: () => undefined,
    buildOptions: () => undefined,
    syncActive: () => undefined,
  }) as unknown as Bar;
  return { bar, state, saved };
}

describe("the pen's line", () => {
  it("is saved with the pen type's own ink", () => {
    const { bar, state, saved } = toolbar();
    bar.setPenDash("dash");
    expect(saved.at(-1)).toMatchObject({ ball: { color: "#000000", size: 3, dash: "dash" } });
    expect(lineDashOf(state)).toBe("dash");
    expect(penOfState(state).dash).toBe("dash");
    bar.setPenDash(undefined);
    expect(lineDashOf(state)).toBeUndefined();
    expect(penOfState(state)).not.toHaveProperty("dash");
  });

  it("is each pen type's own", () => {
    const { bar, state } = toolbar();
    bar.setPenDash("dot");
    expect(bar.slotPen("pen:fountain")?.dash).toBeUndefined();
    bar.applySavedPen({ type: "fountain", color: "#e03131", size: 2 });
    expect(lineDashOf(state)).toBeUndefined();
    bar.applySavedPen({ type: "ball", color: "#e03131", size: 2, dash: "dash" });
    expect(lineDashOf(state)).toBe("dash");
    // A solid saved pen makes the pen solid again.
    bar.applySavedPen({ type: "ball", color: "#e03131", size: 2 });
    expect(lineDashOf(state)).toBeUndefined();
  });

  it("is the pen's only: not the highlighter's, the Shape tool's or a practice sheet's", () => {
    const { bar, state } = toolbar();
    bar.setPenDash("dash");
    state.tool = "shape";
    expect(lineDashOf(state)).toBeUndefined();
    bar.applySavedPen({ type: "highlighter", color: "#fab005", size: 5 });
    expect(lineDashOf(state)).toBeUndefined();
    const sheet = toolbar(true);
    sheet.bar.setPenDash("dash");
    expect(sheet.bar.lineDash()).toBeUndefined();
  });
});

describe("a dashed pen's marks", () => {
  it("cut a line, whatever the pen, and keep at least two dashes at any width", () => {
    expect(swoosh("fountain", 3).dash).toBeUndefined();
    for (const width of [0.5, 1, 2, 4, 8, 18]) {
      const { dash = "", strokeWidth } = swoosh("fountain", width, "dash");
      const [on, off] = dash.split(" ").map(Number);
      expect(strokeWidth).toBeGreaterThan(0);
      expect(on + off).toBeLessThan(20 * 0.62);
      expect(off).toBeGreaterThan(0);
    }
    expect(swoosh("ball", 2, "dot")).toMatchObject({ cap: "round", dash: "0.05 4.3" });
    expect(sampleStroke("brush", 3, 240, 44, "dash").dash).toBe("6 9");
  });
});

import { describe, expect, it } from "vitest";
import { carryTarget, inBox } from "../../src/view/more-tools-drop";

// The bar along the top of an iPad pane, the toolbox at the tools' end and
// its menu open under it, as the gallery draws them.
const bar = { left: 0, top: 0, right: 1180, bottom: 60 };
const toolbox = { left: 900, top: 8, right: 958, bottom: 52 };
const menu = { left: 820, top: 68, right: 1060, bottom: 420 };

describe("inBox", () => {
  it("grows the box by the pad on every side", () => {
    expect(inBox(toolbox, 897, 30)).toBe(false);
    expect(inBox(toolbox, 897, 30, 6)).toBe(true);
    expect(inBox(toolbox, 930, 59, 6)).toBe(false);
  });
});

describe("carryTarget", () => {
  it("lands in the open menu anywhere over it, even near the bar", () => {
    expect(carryTarget(940, 72, { bar, toolbox, menu }, true)).toBe("more");
    expect(carryTarget(940, 300, { bar, toolbox, menu }, true)).toBe("more");
  });

  it("lands on the toolbox button as before, with the menu closed", () => {
    expect(carryTarget(904, 30, { bar, toolbox }, true)).toBe("more");
    expect(carryTarget(895, 30, { bar, toolbox }, true)).toBe("more");
  });

  it("a tool that may not go into More tools lands on the bar or nowhere", () => {
    expect(carryTarget(930, 30, { bar, toolbox, menu }, false)).toBe("bar");
    expect(carryTarget(940, 72, { bar, toolbox, menu }, false)).toBe("bar");
    expect(carryTarget(940, 300, { bar, toolbox, menu }, false)).toBe("none");
  });

  it("lands on the bar within its margin, and nowhere past it", () => {
    expect(carryTarget(300, 80, { bar, toolbox, menu }, true)).toBe("bar");
    expect(carryTarget(300, 95, { bar, toolbox, menu }, true)).toBe("none");
  });

  it("a pen over its open row goes back to the row first", () => {
    const penRow = { left: 400, top: 70, right: 700, bottom: 120 };
    expect(carryTarget(500, 66, { bar, toolbox, penRow }, true)).toBe("penRow");
  });
});

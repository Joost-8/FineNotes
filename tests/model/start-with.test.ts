import { describe, expect, it } from "vitest";
import { openingTool } from "../../src/model/saved-pens";
import { START_TOOLS, startToolOf, startWithSettings } from "../../src/model/start-with";

describe("Start with: the tool a notebook opens with", () => {
  it("offers Text after the four drawing tools", () => {
    expect(START_TOOLS).toEqual(["pen", "highlighter", "eraser", "select", "text"]);
  });

  it("reads only the tools it offers", () => {
    expect(startToolOf("text")).toBe("text");
    expect(startToolOf("select")).toBe("select");
    expect(startToolOf("laser")).toBeNull();
    expect(startToolOf(undefined)).toBeNull();
  });

  it("pins the Text tool when Text is chosen, so it stays after the first box", () => {
    expect(startWithSettings("text")).toEqual({ defaultTool: "text", textToolPinned: true });
  });

  it("leaves the pin alone for every other tool", () => {
    for (const tool of START_TOOLS.filter((t) => t !== "text")) {
      expect(startWithSettings(tool)).toEqual({ defaultTool: tool });
    }
  });

  it("opens on Text whatever pen was put down last", () => {
    expect(openingTool("text", { type: "highlighter", color: "#ffeb3b", size: 4 })).toBe("text");
    expect(openingTool("text", null)).toBe("text");
  });
});

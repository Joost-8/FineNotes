import { describe, expect, it, vi } from "vitest";
import { parseStickyCard, clampCardWidth, hasCardMarker } from "../../src/view/sticky-cards";

vi.mock("obsidian", () => ({ Platform: {}, Setting: class {}, Notice: class {} }));

describe("Sticky cards", () => {
  it("leaves plain text alone", () => {
    expect(parseStickyCard("Moon")).toBeNull();
    expect(hasCardMarker("Moon")).toBe(false);
  });
  it("preserves titles containing colons", () => {
    const card = parseStickyCard("\u2063**Orbit: Moon**");
    expect(card?.title).toBe("Orbit: Moon");
    expect(card?.blocks).toHaveLength(0);
  });
  it("reads pinned cards with a list", () => {
    const card = parseStickyCard("📌 **Moon**\n- New\n- Full");
    expect(card?.title).toBe("Moon");
    expect(card?.blocks[0]?.type).toBe("ul");
  });
  it("bounds the configured page width", () => {
    expect(clampCardWidth(5)).toBe(130);
    expect(clampCardWidth(800)).toBe(650);
    expect(clampCardWidth(NaN)).toBe(260);
  });
});

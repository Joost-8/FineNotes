import { describe, expect, it } from "vitest";
import { LIGHT_PAPER } from "../../src/canvas/backdrop";
import { pageOutline, panelGrey } from "../../src/canvas/eink-paper";

describe("panelGrey", () => {
  it("keeps the panel's own greys as they are", () => {
    for (const level of ["00", "11", "88", "ee", "ff"]) {
      const grey = `#${level}${level}${level}`;
      expect(panelGrey(grey)).toBe(grey);
    }
  });

  it("takes the nearest of the 16 greys by lightness", () => {
    expect(panelGrey("#f4f4f5")).toBe("#eeeeee");
    expect(panelGrey("#fafafa")).toBe("#ffffff");
    expect(panelGrey("#3b3e45")).toBe("#444444");
    // Pure green is lighter than pure blue, as the panel sees them.
    expect(panelGrey("#00ff00")).toBe("#bbbbbb");
    expect(panelGrey("#0000ff")).toBe("#111111");
  });

  it("always gives one of the 16", () => {
    for (const color of ["#123456", "#abcdef", "#7f7f7f", LIGHT_PAPER.desk, "#e5e"]) {
      const out = panelGrey(color);
      expect(out, color).toMatch(/^#([0-9a-f]{2})\1\1$/);
      expect(Number.parseInt(out.slice(1, 3), 16) % 0x11, color).toBe(0);
    }
  });

  it("leaves what is not a hex colour alone", () => {
    expect(panelGrey("transparent")).toBe("transparent");
    expect(panelGrey("rgb(1, 2, 3)")).toBe("rgb(1, 2, 3)");
  });
});

describe("pageOutline", () => {
  it("is black on a light desk and white on a dark one", () => {
    expect(pageOutline("#eeeeee")).toBe("#000000");
    expect(pageOutline("#333333")).toBe("#ffffff");
    // The default desk under white pages is a dark slate.
    expect(pageOutline(panelGrey(LIGHT_PAPER.desk))).toBe("#ffffff");
  });

  it("is black on a desk it cannot read", () => {
    expect(pageOutline("transparent")).toBe("#000000");
  });
});

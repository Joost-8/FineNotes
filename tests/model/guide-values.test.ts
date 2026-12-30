import { describe, expect, it } from "vitest";
import { GUIDE_VALUES, guideValueText, typedGuideValue } from "../../src/model/guide-values";
import {
  DEFAULT_WRITING_GUIDES,
  guidesOf,
  withGuides,
  writingGuidesOf,
} from "../../src/model/writing-guides";
import { writingGuidePitch } from "../../src/canvas/writing-guides";
import { mmToPage, pageToMm } from "../../src/model/units";

describe("the writing guides' numbers", () => {
  it("reads a decimal comma or point, with or without the unit", () => {
    for (const text of ["5", "5.0", "5,0", " 5.00 ", "5 mm", "5,0mm"]) {
      expect(typedGuideValue("spacing", text)).toBe(5);
    }
    expect(typedGuideValue("spacing", "6,35")).toBe(6.35);
    expect(typedGuideValue("thickness", ",8")).toBe(0.8);
    expect(typedGuideValue("opacity", "30%")).toBe(30);
    expect(typedGuideValue("opacity", "22.4")).toBe(22);
  });

  it("takes nothing that is no number", () => {
    for (const text of ["", " ", ".", "abc", "-5", "5.0.1", "1e2", "5 cm"]) {
      expect(typedGuideValue("spacing", text)).toBeNull();
    }
  });

  it("holds a typed number to the range", () => {
    expect(typedGuideValue("spacing", "0.2")).toBe(1.6);
    expect(typedGuideValue("spacing", "99")).toBe(26.3);
    expect(typedGuideValue("thickness", "9")).toBe(3);
    expect(typedGuideValue("opacity", "100")).toBe(60);
    expect(typedGuideValue("opacity", "0")).toBe(5);
  });

  it("shows a tenth, and the hundredth only where there is one", () => {
    expect(guideValueText("spacing", 5)).toBe("5.0");
    expect(guideValueText("spacing", pageToMm(mmToPage(5)))).toBe("5.0");
    expect(guideValueText("spacing", 6.35)).toBe("6.35");
    expect(guideValueText("thickness", 1)).toBe("1.0");
    expect(guideValueText("opacity", GUIDE_VALUES.opacity.of(0.22))).toBe("22");
  });

  it("keeps every tenth of a millimetre through storing, reloading and drawing", () => {
    const { spacing } = GUIDE_VALUES;
    for (let tenths = 17; tenths <= 262; tenths++) {
      const style = {
        ...DEFAULT_WRITING_GUIDES,
        spacing: spacing.stored(typedGuideValue("spacing", String(tenths / 10)) ?? 0),
      };
      const saved = JSON.stringify(withGuides({}, "a.md", { on: true, style }));
      const back = guidesOf(JSON.parse(saved), undefined, "a.md").style;
      expect(guideValueText("spacing", spacing.of(back.spacing))).toBe((tenths / 10).toFixed(1));
      expect(pageToMm(writingGuidePitch(back, 2))).toBeCloseTo(tenths / 10, 9);
    }
  });

  it("reaches both ends of the stored ranges", () => {
    for (const key of ["spacing", "thickness", "opacity"] as const) {
      const { min, max, stored } = GUIDE_VALUES[key];
      const low = writingGuidesOf({ [key]: 0 })[key];
      const high = writingGuidesOf({ [key]: 1000 })[key];
      expect(writingGuidesOf({ [key]: stored(min) })[key]).toBeCloseTo(low, 9);
      expect(writingGuidesOf({ [key]: stored(max) })[key]).toBeCloseTo(high, 9);
    }
  });

  it("leaves a spacing chosen before as it was", () => {
    expect(writingGuidesOf({ spacing: 24 }).spacing).toBe(24);
    expect(writingGuidesOf({ spacing: 32 }).spacing).toBe(32);
  });
});

/**
 * `src/model/library-when.ts` — the "edited" caption under a library item.
 */

import { describe, expect, it } from "vitest";
import { useLanguage } from "../../src/i18n/translate";
import { whenText } from "../../src/model/library-when";

describe("whenText", () => {
  // Wednesday 2026-11-04, 15:00 local.
  const now = new Date(2026, 10, 4, 15, 0, 0).getTime();
  const at = (y: number, m: number, d: number, h = 12): number => new Date(y, m, d, h).getTime();
  it("speaks in minutes and hours today", () => {
    expect(whenText(now - 20_000, now)).toBe("Just now");
    expect(whenText(now - 5 * 60_000, now)).toBe("5 min ago");
    expect(whenText(at(2026, 10, 4, 12), now)).toBe("3 h ago");
  });
  it("says Yesterday, then the weekday for the week, then the date", () => {
    expect(whenText(at(2026, 10, 3, 23), now)).toBe("Yesterday");
    expect(whenText(at(2026, 10, 1, 9), now)).toBe("Sun");
    expect(whenText(at(2026, 9, 30, 9), now)).toBe("Fri");
    expect(whenText(at(2026, 9, 25, 9), now)).toBe("Oct 25");
    expect(whenText(at(2025, 11, 24, 9), now)).toBe("Dec 24, 2025");
  });
  it("speaks the interface language, dates included", () => {
    useLanguage("de", {
      "notebooks.home.when.yesterday": "Gestern",
      "notebooks.home.when.minutes.one": "vor {count} Min.",
      "notebooks.home.when.minutes.other": "vor {count} Min.",
    });
    try {
      const weekday = new Intl.DateTimeFormat("de", { weekday: "short" });
      const day = new Intl.DateTimeFormat("de", { month: "short", day: "numeric" });
      expect(whenText(now - 5 * 60_000, now)).toBe("vor 5 Min.");
      expect(whenText(at(2026, 10, 3, 23), now)).toBe("Gestern");
      expect(whenText(at(2026, 10, 1, 9), now)).toBe(weekday.format(at(2026, 10, 1, 9)));
      expect(whenText(at(2026, 9, 25, 9), now)).toBe(day.format(at(2026, 9, 25, 9)));
      expect(whenText(at(2026, 9, 25, 9), now)).not.toBe("Oct 25");
    } finally {
      useLanguage("en");
    }
  });
});

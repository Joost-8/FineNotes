import { describe, expect, it } from "vitest";
import { homeCardKind, homeCardShown } from "../../src/model/tips";

describe("where Home's card shows", () => {
  it("shows an update's news in whichever folder Home has open, as the rail reopens the last one", () => {
    // 3.0.0 on the iPad: Home reopened in a folder and the update's card never appeared.
    expect(homeCardShown("", "Miscellaneous", "news")).toBe(true);
    expect(homeCardShown("", "", "news")).toBe(true);
  });

  it("keeps the Simple look offer at the top level", () => {
    expect(homeCardShown("", "", "simple")).toBe(true);
    expect(homeCardShown("", "Miscellaneous", "simple")).toBe(false);
  });

  it("does not sit over search results, and shows nothing without a card", () => {
    expect(homeCardShown("mitosis", "", "news")).toBe(false);
    expect(homeCardShown("   ", "", "news")).toBe(true);
    expect(homeCardShown("", "", null)).toBe(false);
  });

  it("an update's news comes before the Simple look offer", () => {
    expect(homeCardKind(true, true)).toBe("news");
    expect(homeCardKind(false, true)).toBe("simple");
    expect(homeCardKind(false, false)).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { homeCardKind, homeCardShown } from "../../src/model/tips";

describe("where Home's card shows", () => {
  it("shows in whichever folder Home has open, as the rail reopens the last one", () => {
    // 3.0.0 on the iPad: Home reopened in a folder and the update's card never appeared.
    expect(homeCardShown("")).toBe(true);
  });

  it("does not sit over search results", () => {
    expect(homeCardShown("mitosis")).toBe(false);
    expect(homeCardShown("   ")).toBe(true);
  });

  it("an update's news comes before the Simple look offer", () => {
    expect(homeCardKind(true, true)).toBe("news");
    expect(homeCardKind(false, true)).toBe("simple");
    expect(homeCardKind(false, false)).toBeNull();
  });
});

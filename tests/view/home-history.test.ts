/** Home's folders in the tab's history (discussion #612): `src/view/home-history.ts`. */
import { describe, expect, it } from "vitest";
import { isFolderAbove, stepsBackTo, tabHistoryOf } from "../../src/view/home-history";

const HOME = "finenotes-library";
const at = (folder?: string) => ({ state: { type: HOME, state: { folder } } });
const note = { state: { type: "markdown", state: {} } };

describe("isFolderAbove", () => {
  it("knows a parent, any folder up, and the top", () => {
    expect(isFolderAbove("A", "A/B")).toBe(true);
    expect(isFolderAbove("A", "A/B/C")).toBe(true);
    expect(isFolderAbove("", "A")).toBe(true);
  });
  it("is no folder beside, below or the same, nor one whose name only begins so", () => {
    expect(isFolderAbove("A/B", "A")).toBe(false);
    expect(isFolderAbove("A", "Apples/B")).toBe(false);
    expect(isFolderAbove("A", "A")).toBe(false);
    expect(isFolderAbove("", "")).toBe(false);
  });
});

describe("stepsBackTo", () => {
  it("counts back to the latest visit", () => {
    expect(stepsBackTo([at(""), at("A")], HOME, "A")).toBe(1);
    expect(stepsBackTo([at(""), at("A")], HOME, "")).toBe(2);
    expect(stepsBackTo([at("A"), at(""), at("A")], HOME, "A")).toBe(1);
    expect(stepsBackTo([at(undefined)], HOME, "")).toBe(1);
  });
  it("is 0 when Home did not come that way, or another view lies between", () => {
    expect(stepsBackTo([], HOME, "")).toBe(0);
    expect(stepsBackTo([at("B")], HOME, "")).toBe(0);
    expect(stepsBackTo([at("A"), note], HOME, "A")).toBe(0);
    expect(stepsBackTo([{}], HOME, "")).toBe(0);
  });
});

describe("tabHistoryOf", () => {
  it("takes only a history in the shape it knows", () => {
    const history = { backHistory: [], go: () => undefined };
    expect(tabHistoryOf({ history })).toBe(history);
    expect(tabHistoryOf({ history: { backHistory: [] } })).toBeNull();
    expect(tabHistoryOf({ history: { go: () => undefined } })).toBeNull();
    expect(tabHistoryOf({})).toBeNull();
    expect(tabHistoryOf(null)).toBeNull();
  });
});

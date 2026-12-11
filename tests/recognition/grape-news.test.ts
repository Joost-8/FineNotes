import { describe, expect, it } from "vitest";
import { grapeNews, grapeNewsText } from "../../src/recognition/hwr/grape-news";

const record = { learnedAt: "2026-11-01T10:00:00Z", lines: 40, tested: 10, before: 9, after: 6 };

describe("grapeNews: Grape's download card when a new Grape replaces one", () => {
  it("says nothing new on a first download", () => {
    expect(grapeNews({}, "grape-3", false)).toBeNull();
  });

  it("says a new Grape is out when an older one is on the device", () => {
    expect(grapeNews({}, "grape-3", true)).toEqual({ learn: false });
  });

  it("offers to learn again to a writer who taught an older Grape", () => {
    expect(grapeNews({ grape2Model: record }, "grape-3", true)).toEqual({ learn: true });
    expect(grapeNews({ handwritingModel: record }, "grape-3", false)).toEqual({ learn: true });
  });

  it("does not offer learning once this Grape has a learned model, or with reading off", () => {
    expect(grapeNews({ grape2Model: record, grape3Model: record }, "grape-3", true)).toEqual({
      learn: false,
    });
    expect(grapeNews({ grape2Model: record, handwritingOnDevice: false }, "grape-3", true)).toEqual(
      { learn: false },
    );
  });

  it("is never news for the first Grape", () => {
    expect(grapeNews({ handwritingModel: record }, "grape", true)).toBeNull();
  });

  it("puts the size and the host in its words", () => {
    const text = grapeNewsText("5.7 MB", "github.com");
    expect(text.detail).toContain("5.7 MB");
    expect(text.detail).toContain("github.com");
    expect(text.title.length).toBeGreaterThan(0);
    expect(text.learn.length).toBeGreaterThan(0);
  });
});

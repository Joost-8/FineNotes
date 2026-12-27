import { describe, expect, it } from "vitest";
import {
  OFFER_LIFE_MS,
  offerOf,
  readBatches,
  withBatch,
  withoutFiles,
} from "../../src/model/import-batches";

const there = () => true;

describe("which cards offer a name", () => {
  it("offers one for a notebook brought in alone, for a day", () => {
    const kept = withBatch([], ["A.notebook.md"], 1000);
    expect(offerOf(kept, "A.notebook.md", 2000, there)).toEqual(["A.notebook.md"]);
    expect(offerOf(kept, "B.notebook.md", 2000, there)).toEqual([]);
    expect(offerOf(kept, "A.notebook.md", 1000 + OFFER_LIFE_MS, there)).toEqual([]);
  });

  it("has one offer for several brought in together, on the first that is there", () => {
    const kept = withBatch([], ["A", "B", "C"], 0);
    expect(offerOf(kept, "A", 1, there)).toEqual(["A", "B", "C"]);
    expect(offerOf(kept, "B", 1, there)).toEqual([]);
    const gone = (path: string) => path !== "A";
    expect(offerOf(kept, "A", 1, gone)).toEqual([]);
    expect(offerOf(kept, "B", 1, gone)).toEqual(["B", "C"]);
    expect(offerOf(withoutFiles(kept, ["A", "B"]), "C", 1, there)).toEqual(["C"]);
    expect(withoutFiles(kept, ["A", "B", "C"])).toEqual([]);
  });

  it("drops what is old, or not a batch, when it is read", () => {
    const now = OFFER_LIFE_MS * 3;
    const good = { date: now - 5, files: ["A"] };
    expect(readBatches([good, { date: 1, files: ["B"] }, { files: ["C"] }, null, 3], now)).toEqual([
      good,
    ]);
    expect(readBatches([{ date: now, files: [1, "D"] }], now)).toEqual([
      { date: now, files: ["D"] },
    ]);
    // A clock that was ahead.
    expect(readBatches([{ date: now * 2, files: ["E"] }], now)).toEqual([]);
    expect(readBatches("x", now)).toEqual([]);
    expect(withBatch([{ date: 1, files: ["B"] }, good], ["A"], now)).toEqual([
      { date: now, files: ["A"] },
    ]);
  });
});

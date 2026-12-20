import { describe, expect, it } from "vitest";
import { byName } from "../../src/model/natural-sort";

describe("byName", () => {
  it("sorts numbers naturally and keeps equivalent names in their original order", () => {
    expect(["Note 10", "note 02", "Note 2", "Note 1"].sort(byName)).toEqual([
      "Note 1",
      "note 02",
      "Note 2",
      "Note 10",
    ]);
  });

  it("matches the host locale for accents and mixed scripts", () => {
    const names = ["Övning 2", "课 10", "Résumé", "resume", "课 2", "درس ٣", "Zápis"];
    const expected = [...names].sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }),
    );
    expect(names.sort(byName)).toEqual(expected);
  });
});

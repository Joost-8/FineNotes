import { describe, expect, it } from "vitest";
import { StudyRun, spanOf } from "../../../src/model/flashcards/study";

describe("a run through some cards", () => {
  it("brings a card answered Again back a few cards later, and undoes", () => {
    const run = new StudyRun(["a", "b", "c", "d", "e", "f"]);
    run.shown = true;
    run.answered(1, 10);
    expect([run.current, run.done, run.total, run.shown]).toEqual(["b", 0, 6, false]);
    for (const at of [11, 12, 13, 14]) run.answered(3, at);
    expect(run.current).toBe("a");
    expect(run.undo()).toMatchObject({ card: "e", at: 14 });
    expect([run.current, run.done, run.shown]).toEqual(["e", 3, true]);
  });

  it("asks a deleted card no more, also after an undo", () => {
    const run = new StudyRun(["a", "b", "c"]);
    run.answered(3, 1);
    run.answered(3, 2);
    run.drop("a");
    run.undo();
    expect(run.current).toBe("b");
    expect(run.canUndo).toBe(false);
    expect(run.undo()).toBeNull();
    run.drop("b");
    run.drop("c");
    expect(run.current).toBeUndefined();
    run.answered(3, 3);
    expect(run.canUndo).toBe(false);
  });

  it("says a span as a person does", () => {
    expect(spanOf(12)).toEqual({ count: 12, unit: "days" });
    expect(spanOf(91)).toEqual({ count: 3, unit: "months" });
    expect(spanOf(548)).toEqual({ count: 1.5, unit: "years" });
  });
});

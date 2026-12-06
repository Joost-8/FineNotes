import { describe, expect, it } from "vitest";
import {
  bringBack,
  bringBackAt,
  offPill,
  PUT_AWAY_PX,
  putAway,
  putAwayPens,
  takesOver,
} from "../../src/model/pen-put-away";

const pill = { left: 100, top: 50, right: 400, bottom: 100 };

describe("offPill", () => {
  it("keeps a pen on or near the pill", () => {
    expect(offPill(250, 75, pill)).toBe(false);
    expect(offPill(250, 100 + PUT_AWAY_PX, pill)).toBe(false);
    expect(offPill(100 - PUT_AWAY_PX, 75, pill)).toBe(false);
  });
  it("puts away a pen dragged well past any edge", () => {
    expect(offPill(250, 100 + PUT_AWAY_PX + 1, pill)).toBe(true);
    expect(offPill(250, 50 - PUT_AWAY_PX - 1, pill)).toBe(true);
    expect(offPill(400 + PUT_AWAY_PX + 1, 75, pill)).toBe(true);
    expect(offPill(100 - PUT_AWAY_PX - 1, 75, pill)).toBe(true);
  });
});

describe("putAway", () => {
  const shown = ["fountain", "ball", "brush"] as const;
  it("adds a pen the row shows", () => {
    expect(putAway(undefined, "brush", shown)).toEqual(["brush"]);
    expect(putAway(["calligraphy"], "brush", shown)).toEqual(["calligraphy", "brush"]);
  });
  it("puts away the pen in hand too", () => {
    expect(putAway([], "ball", shown)).toEqual(["ball"]);
  });
  it("ignores a pen the row does not show", () => {
    expect(putAway([], "highlighter", shown)).toBeNull();
  });
  it("keeps two pens in the row", () => {
    expect(putAway(["fountain"], "brush", ["ball", "brush"])).toBeNull();
    expect(putAway([], "brush", ["brush", "ball", "fountain"])).toEqual(["brush"]);
  });
  it("lists a pen once", () => {
    expect(putAway(["brush"], "brush", shown)).toEqual(["brush"]);
  });
});

describe("takesOver", () => {
  const shown = ["fountain", "ball", "brush"];
  it("hands over to the next pen in the row", () => {
    expect(takesOver(shown, "fountain")).toBe("ball");
    expect(takesOver(shown, "ball")).toBe("brush");
  });
  it("hands the last pen over to the one before it", () => {
    expect(takesOver(shown, "brush")).toBe("ball");
  });
  it("has none for a pen the row does not show, or a row of one", () => {
    expect(takesOver(shown, "highlighter")).toBeNull();
    expect(takesOver(["ball"], "ball")).toBeNull();
  });
});

describe("bringBack", () => {
  it("takes a put-away pen off the list", () => {
    expect(bringBack(["brush", "calligraphy"], "brush")).toEqual(["calligraphy"]);
  });
  it("says nothing changed for a pen that was not put away", () => {
    expect(bringBack(["brush"], "ball")).toBeNull();
    expect(bringBack(undefined, "ball")).toBeNull();
  });
});

describe("putAwayPens", () => {
  const order = ["fountain", "ball", "brush", "calligraphy", "highlighter"];
  it("lists the put-away pens in the row's order, less the pen in hand", () => {
    expect(putAwayPens(order, ["highlighter", "brush"], "ball")).toEqual(["brush", "highlighter"]);
    expect(putAwayPens(order, ["highlighter", "brush"], "brush")).toEqual(["highlighter"]);
  });
  it("is empty with nothing put away", () => {
    expect(putAwayPens(order, undefined, "ball")).toEqual([]);
    expect(putAwayPens(order, [], "ball")).toEqual([]);
  });
  it("lists nothing for a pen pinned to the bar or a saved pen", () => {
    expect(putAwayPens(order, ["brush"], "ball", true)).toEqual([]);
  });
  it("leaves out a type on the bar as a button of its own", () => {
    const onBar = new Set(["brush"]);
    expect(putAwayPens(order, ["brush", "highlighter"], "ball", false, onBar)).toEqual([
      "highlighter",
    ]);
  });
});

describe("bringBackAt", () => {
  const order = ["fountain", "ball", "brush", "calligraphy", "highlighter"];
  const shown = ["fountain", "ball", "calligraphy"];
  it("puts the pen in the gap it was let go in", () => {
    expect(bringBackAt(order, ["brush", "highlighter"], "highlighter", shown, 0)).toEqual({
      hidden: ["brush"],
      order: ["highlighter", "fountain", "ball", "brush", "calligraphy"],
    });
    expect(bringBackAt(order, ["brush", "highlighter"], "highlighter", shown, 2)?.order).toEqual([
      "fountain",
      "ball",
      "brush",
      "highlighter",
      "calligraphy",
    ]);
  });
  it("puts it after the last pen shown for the end gap", () => {
    expect(bringBackAt(order, ["brush", "highlighter"], "brush", shown, 3)?.order).toEqual([
      "fountain",
      "ball",
      "calligraphy",
      "brush",
      "highlighter",
    ]);
  });
  it("says nothing changed for a pen that was not put away", () => {
    expect(bringBackAt(order, ["brush"], "ball", shown, 1)).toBeNull();
  });
});

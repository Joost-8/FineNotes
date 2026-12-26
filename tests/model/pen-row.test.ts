import { describe, expect, it } from "vitest";
import { penInksOf } from "../../src/model/pen-inks";
import {
  PEN_ROW_MAX,
  colorAfterRemoving,
  pickPenColor,
  readPenRow,
  removablePenColor,
  removePenColor,
  reorderPenColors,
  settingsPenColors,
  settingsSwatchSwap,
  storePenRow,
  storedRowOf,
  swapInInks,
} from "../../src/model/pen-row";

const BLACK = "#1a1a1a";
const RED = "#e03131";
const BLUE = "#1971c2";
const GREEN = "#2f9e44";
const ORANGE = "#f08c00";
const fill = [BLACK, RED, BLUE, GREEN, ORANGE, "#9c36b5"];
const fresh = readPenRow([BLACK], undefined, fill);

/** A row as it reads back after it was stored. */
const again = (row: readonly string[], defined = [BLACK]): string[] =>
  readPenRow(defined, storePenRow(defined, row), fill);

describe("reading the pen's row", () => {
  it("has five colours before it is edited: the settings' first, then the palette", () => {
    expect(fresh).toEqual([BLACK, RED, BLUE, GREEN, ORANGE]);
    expect(readPenRow(["#1A1A1A", "#ff8800", "nope", "#ff8800"], undefined, fill)).toEqual([
      BLACK,
      "#ff8800",
      RED,
      BLUE,
      GREEN,
    ]);
  });

  it("takes at most four of the settings' colours", () => {
    const many = ["#111111", "#222222", "#333333", "#444444", "#555555"];
    expect(settingsPenColors(many)).toHaveLength(4);
    expect(readPenRow(many, undefined, fill)).toEqual([...many.slice(0, 4), BLACK]);
  });

  it("reads rows stored before #523 exactly as they were shown", () => {
    const old = ["#abcdef", RED, BLUE, GREEN];
    expect(readPenRow([BLACK], old, fill)).toEqual([BLACK, ...old]);
    expect(readPenRow([BLACK, "#ff8800"], old, fill)).toEqual([BLACK, "#ff8800", ...old]);
    expect(readPenRow([BLACK], [], fill)).toEqual([BLACK]);
  });

  it("reads a damaged row, and is never empty", () => {
    expect(readPenRow([], ["#abcdef", 7, "#ABCDEF", "x", "-", "-x"], fill)).toEqual(["#abcdef"]);
    expect(readPenRow([], "nope" as never, fill)).toHaveLength(5);
    expect(readPenRow([BLACK], [`-${BLACK}`], fill)).toEqual([BLACK]);
    const many = Array.from({ length: 30 }, (_, i) => `#0000${(i + 16).toString(16)}`);
    expect(readPenRow([BLACK], many, fill)).toHaveLength(PEN_ROW_MAX);
  });
});

describe("the first colour is like every other (#523)", () => {
  it("can be deleted, and stays away", () => {
    expect(removablePenColor(fresh, BLACK)).toBe(true);
    const row = removePenColor(fresh, "#1A1A1A");
    expect(row).toEqual([RED, BLUE, GREEN, ORANGE]);
    expect(storePenRow([BLACK], row)).toEqual([...row, `-${BLACK}`]);
    expect(again(row)).toEqual(row);
  });

  it("can be moved, and another colour put before it", () => {
    const row = reorderPenColors(fresh, [RED, BLUE, BLACK, GREEN, ORANGE]);
    expect(row).toEqual([RED, BLUE, BLACK, GREEN, ORANGE]);
    expect(again(row)).toEqual(row);
  });

  it("comes back at the end when it is added again", () => {
    const row = pickPenColor(again(removePenColor(fresh, BLACK)), BLACK);
    expect(row).toEqual([RED, BLUE, GREEN, ORANGE, BLACK]);
    expect(again(row)).toEqual(row);
  });

  it("keeps every order and deletion of the settings' colours", () => {
    const defined = [BLACK, "#ff8800"];
    for (const row of [
      [BLACK, "#ff8800", RED],
      ["#ff8800", BLACK, RED],
      [BLACK, RED, "#ff8800"],
      ["#ff8800", RED],
      [RED, BLACK],
      [RED],
    ]) {
      expect(again(row, defined)).toEqual(row);
    }
  });

  it("stores a row whose settings colours were not touched as before", () => {
    expect(storePenRow([BLACK], fresh)).toEqual([RED, BLUE, GREEN, ORANGE]);
  });

  it("leaves a new settings colour to join the front of an edited row", () => {
    const stored = storePenRow([BLACK], removePenColor(fresh, BLACK));
    expect(readPenRow([BLACK, "#ff8800"], stored, fill)[0]).toBe("#ff8800");
  });

  it("survives the pens' saved inks", () => {
    const colors = [RED, BLUE, `-${BLACK}`];
    const inks = penInksOf({ highlighter: { color: RED, colors } });
    expect(inks.highlighter?.colors).toEqual(colors);
    expect(storedRowOf([RED, "-#1A1A1A", "-x", 3, RED])).toEqual([RED, `-${BLACK}`]);
  });
});

describe("the last colour", () => {
  it("cannot be deleted: the pen writes with something", () => {
    expect(removablePenColor([RED], RED)).toBe(false);
    expect(removePenColor([RED], RED)).toEqual([RED]);
    expect(removablePenColor([RED, BLUE], "#abcdef")).toBe(false);
  });
});

describe("editing the row", () => {
  it("adds a new colour at the end, and moves nothing for one already there", () => {
    expect(pickPenColor(fresh, "#ABCDEF")).toEqual([...fresh, "#abcdef"]);
    expect(pickPenColor(fresh, RED)).toEqual(fresh);
    expect(pickPenColor(fresh, "not a colour")).toEqual(fresh);
  });

  it("puts a colour picked from a swatch in that swatch's place", () => {
    expect(pickPenColor(fresh, "#abcdef", BLUE)).toEqual([BLACK, RED, "#abcdef", GREEN, ORANGE]);
  });

  it("grows to twenty-four colours and then keeps what it has", () => {
    let row = fresh;
    for (let i = 0; i < 30; i++) row = pickPenColor(row, `#00${(16 + i).toString(16)}00`);
    expect(row).toHaveLength(24);
    expect(row[23]).toBe("#002200");
    expect(pickPenColor(row, "#abcdef")).toEqual(row);
    expect(pickPenColor(row, "#abcdef", "#002200").at(-1)).toBe("#abcdef");
  });

  it("reorders the colours a short pill shows among their own slots, losing none", () => {
    expect(reorderPenColors(fresh, [ORANGE, BLUE, GREEN])).toEqual([
      BLACK,
      RED,
      ORANGE,
      BLUE,
      GREEN,
    ]);
    expect(reorderPenColors(fresh, ["#abcdef", "", BLUE, RED])).toEqual([
      BLACK,
      BLUE,
      RED,
      GREEN,
      ORANGE,
    ]);
  });

  it("writes with the swatch before a removed one, or after it when it was first", () => {
    const row = [BLACK, RED, BLUE];
    expect(colorAfterRemoving(row, BLUE)).toBe(RED);
    expect(colorAfterRemoving(row, "#1A1A1A")).toBe(RED);
    expect(colorAfterRemoving([RED], RED)).toBeNull();
    expect(colorAfterRemoving(row, "#abcdef")).toBeNull();
  });
});

describe("picking over a settings colour changes that setting (#353)", () => {
  it("takes the colour's own slot, wherever it was moved", () => {
    expect(settingsSwatchSwap(fresh, [BLACK], "#FF00FF", BLACK)).toEqual({
      defined: ["#ff00ff"],
      row: ["#ff00ff", RED, BLUE, GREEN, ORANGE],
    });
    expect(settingsSwatchSwap([RED, BLACK], [BLACK], "#ff00ff", BLACK)?.row).toEqual([
      RED,
      "#ff00ff",
    ]);
  });

  it("does not show a colour twice when the pick was already in the row", () => {
    const swap = settingsSwatchSwap(fresh, [BLACK], RED, BLACK);
    expect(swap?.row).toEqual([RED, BLUE, GREEN, ORANGE]);
    expect(readPenRow(swap!.defined, storePenRow(swap!.defined, swap!.row), fill)).toEqual(
      swap!.row,
    );
  });

  it("replaces a custom colour, and keeps those past what the row shows", () => {
    const many = [BLACK, "#000001", "#000002", "#000003", "#000004", "#000005"];
    const row = readPenRow(many, undefined, fill);
    expect(settingsSwatchSwap(row, many, "#ff00ff", "#000002")?.defined).toEqual([
      BLACK,
      "#000001",
      "#ff00ff",
      "#000003",
      "#000004",
      "#000005",
    ]);
    expect(settingsSwatchSwap(row, many, "#000001", BLACK)?.defined).toEqual(many.slice(1));
  });

  it("leaves the row's own swatches, the same colour and bad input alone", () => {
    expect(settingsSwatchSwap(fresh, [BLACK], "#ff00ff", RED)).toBeNull();
    expect(settingsSwatchSwap(fresh, [BLACK], "#ff00ff")).toBeNull();
    expect(settingsSwatchSwap(fresh, undefined, "#ff00ff", BLACK)).toBeNull();
    expect(settingsSwatchSwap(fresh, [BLACK], "#1A1A1A", BLACK)).toBeNull();
    expect(settingsSwatchSwap(fresh, [BLACK], "not a colour", BLACK)).toBeNull();
  });

  it("follows in the other pens: moved stays moved, deleted stays deleted", () => {
    const inks = swapInInks(
      {
        fountain: { color: RED, colors: [RED, BLACK] },
        brush: { color: RED, colors: [RED, BLUE] },
        highlighter: { color: RED, colors: [RED, `-${BLACK}`], size: 3 },
        ball: { color: RED },
      },
      "#1A1A1A",
      "#FF00FF",
    );
    const row = (type: "fountain" | "brush" | "highlighter"): string[] =>
      readPenRow(["#ff00ff"], inks[type]!.colors, fill);
    expect(row("fountain")).toEqual([RED, "#ff00ff"]);
    expect(row("brush")).toEqual(["#ff00ff", RED, BLUE]);
    expect(row("highlighter")).toEqual([RED]);
    expect(inks.highlighter?.size).toBe(3);
    expect(inks.ball).toEqual({ color: RED });
  });
});
